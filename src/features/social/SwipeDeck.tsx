"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, animate, motion, useMotionValue, useTransform, type PanInfo } from "motion/react";
import { Check, Crown, Heart, Link2, Loader2, Share2, Star, Timer, Users, X } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";
import { cn } from "@/lib/cn";
import { daysBetween, fmtRange } from "@/lib/format";
import { wm } from "@/lib/img";
import { ensureDeviceId } from "@/features/session/client";
import { useOrigin } from "@/features/search/useOrigin";
import { getNick, joinDeckTrip, myDecks, planDeckTrip, postJson, promoter, rememberDeck, setNick, shareLink, trackRef } from "./client";
import { Confetti } from "./Confetti";
import { windowDays } from "./availability";
import { SWIPE_EMOJI, type DeckOption, type DeckView } from "./types";

type Vote = -1 | 1 | 2;

/**
 * Tinder-style destination voting. Drag a card right (in), left (pass), or star it (must-go).
 * Tally is live for everyone; the owner closes it and the winner is planned on their device.
 */
export function SwipeDeck({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { origin } = useOrigin();
  const [deck, setDeck] = useState<DeckView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<Record<number, Vote>>({});
  const [emoji, setEmoji] = useState<string | null>(null);
  const [burst, setBurst] = useState<{ key: number; emoji: string } | null>(null);
  const [nick, setNickState] = useState<string | null>(null);
  const [askNick, setAskNick] = useState(false);
  const [myRef, setMyRef] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const [celebrate, setCelebrate] = useState(0);
  const [forced, setForced] = useState<{ i: number; dir: 1 | -1; v: Vote } | null>(null);
  const isNew = params.get("new") === "1";

  const load = useCallback(async () => {
    await ensureDeviceId();
    const r = await fetch(`/api/decks/${id}`, { cache: "no-store", credentials: "same-origin" });
    if (r.status === 404) return setError("This vote doesn’t exist (or the link is broken).");
    if (!r.ok) return setError(r.status === 503 ? "Voting is offline right now — the database isn’t running." : "Couldn’t load the vote.");
    const d = (await r.json()) as DeckView;
    setDeck(d);
    setError(null);
  }, [id]);

  useEffect(() => {
    void load();
    const n = getNick();
    setNickState(n);
    if (!n && !isNew) setAskNick(true);
    trackRef(params.get("ref"), "visit");
    void promoter().then((p) => p && setMyRef(p.ref));
    // Live tally: friends' votes roll in while you look.
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    if (deck) rememberDeck({ id: deck.id, title: deck.title, at: Date.now(), role: deck.isOwner ? "owner" : "voter" });
  }, [deck?.id, deck?.isOwner, deck?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const voted = useMemo<Record<number, number>>(() => ({ ...(deck?.myVotes ?? {}), ...local }), [deck?.myVotes, local]);
  const queue = useMemo(() => (deck ? deck.options.map((o, i) => ({ o, i })).filter((x) => voted[x.i] === undefined) : []), [deck, voted]);
  const [myAvail, setMyAvail] = useState<string[] | null>(null);
  const [editAvail, setEditAvail] = useState(false);
  // Stages: swipe on places → mark the days you're free → live results.
  const stages = deck ? ([deck.options.length > 1 ? "places" : null, deck.avail ? "when" : null].filter(Boolean) as Array<"places" | "when">) : [];
  const stage: "places" | "when" | "results" =
    !deck || deck.closed
      ? "results"
      : stages.includes("places") && queue.length > 0
        ? "places"
        : stages.includes("when") && (editAvail || !(myAvail ?? deck.avail?.mine))
          ? "when"
          : "results";
  const done = !!deck && stage === "results" && !deck.closed;

  useEffect(() => {
    if (done) setCelebrate((c) => c + 1);
  }, [done]);

  const saveAvail = async (days: string[]) => {
    setMyAvail(days);
    setEditAvail(false);
    try {
      await postJson(`/api/decks/${id}/answer`, { kind: "avail", value: days, nick: nick ?? undefined });
      void load();
    } catch (err) {
      if ((err as Error).message === "closed") setToast("Voting has closed");
    }
  };

  const shareUrl = deck ? `${location.origin}/v/${deck.id}${myRef ? `?ref=${myRef}` : ""}` : "";
  const share = async () => {
    if (!deck) return;
    const names = deck.options.map((o) => o.name).join(" vs ");
    const r = await shareLink(shareUrl, deck.title, `🗳️ ${deck.title} — ${names}. Swipe your vote on Noth:`);
    setToast(r === "copied" ? "Link copied — drop it in the group chat" : r === "shared" ? "Shared!" : "Couldn’t share");
    setTimeout(() => setToast(null), 2200);
  };

  const vote = async (i: number, v: Vote) => {
    setLocal((l) => ({ ...l, [i]: v }));
    const e = emoji;
    setEmoji(null);
    if (v > 0 && navigator.vibrate) navigator.vibrate(v === 2 ? [12, 40, 12] : 10);
    try {
      await postJson(`/api/decks/${id}/vote`, { option: i, vote: v, emoji: e, nick: nick ?? undefined });
    } catch (err) {
      if ((err as Error).message === "closed") setToast("Voting has closed");
    }
  };

  async function planWinner(close: boolean) {
    if (!deck) return;
    setPlanning(true);
    const home = origin ? { code: origin.code, name: origin.name, city: origin.city, lat: origin.lat, lng: origin.lng } : undefined;
    try {
      if (deck.isOwner) {
        let d = deck;
        if (close) d = { ...deck, closed: true, winner: (await postJson<{ winner: number }>(`/api/decks/${id}/close`, {})).winner };
        const existing = myDecks().find((x) => x.id === deck.id)?.tripId ?? deck.tripId;
        const tripId = existing ?? (await planDeckTrip(d, home));
        router.push(`/trip/${tripId}${existing ? "" : "?new=1"}`);
      } else {
        const tripId = await joinDeckTrip(deck, home);
        if (!tripId) throw new Error("not ready");
        router.push(`/trip/${tripId}?new=1`);
      }
    } catch {
      setPlanning(false);
      setToast(deck.isOwner ? "Couldn’t plan it — try again" : "Couldn’t join yet — try again");
    }
  }

  if (error) {
    return (
      <Shell>
        <div className="grid flex-1 place-items-center text-center">
          <div>
            <p className="text-[18px] font-semibold">{error}</p>
            <Link href="/" className="mt-3 inline-block font-medium text-primary underline underline-offset-4">
              Open Noth
            </Link>
          </div>
        </div>
      </Shell>
    );
  }
  if (!deck) {
    return (
      <Shell>
        <div className="mx-auto mt-6 aspect-[3/4] w-full max-w-[380px] rounded-[28px] noth-skel" />
      </Shell>
    );
  }

  const closesIn = Math.max(0, deck.closesAt - Date.now());
  const top = queue[0];

  return (
    <Shell>
      <Confetti fire={celebrate} />
      <div className="text-center">
        <h1 className="display text-[26px] leading-tight">{deck.title}</h1>
        <p className="num mt-1 text-[13px] text-ink-3">
          {deck.avail
            ? `${deck.avail.nights} nights, within the next ${deck.params.window === "week" ? "week" : deck.params.window === "month" ? "month" : "2 months"}`
            : deck.dateOptions.length > 1
            ? `${deck.dateOptions.length} date options`
            : `${fmtRange(deck.dateOptions[0]!.startDate, deck.dateOptions[0]!.endDate)} · ${daysBetween(deck.dateOptions[0]!.startDate, deck.dateOptions[0]!.endDate)}n`}{" "}
          · squad of {deck.params.travelers}
        </p>
        <div className="mt-2 flex items-center justify-center gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 font-medium text-primary">
            <Users size={12} /> <span className="num">{deck.voters}</span> voted
          </span>
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium", deck.closed ? "bg-surface-2 text-ink-3" : "bg-ember-soft text-ember")}>
            <Timer size={12} /> {deck.closed ? "Voting closed" : `closes in ${dur(closesIn)}`}
          </span>
        </div>
      </div>

      {deck.isOwner && !deck.closed && deck.voters <= 1 && (
        <motion.button
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          onClick={share}
          className="mx-auto mt-4 flex h-12 w-full max-w-[380px] items-center justify-center gap-2 rounded-[14px] bg-primary text-[15px] font-semibold text-white hover:bg-primary-hover"
        >
          <Share2 size={17} /> Send the vote to your squad
        </motion.button>
      )}

      {stages.length > 1 && stage !== "results" && (
        <div className="mx-auto mt-4 flex max-w-[380px] justify-center gap-1.5">
          {stages.map((st) => (
            <span
              key={st}
              className={cn(
                "rounded-full px-3 py-1 text-[12px] font-semibold",
                st === stage ? "bg-ink text-on-ink" : stages.indexOf(st) < stages.indexOf(stage as never) ? "bg-ok-soft text-ok" : "bg-surface/80 text-ink-3",
              )}
            >
              {st === "places" ? "📍 Where" : "📅 When"}
            </span>
          ))}
        </div>
      )}

      {stage === "when" && deck.avail ? (
        <AvailPoll avail={deck.avail} initial={myAvail ?? deck.avail.mine ?? []} onDone={saveAvail} />
      ) : stage === "places" && top ? (
        <>
          <div className="relative mx-auto mt-5 aspect-[3/4] w-full max-w-[380px]">
            <AnimatePresence>
              {queue
                .slice(0, 3)
                .reverse()
                .map((x, k, arr) => (
                  <SwipeCard
                    key={x.i}
                    option={x.o}
                    depth={arr.length - 1 - k}
                    onVote={(v) => vote(x.i, v)}
                    emoji={x.i === top.i ? emoji : null}
                    force={forced && forced.i === x.i ? forced : null}
                  />
                ))}
            </AnimatePresence>
            <AnimatePresence>
              {burst && (
                <motion.div
                  key={burst.key}
                  initial={{ opacity: 0, scale: 0.4, y: 0 }}
                  animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.6, 1.4, 1.2], y: -120 }}
                  transition={{ duration: 0.9 }}
                  className="pointer-events-none absolute inset-x-0 bottom-24 z-30 text-center text-[64px]"
                  onAnimationComplete={() => setBurst(null)}
                >
                  {burst.emoji}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* emoji reactions ride along with your next swipe */}
          <div className="mx-auto mt-4 flex max-w-[380px] justify-center gap-1.5">
            {SWIPE_EMOJI.map((e) => (
              <motion.button
                key={e}
                whileTap={{ scale: 1.4 }}
                onClick={() => {
                  setEmoji((cur) => (cur === e ? null : e));
                  setBurst({ key: Date.now(), emoji: e });
                }}
                className={cn("grid h-11 w-11 place-items-center rounded-full border text-[22px] transition-colors", emoji === e ? "border-primary bg-primary-soft" : "border-line bg-white")}
                aria-label={`React ${e}`}
              >
                {e}
              </motion.button>
            ))}
          </div>

          <div className="mx-auto mt-4 flex max-w-[380px] items-center justify-center gap-5">
            <RoundBtn label="Pass" onClick={() => setForced({ i: top.i, dir: -1, v: -1 })} className="h-16 w-16 border-line text-bad">
              <X size={30} strokeWidth={2.5} />
            </RoundBtn>
            <RoundBtn label="Must go" onClick={() => setForced({ i: top.i, dir: 1, v: 2 })} className="h-12 w-12 border-line text-[#f5a623]">
              <Star size={22} className="fill-current" />
            </RoundBtn>
            <RoundBtn label="I’m in" onClick={() => setForced({ i: top.i, dir: 1, v: 1 })} className="h-16 w-16 border-line text-ok">
              <Heart size={28} className="fill-current" />
            </RoundBtn>
          </div>
          <p className="mt-3 text-center text-[12px] text-ink-4">Swipe right if you’re in · left to pass · ⭐ for must-go</p>
        </>
      ) : (
        <Results deck={deck} voted={voted} onEditAvail={() => setEditAvail(true)} />
      )}

      <div className="mx-auto mt-6 grid w-full max-w-[380px] gap-2">
        {deck.isOwner && !deck.closed && deck.leader !== null && (
          <button
            onClick={() => planWinner(true)}
            disabled={planning}
            className="flex h-12 items-center justify-center gap-2 rounded-[14px] bg-primary text-[15px] font-semibold text-white hover:bg-primary-hover"
          >
            {planning ? <Loader2 size={18} className="animate-spin" /> : <Crown size={18} />} Close vote & plan {deck.options[deck.leader]!.name}
          </button>
        )}
        {deck.closed && deck.winner !== null && !deck.isOwner && !deck.tripId && (
          <p className="rounded-[14px] bg-surface/80 p-3 text-center text-[13px] text-ink-2">
            🏁 Voting’s closed. As soon as the organiser opens Noth, the {deck.options[deck.winner]!.name} trip lands in your trips as crew.
          </p>
        )}
        {deck.closed && deck.winner !== null && (deck.isOwner || (deck.tripId && deck.voted)) && (
          <button
            onClick={() => planWinner(false)}
            disabled={planning}
            className="flex h-12 items-center justify-center gap-2 rounded-[14px] bg-primary text-[15px] font-semibold text-white hover:bg-primary-hover"
          >
            {planning ? <Loader2 size={18} className="animate-spin" /> : <Crown size={18} />}
            {deck.isOwner ? `Open the ${deck.options[deck.winner]!.name} trip` : `Join the ${deck.options[deck.winner]!.name} trip as crew`}
          </button>
        )}
        <button onClick={share} className="flex h-12 items-center justify-center gap-2 rounded-[14px] border border-line bg-surface text-[15px] font-medium text-ink hover:border-line-strong">
          <Link2 size={17} /> {deck.isOwner ? "Share the vote" : "Get more friends to vote"}
        </button>
        {!deck.isOwner && (
          <Link href="/squad/new" className="text-center text-[13px] font-medium text-primary underline underline-offset-4">
            Plan your own group trip
          </Link>
        )}
      </div>

      <AnimatePresence>
        {askNick && (
          <NickSheet
            onDone={(n) => {
              if (n) {
                setNick(n);
                setNickState(n);
              }
              setAskNick(false);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed inset-x-0 bottom-6 z-50 mx-auto w-fit rounded-full bg-ink px-4 py-2.5 text-[14px] font-medium text-on-ink shadow-lg"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="noth-home min-h-dvh overflow-x-hidden">
      <div className="mx-auto flex min-h-dvh max-w-[560px] flex-col px-4 pb-10">
        <header className="flex h-14 items-center justify-between">
          <Wordmark />
          <span className="text-[12px] font-semibold tracking-[0.06em] text-ink-3 uppercase">Group trip</span>
        </header>
        {children}
      </div>
    </div>
  );
}

function SwipeCard({ option, depth, onVote, emoji, force }: { option: DeckOption; depth: number; onVote: (v: Vote) => void; emoji: string | null; force: { dir: 1 | -1; v: Vote } | null }) {
  return (
    <SwipeShell depth={depth} onVote={onVote} force={force} yes="I’M IN" no="NOPE" corner={emoji}>
      {option.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={wm(option.photo, 800)} alt="" draggable={false} referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-primary to-[#ff6ec7]" />
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-5 pt-24 text-white">
        <div className="text-[13px] font-medium opacity-85">{option.country}</div>
        <div className="display text-[38px] leading-[1.02]">{option.name}</div>
        {option.extract && <p className="mt-2 line-clamp-3 text-[14px] leading-snug opacity-90">{option.extract}</p>}
        {option.airport && (
          <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-[12px] font-medium backdrop-blur">✈️ fly into {option.airport.code}</div>
        )}
      </div>
    </SwipeShell>
  );
}

/** Tinder mechanics shared by every deck: drag/fling, tilt, YES/NO stamps, stacked depth. */
function SwipeShell({
  depth,
  onVote,
  force,
  yes,
  no,
  corner,
  children,
}: {
  depth: number;
  onVote: (v: Vote) => void;
  force: { dir: 1 | -1; v: Vote } | null;
  yes: string;
  no: string;
  corner?: string | null;
  children: React.ReactNode;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-16, 16]);
  const yesO = useTransform(x, [30, 120], [0, 1]);
  const noO = useTransform(x, [-120, -30], [1, 0]);
  const gone = useRef(false);
  const isTop = depth === 0;

  const fling = (dir: 1 | -1, v: Vote) => {
    if (gone.current) return;
    gone.current = true;
    void animate(x, dir * 640, { duration: 0.32, ease: "easeIn" }).then(() => onVote(v));
  };
  useEffect(() => {
    if (force) fling(force.dir, force.v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [force]);
  const onEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 110 || info.velocity.x > 600) fling(1, 1);
    else if (info.offset.x < -110 || info.velocity.x < -600) fling(-1, -1);
  };

  return (
    <motion.div
      className="absolute inset-0 touch-none select-none"
      style={{ x, rotate, zIndex: 10 - depth }}
      initial={{ scale: 0.9, y: 24, opacity: 0 }}
      animate={{ scale: 1 - depth * 0.05, y: depth * 14, opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      drag={isTop ? "x" : false}
      dragSnapToOrigin
      dragElastic={0.9}
      onDragEnd={onEnd}
      whileDrag={{ scale: 1.03 }}
    >
      <div className="relative h-full w-full overflow-hidden rounded-[28px] bg-surface-2 shadow-[0_24px_60px_-20px_rgba(6,27,49,0.45)]">
        {children}
        {isTop && (
          <>
            <motion.div style={{ opacity: yesO }} className="absolute top-8 left-6 -rotate-12 rounded-[12px] border-4 border-[#22c55e] bg-white/10 px-3 py-1 text-[28px] font-black tracking-wider text-[#22c55e]">
              {yes}
            </motion.div>
            <motion.div style={{ opacity: noO }} className="absolute top-8 right-6 rotate-12 rounded-[12px] border-4 border-[#ef4444] bg-white/10 px-3 py-1 text-[28px] font-black tracking-wider text-[#ef4444]">
              {no}
            </motion.div>
          </>
        )}
        {isTop && corner && (
          <motion.div key={corner} initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute top-4 right-4 grid h-14 w-14 place-items-center rounded-full bg-white text-[30px] shadow-lg">
            {corner}
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}

/** Calendar of the window: tap the days you're free. Dots show how many others are free that day. */
function AvailPoll({ avail, initial, onDone }: { avail: NonNullable<DeckView["avail"]>; initial: string[]; onDone: (days: string[]) => void }) {
  const days = windowDays(avail.windowStart, avail.windowEnd);
  const [free, setFree] = useState<Set<string>>(() => new Set(initial));
  const toggle = (d: string) =>
    setFree((cur) => {
      const n = new Set(cur);
      if (n.has(d)) n.delete(d);
      else n.add(d);
      return n;
    });
  // Monday-first grid with blanks before the first day.
  const dow = (iso: string) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = [...Array.from({ length: dow(days[0]!) }, () => null), ...days];
  const maxOthers = Math.max(1, ...Object.values(avail.dayCounts));
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mx-auto mt-5 w-full max-w-[420px]">
      <div className="text-center">
        <div className="text-[34px]">📅</div>
        <div className="text-[18px] font-semibold">When are you free?</div>
        <p className="text-[13px] text-ink-3">
          Tap every day you could travel. The trip is {avail.nights} night{avail.nights > 1 ? "s" : ""}; Noth picks the earliest stretch the whole crew can make.
        </p>
      </div>
      <div className="mt-4 rounded-[20px] border border-line bg-white p-3">
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-ink-4">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <div key={i}>{d}</div>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (!d) return <div key={`b${i}`} />;
            const on = free.has(d);
            const others = avail.dayCounts[d] ?? 0;
            const first = d.endsWith("-01") || d === days[0];
            return (
              <motion.button
                key={d}
                whileTap={{ scale: 0.88 }}
                onClick={() => toggle(d)}
                aria-pressed={on}
                aria-label={`${d}${on ? ", free" : ""}`}
                className={cn(
                  "relative flex aspect-square flex-col items-center justify-center rounded-[10px] text-[14px] font-semibold transition-colors",
                  on ? "bg-primary text-white" : "bg-surface-2 text-ink hover:bg-primary-soft",
                )}
              >
                {first && (
                  <span className={cn("text-[9px] leading-none font-bold uppercase", on ? "text-white/80" : "text-primary")}>
                    {new Date(`${d}T12:00:00Z`).toLocaleDateString("en", { month: "short", timeZone: "UTC" })}
                  </span>
                )}
                <span className="num leading-none">{+d.slice(8)}</span>
                {others > 0 && (
                  <span
                    className={cn("absolute bottom-1 h-1.5 rounded-full", on ? "bg-white" : "bg-ok")}
                    style={{ width: `${30 + (others / maxOthers) * 50}%` }}
                    title={`${others} free`}
                  />
                )}
              </motion.button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between text-[12px] text-ink-3">
          <span>
            <span className="mr-1 inline-block h-1.5 w-4 rounded-full bg-ok align-middle" /> others free
          </span>
          <span className="flex gap-3">
            <button onClick={() => setFree(new Set(days))} className="font-semibold text-primary">
              Free every day
            </button>
            <button onClick={() => setFree(new Set())} className="font-semibold text-ink-3">
              Clear
            </button>
          </span>
        </div>
      </div>
      <button
        onClick={() => onDone([...free].sort())}
        disabled={free.size === 0}
        className="mt-4 h-12 w-full rounded-[14px] bg-primary text-[15px] font-semibold text-white hover:bg-primary-hover disabled:bg-ink-4"
      >
        {free.size ? `I’m free on ${free.size} day${free.size > 1 ? "s" : ""}` : "Tap the days you’re free"}
      </button>
    </motion.div>
  );
}

function Results({ deck, voted, onEditAvail }: { deck: DeckView; voted: Record<number, number>; onEditAvail: () => void }) {
  const rows = deck.options
    .map((o, i) => ({ o, i, t: deck.tally[i]!, score: deck.tally[i]!.yes + deck.tally[i]!.superlikes - deck.tally[i]!.no * 0.25 }))
    .sort((a, b) => b.score - a.score);
  const max = Math.max(1, ...rows.map((r) => r.t.yes + r.t.superlikes));
  const crown = deck.closed ? deck.winner : deck.leader;
  return (
    <div className="mx-auto mt-5 w-full max-w-[380px]">
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-center">
        <div className="text-[40px]">{deck.closed ? "🏆" : "🙌"}</div>
        <div className="text-[18px] font-semibold">
          {deck.closed && crown !== null ? `${deck.options[crown]!.name} wins!` : "You’ve voted! Here’s the live board"}
        </div>
        {deck.nicks.length > 0 && <div className="mt-1 text-[13px] text-ink-3">with {deck.nicks.join(", ")}</div>}
      </motion.div>
      {deck.options.length === 1 && (
        <div className="mt-4 flex items-center gap-3 rounded-[16px] border border-primary bg-white p-2.5">
          <div className="noth-img h-12 w-12 shrink-0 overflow-hidden rounded-[10px]">
            {deck.options[0]!.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={wm(deck.options[0]!.photo, 120)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            )}
          </div>
          <div className="text-[15px] font-semibold">📍 {deck.options[0]!.name}</div>
        </div>
      )}
      <ul className={cn("mt-4 grid gap-2.5", deck.options.length === 1 && "hidden")}>
        {rows.map((r, k) => (
          <motion.li
            key={r.i}
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: k * 0.07 }}
            className={cn("relative overflow-hidden rounded-[16px] border bg-white p-2.5", r.i === crown ? "border-primary" : "border-line")}
          >
            <motion.div
              className="absolute inset-y-0 left-0 bg-primary-soft"
              initial={{ width: 0 }}
              animate={{ width: `${((r.t.yes + r.t.superlikes) / max) * 100}%` }}
              transition={{ type: "spring", stiffness: 90, damping: 18, delay: 0.1 + k * 0.07 }}
            />
            <div className="relative flex items-center gap-3">
              <div className="noth-img h-12 w-12 shrink-0 overflow-hidden rounded-[10px]">
                {r.o.photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={wm(r.o.photo, 120)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[15px] font-semibold">
                  {r.i === crown && <Crown size={15} className="text-[#f5a623]" />}
                  <span className="truncate">{r.o.name}</span>
                  {voted[r.i] !== undefined && (
                    <span className="text-[12px] font-normal text-ink-4">{voted[r.i]! > 1 ? "⭐ you" : voted[r.i]! > 0 ? "❤️ you" : "✕ you"}</span>
                  )}
                </div>
                <div className="num text-[12px] text-ink-3">
                  {r.t.yes} in{r.t.superlikes ? ` · ${r.t.superlikes} must-go` : ""}
                  {r.t.no ? ` · ${r.t.no} pass` : ""}
                  {Object.entries(r.t.emojis)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 3)
                    .map(([e, n]) => ` ${e}${n > 1 ? n : ""}`)
                    .join("")}
                </div>
              </div>
              {r.i === crown && <Check size={18} className="text-primary" />}
            </div>
          </motion.li>
        ))}
      </ul>
      {deck.avail && (
        <div className="mt-4 rounded-[16px] border border-primary bg-white p-3.5">
          <div className="text-[13px] font-semibold text-ink-2">📅 {deck.closed ? "Trip dates" : "Earliest dates that work"}</div>
          <div className="num mt-1 text-[20px] font-semibold">
            {fmtRange(deck.avail.best.startDate, deck.avail.best.endDate)} · {deck.avail.nights}n
          </div>
          <div className="mt-0.5 text-[13px] text-ink-3">
            {deck.avail.respondents === 0
              ? "Nobody has shared their days yet."
              : deck.avail.best.free === deck.avail.best.of
                ? `All ${deck.avail.best.of} who answered are free ✅`
                : `${deck.avail.best.free} of ${deck.avail.best.of} are free — the most Noth could find`}
          </div>
          {!deck.closed && (
            <button onClick={onEditAvail} className="mt-2 text-[13px] font-semibold text-primary underline underline-offset-4">
              Change my days
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function NickSheet({ onDone }: { onDone: (n: string | null) => void }) {
  const [v, setV] = useState("");
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-end bg-black/30 sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.form
        initial={{ y: 60 }}
        animate={{ y: 0 }}
        exit={{ y: 60 }}
        onSubmit={(e) => {
          e.preventDefault();
          onDone(v.trim() ? v.trim().slice(0, 20) : null);
        }}
        className="w-full max-w-[420px] rounded-t-[24px] bg-white p-5 sm:rounded-[24px]"
      >
        <div className="text-[28px]">👋</div>
        <div className="mt-1 text-[18px] font-semibold">What should the squad call you?</div>
        <p className="mt-0.5 text-[13px] text-ink-3">Just a first name or nickname, shown next to the votes. No sign-up.</p>
        <input
          autoFocus
          value={v}
          onChange={(e) => setV(e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, ""))}
          maxLength={20}
          placeholder="e.g. Sam"
          className="mt-3 h-12 w-full rounded-[12px] border border-line px-3 text-[16px] outline-none focus:border-primary"
        />
        <div className="mt-3 flex gap-2">
          <button type="submit" className="h-12 flex-1 rounded-[12px] bg-primary text-[15px] font-semibold text-white">
            Let’s swipe
          </button>
          <button type="button" onClick={() => onDone(null)} className="h-12 rounded-[12px] border border-line px-4 text-[15px] text-ink-2">
            Skip
          </button>
        </div>
      </motion.form>
    </motion.div>
  );
}

function dur(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.round(h / 24)} days`;
  if (h >= 1) return `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}

function RoundBtn({ children, label, onClick, className }: { children: React.ReactNode; label: string; onClick: () => void; className?: string }) {
  return (
    <motion.button
      whileTap={{ scale: 0.85 }}
      whileHover={{ scale: 1.06 }}
      onClick={onClick}
      aria-label={label}
      className={cn("grid place-items-center rounded-full border bg-white shadow-[0_10px_30px_-12px_rgba(6,27,49,0.35)]", className)}
    >
      {children}
    </motion.button>
  );
}
