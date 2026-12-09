"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Loader2, Minus, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { daysBetween, fmtRange, todayISO } from "@/lib/format";
import { WINDOWS as TRIP_WINDOWS, isoPlus, type WindowKey } from "./availability";
import { wm } from "@/lib/img";
import { NavAuthButton, useAuth } from "@/features/auth/AuthContext";
import { ThemeToggle } from "@/features/theme/ThemeProvider";
import { Place } from "@/features/data/types";
import { PlaceSearch, decodePlace } from "@/features/search/PlaceSearch";
import { enrichDestination, placeToDestination } from "@/features/trips/enrich";
import type { Destination, TripPrefs } from "@/features/trips/schema";
import { getNick, postJson, rememberDeck, setNick } from "./client";
import { StyleDials } from "./StyleDials";

const WINDOWS = [
  { h: 24, label: "24 hours" },
  { h: 48, label: "2 days" },
  { h: 168, label: "1 week" },
];

export interface GroupPrefill {
  p?: string;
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
    const parsed = Place.safeParse(prefill.p ? decodePlace(prefill.p) : null);
    if (parsed.success) add(placeToDestination(parsed.data));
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
    <div className="noth-home min-h-dvh">
      <div className="mx-auto flex min-h-dvh max-w-[560px] flex-col">
        {/* Same slide-by-slide layout as a solo trip: one question per screen */}
        <header className="sticky top-0 z-10 px-4 pt-3 pb-3">
          <div className="flex items-center justify-between">
            <button
              onClick={() => (step > 0 ? go(-1) : router.push("/"))}
              aria-label={step > 0 ? "Back" : "Close"}
              className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink transition-colors hover:border-line-strong active:scale-95"
            >
              {step > 0 ? <ArrowLeft size={18} /> : <X size={18} />}
            </button>
            <span className="text-[13px] font-medium text-ink-3">
              Group trip · <span className="num">{step + 1}</span> of <span className="num">{STEPS.length}</span> · {STEPS[step]}
            </span>
            <div className="flex items-center gap-1.5">
              <ThemeToggle compact />
              <NavAuthButton compact />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden>
            {STEPS.map((x, i) => (
              <div key={x} className="h-[3px] overflow-hidden rounded-full bg-line">
                <motion.div className="h-full bg-primary" initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ type: "spring", stiffness: 300, damping: 30 }} />
              </div>
            ))}
          </div>
        </header>

        <main className="relative flex-1 overflow-x-clip px-4 pt-3 pb-44">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div
              key={step}
              initial={{ opacity: 0, x: dir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -24 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
              {step === 0 && (
                <div>
                  <h1 className="display text-[28px] leading-[1.15]">Where to?</h1>
                  <p className="mt-1 text-ink-3">One place, or a few for the crew to swipe on. Most likes wins.</p>
                  <div className="mt-5">
                    {cards.length < 8 && (
                      <PlaceSearch size="md" placeholder={cards.length ? "Add another option" : "Add a destination"} onPick={(p) => add(placeToDestination(p))} />
                    )}
          <ul className="mt-3 grid grid-cols-2 gap-2.5">
            <AnimatePresence initial={false}>
              {cards.map((c, i) => (
                <motion.li
                  key={c.id}
                  layout
                  initial={{ opacity: 0, scale: 0.9, rotate: i % 2 ? 3 : -3 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ type: "spring", stiffness: 420, damping: 28 }}
                  className="relative aspect-[4/5] overflow-hidden rounded-[18px] bg-surface-2"
                >
                  {c.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={wm(c.photo, 480)} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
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
                <div>
                  <h1 className="display text-[28px] leading-[1.15]">How soon?</h1>
                  <p className="mt-1 text-ink-3">Everyone marks the days they’re free. Noth picks the earliest stretch the whole crew can make.</p>
                  <div className="mt-5 grid gap-2.5" role="radiogroup" aria-label="How soon">
                    {(
                      [
                        ["week", "Within 1 week", "Spontaneous escape"],
                        ["month", "Within 1 month", "Enough time to sort leave"],
                        ["2months", "Within 2 months", "Plan it properly"],
                      ] as const
                    ).map(([k, l, sub]) => (
                      <motion.button
                        key={k}
                        whileTap={{ scale: 0.98 }}
                        role="radio"
                        aria-checked={win === k}
                        onClick={() => {
                          setWin(k);
                          setNights((n) => Math.min(n, TRIP_WINDOWS[k] - 1));
                        }}
                        className={cn(
                          "flex items-center justify-between rounded-[16px] border bg-surface p-4 text-left transition-colors",
                          win === k ? "border-primary shadow-[inset_0_0_0_1px_var(--primary)]" : "border-line hover:border-line-strong",
                        )}
                      >
                        <span>
                          <span className="block text-[16px] font-semibold">{l}</span>
                          <span className="block text-[13px] text-ink-3">{sub}</span>
                        </span>
                        <span className={cn("grid h-5 w-5 place-items-center rounded-full border", win === k ? "border-primary bg-primary" : "border-line-strong")}>
                          {win === k && <span className="h-2 w-2 rounded-full bg-white" />}
                        </span>
                      </motion.button>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-[16px] border border-line bg-surface p-4">
                    <span>
                      <span className="block text-[15px] font-medium">Trip length</span>
                      <span className="num block text-[12px] text-ink-3">sometime {fmtRange(windowStart, windowEnd)}</span>
                    </span>
                    <div className="flex items-center gap-3">
                      <button onClick={() => setNights((n) => Math.max(1, n - 1))} className="grid h-9 w-9 place-items-center rounded-full border border-line" aria-label="Fewer nights">
                        <Minus size={16} />
                      </button>
                      <span className="num min-w-[76px] text-center text-[16px] font-semibold whitespace-nowrap">
                        {nights} night{nights > 1 ? "s" : ""}
                      </span>
                      <button onClick={() => setNights((n) => Math.min(maxNights, 21, n + 1))} className="grid h-9 w-9 place-items-center rounded-full border border-line" aria-label="More nights">
                        <Plus size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div>
                  <h1 className="display text-[28px] leading-[1.15]">How does the crew travel?</h1>
                  <p className="mt-1 text-ink-3">You set it for everyone. The plan, pace and hotel budget follow these.</p>
                  <div className="mt-5">
                    <StyleDials prefs={prefs} onPrefs={setPrefs} />
                  </div>
                </div>
              )}

              {step === 3 && (
                <div>
                  <h1 className="display text-[28px] leading-[1.15]">Who’s in?</h1>
                  <p className="mt-1 text-ink-3">Name the trip, set the squad size, and how long friends have to answer.</p>
                  <label className="mt-5 block text-[13px] font-medium text-ink-3">
                    Trip name
                    <input
                      value={title}
                      onChange={(e) => {
                        setTitleEdited(true);
                        setTitle(e.target.value.slice(0, 60));
                      }}
                      className="mt-1 h-12 w-full rounded-[12px] border border-line bg-white px-3 text-[16px] font-medium text-ink outline-none focus:border-primary"
                    />
                  </label>
                  <label className="mt-3 block text-[13px] font-medium text-ink-3">
                    Your name (shown to the crew)
                    <input
                      value={nick}
                      onChange={(e) => setNickState(e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 20))}
                      placeholder="e.g. Sam"
                      className="mt-1 h-12 w-full rounded-[12px] border border-line bg-white px-3 text-[16px] text-ink outline-none focus:border-primary"
                    />
                  </label>
                  <div className="mt-3 flex items-center justify-between rounded-[16px] border border-line bg-surface p-4">
                    <span className="text-[15px] font-medium">Squad size</span>
                    <div className="flex items-center gap-3">
                      <button onClick={() => setTravelers((n) => Math.max(2, n - 1))} className="grid h-9 w-9 place-items-center rounded-full border border-line" aria-label="Fewer">
                        <Minus size={16} />
                      </button>
                      <span className="num w-6 text-center text-[17px] font-semibold">{travelers}</span>
                      <button onClick={() => setTravelers((n) => Math.min(30, n + 1))} className="grid h-9 w-9 place-items-center rounded-full border border-line" aria-label="More">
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
                          className={cn("h-10 flex-1 rounded-full border text-[14px] font-medium", hours === w.h ? "border-primary bg-primary text-white" : "border-line bg-white text-ink-2")}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-4 rounded-[16px] border border-white/10 bg-[#0a192f] p-4 text-white">
                    <div className="text-[13px] font-semibold text-[#D7FF3D]">What happens next</div>
                    <p className="mt-1 text-[14px] text-white/80">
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

        <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/90 px-4 pt-3 pb-4 backdrop-blur">
          <div className="mx-auto max-w-[528px]">
            <Button size="lg" block disabled={!canNext || saving} onClick={() => (isLast ? start() : go(1))}>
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
