"use client";

import { motion } from "motion/react";
import { Plane } from "lucide-react";
import { cn } from "@/lib/cn";

/** Step progress as a flight: a dashed route, a stop per step, and a plane that flies to the current step. */
export function FlightProgress({ steps, step, compact = false }: { steps: readonly string[]; step: number; compact?: boolean }) {
  const n = steps.length;
  const at = n > 1 ? step / (n - 1) : 1;
  const spring = { type: "spring" as const, stiffness: 120, damping: 20, mass: 0.9 };

  return (
    <div className={cn(compact ? "px-4" : "mt-4 px-2")} aria-hidden>
      <div className="relative h-6">
        {/* route ahead */}
        <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-ink/25" />
        {/* contrail behind the plane */}
        <motion.div className="absolute top-1/2 left-0 h-[2px] -translate-y-1/2 rounded-full bg-ink" initial={false} animate={{ width: `${at * 100}%` }} transition={spring} />
        {/* stops */}
        {steps.map((s, i) => (
          <motion.span
            key={s}
            className={cn("absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2", i <= step ? "border-ink bg-ink" : "border-ink/30 bg-canvas")}
            style={{ left: `${n > 1 ? (i / (n - 1)) * 100 : 100}%` }}
            initial={false}
            animate={{ scale: i === step ? 1.25 : 1 }}
            transition={{ type: "spring", stiffness: 400, damping: 18 }}
          />
        ))}
        {/* the plane flies to the current step */}
        <motion.span
          className="absolute top-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ink text-on-ink shadow-[0_6px_16px_-4px_rgba(0,0,0,0.4)]"
          initial={false}
          animate={{ left: `${at * 100}%` }}
          transition={spring}
        >
          <motion.span key={step} initial={{ rotate: 25, y: 2 }} animate={{ rotate: 0, y: 0 }} transition={{ type: "spring", stiffness: 300, damping: 12 }}>
            <Plane size={12} className="rotate-45" />
          </motion.span>
        </motion.span>
      </div>
      <div className={cn("relative h-4 font-medium", compact ? "mt-0.5 text-[10px]" : "mt-2 text-[11px]")}>
        {steps.map((s, i) => (
          <span
            key={s}
            className={cn(
              "absolute top-0 whitespace-nowrap transition-colors duration-500",
              i === 0 ? "translate-x-0" : i === n - 1 ? "-translate-x-full" : "-translate-x-1/2",
              i <= step ? "text-ink" : "text-ink-4",
              // Tight header on phones: only the current step is named.
              compact && i !== step && "max-sm:hidden",
            )}
            style={{ left: `${n > 1 ? (i / (n - 1)) * 100 : 100}%` }}
          >
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}
