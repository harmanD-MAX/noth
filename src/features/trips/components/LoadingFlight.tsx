"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Car, Plane } from "lucide-react";
import { FlightLines, type FlightSpec } from "@/features/landing/FlightLines";

const PANEL_FLIGHTS: FlightSpec[] = [
  { d: "M -40 150 C 120 40, 300 40, 480 130", delay: 0, dur: 2.6, stroke: "var(--ink)", w: 1.3, scale: 1.1 },
  { d: "M 480 470 C 330 560, 120 560, -40 460", delay: 0.6, dur: 2.8, stroke: "var(--ember)", w: 1.3, scale: 1 },
  { d: "M 480 60 C 330 0, 140 0, -40 40", delay: 1.3, dur: 2.4, stroke: "var(--ink-4)", w: 1, scale: 0.8 },
];

const CARD_FLIGHTS: FlightSpec[] = [
  { d: "M -30 55 C 90 5, 260 5, 430 40", delay: 0, dur: 2.4, stroke: "var(--ink-3)", w: 1.1, scale: 0.85 },
  { d: "M 430 70 C 300 95, 120 95, -30 65", delay: 0.8, dur: 2.6, stroke: "var(--ember)", w: 1.1, scale: 0.8 },
];

function useCycle(n: number, ms: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % n), ms);
    return () => clearInterval(t);
  }, [n, ms]);
  return i;
}

function Status({ lines, ms = 1300 }: { lines: string[]; ms?: number }) {
  const i = useCycle(lines.length, ms);
  return (
    <div className="h-6 overflow-hidden">
      <AnimatePresence mode="wait">
        <motion.p
          key={i}
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -12, opacity: 0 }}
          transition={{ duration: 0.35 }}
          className="text-[14px] text-ink-3"
        >
          {lines[i]}…
        </motion.p>
      </AnimatePresence>
    </div>
  );
}

/**
 * Fills the left panel (desktop) or a bottom card (phone) while the map flies you there,
 * so that side isn't empty during the lift-off.
 */
export function TakeoffPanel({ name, from, to, drive = false }: { name: string; from?: string; to?: string; drive?: boolean }) {
  const body = (
    <>
      <p className="font-mono text-[11px] tracking-[0.2em] text-ink-3 uppercase">{drive ? "On the road" : "Now flying"}</p>
      <h2 className="mt-2 text-[34px] leading-[1.05] font-semibold tracking-[-0.045em]">
        {drive ? "Driving to" : "Flying to"} <span className="font-serif font-normal italic">{name}</span>
        <span className="text-ember">.</span>
      </h2>
      <div className="noth-glass-strong mt-6 flex items-center gap-4 rounded-full px-5 py-3">
        <span className={drive ? "truncate text-[15px] font-semibold" : "num text-[15px] font-semibold"}>{from ?? "YOU"}</span>
        <span className="relative h-px flex-1 border-t border-dashed border-ink/30">
          <motion.span
            className="absolute -top-[9px] text-ink"
            initial={{ left: "0%" }}
            animate={{ left: "100%" }}
            transition={{ duration: 6.5, ease: [0.45, 0, 0.25, 1] }}
            style={{ marginLeft: -9 }}
          >
            {drive ? <Car size={18} /> : <Plane size={18} className="rotate-45" />}
          </motion.span>
        </span>
        <span className={drive ? "truncate text-[15px] font-semibold" : "num text-[15px] font-semibold"}>{to ?? "✈"}</span>
      </div>
      <div className="mt-5">
        <Status
          lines={
            drive
              ? ["Following the real road", "Finding the spots worth seeing", "Checking opening hours", "Mapping every day"]
              : ["Finding the spots worth seeing", "Checking opening hours", "Comparing stays on 5 sites", "Mapping every day"]
          }
        />
      </div>
    </>
  );

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }} transition={{ duration: 0.6 }}>
      {/* Desktop: occupies the panel's spot */}
      <aside className="noth-panel fixed inset-y-0 left-0 z-20 hidden w-[440px] flex-col overflow-hidden border-r border-line md:flex">
        {!drive && <FlightLines flights={PANEL_FLIGHTS} viewBox="0 0 440 600" loop className="absolute inset-0 h-full w-full" />}
        <div className="relative mt-auto mb-auto px-8">{body}</div>
      </aside>
      {/* Phone: a glass card above the bottom edge */}
      <div className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-20 md:hidden">
        <div className="noth-glass-strong relative overflow-hidden rounded-[24px] p-5">
          {!drive && <FlightLines flights={CARD_FLIGHTS} viewBox="0 0 400 160" loop className="absolute inset-0 h-full w-full opacity-70" />}
          <div className="relative">{body}</div>
        </div>
      </div>
    </motion.div>
  );
}

/** Compact in-panel loader: planes crossing a glass card + rotating status, then soft placeholder rows. */
export function PanelLoader({ lines, rows = 3 }: { lines: string[]; rows?: number }) {
  return (
    <div className="grid gap-3">
      <div className="noth-glass relative h-[150px] overflow-hidden rounded-[20px]">
        <FlightLines flights={CARD_FLIGHTS} viewBox="0 0 400 160" loop className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-x-0 bottom-0 p-4">
          <Status lines={lines} />
        </div>
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 + i * 0.1, duration: 0.45 }}
          className="noth-glass flex items-center gap-3 rounded-[16px] p-3"
        >
          <div className="noth-skel h-3 w-10 rounded" />
          <div className="flex-1">
            <div className="noth-skel h-4 w-2/3 rounded" />
            <div className="noth-skel mt-2 h-3 w-1/3 rounded" />
          </div>
          <div className="noth-skel h-11 w-11 rounded-[10px]" />
        </motion.div>
      ))}
    </div>
  );
}
