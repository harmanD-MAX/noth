"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Car, Plane } from "lucide-react";
import { cn } from "@/lib/cn";
import { FlightLines, type FlightSpec } from "./FlightLines";

const FLIGHTS: FlightSpec[] = [
  { d: "M -80 175 C 260 70, 700 60, 1080 170", delay: 0, dur: 2.6, stroke: "var(--ink)", w: 1.4, scale: 1.2 },
  { d: "M 1080 445 C 740 545, 280 545, -80 430", delay: 0.5, dur: 2.8, stroke: "var(--ember)", w: 1.4, scale: 1 },
  { d: "M 1080 95 C 760 20, 360 15, -80 70", delay: 1.1, dur: 2.5, stroke: "var(--ink-4)", w: 1, scale: 0.8 },
];

const STATUS = ["Finding the spots worth seeing", "Checking opening hours", "Comparing stays on 5 sites", "Mapping every day"];

/** Full-screen "now boarding" moment while a trip is being built. Same planes as the intro, on a loop. */
export function Boarding({ name, from, to, drive = false }: { name: string; from?: string; to?: string; drive?: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % STATUS.length), 1100);
    return () => clearInterval(t);
  }, []);

  return (
    <motion.div
      className="noth-home fixed inset-0 z-[90] overflow-hidden"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      role="status"
      aria-live="polite"
    >
      {!drive && <FlightLines flights={FLIGHTS} loop className="absolute inset-0 h-full w-full" />}
      <div className="absolute inset-0 grid place-items-center px-6">
        <div className="w-full max-w-[420px] text-center">
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2, duration: 0.8 }}
            className="font-mono text-[11px] tracking-[0.2em] text-ink-3 uppercase"
          >
            {drive ? "Road trip" : "Now boarding"}
          </motion.p>
          <motion.h2
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
            className="mt-3 text-[44px] leading-[1] font-semibold tracking-[-0.05em] md:text-[56px]"
          >
            {drive ? "Driving to" : "Planning"} <span className="font-serif font-normal italic">{name}</span>
            <span className="text-ember">.</span>
          </motion.h2>

          {/* Route: departure — plane — arrival */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.6, duration: 0.8 }}
            className="noth-glass-strong mx-auto mt-8 flex items-center gap-4 rounded-full px-5 py-3"
          >
            <span className={cn("text-[16px] font-semibold", !drive && "num")}>{from ?? "You"}</span>
            <span className="relative h-px flex-1 border-t border-dashed border-ink/30">
              <motion.span
                className="absolute -top-[9px] text-ink"
                initial={{ left: "0%" }}
                animate={{ left: ["0%", "100%"] }}
                transition={{ duration: 2.4, ease: [0.45, 0, 0.25, 1], repeat: Infinity, repeatDelay: 0.4 }}
                style={{ marginLeft: -9 }}
              >
                {drive ? <Car size={18} /> : <Plane size={18} className="rotate-45" />}
              </motion.span>
            </span>
            <span className={cn("text-[16px] font-semibold", !drive && "num")}>{to ?? "✈"}</span>
          </motion.div>

          <div className="mt-6 h-6 overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.p
                key={i}
                initial={{ y: 14, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -14, opacity: 0 }}
                transition={{ duration: 0.35 }}
                className="text-[15px] text-ink-3"
              >
                {STATUS[i]}…
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
