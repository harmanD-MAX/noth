"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Loader2, Minus, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { daysBetween, fmtDay, todayISO } from "@/lib/format";
import { WINDOWS as TRIP_WINDOWS, isoPlus, type WindowKey } from "./availability";
import { wm } from "@/lib/img";
import { useAuth } from "@/features/auth/AuthContext";
import { Place } from "@/features/data/types";
import { PlaceSearch, decodePlace } from "@/features/search/PlaceSearch";
import { enrichDestination, placeToDestination } from "@/features/trips/enrich";
import type { Destination, TripPrefs } from "@/features/trips/schema";
import { getNick, postJson, rememberDeck, setNick } from "./client";
import { StyleDials } from "./StyleDials";
import { PlanHeader } from "@/features/create-trip/PlanHeader";
import { RangeCalendar } from "@/features/create-trip/steps/RangeCalendar";

const WINDOWS = [
  { h: 24, label: "24 hours" },
  { h: 48, label: "2 days" },
  { h: 168, label: "1 week" },
];

export interface GroupPrefill {
  p?: string;
  /** several encoded places joined with "~" (a shortlist from "No idea where?") */
  ps?: string;
  sd?: string;
  ed?: string;
  n?: string;
  pace?: string;
  budget?: string;
  vibe?: string;
}

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

const PENDING_SQUAD_KEY = "noth.pendingSquad";

interface PendingSquad {
  title: string;
  options: Destination[];
  win: WindowKey;
  nights: number;
  travelers: number;
  prefs: TripPrefs;
  hours: number;
  nick: string;
}

/**
 * The group planner — one place to decide everything together:
 *  1. Where: one place, or several the crew swipes on
 *  2. When: one or more date options, everyone marks what works
 *  3. Style: pace, budget, vibe — set by you, or the crew's median
 * When voting closes the winner is planned, and every friend gets their own copy starting from their home.
 */
export function SquadBuilder({ prefill = {} }: { prefill?: GroupPrefill }) {
  const router = useRouter();
  const { user, requireSignIn, openNamePrompt } = useAuth();
  const resumed = useRef(false);
  const [title, setTitle] = useState("Where are we going?");
  const [titleEdited, setTitleEdited] = useState(false);
  const [cards, setCards] = useState<Array<Destination & { loading?: boolean }>>([]);
  // When: "we go within the next week / month / 2 months", N nights. The crew marks free days.
  const [win, setWin] = useState<WindowKey>("month");
  const [nights, setNights] = useState(() => {
    const n = isDay(prefill.sd) && isDay(prefill.ed) ? daysBetween(prefill.sd!, prefill.ed!) : 4;
    return Math.min(21, Math.max(1, n || 4));
  });
  const [travelers, setTravelers] = useState(() => Math.min(30, Math.max(2, Number(prefill.n) || 4)));
  const [prefs, setPrefs] = useState<TripPrefs>(() => ({
    pace: Math.min(5, Math.max(1, Number(prefill.pace) || 3)),
    budget: Math.min(4, Math.max(1, Number(prefill.budget) || 2)),
    vibe: Math.min(100, Math.max(0, Number(prefill.vibe) || 50)),
  }));
  const [hours, setHours] = useState(48);
  const [nick, setNickState] = useState("");
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Group trip · Noth";
    setNickState(getNick() ?? "");
    const encoded = [...(prefill.p ? [prefill.p] : []), ...(prefill.ps ? prefill.ps.split("~") : [])].slice(0, 8);
    for (const e of encoded) {
      const parsed = Place.safeParse(decodePlace(e));
      if (parsed.success) add(placeToDestination(parsed.data));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user?.name && !nick) setNickState(user.name);
  }, [user?.name, nick]);

  function add(d: Destination) {
    setCards((cs) => (cs.length >= 8 || cs.some((c) => c.id === d.id) ? cs : [...cs, { ...d, loading: true }]));
    void enrichDestination(d).then((full) => setCards((cs) => cs.map((c) => (c.id === d.id ? { ...full, loading: false } : c))));
  }

  useEffect(() => {
    if (titleEdited) return;
    if (cards.length === 1) setTitle(`${cards[0]!.name} crew trip`);
    else setTitle("Where are we going?");
  }, [cards, titleEdited]);

  const maxNights = TRIP_WINDOWS[win] - 1;
  const ready = cards.length >= 1 && nights <= maxNights && !cards.some((c) => c.loading);

  async function createSquadDeck(payload: PendingSquad) {
    setSaving(true);
    setError(null);
    try {
      const n = (user?.name ?? payload.nick).trim();
      if (n) setNick(n);
      const cleanTitle = payload.title.trim() || "Where are we going?";
      const ws = isoPlus(todayISO(), 1);
      const we = isoPlus(todayISO(), TRIP_WINDOWS[payload.win]);
      const r = await postJson<{ id: string }>("/api/decks", {
        title: cleanTitle,
        options: payload.options,
        params: {
          startDate: ws,
          endDate: isoPlus(ws, payload.nights),
          travelers: payload.travelers,
          prefs: payload.prefs,
          window: payload.win,
          windowStart: ws,
          windowEnd: we,
          nights: payload.nights,
        },
        hours: payload.hours,
      });
      try {
        sessionStorage.removeItem(PENDING_SQUAD_KEY);
      } catch {}
      rememberDeck({ id: r.id, title: cleanTitle, at: Date.now(), role: "owner" });
      router.push(`/v/${r.id}?new=1`);
    } catch (e) {
      const status = (e as { status?: number }).status;
      setError(status === 503 ? "Group trips need the database. Start it with: docker compose up -d" : "Couldn’t start it. Try again.");
      setSaving(false);
    }
  }

  useEffect(() => {
    if (resumed.current || !user || user.needsName) return;
    const isResume = new URLSearchParams(window.location.search).get("resume") === "1";
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(PENDING_SQUAD_KEY);
    } catch {}
    if (!raw || !isResume) return;
    resumed.current = true;
    try {
      const payload = JSON.parse(raw) as PendingSquad;
      setCards(payload.options);
      setTitle(payload.title);
      setWin(payload.win);
      setNights(payload.nights);
      setTravelers(payload.travelers);
      setPrefs(payload.prefs);
      setHours(payload.hours);
      setStep(3);
      void createSquadDeck(payload);
    } catch {
      resumed.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function start() {
    const options = cards.map(({ loading: _l, ...d }) => d);
    const payload: PendingSquad = {
      title: title.trim() || "Where are we going?",
      options,
      win,
      nights,
      travelers,
      prefs,
      hours,
      nick: nick.trim(),
    };
    if (!user) {
      try {
        sessionStorage.setItem(PENDING_SQUAD_KEY, JSON.stringify(payload));
      } catch {}
      requireSignIn("/squad/new?resume=1");
      return;
    }
    if (user.needsName) {
      try {
        sessionStorage.setItem(PENDING_SQUAD_KEY, JSON.stringify(payload));
        window.history.replaceState({}, "", "/squad/new?resume=1");
      } catch {}
      openNamePrompt();
      return;
    }
    await createSquadDeck(payload);
  }

  const windowStart = isoPlus(todayISO(), 1);
  const windowEnd = isoPlus(todayISO(), TRIP_WINDOWS[win]);
  const decideNote = [cards.length > 1 ? `swipe on ${cards.length} places` : null, "mark the days they’re free"].filter(Boolean);

  const STEPS = ["Where", "When", "Style", "Crew"] as const;
  const canNext = [cards.length >= 1 && !cards.some((c) => c.loading), nights <= maxNights, true, ready][step];
  const isLast = step === STEPS.length - 1;
  const go = (d: number) => {
    setDir(d);
    setStep((x) => Math.min(STEPS.length - 1, Math.max(0, x + d)));
    window.scrollTo({ top: 0 });
  };
  const cta = isLast ? (decideNote.length ? "Start the vote & get the link" : "Create the trip") : step === 0 && cards.length ? `Continue with ${cards.length} place${cards.length > 1 ? "s" : ""}` : "Continue";

  return (
    <div className="noth-home noth-fit relative min-h-dvh">
      <div className="relative flex h-dvh flex-col">
        {/* Same navbar-turned-progress header as a solo trip */}
        <PlanHeader steps={STEPS} step={step} onBack={() => go(-1)} onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))} />

        <main
          className={cn(
            "no-scrollbar relative mx-auto flex min-h-0 w-full max-w-[560px] flex-1 flex-col overflow-x-clip overflow-y-auto px-4 pt-4 pb-28",
            step === 1 && "lg:max-w-[1000px]",
          )}
        >
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div
              key={step}
              className="noth-stagger my-auto w-full"
              initial={{ opacity: 0, x: dir * 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -40 }}
              transition={{ duration: 0.42, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {step === 0 && (
                <div>
                  <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">Where to?</h1>
                  <p className="mt-1 text-ink-3">One place, or a few for the crew to swipe on. Most likes wins.</p>
                  <div className="mt-5">
                    {cards.length < 8 && (
                      <PlaceSearch size="md" placeholder={cards.length ? "Add another option" : "Add a destination"} onPick={(p) => add(placeToDestination(p))} />
                    )}
          <ul className="no-scrollbar -mx-4 mt-3 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1">
            <AnimatePresence initial={false}>
              {cards.map((c, i) => (
                <motion.li
                  key={c.id}
                  layout
                  initial={{ opacity: 0, scale: 0.9, rotate: i % 2 ? 3 : -3 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ type: "spring", stiffness: 420, damping: 28 }}
                  className="relative aspect-[4/5] w-[46%] max-w-[220px] shrink-0 snap-start overflow-hidden rounded-[18px] bg-surface-2"
                >
                  {c.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={wm(c.photo, 960)} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
                  ) : (
                    <div className="noth-skel absolute inset-0" />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 pt-10 text-white">
                    <div className="text-[17px] leading-tight font-semibold">{c.name}</div>
                    <div className="text-[12px] opacity-85">{c.country}</div>
                  </div>
                  {c.loading && <Loader2 size={16} className="absolute top-2.5 left-2.5 animate-spin text-white drop-shadow" />}
                  <button
                    onClick={() => setCards((cs) => cs.filter((x) => x.id !== c.id))}
                    className="absolute top-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-black/60"
                    aria-label={`Remove ${c.name}`}
                  >
                    <X size={15} />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
                  </div>
                </div>
              )}

              {step === 1 && (
                <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start lg:gap-x-6">
                  <div>
                    <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">How soon?</h1>
                    <p className="mt-1 text-ink-3">Everyone marks the days they’re free. Noth picks the earliest stretch the whole crew can make.</p>
                  </div>
                  <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0" role="radiogroup" aria-label="How soon">
                    {(
                      [
                        ["week", "Within 1 week"],
                        ["month", "Within 1 month"],
                        ["2months", "Within 2 months"],
                      ] as const
                    ).map(([k, l]) => (
                      <button
                        key={k}
                        role="radio"
                        aria-checked={win === k}
                        onClick={() => {
                          setWin(k);
                          setNights((n) => Math.min(n, TRIP_WINDOWS[k] - 1));
                        }}
                        className={cn(
                          "h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                          win === k ? "bg-ink text-on-ink" : "noth-glass text-ink-2 hover:text-ink",
                        )}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  <div className="noth-glass noth-spot mt-3 flex items-center gap-3 rounded-[22px] px-4 py-3">
                    <div className="w-[84px] shrink-0 sm:w-[96px]">
                      <span className="text-[11px] font-medium tracking-[0.06em] text-ink-4 uppercase">From</span>
                      <span className="num mt-1 block text-[20px] leading-none font-medium sm:text-[22px]">{fmtDay(windowStart)}</span>
                    </div>
                    <div className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => setNights((n) => Math.max(1, n - 1))} className="grid h-8 w-8 place-items-center rounded-full bg-ink/[0.06] text-ink transition hover:bg-ink/[0.12] active:scale-95" aria-label="Fewer nights">
                          <Minus size={14} />
                        </button>
                        <span className="num min-w-[64px] text-center text-[13px] font-medium whitespace-nowrap text-ink-2">
                          {nights} night{nights > 1 ? "s" : ""}
                        </span>
                        <button onClick={() => setNights((n) => Math.min(maxNights, 21, n + 1))} className="grid h-8 w-8 place-items-center rounded-full bg-ink/[0.06] text-ink transition hover:bg-ink/[0.12] active:scale-95" aria-label="More nights">
                          <Plus size={14} />
                        </button>
                      </div>
                      <span className="h-px w-full border-t border-dashed border-ink/25" />
                    </div>
                    <div className="w-[84px] shrink-0 text-right sm:w-[96px]">
                      <span className="text-[11px] font-medium tracking-[0.06em] text-ink-4 uppercase">Until</span>
                      <span className="num mt-1 block text-[20px] leading-none font-medium sm:text-[22px]">{fmtDay(windowEnd)}</span>
                    </div>
                  </div>
                  <div className="mt-3 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-0">
                    <RangeCalendar key={win} start={windowStart} end={windowEnd} today={todayISO()} readOnly note="Your crew marks their free days inside this window" />
                  </div>
                </div>
              )}

              {step === 2 && (
                <div>
                  <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">How does the crew travel?</h1>
                  <p className="mt-1 text-ink-3">You set it for everyone. The plan, pace and hotel budget follow these.</p>
                  <div className="mt-4">
                    <StyleDials prefs={prefs} onPrefs={setPrefs} />
                  </div>
                </div>
              )}

              {step === 3 && (
                <div>
                  <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">Who’s in?</h1>
                  <p className="mt-1 text-ink-3">Name the trip, set the squad size, and how long friends have to answer.</p>
                  <label className="mt-4 block text-[13px] font-medium text-ink-3">
                    Trip name
                    <input
                      value={title}
                      onChange={(e) => {
                        setTitleEdited(true);
                        setTitle(e.target.value.slice(0, 60));
                      }}
                      className="noth-glass mt-1 h-11 w-full rounded-[14px] px-4 text-[16px] font-medium text-ink outline-none focus:border-ink"
                    />
                  </label>
                  <label className="mt-2.5 block text-[13px] font-medium text-ink-3">
                    Your name (shown to the crew)
                    <input
                      value={nick}
                      onChange={(e) => setNickState(e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 20))}
                      placeholder="e.g. Sam"
                      className="noth-glass mt-1 h-11 w-full rounded-[14px] px-4 text-[16px] text-ink outline-none focus:border-ink"
                    />
                  </label>
                  <div className="noth-glass noth-spot mt-2.5 flex items-center justify-between rounded-[22px] px-4 py-2.5">
                    <span className="text-[15px] font-medium">Squad size</span>
                    <div className="flex items-center gap-3">
                      <button onClick={() => setTravelers((n) => Math.max(2, n - 1))} className="grid h-9 w-9 place-items-center rounded-full bg-ink/[0.06] text-ink transition hover:bg-ink/[0.12] active:scale-95" aria-label="Fewer">
                        <Minus size={16} />
                      </button>
                      <span className="num w-6 text-center text-[17px] font-semibold">{travelers}</span>
                      <button onClick={() => setTravelers((n) => Math.min(30, n + 1))} className="grid h-9 w-9 place-items-center rounded-full bg-ink/[0.06] text-ink transition hover:bg-ink/[0.12] active:scale-95" aria-label="More">
                        <Plus size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-[13px] font-medium text-ink-3">Friends have</span>
                    <div className="mt-1 flex gap-2">
                      {WINDOWS.map((w) => (
                        <button
                          key={w.h}
                          onClick={() => setHours(w.h)}
                          className={cn("h-10 flex-1 rounded-full text-[14px] font-medium transition-colors", hours === w.h ? "bg-ink text-on-ink" : "noth-glass text-ink-2 hover:text-ink")}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="noth-glass noth-spot mt-3 rounded-[22px] px-4 py-3">
                    <div className="text-[13px] font-semibold text-ink-3">What happens next</div>
                    <p className="mt-1 text-[14px] text-ink-2">
                      You get one link for the group chat. Friends {decideNote.join(" and ")}. When time’s up, the trip is planned and lands in everyone’s trips, with
                      flights from their own city.
                    </p>
                  </div>
                  {error && <p className="mt-4 text-[14px] text-bad">{error}</p>}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="pb-safe fixed inset-x-0 bottom-0 z-20 px-4 pt-3 pb-4">
          <div className="noth-glass-strong mx-auto max-w-[528px] rounded-[20px] p-2">
            <Button size="lg" block disabled={!canNext || saving} onClick={() => (isLast ? start() : go(1))} className="group rounded-[14px]">
              {saving ? <Loader2 size={18} className="animate-spin" /> : isLast ? <Sparkles size={18} /> : null}
              {cards.length === 0 && step === 0 ? "Add a destination" : cta}
              {!isLast && !saving && cards.length > 0 && <ArrowRight size={17} />}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
