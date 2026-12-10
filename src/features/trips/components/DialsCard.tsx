"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { SlidersHorizontal } from "lucide-react";
import { Slider } from "@/components/ui/Slider";
import { cn } from "@/lib/cn";
import { BUDGET, PACE, vibeHint, vibeLabel } from "../prefs";
import { updateTrip } from "../repo";
import type { Trip, TripPrefs } from "../schema";

/** Pace · Budget · Vibe readout; tap to open live sliders. Debounced writes prevent route/backup thrashing while dragging. */
export function DialsCard({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<TripPrefs>(trip.prefs);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ id: string; prefs: TripPrefs } | null>(null);

  useEffect(() => {
    setP(trip.prefs);
  }, [trip.id, trip.prefs]);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) void updateTrip(pending.current.id, { prefs: pending.current.prefs });
    };
  }, []);

  const save = (prefs: TripPrefs) => {
    setP(prefs);
    pending.current = { id: trip.id, prefs };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      void updateTrip(trip.id, { prefs });
    }, 280);
  };

  const cells = [
    { k: "Pace", v: PACE[p.pace - 1]!.label },
    { k: "Stays", v: BUDGET[p.budget - 1]!.label },
    { k: "Vibe", v: vibeLabel(p.vibe) },
  ];

  return (
    <div className="overflow-hidden noth-spot rounded-[16px] border border-line bg-surface">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-stretch text-left">
        {cells.map((c, i) => (
          <div key={c.k} className={cn("min-w-0 flex-1 px-3 py-2.5", i > 0 && "border-l border-line")}>
            <div className="text-[11px] text-ink-4">{c.k}</div>
            <div className="truncate text-[14px] font-semibold">{c.v}</div>
          </div>
        ))}
        <div className={cn("grid place-items-center border-l border-line px-3 transition-colors", open ? "bg-primary text-on-primary" : "text-ink-2")}>
          <SlidersHorizontal size={17} />
        </div>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: "auto" }}
            exit={{ height: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 38 }}
            className="overflow-hidden"
          >
            <div className="grid gap-2 border-t border-line bg-canvas p-2.5">
              <Slider label="Pace" min={1} max={5} value={p.pace} onChange={(pace) => save({ ...p, pace })} readout={PACE[p.pace - 1]!.label} hint={PACE[p.pace - 1]!.hint} />
              <Slider label="Stay budget" min={1} max={4} value={p.budget} onChange={(budget) => save({ ...p, budget })} readout={BUDGET[p.budget - 1]!.label} hint={BUDGET[p.budget - 1]!.hint} />
              <Slider label="Vibe" min={0} max={100} step={5} value={p.vibe} onChange={(vibe) => save({ ...p, vibe })} readout={vibeLabel(p.vibe)} hint={vibeHint(p.vibe)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
