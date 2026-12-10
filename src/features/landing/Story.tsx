"use client";

import { AnimatePresence, animate, motion, useInView, useMotionValue, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BedDouble, Car, Compass, Download, Link2, Map as MapIcon, Plane, Sparkles, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import type { LandingPick } from "./picks";

type Chapter = { id: string; n: string; icon: LucideIcon; kicker: string; title: string; body: string; proof: string[]; href?: string; cta?: string };

const CHAPTERS: Chapter[] = [
  {
    id: "find",
    n: "01",
    icon: Compass,
    kicker: "Find",
    title: "No idea where? Swipe.",
    body: "Places near you, dealt by mood and distance. Real drive times, the weather and the crowds for your dates, and hidden gems nobody's posted yet.",
    proof: ["🚗 Real road times", "☀️ Best time to go", "📸 Hidden reel spots"],
    href: "/discover",
    cta: "Deal me places",
  },
  {
    id: "plan",
    n: "02",
    icon: MapIcon,
    kicker: "Plan",
    title: "Every day, mapped.",
    body: "Stops grouped by neighbourhood, timed around real opening hours, lunch where you'll actually be. Tune the pace and swap anything.",
    proof: ["🕘 Opening hours", "🧭 Grouped by area", "🎛️ Pace & vibe dials"],
  },
  {
    id: "stay",
    n: "03",
    icon: BedDouble,
    kicker: "Stay",
    title: "Same room. Cheapest site.",
    body: "Every stay checked on every booking site, side by side. Book direct with the partner; we never touch your money.",
    proof: ["🏷️ 5 sites compared", "📍 Near your stops", "💸 Never a markup"],
  },
  {
    id: "go",
    n: "04",
    icon: Plane,
    kicker: "Go",
    title: "From your door to theirs.",
    body: "Fares from your nearest airport, only when a flight makes sense. Close enough? It routes the real road instead. Then transit or walking between stops.",
    proof: ["✈️ From your airport", "🚗 Road trips", "📴 Works offline"],
  },
  {
    id: "share",
    n: "05",
    icon: Sparkles,
    kicker: "Share",
    title: "Post it like a main character.",
    body: "Turn the trip into a 9:16 reel with your route, pins and photos, plus a Trip Passport. Planning with friends? They swipe-vote with one link.",
    proof: ["🎬 Reel video", "🪪 Trip Passport", "👯 Squad votes"],
    href: "/squad/new",
    cta: "Start a squad vote",
  },
];

/**
 * The product, told in one scroll: chapters on the left, a single sticky stage on the right that acts out each
 * feature once as its chapter comes into view (no loops, no carousels). On phones each chapter shows its own stage.
 */
export function Story({ photos, from }: { photos: LandingPick[]; from: string }) {
  const [active, setActive] = useState(0);
  const ph = (i: number) => photos[i % Math.max(1, photos.length)];
  // The sticky stage only starts playing once the story is on screen (not at page load, off-screen).
  const wrap = useRef<HTMLDivElement>(null);
  const inView = useInView(wrap, { once: true, amount: 0.15 });
  return (
    <div ref={wrap} className="relative mx-auto grid max-w-[1200px] gap-10 px-4 md:grid-cols-[1fr_1.05fr] md:gap-10 lg:gap-16">
      <div>
        {CHAPTERS.map((c, i) => (
          <ChapterText key={c.id} c={c} i={i} active={active === i} onActive={() => setActive(i)}>
            <div className="mt-6 md:hidden">
              <LazyStage index={i} ph={ph} from={from} />
            </div>
          </ChapterText>
        ))}
      </div>
      <div className="hidden md:block">
        <div className="sticky top-[12vh] h-[76vh]">
          {/* progress rail */}
          <div className="absolute top-1/2 -left-5 flex -translate-y-1/2 flex-col gap-2 lg:-left-8">
            {CHAPTERS.map((c, i) => (
              <span key={c.id} className={cn("h-8 w-1 rounded-full transition-all duration-500", i === active ? "bg-ember" : "bg-ink/15")} />
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.div
              key={active}
              initial={{ opacity: 0, y: 30, scale: 0.97, filter: "blur(8px)" }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -20, scale: 0.98, filter: "blur(6px)" }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="h-full"
            >
              {inView ? <Stage index={active} ph={ph} from={from} /> : <div className="noth-stage h-full rounded-[32px]" />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function ChapterText({ c, i, active, onActive, children }: { c: Chapter; i: number; active: boolean; onActive: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.55 });
  useEffect(() => {
    if (inView) onActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView]);
  return (
    <div ref={ref} className="flex flex-col justify-center py-8 md:min-h-[70vh] md:py-10">
      <motion.div animate={{ opacity: active ? 1 : 0.35 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-3">
          <span className="num text-[13px] text-ink-4">{c.n}</span>
          <span className="h-px w-10 bg-ink/20" />
          <span className="font-mono text-[12px] font-semibold tracking-[0.22em] text-ember uppercase">{c.kicker}</span>
        </div>
        <h3 className="noth-frost mt-5 text-[40px] leading-[1] font-semibold tracking-[-0.045em] md:text-[44px] lg:text-[56px]">{c.title}</h3>
        <p className="mt-5 max-w-[460px] text-[17px] leading-[1.6] text-ink-2">{c.body}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {c.proof.map((p, k) => (
            <motion.span
              key={p}
              initial={{ opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.1 + k * 0.08 }}
              className="rounded-full border border-ink/10 bg-ink/[0.04] px-3 py-1.5 text-[13px] font-medium"
            >
              {p}
            </motion.span>
          ))}
        </div>
        {c.href && (
          <Link href={c.href} className="group mt-7 inline-flex items-center gap-2 text-[15px] font-semibold text-ink">
            {c.cta}
            <span className="grid h-8 w-8 place-items-center rounded-full bg-ink text-on-ink transition-transform group-hover:translate-x-1">
              <ArrowRight size={15} />
            </span>
          </Link>
        )}
      </motion.div>
      {children}
      <span className="sr-only">Chapter {i + 1}</span>
    </div>
  );
}

/* ---------------- the stage: one framed scene per chapter ---------------- */

/** Phones: each chapter's scene gets a fixed height and only starts playing once it scrolls into view. */
function LazyStage({ index, ph, from }: { index: number; ph: (i: number) => LandingPick | undefined; from: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.35 });
  return (
    <div ref={ref} className="h-[470px]">
      {seen ? <Stage index={index} ph={ph} from={from} /> : <div className="noth-stage h-full rounded-[32px]" />}
    </div>
  );
}

function Stage({ index, ph, from }: { index: number; ph: (i: number) => LandingPick | undefined; from: string }) {
  return (
    <div className="noth-stage relative h-full min-h-[460px] overflow-hidden rounded-[32px]">
      <div className="relative h-full p-6 md:p-8">
        {index === 0 && <FindScene ph={ph} />}
        {index === 1 && <PlanScene />}
        {index === 2 && <StayScene />}
        {index === 3 && <GoScene from={from} />}
        {index === 4 && <ShareScene ph={ph} />}
      </div>
    </div>
  );
}

function SceneLabel({ children }: { children: React.ReactNode }) {
  return <div className="font-mono text-[11px] tracking-[0.18em] text-ink-3 uppercase">{children}</div>;
}

/** Find: three places deal in as a stack and stay (no auto-swipe); the details sit under them like in Discover. */
function FindScene({ ph }: { ph: (i: number) => LandingPick | undefined }) {
  const cards = [ph(2), ph(1), ph(0)];
  return (
    <div className="flex h-full flex-col">
      <SceneLabel>Places near you · by mood and distance</SceneLabel>
      <div className="relative mx-auto mt-6 w-full max-w-[290px] flex-1">
        {cards.map((p, i) => {
          const depth = 2 - i;
          return (
            <motion.div
              key={i}
              className="absolute inset-x-0 top-3 h-[80%] rounded-[18px] bg-[#fbfaf7] p-2 pb-0 shadow-[0_30px_60px_-25px_rgba(0,0,0,0.7)]"
              style={{ zIndex: i }}
              initial={{ opacity: 0, y: -30, scale: 1.15, rotate: 0 }}
              animate={{ opacity: depth > 1 ? 0.6 : 1, y: -depth * 12, scale: 1 - depth * 0.05, rotate: [-3, 2, -2][i] }}
              transition={{ delay: 0.15 + i * 0.18, type: "spring", stiffness: 220, damping: 20 }}
            >
              <div className="relative h-[calc(100%-52px)] overflow-hidden rounded-[12px] bg-[#e9e6df]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p?.photo && <img src={p.photo} alt="" className={cn("h-full w-full object-cover", depth > 0 && "blur-md")} />}
                {depth === 0 && (
                  <span className="absolute top-3 right-3 rounded-full bg-gradient-to-tr from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] px-2 py-0.5 text-[10px] font-semibold text-white">Reel spot</span>
                )}
              </div>
              <div className={cn("flex h-[52px] items-center justify-between px-1.5", depth > 0 && "invisible")}>
                <span className="truncate font-serif text-[24px] text-[#17130e] italic">{p?.name}</span>
                <span className="font-mono text-[10px] tracking-[0.14em] text-[#8a847a] uppercase">{p?.place.country}</span>
              </div>
            </motion.div>
          );
        })}
      </div>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} className="grid grid-cols-3 gap-2 text-center">
        {[
          ["🚗 3h 45m", "real drive"],
          ["☀️ 22°", "pleasant"],
          ["🟢 Quiet", "off-season"],
        ].map(([v, l]) => (
          <div key={v} className="rounded-[14px] bg-ink/[0.05] px-2 py-2">
            <div className="text-[14px] font-semibold">{v}</div>
            <div className="text-[11px] text-ink-3">{l}</div>
          </div>
        ))}
      </motion.div>
    </div>
  );
}

/** Plan: pins are thrown onto a little map, a traveller walks the route, and the day's timeline draws down beside it. */
function PlanScene() {
  const pts: Array<[number, number]> = [
    [52, 150],
    [140, 72],
    [252, 124],
    [346, 52],
  ];
  const d = "M52 150 C 90 120, 105 80, 140 72 S 215 140, 252 124 S 320 70, 346 52";
  const land = (i: number) => 0.25 + i * 0.45 + 0.32;
  const stops: Array<[string, string, string, string?]> = [
    ["10:00", "Land & check in", "✈️"],
    ["11:30", "Lake Louise shore", "🏞️", "Open all day"],
    ["13:15", "Lunch on Banff Ave", "🍜"],
    ["17:40", "Sunset at Vermilion", "🌅"],
  ];
  const walk = ["12 min", "8 min walk", "15 min drive"];
  return (
    <div className="flex h-full flex-col">
      <SceneLabel>Day 1 · Banff · grouped by area</SceneLabel>
      <div className="relative mt-4 h-[40%] min-h-[150px] shrink-0 overflow-hidden rounded-[20px] noth-stage-panel ring-1 ring-white/10">
        <svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
          {Array.from({ length: 7 }).map((_, i) => (
            <path key={i} d={`M-10 ${20 + i * 30} Q 200 ${4 + i * 31} 410 ${28 + i * 28}`} stroke="rgba(255,255,255,0.05)" fill="none" />
          ))}
          <path d="M0 185 C 90 170, 160 190, 230 165 S 350 150, 400 160" stroke="rgba(110,170,255,0.25)" strokeWidth="9" fill="none" strokeLinecap="round" />
          <motion.path d={d} stroke="#ff7a3d" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="1 0" fill="none" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.9, delay: 0.2, ease: "easeInOut" }} />
          {pts.map(([x, y], i) => (
            <ThrownPin key={i} x={x} y={y} r={12} delay={0.25 + i * 0.45} label={String(i + 1)} />
          ))}
          {/* the traveller walking the day */}
          <motion.circle
            r="5"
            fill="white"
            stroke="#ff5c1a"
            strokeWidth="2.5"
            initial={{ opacity: 0, cx: pts[0]![0], cy: pts[0]![1] }}
            animate={{ opacity: [0, 1, 1, 1, 1], cx: pts.map((p) => p[0]), cy: pts.map((p) => p[1]) }}
            transition={{ delay: 2.3, duration: 2.6, ease: "easeInOut" }}
          />
        </svg>
      </div>
      <div className="relative mt-4 min-h-0 flex-1 pl-6">
        <motion.span className="absolute top-2 bottom-2 left-[7px] w-[2px] origin-top rounded-full bg-gradient-to-b from-ember to-ember/10" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 2, delay: 0.3, ease: "easeInOut" }} />
        {stops.map(([t, l, e, tag], i) => (
          <div key={t}>
            <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: land(i), type: "spring", stiffness: 260, damping: 22 }} className="relative flex items-center gap-3 py-1.5">
              <motion.span className="absolute -left-[22px] h-3 w-3 rounded-full border-2 border-white bg-ember" initial={{ scale: 0 }} animate={{ scale: [0, 1.5, 1] }} transition={{ delay: land(i), duration: 0.4 }} />
              <span className="num w-11 shrink-0 text-[12px] text-ink-3">{t}</span>
              <span className="text-[16px]">{e}</span>
              <span className="truncate text-[15px] font-medium">{l}</span>
              {tag && <span className="ml-auto shrink-0 rounded-[3px] bg-ok px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-white uppercase">{tag}</span>}
            </motion.div>
            {i < stops.length - 1 && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: land(i) + 0.25 }} className="pl-14 font-mono text-[11px] text-ink-4">
                ↓ {walk[i]}
              </motion.div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A map pin that simply fades in where it belongs (with a slight grow), no drop or throw. */
function ThrownPin({ x, y, r, delay, label }: { x: number; y: number; r: number; delay: number; label?: string }) {
  return (
    <motion.g
      style={{ transformBox: "fill-box", transformOrigin: "center" }}
      initial={{ opacity: 0, scale: 0.7 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    >
      <circle cx={x} cy={y} r={r} fill="#ff5c1a" stroke="white" strokeWidth={r > 10 ? 3 : 2} />
      {label && (
        <text x={x} y={y + r * 0.35} textAnchor="middle" fontSize={r * 0.92} fontWeight="700" fill="white">
          {label}
        </text>
      )}
    </motion.g>
  );
}

function Count({ to, delay = 0, prefix = "" }: { to: number; delay?: number; prefix?: string }) {
  const v = useMotionValue(0);
  const txt = useTransform(v, (n) => `${prefix}${Math.round(n)}`);
  useEffect(() => {
    const c = animate(v, to, { duration: 1.2, delay, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [to, delay, v]);
  return <motion.span className="num">{txt}</motion.span>;
}

/** Stay: five sites race to a price; the cheapest one wins and shows what you saved. */
function StayScene() {
  const rows = [
    ["Booking.com", 142],
    ["Hotels.com", 151],
    ["Agoda", 128],
    ["Expedia", 137],
    ["Trip.com", 119],
  ] as const;
  const best = 119;
  return (
    <div className="flex h-full flex-col">
      <SceneLabel>Blue Liberdade · same room, 5 sites</SceneLabel>
      <div className="mt-6 grid gap-3.5">
        {rows.map(([s, p], i) => (
          <div key={s}>
            <div className="flex items-center justify-between text-[14px]">
              <span className={p === best ? "font-semibold" : "text-ink-3"}>{s}</span>
              <span className={cn("font-semibold", p === best ? "text-ok" : "text-ink-3")}>
                <Count to={p} delay={i * 0.12} prefix="$" />
              </span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-ink/[0.07]">
              <motion.div
                className={cn("h-full rounded-full", p === best ? "bg-ok" : "bg-ink/25")}
                initial={{ width: 0 }}
                animate={{ width: `${(p / 160) * 100}%` }}
                transition={{ duration: 1.2, delay: i * 0.12, ease: [0.16, 1, 0.3, 1] }}
              />
            </div>
          </div>
        ))}
      </div>
      <motion.div
        initial={{ opacity: 0, scale: 0.8, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ delay: 1.5, type: "spring", stiffness: 300, damping: 18 }}
        className="mt-auto flex items-center justify-between rounded-[18px] bg-ok/15 p-4"
      >
        <div>
          <div className="text-[13px] text-ink-3">Cheapest · 4 nights</div>
          <div className="text-[26px] font-semibold tracking-[-0.03em]">
            $476 <span className="text-[14px] font-medium text-ok">you save $92</span>
          </div>
        </div>
        <span className="rounded-full bg-ok px-3 py-1.5 text-[13px] font-semibold text-white">Book direct</span>
      </motion.div>
    </div>
  );
}

/** Go: a paper boarding pass slides up, the plane flies across it, the fare gets a CHEAPEST badge, and the road-trip tape sticks under it. */
function GoScene({ from }: { from: string }) {
  return (
    <div className="flex h-full flex-col">
      <SceneLabel>Getting there · from {from}</SceneLabel>
      <div className="flex flex-1 flex-col justify-center">
        <motion.div
          initial={{ y: 50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ type: "spring", stiffness: 140, damping: 16 }}
          className="relative mx-auto w-full max-w-[420px] rounded-[22px] bg-[#fbfaf7] text-[#17130e] shadow-[0_40px_70px_-30px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center justify-between px-6 pt-5 font-mono text-[10px] tracking-[0.2em] text-[#8a847a] uppercase">
            <span>Boarding pass</span>
            <span>noth•</span>
          </div>
          <div className="flex items-end justify-between gap-3 px-6 pt-3">
            <div>
              <div className="font-mono text-[44px] leading-none font-semibold tracking-[-0.04em]">{from}</div>
              <div className="mt-1 text-[12px] text-[#8a847a]">Your airport</div>
            </div>
            <div className="relative mb-5 h-6 flex-1">
              <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-[#17130e]/25" />
              <motion.span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" initial={{ left: "0%" }} animate={{ left: "100%" }} transition={{ delay: 0.5, duration: 1.6, ease: [0.45, 0, 0.25, 1] }}>
                <Plane size={22} className="rotate-45 fill-[#17130e]" />
              </motion.span>
            </div>
            <div className="text-right">
              <div className="font-mono text-[44px] leading-none font-semibold tracking-[-0.04em]">IXL</div>
              <div className="mt-1 text-[12px] text-[#8a847a]">Leh · Pangong Lake</div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 px-6 pt-5 pb-5">
            {[
              ["Date", "Fri 11 Dec"],
              ["Flight", "9h 40m"],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="font-mono text-[10px] tracking-[0.16em] text-[#8a847a] uppercase">{k}</div>
                <div className="mt-0.5 text-[14px] font-semibold">{v}</div>
              </div>
            ))}
            <div>
              <div className="font-mono text-[10px] tracking-[0.16em] text-[#8a847a] uppercase">Fare</div>
              <div className="mt-0.5 text-[14px] font-semibold">from $389</div>
              <motion.span
                className="mt-1 inline-block rounded-[3px] bg-[#16a34a] px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-[0.1em] text-white"
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 2.1, type: "spring", stiffness: 420, damping: 16 }}
              >
                CHEAPEST OF 6
              </motion.span>
            </div>
          </div>
          {/* tear line */}
          <div className="mx-6 border-t-2 border-dashed border-[#17130e]/15" />
          <div className="flex items-center justify-between px-6 py-4 text-[12px] text-[#5c5650]">
            <span>🏨 Hotel 12 min from the airport</span>
            <span aria-hidden className="flex h-5 items-stretch gap-[2px]">
              {[2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2].map((w, i) => (
                <span key={i} className="bg-[#17130e]" style={{ width: w }} />
              ))}
            </span>
          </div>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0, rotate: -1 }}
          transition={{ delay: 2.6, type: "spring", stiffness: 300, damping: 16 }}
          className="mx-auto mt-6 w-fit rounded-[3px] bg-[#ff5c1a] px-3 py-1.5 font-mono text-[12px] font-semibold tracking-[0.06em] text-white shadow-[0_10px_20px_-10px_rgba(0,0,0,0.6)]"
        >
          <Car size={13} className="mr-1.5 inline -translate-y-px" />
          Close by? It routes the drive instead
        </motion.div>
      </div>
    </div>
  );
}

/** Share: the phone plays like a story (bars fill, prints snap on, the route draws, pins land); friends' votes pop in beside it. */
function ShareScene({ ph }: { ph: (i: number) => LandingPick | undefined }) {
  const bg = ph(2)?.hero ?? ph(2)?.photo;
  const prints = [ph(0), ph(1)];
  const voters: Array<[string, string]> = [
    ["A", "#f97316"],
    ["K", "#8b5cf6"],
    ["M", "#22c55e"],
    ["S", "#0ea5e9"],
  ];
  return (
    <div className="flex h-full items-center justify-center gap-5 md:gap-7">
      <div className="relative aspect-[9/16] h-full max-h-[460px] shrink-0 overflow-hidden rounded-[30px] bg-[#0b0b12] shadow-[0_40px_70px_-30px_rgba(0,0,0,0.85)] ring-[6px] ring-[#0b0b12]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {bg && <motion.img src={bg} alt="" className="absolute inset-0 h-full w-full object-cover" initial={{ scale: 1.25 }} animate={{ scale: 1.05 }} transition={{ duration: 5, ease: "easeOut" }} />}
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/10 to-black/80" />
        {/* story progress bars */}
        <div className="absolute inset-x-3 top-3 flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
              <motion.span className="block h-full bg-white" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ delay: i * 1.1, duration: 1.1, ease: "linear" }} />
            </span>
          ))}
        </div>
        <div className="absolute inset-x-3 top-6 flex items-center justify-between">
          <span className="text-[12px] font-semibold text-white">noth•</span>
          <span className="rounded-full bg-gradient-to-tr from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] px-2 py-0.5 text-[10px] font-semibold text-white">Reel spot</span>
        </div>
        <svg viewBox="0 0 180 320" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
          <motion.path d="M34 262 C 70 230, 60 190, 100 170 S 150 120, 146 70" stroke="#22c55e" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.3, duration: 1.8, ease: "easeInOut" }} />
          {(
            [
              [34, 262],
              [100, 170],
              [146, 70],
            ] as Array<[number, number]>
          ).map(([x, y], i) => (
            <ThrownPin key={i} x={x} y={y} r={7} delay={0.4 + i * 0.6} />
          ))}
        </svg>
        {prints.map((p, i) => (
          <motion.div
            key={i}
            className="absolute w-[56%] rounded-[6px] bg-[#fbfaf7] p-1.5 pb-4 shadow-2xl"
            style={{ top: i ? "44%" : "20%", left: i ? "34%" : "8%" }}
            initial={{ opacity: 0, scale: 1.6, rotate: i ? 18 : -18 }}
            animate={{ opacity: 1, scale: 1, rotate: i ? 6 : -6 }}
            transition={{ delay: 1.1 + i * 1.1, type: "spring", stiffness: 280, damping: 17 }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p?.photo && <img src={p.photo} alt="" className="aspect-[4/3] w-full rounded-[3px] object-cover" />}
            <span className="absolute bottom-0.5 left-2 font-serif text-[11px] text-black italic">{p?.name}</span>
          </motion.div>
        ))}
        <motion.span className="absolute bottom-5 left-4 font-serif text-[30px] text-white italic" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 3.3, duration: 0.6 }}>
          your turn.
        </motion.span>
      </div>

      <div className="grid w-[44%] max-w-[230px] gap-3">
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.4 }} className="noth-glare flex items-center gap-2 rounded-full bg-ember px-4 py-3 text-[14px] font-semibold text-white shadow-[0_12px_30px_-12px_rgba(255,92,26,0.8)]">
          <Download size={16} /> Download reel
        </motion.div>
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.6 }} className="relative flex items-center gap-2 overflow-hidden rounded-full bg-ink/[0.07] px-4 py-3 text-[14px] font-semibold text-ink">
          <Link2 size={16} />
          <motion.span initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: 2.6, duration: 0.2 }}>
            Copy link
          </motion.span>
          <motion.span className="absolute left-10 text-ok" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 2.8 }}>
            Link copied ✓
          </motion.span>
        </motion.div>
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.8 }} className="rounded-[20px] bg-ink/[0.05] p-4">
          <div className="font-mono text-[10px] tracking-[0.18em] text-ink-3 uppercase">Squad vote</div>
          <div className="mt-3 flex -space-x-2">
            {voters.map(([n, c], i) => (
              <motion.span
                key={n}
                className="relative grid h-9 w-9 place-items-center rounded-full border-2 text-[12px] font-bold text-white"
                style={{ background: c, borderColor: "var(--stage-bg)" }}
                initial={{ scale: 0, y: -16 }}
                animate={{ scale: 1, y: 0 }}
                transition={{ delay: 1.2 + i * 0.35, type: "spring", stiffness: 420, damping: 14 }}
              >
                {n}
                <motion.span className="absolute -right-1 -bottom-1 grid h-4 w-4 place-items-center rounded-full bg-ok text-[9px]" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 1.45 + i * 0.35 }}>
                  ✓
                </motion.span>
              </motion.span>
            ))}
          </div>
          <div className="mt-3 text-[13px] text-ink-3">
            <Count to={4} delay={1.2} /> of 4 swiped
          </div>
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 2.8, type: "spring", stiffness: 380, damping: 15 }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-[4px] bg-[#ff5c1a] px-2 py-1 font-mono text-[11px] font-semibold tracking-[0.06em] text-white"
          >
            🏆 {ph(0)?.name ?? "Banff"} wins
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
