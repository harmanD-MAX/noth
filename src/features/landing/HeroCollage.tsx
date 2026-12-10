"use client";

import { motion } from "motion/react";
import type { Place } from "@/features/data/types";
import type { LandingPick } from "./picks";

/**
 * Hero visual: three real destinations printed like travel snapshots, pinned at angles, each tagged with
 * something noth worked out for you. Drops in once on load, then stays still (no carousel, no hover motion).
 */
export function HeroCollage({ picks, from, onPick }: { picks: LandingPick[]; from?: string; onPick: (p: Place) => void }) {
  if (picks.length < 3) return null;
  const [a, b, c] = [picks[0]!, picks[1]!, picks[2]!];
  return (
    <div className="relative mx-auto h-full w-full max-w-[620px]">
      <Print p={a} className="top-[12%] left-0 w-[50%]" rotate={-3} delay={0.35} onPick={onPick} tag="Day 1 · 4 stops mapped" tagClass="-bottom-3 left-5" big />
      <Print p={b} className="top-[3%] right-0 w-[43%]" rotate={6} delay={0.5} onPick={onPick} tag={`✈ ${from ?? "You"} → Leh`} tagClass="-bottom-3 right-4" />
      <Print p={c} className="right-[3%] bottom-[5%] w-[41%]" rotate={-4} delay={0.65} onPick={onPick} tag="$119/night · cheapest of 5" tagClass="-top-3 right-3" />
    </div>
  );
}

function Print({
  p,
  className,
  rotate,
  delay,
  onPick,
  tag,
  tagClass,
  big,
}: {
  p: LandingPick;
  className: string;
  rotate: number;
  delay: number;
  onPick: (p: Place) => void;
  tag: string;
  tagClass: string;
  big?: boolean;
}) {
  return (
    <motion.button
      type="button"
      onClick={() => onPick(p.place)}
      aria-label={`Plan a trip to ${p.name}`}
      className={`absolute ${className} rounded-[6px] bg-[#fbfaf7] p-2.5 pb-0 text-left shadow-[0_40px_70px_-30px_rgba(0,0,0,0.75)]`}
      style={{ rotate }}
      initial={{ opacity: 0, y: -40, scale: 1.12 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay, type: "spring", stiffness: 170, damping: 17 }}
    >
      <div className={`overflow-hidden rounded-[3px] bg-[#e9e6df] ${big ? "aspect-[4/5]" : "aspect-[4/3]"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={big ? (p.hero ?? p.photo) : p.photo} alt={p.name} className="h-full w-full object-cover" />
      </div>
      <div className={`flex gap-2 px-1 pt-2 pb-3 ${big ? "flex-col gap-1" : "items-baseline justify-between"}`}>
        <span className={`truncate font-serif text-[#17130e] italic ${big ? "text-[26px]" : "text-[20px]"} leading-none`}>{p.name}</span>
        <span className="shrink-0 font-mono text-[10px] tracking-[0.14em] text-[#8a847a] uppercase">{p.place.country}</span>
      </div>
      {/* the annotation: a strip of label tape, like a luggage tag */}
      <motion.span
        className={`absolute ${tagClass} rounded-[3px] bg-[#ff5c1a] px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.06em] text-white shadow-[0_8px_16px_-8px_rgba(0,0,0,0.6)]`}
        style={{ rotate: -rotate / 2 }}
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: delay + 0.45, type: "spring", stiffness: 400, damping: 18 }}
      >
        {tag}
      </motion.span>
    </motion.button>
  );
}
