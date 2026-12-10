"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Car, Dices, LocateFixed, MapPin, Plane, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { addDays, todayISO } from "@/lib/format";
import { encodePlace } from "@/features/search/PlaceSearch";
import { PlaceSearch } from "@/features/search/PlaceSearch";
import { PlanHeader } from "@/features/create-trip/PlanHeader";
import type { Place } from "@/features/data/types";
import { Deck } from "./Deck";
import { deal, type Deal } from "./match";
import { MOODS, type Escape, type Mood, type Reach } from "./types";
import { useHere, type Here } from "./useHere";

const STEPS = ["Distance", "Mood", "Pick"] as const;

function nextWeekday(dow: number): string {
  const today = todayISO();
  const cur = new Date(today + "T00:00:00Z").getUTCDay();
  return addDays(today, (dow - cur + 7) % 7 || 7);
}

/**
 * "No idea where?" — two taps (how far, what mood), then a swipe deck of real places inside your own
 * country, measured from where you actually are. Close ones are road trips; far ones fly from your nearest airport.
 */
export function DiscoverFlow() {
  const router = useRouter();
  const { here: located, status, refresh } = useHere();
  const [manual, setManual] = useState<Here | null>(null);
  const [editingHome, setEditingHome] = useState(false);
  const here = manual ?? located;

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [reach, setReach] = useState<Reach>("drive");
  const [moods, setMoods] = useState<Mood[]>([]);
  // No date question here (you pick dates once, when planning); cards show weather + crowds for the coming weekend.
  const [start] = useState(() => nextWeekday(5));
  const [end] = useState(() => addDays(nextWeekday(5), 2));

  // Places in your country: fetched as soon as we know where you are, so it's ready by the time you finish the quiz.
  const [escapes, setEscapes] = useState<Escape[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const cc = here?.countryCode;
  // Rounded so small GPS jitter doesn't refetch; the server checks mountains around this point.
  const nearKey = here ? `${here.lat.toFixed(1)},${here.lng.toFixed(1)}` : "";
  useEffect(() => {
    if (!cc) return;
    let alive = true;
    setEscapes(null);
    setLoadErr(false);
    const [nlat, nlng] = nearKey.split(",");
    const url = `/api/discover?cc=${cc}${nearKey ? `&lat=${nlat}&lng=${nlng}` : ""}`;
    let retry: ReturnType<typeof setTimeout> | undefined;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { escapes: Escape[] }) => {
        if (!alive) return;
        setEscapes(d.escapes);
        // First visit from a new spot: real road times finish in the background; pick them up quietly.
        if (nearKey && !d.escapes.some((e) => e.roadH !== undefined))
          retry = setTimeout(() => {
            fetch(`${url}&fresh=1`, { cache: "no-store" })
              .then((r) => (r.ok ? r.json() : null))
              .then((d2: { escapes: Escape[] } | null) => alive && d2?.escapes.length && setEscapes(d2.escapes))
              .catch(() => {});
          }, 9000);
      })
      .catch(() => alive && setLoadErr(true));
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [cc, nearKey]);

  // The deck
  const [seed, setSeed] = useState(() => Date.now() % 100_000);
  const [hand, setHand] = useState(0);
  const [cards, setCards] = useState<Deal[]>([]);
  const [saved, setSaved] = useState<Deal[]>([]);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<Array<{ card: Deal; saved: boolean }>>([]);
  const [revealing, setRevealing] = useState(false);

  const dealHand = (s: number, extraSeen = seen) => {
    if (!escapes || !here) return;
    let next = deal(escapes, here, reach, moods, s, extraSeen);
    if (next.length < 3) next = deal(escapes, here, reach, moods, s); // ran out: allow repeats
    setCards(next);
    setHand((h) => h + 1);
  };

  const go = (d: number) => {
    setDir(d);
    setStep((s) => Math.max(0, Math.min(STEPS.length - 1, s + d)));
  };

  const reveal = () => {
    setRevealing(true);
    go(1);
  };
  // Reveal: a short "finding your escape" beat, then deal — once the places are in.
  useEffect(() => {
    if (!revealing || !escapes) return;
    const t = setTimeout(() => {
      dealHand(seed);
      setRevealing(false);
    }, 1700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealing, escapes]);

  const shuffle = () => {
    const s = seed + 7919;
    setSeed(s);
    const ex = new Set([...seen, ...cards.map((c) => c.id)]);
    setSeen(ex);
    dealHand(s, ex);
  };

  const countryName = useMemo(() => {
    if (here?.country) return here.country;
    try {
      return here ? new Intl.DisplayNames(["en"], { type: "region" }).of(here.countryCode) ?? "your country" : "your country";
    } catch {
      return "your country";
    }
  }, [here]);

  const toPlace = (d: Deal): Place => ({
    id: `WD${d.id}`,
    name: d.name,
    kind: "town",
    country: countryName,
    countryCode: d.countryCode,
    lat: d.lat,
    lng: d.lng,
  });

  const plan = (d: Deal) => {
    if (!here) return;
    const q = new URLSearchParams({
      p: encodePlace(toPlace(d)),
      reach: d.travel,
      home: `${here.lat.toFixed(4)},${here.lng.toFixed(4)}`,
      hn: here.name,
      // nearest airport to where you are (for "Rather fly?"): code|name|city|lat|lng
      ...(here.airport ? { ap: [here.airport.code, here.airport.name, here.airport.city, here.airport.lat.toFixed(4), here.airport.lng.toFixed(4)].join("|") } : {}),
    });
    router.push(`/new?${q}`);
  };

  const crew = () => {
    const list = saved.length ? saved : cards.slice(0, 3);
    const q = new URLSearchParams({ ps: list.slice(0, 8).map((d) => encodePlace(toPlace(d))).join("~"), n: "4" });
    router.push(`/squad/new?${q}`);
  };

  const canNext = [!!here, moods.length > 0, true][step];

  return (
    <div className="noth-home noth-fit relative min-h-dvh">
      <div className="relative flex h-dvh flex-col">
        <PlanHeader steps={STEPS} step={step} onBack={() => go(-1)} onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))} />

        <main
          className={cn(
            "no-scrollbar relative mx-auto flex min-h-0 w-full max-w-[560px] flex-1 flex-col overflow-x-clip overflow-y-auto px-4 pt-4",
            step === 2 ? "pb-6" : "pb-28",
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
                  <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">No idea where? Same.</h1>
                  <p className="mt-1 text-ink-3">Three taps and we’ll deal you places in {countryName} that fit your mood.</p>

                  {/* Where you are */}
                  <div className="noth-glass noth-spot mt-4 flex items-center gap-3 rounded-[20px] px-4 py-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-on-ink">
                      <MapPin size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      {here ? (
                        <>
                          <div className="truncate text-[15px] font-medium">
                            You’re in {here.name}
                            {here.region ? `, ${here.region}` : ""}
                          </div>
                          <div className="truncate text-[12px] text-ink-3">
                            {here.source === "gps" ? "From your location" : here.source === "manual" ? "Starting point you picked" : "Rough guess from your network"}
                            {here.airport ? ` · nearest airport ${here.airport.code}` : ""}
                          </div>
                        </>
                      ) : status === "failed" ? (
                        <div className="text-[14px] text-ink-3">Couldn’t find you. Search your town below.</div>
                      ) : (
                        <div className="noth-skel h-4 w-40 rounded" />
                      )}
                    </div>
                    <button
                      onClick={() => setEditingHome((v) => !v)}
                      className="h-9 shrink-0 rounded-full bg-ink/[0.06] px-3.5 text-[13px] font-medium text-ink transition hover:bg-ink/[0.12]"
                    >
                      {editingHome ? "Cancel" : "Change"}
                    </button>
                    <button
                      onClick={() => {
                        setManual(null);
                        setEditingHome(false);
                        void refresh();
                      }}
                      aria-label="Use my current location"
                      title="Use my current location"
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink/[0.06] text-ink transition hover:bg-ink/[0.12]"
                    >
                      <LocateFixed size={16} className={status === "locating" ? "animate-pulse" : ""} />
                    </button>
                  </div>
                  {(editingHome || (status === "failed" && !manual)) && (
                    <PlaceSearch
                      className="mt-2"
                      size="md"
                      placeholder="Start from… (town or city)"
                      actionLabel="Use"
                      autoFocus
                      onPick={(p) => {
                        // Show the new starting point right away; the nearest airport fills in a moment later.
                        const picked: Here = { lat: p.lat, lng: p.lng, name: p.name, region: p.region, country: p.country, countryCode: p.countryCode, airport: null, source: "manual", at: Date.now() };
                        setManual(picked);
                        setEditingHome(false);
                        void fetch(`/api/airports/near?lat=${p.lat}&lng=${p.lng}`)
                          .then((r) => (r.ok ? r.json() : null))
                          .then((d: { airport: Here["airport"] } | null) => d?.airport && setManual((cur) => (cur && cur.at === picked.at ? { ...cur, airport: d.airport } : cur)))
                          .catch(() => {});
                      }}
                    />
                  )}

                  <div className="mt-4 text-[13px] font-medium text-ink-3">How far are you up for?</div>
                  <div className="mt-2 grid gap-2.5" role="radiogroup">
                    {(
                      [
                        ["drive", Car, "Road trip", `Up to ~6h from ${here?.name ?? "you"}, longer for hidden gems.`],
                        ["fly", Plane, "Fly somewhere", `Anywhere in ${countryName}${here?.airport ? `, from ${here.airport.code}` : ""}.`],
                        ["any", Dices, "Surprise me", "Road trip or flight, whatever fits best."],
                      ] as const
                    ).map(([k, Icon, title, body]) => (
                      <motion.button
                        key={k}
                        whileTap={{ scale: 0.98 }}
                        role="radio"
                        aria-checked={reach === k}
                        onClick={() => setReach(k)}
                        className={cn(
                          "noth-glass noth-spot flex items-center gap-3 rounded-[20px] p-3.5 text-left transition-colors",
                          reach === k && "border-ink! shadow-[inset_0_0_0_1px_var(--ink)]",
                        )}
                      >
                        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[14px] transition-colors", reach === k ? "bg-ink text-on-ink" : "bg-ink/[0.06]")}>
                          <Icon size={19} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[16px] font-semibold">{title}</span>
                          <span className="block text-[13px] text-ink-3">{body}</span>
                        </span>
                      </motion.button>
                    ))}
                  </div>
                </div>
              )}

              {step === 1 && (
                <div>
                  <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">What’s the mood?</h1>
                  <p className="mt-1 text-ink-3">Pick as many as you like.</p>
                  <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {MOODS.map((m, i) => {
                      const on = moods.includes(m.id);
                      return (
                        <motion.button
                          key={m.id}
                          initial={{ opacity: 0, y: 12, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ delay: i * 0.04, type: "spring", stiffness: 300, damping: 22 }}
                          whileTap={{ scale: 0.94 }}
                          onClick={() => setMoods((cur) => (on ? cur.filter((x) => x !== m.id) : [...cur, m.id]))}
                          aria-pressed={on}
                          className={cn(
                            "relative flex flex-col items-start gap-2 overflow-hidden rounded-[20px] p-4 text-left transition-colors",
                            on ? "bg-ink text-on-ink" : "noth-glass text-ink",
                          )}
                        >
                          <motion.span className="text-[30px] leading-none" animate={on ? { scale: [1, 1.3, 1], rotate: [0, -10, 0] } : { scale: 1 }} transition={{ duration: 0.4 }}>
                            {m.emoji}
                          </motion.span>
                          <span className="text-[15px] font-semibold">{m.label}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="flex flex-col items-center">
                  <AnimatePresence mode="wait">
                    {revealing || !escapes ? (
                      <motion.div key="finding" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.96 }} className="py-16 text-center">
                        <Finding drive={reach !== "fly"} error={loadErr} />
                      </motion.div>
                    ) : (
                      <motion.div key="deck" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-full">
                        <p className="mb-3 text-center text-[13px] text-ink-3">
                          Swipe right to save, left to skip · from {here?.name}
                        </p>
                        <Deck
                          cards={cards}
                          hand={hand}
                          saved={saved}
                          airportCode={here?.airport?.code}
                          dates={{ from: start, to: end }}
                          onSave={(d) => {
                            setSaved((s) => (s.some((x) => x.id === d.id) ? s : [...s, d]));
                            setHistory((h) => [...h, { card: d, saved: true }]);
                            setCards((c) => c.slice(1));
                          }}
                          onSkip={(d) => {
                            setHistory((h) => [...h, { card: d, saved: false }]);
                            setCards((c) => c.slice(1));
                          }}
                          onPlan={plan}
                          onShuffle={shuffle}
                          canUndo={history.length > 0}
                          onUndo={() => {
                            const last = history.at(-1);
                            if (!last) return;
                            setHistory((h) => h.slice(0, -1));
                            if (last.saved) setSaved((s) => s.filter((x) => x.id !== last.card.id));
                            setCards((c) => [last.card, ...c]);
                          }}
                        />
                        {/* Saved tray */}
                        <AnimatePresence>
                          {saved.length > 0 && (
                            <motion.div
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 20 }}
                              className="noth-glass-strong mx-auto mt-5 flex w-full max-w-[420px] items-center gap-3 rounded-full py-2 pr-2 pl-3"
                            >
                              <div className="flex -space-x-2">
                                <AnimatePresence>
                                  {saved.slice(-4).map((s) => (
                                    <motion.button
                                      key={s.id}
                                      layout
                                      initial={{ scale: 0, y: -30 }}
                                      animate={{ scale: 1, y: 0 }}
                                      exit={{ scale: 0 }}
                                      transition={{ type: "spring", stiffness: 400, damping: 18 }}
                                      onClick={() => plan(s)}
                                      title={`Plan ${s.name}`}
                                      className="h-9 w-9 overflow-hidden rounded-full border-2 border-surface"
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img src={s.photo} alt={s.name} className="h-full w-full object-cover" />
                                    </motion.button>
                                  ))}
                                </AnimatePresence>
                              </div>
                              {saved.length === 1 ? (
                                <>
                                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                                    <span className="font-semibold text-ink">{saved[0]!.name}</span> saved
                                  </span>
                                  <button
                                    onClick={() => plan(saved[0]!)}
                                    className="noth-glare inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-on-ink hover:opacity-90"
                                  >
                                    Plan it <ArrowRight size={14} />
                                  </button>
                                </>
                              ) : (
                                <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                                  <span className="num font-semibold text-ink">{saved.length}</span> saved · tap one to plan
                                </span>
                              )}
                              {saved.length >= 2 && (
                                <button onClick={crew} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-medium text-on-ink hover:opacity-85">
                                  <Users size={14} /> Crew vote
                                </button>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {step < 2 && (
          <footer className="pb-safe fixed inset-x-0 bottom-0 z-20 px-4 pt-3 pb-4">
            <div className="noth-glass-strong mx-auto max-w-[528px] rounded-[20px] p-2">
              <Button size="lg" block disabled={!canNext} onClick={() => (step === 1 ? reveal() : go(1))} className="group rounded-[14px]">
                {step === 1 ? "Deal me places" : "Continue"}
                <ArrowRight size={17} className="transition-transform duration-300 group-hover:translate-x-1" />
              </Button>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}

/** "Finding your escape…": a car rolling along a road, or a plane looping, while places are matched. */
function Finding({ drive, error }: { drive: boolean; error: boolean }) {
  if (error) return <p className="text-[15px] text-ink-3">Couldn’t load places right now. Go back and try again in a moment.</p>;
  return (
    <div>
      <div className="relative mx-auto h-16 w-64 overflow-hidden">
        <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-ink/25" />
        <motion.span
          className="absolute top-1/2 -mt-5 grid h-10 w-10 place-items-center rounded-full bg-ink text-on-ink"
          initial={{ left: "-15%" }}
          animate={{ left: ["-15%", "100%"], y: drive ? [0, -2, 0, -2, 0] : [0, -10, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
        >
          {drive ? <Car size={18} /> : <Plane size={18} className="rotate-45" />}
        </motion.span>
      </div>
      <p className="mt-4 text-[20px] font-semibold tracking-[-0.02em]">Finding your escape…</p>
      <p className="mt-1 text-[14px] text-ink-3">{drive ? "Checking what’s a good drive away" : "Checking where flights make sense"}</p>
    </div>
  );
}
