"use client";

import { motion } from "motion/react";
import { Wordmark } from "@/components/ui/Wordmark";

const APPS: Array<[string, string]> = [
  ["🗺️", "A maps app for the route"],
  ["🏨", "Three hotel sites for prices"],
  ["✈️", "A flight search tab"],
  ["📰", "Ten blogs for what to see"],
  ["🗒️", "A notes app for the plan"],
  ["💬", "A group chat poll for where"],
  ["🎬", "A video editor for the reel"],
];

/**
 * The one-stop pitch, shown not told: the seven things people juggle get struck through one by one as you
 * scroll, then collapse into a single glowing noth card.
 */
export function ReplacesApps() {
  return (
    <div className="mx-auto grid max-w-[1100px] items-center gap-10 px-4 md:grid-cols-[1.1fr_1fr] md:gap-16">
      <ul className="grid gap-2.5">
        {APPS.map(([e, t], i) => (
          <motion.li
            key={t}
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: "-15% 0px" }}
            transition={{ delay: i * 0.07, duration: 0.5 }}
            className="relative flex items-center gap-4 border-b border-ink/[0.08] py-3"
          >
            <span className="text-[22px]">{e}</span>
            <motion.span
              className="relative text-[20px] font-medium tracking-[-0.02em] md:text-[24px]"
              initial={{ opacity: 1 }}
              whileInView={{ opacity: 0.35 }}
              viewport={{ once: true, margin: "-15% 0px" }}
              transition={{ delay: 0.25 + i * 0.12, duration: 0.4 }}
            >
              {t}
              <motion.span
                aria-hidden
                className="absolute top-1/2 left-0 h-[2px] w-full origin-left bg-ember"
                initial={{ scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true, margin: "-15% 0px" }}
                transition={{ delay: 0.25 + i * 0.12, duration: 0.35, ease: [0.65, 0, 0.35, 1] }}
              />
            </motion.span>
          </motion.li>
        ))}
      </ul>
      <motion.div
        initial={{ opacity: 0, scale: 0.85, rotate: -3 }}
        whileInView={{ opacity: 1, scale: 1, rotate: 0 }}
        viewport={{ once: true, margin: "0px 0px -10% 0px" }}
        transition={{ delay: 0.15, type: "spring", stiffness: 180, damping: 16 }}
        className="relative"
      >
        <div aria-hidden className="absolute inset-6 rounded-[40px] opacity-70 blur-[50px]" style={{ background: "linear-gradient(137deg, #FF3D77 0%, #FFB1CE 45%, #FF9D3C 100%)" }} />
        <div className="noth-glowcard relative rounded-[36px] border-[1.5px] border-transparent p-8 md:p-10" style={{ ["--glow" as string]: "linear-gradient(137deg, #FF3D77 0%, #FFB1CE 45%, #FF9D3C 100%)" }}>
          <div className="scale-150 origin-left">
            <Wordmark />
          </div>
          <p className="mt-8 text-[34px] leading-[1.02] font-semibold tracking-[-0.045em] md:text-[44px]">
            All seven.
            <br />
            <span className="font-serif font-normal italic">One tab.</span>
          </p>
          <p className="mt-4 max-w-[320px] text-[15px] leading-[1.6] text-ink-3">Search once. The places, the days, the stays, the flights and the reel come back together.</p>
          <div className="mt-6 inline-flex items-center gap-2 font-mono text-[12px] tracking-[0.16em] text-ink-3 uppercase">
            <span className="noth-live" /> Free · no sign-up
          </div>
        </div>
      </motion.div>
    </div>
  );
}
