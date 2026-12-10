"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { FlightLines, type FlightSpec } from "./FlightLines";

const KEY = "noth.intro";

/** Three flights cross the screen leaving contrails, the wordmark lands, then the curtain lifts. */
const FLIGHTS: FlightSpec[] = [
  // Above the logo, left → right
  { d: "M -80 175 C 260 70, 700 60, 1080 170", delay: 0, dur: 2.6, stroke: "var(--ink)", w: 1.4, scale: 1.2 },
  // Below the logo, right → left
  { d: "M 1080 445 C 740 545, 280 545, -80 430", delay: 0.35, dur: 2.7, stroke: "var(--ember)", w: 1.4, scale: 1 },
  // High and small, right → left, far from the logo
  { d: "M 1080 95 C 760 20, 360 15, -80 70", delay: 0.7, dur: 2.5, stroke: "var(--ink-4)", w: 1, scale: 0.8 },
];


export function AirplaneIntro() {
  const [show, setShow] = useState(true);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === "1";
      sessionStorage.setItem(KEY, "1");
    } catch {}
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (seen || reduced) {
      setShow(false);
      return;
    }
    document.documentElement.style.overflow = "hidden";
    const t = setTimeout(() => setShow(false), 3600);
    return () => {
      clearTimeout(t);
      document.documentElement.style.overflow = "";
    };
  }, []);

  useEffect(() => {
    if (!show) document.documentElement.style.overflow = "";
  }, [show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="intro"
          className="noth-intro fixed inset-0 z-[100] cursor-pointer overflow-hidden bg-canvas"
          exit={{ y: "-100%" }}
          transition={{ duration: 1.2, ease: [0.76, 0, 0.24, 1] }}
          onClick={() => setShow(false)}
          aria-hidden
        >
          <FlightLines flights={FLIGHTS} className="absolute inset-0 h-full w-full" />

          <div className="absolute inset-0 grid place-items-center">
            <div className="text-center">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.8, duration: 1.1, ease: [0.2, 0.8, 0.2, 1] }}
                className="inline-flex items-baseline gap-[3px] text-[64px] leading-none font-semibold tracking-[-0.07em] text-ink md:text-[96px]"
              >
                noth
                <motion.span
                  className="inline-block h-[12px] w-[12px] rounded-full bg-ember md:h-[16px] md:w-[16px]"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 1.6, type: "spring", stiffness: 260, damping: 16 }}
                />
              </motion.div>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 1.4, duration: 0.9 }}
                className="mt-3 font-mono text-[11px] tracking-[0.2em] text-ink-3 uppercase"
              >
                now boarding
              </motion.p>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

