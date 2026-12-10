"use client";

import { useMemo, useState } from "react";
import { useSeason } from "@/features/season/useSeason";
import { CROWD, type SeasonResult } from "@/features/season/types";
import { AnimatePresence, motion } from "motion/react";
import { Minus, Plus } from "lucide-react";
import { RangeCalendar } from "./RangeCalendar";
import { addDays, daysBetween, fmtDay, fmtDow, todayISO } from "@/lib/format";
import { cn } from "@/lib/cn";

interface Props {
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  /** where you're going (or just your country): tints the calendar with crowds + weather */
  seasonFor?: { lat?: number; lng?: number; cc: string; qid?: string; name?: string } | null;
}

function nextWeekday(dow: number): string {
  const today = todayISO();
  const cur = new Date(today + "T00:00:00Z").getUTCDay();
  const delta = (dow - cur + 7) % 7 || 7;
  return addDays(today, delta);
}

const PRESETS = [
  { id: "weekend", label: "This weekend", get: () => { const s = nextWeekday(5); return [s, addDays(s, 2)] as const; } },
  { id: "long", label: "Long weekend", get: () => { const s = nextWeekday(5); return [s, addDays(s, 3)] as const; } },
  { id: "week", label: "A week, next month", get: () => { const s = addDays(todayISO(), 30); return [s, addDays(s, 6)] as const; } },
  { id: "fortnight", label: "Two weeks", get: () => { const s = addDays(todayISO(), 45); return [s, addDays(s, 13)] as const; } },
];

export function WhenStep({ start, end, onChange, seasonFor }: Props) {
  const nights = Math.max(0, daysBetween(start, end));
  const today = todayISO();
  const [jump, setJump] = useState(0); // re-centre the calendar when a preset moves the dates
  // A year of day-by-day crowd + weather to tint the calendar, and a forecast for the picked dates.
  const year = useSeason(seasonFor ? { ...seasonFor, from: today, to: addDays(today, 364) } : null);
  const range = useSeason(seasonFor && end >= start ? { ...seasonFor, from: start, to: end } : null);
  const marks = useMemo(() => (year ? Object.fromEntries(year.days.map((d) => [d.date, d])) : undefined), [year]);

  const setNights = (n: number) => onChange(start, addDays(start, Math.min(60, Math.max(0, n))));

  return (
    // Phones: one column. Large screens: dates on the left, calendar on the right, all on one screen.
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start lg:gap-x-6">
      <div>
        <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">When?</h1>
        <p className="mt-1 text-ink-3">Rough dates are fine. You can shift them later.</p>
      </div>

      <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
        {PRESETS.map((p) => {
          const [s, e] = p.get();
          const active = s === start && e === end;
          return (
            <button
              key={p.id}
              onClick={() => {
                onChange(s, e);
                setJump((j) => j + 1);
              }}
              className={cn(
                "h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                active ? "bg-ink text-on-ink" : "noth-glass text-ink-2 hover:text-ink",
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Departure → return summary */}
      <div className="noth-glass noth-spot mt-3 flex items-center gap-3 rounded-[22px] px-4 py-3">
        <DateTile label="Depart" iso={start} />
        <div className="flex flex-1 flex-col items-center gap-1.5">
          <div className="flex items-center gap-1.5">
            <StepBtn label="One night fewer" onClick={() => setNights(nights - 1)} disabled={nights <= 0}>
              <Minus size={14} />
            </StepBtn>
            <span className="num min-w-[64px] text-center text-[13px] font-medium text-ink-2">
              {nights} night{nights === 1 ? "" : "s"}
            </span>
            <StepBtn label="One more night" onClick={() => setNights(nights + 1)} disabled={nights >= 60}>
              <Plus size={14} />
            </StepBtn>
          </div>
          <span className="relative h-px w-full border-t border-dashed border-ink/25">
            <motion.span
              key={`${start}-${end}`}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
              className="absolute inset-x-0 -top-px h-[2px] origin-left rounded-full bg-ink"
            />
          </span>
        </div>
        <DateTile label="Return" iso={end} align="right" />
      </div>

      <div className="mt-3 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-0">
        <RangeCalendar key={jump} start={start} end={end} today={today} onChange={onChange} marks={marks} />
        <SeasonLine summary={range?.summary} hasPlace={seasonFor?.lat !== undefined} />
      </div>
    </div>
  );
}

function DateTile({ label, iso, align = "left" }: { label: string; iso: string; align?: "left" | "right" }) {
  return (
    <div className={cn("w-[84px] shrink-0 sm:w-[96px]", align === "right" && "text-right")}>
      <span className="text-[11px] font-medium tracking-[0.06em] text-ink-4 uppercase">{label}</span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={iso}
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -8, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="block"
        >
          <span className="num mt-1 block text-[20px] leading-none font-medium sm:text-[24px]">{fmtDay(iso)}</span>
          <span className="mt-1 block text-[13px] text-ink-3">{fmtDow(iso)}</span>
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

export function StepBtn({
  children,
  onClick,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="grid h-8 w-8 place-items-center rounded-full bg-ink/[0.06] text-ink transition-colors hover:bg-ink/[0.12] active:scale-95 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** "☀️ Great time · 20° · ● Packed · Peak season (Jul) · Best: Jul, Aug, Sep" for the picked dates. */
function SeasonLine({ summary, hasPlace }: { summary?: SeasonResult["summary"]; hasPlace: boolean }) {
  if (!summary) return null;
  return (
    <motion.div
      key={`${summary.verdict?.label}-${summary.crowd}-${summary.reasons.join()}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-2 flex flex-wrap items-center gap-1.5"
    >
      {summary.verdict && (
        <span className="noth-glass inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium">
          {summary.verdict.emoji} {summary.verdict.label}
          {summary.tmax !== undefined && <span className="text-ink-3">· {summary.tmax}°</span>}
        </span>
      )}
      <span className="noth-glass inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium">
        <span className="h-2 w-2 rounded-full" style={{ background: CROWD[summary.crowd].dot }} />
        {CROWD[summary.crowd].label}
        {summary.reasons[0] && <span className="text-ink-3">· {summary.reasons[0]}</span>}
      </span>
      {hasPlace && summary.bestMonths.length > 0 && <span className="text-[12px] text-ink-3">Best: {summary.bestMonths.join(", ")}</span>}
    </motion.div>
  );
}
