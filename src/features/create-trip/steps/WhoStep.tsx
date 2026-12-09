"use client";

import { motion } from "motion/react";
import { Footprints, Minus, Plus, Users } from "lucide-react";
import type { TripMode } from "@/features/trips/schema";
import type { Airport } from "@/features/data/types";
import { AirportPicker } from "@/features/search/AirportPicker";
import { cn } from "@/lib/cn";
import { StepBtn } from "./WhenStep";

interface Props {
  mode: TripMode;
  travelers: number;
  onChange: (mode: TripMode, travelers: number) => void;
  origin: Airport | null;
  onOrigin: (a: Airport) => void;
}

const OPTIONS = [
  {
    mode: "solo" as const,
    icon: Footprints,
    title: "Solo",
    body: "Compact, walkable days and a stay close to the action, so you spend less time getting around alone.",
  },
  {
    mode: "group" as const,
    icon: Users,
    title: "Group",
    body: "Next you’ll set how soon, and the crew marks the days they’re free. Everyone gets the plan, starting from their own city.",
  },
];

export function WhoStep({ mode, travelers, onChange, origin, onOrigin }: Props) {
  return (
    <div>
      <h1 className="display text-[28px] leading-[1.15]">Who’s going?</h1>
      <p className="mt-1 text-ink-3">This shapes everything Noth suggests.</p>

      <div className="mt-5 grid gap-3">
        {OPTIONS.map(({ mode: m, icon: Icon, title, body }) => {
          const active = mode === m;
          return (
            <motion.button
              key={m}
              whileTap={{ scale: 0.98 }}
              transition={{ type: "spring", stiffness: 500, damping: 32 }}
              onClick={() => onChange(m, m === "solo" ? 1 : Math.max(2, travelers))}
              aria-pressed={active}
              className={cn(
                "relative flex items-start gap-3 rounded-[16px] border bg-surface p-4 text-left transition-colors",
                active ? "border-primary shadow-[inset_0_0_0_1px_var(--primary)]" : "border-line hover:border-line-strong",
              )}
            >
              <span
                className={cn(
                  "grid h-10 w-10 shrink-0 place-items-center rounded-[12px] transition-colors",
                  active ? "bg-primary text-white" : "bg-surface-2 text-ink-2",
                )}
              >
                <Icon size={19} strokeWidth={1.75} />
              </span>
              <span className="flex-1">
                <span className="block text-[16px] font-semibold">{title}</span>
                <span className="mt-0.5 block text-[13px] leading-[1.45] text-ink-3">{body}</span>
              </span>
              <span
                className={cn(
                  "mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors",
                  active ? "border-primary bg-primary" : "border-line-strong",
                )}
              >
                {active && <span className="h-2 w-2 rounded-full bg-white" />}
              </span>
            </motion.button>
          );
        })}
      </div>

      {mode === "group" && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 flex items-center justify-between rounded-[16px] border border-line bg-surface px-4 py-3"
        >
          <div>
            <div className="text-[15px] font-medium">
              <span className="num">{travelers}</span> travelers
            </div>
            <div className="text-[13px] text-ink-3">Including you. You’ll share one link next.</div>
          </div>
          <div className="flex items-center gap-1">
            <StepBtn label="Fewer travelers" onClick={() => onChange("group", travelers - 1)} disabled={travelers <= 2}>
              <Minus size={16} />
            </StepBtn>
            <StepBtn label="More travelers" onClick={() => onChange("group", travelers + 1)} disabled={travelers >= 30}>
              <Plus size={16} />
            </StepBtn>
          </div>
        </motion.div>
      )}

      <div className="mt-3">
        <AirportPicker value={origin} onChange={onOrigin} />
        <p className="mt-1.5 px-1 text-[12px] text-ink-4">
          {mode === "group" ? "Your airport. Friends add theirs when they join." : "Used to find the cheapest days to fly."}
        </p>
      </div>
    </div>
  );
}
