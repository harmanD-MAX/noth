"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, daysBetween } from "@/lib/format";
import { cn } from "@/lib/cn";
import { CROWD, type DaySeason } from "@/features/season/types";

const MAX_NIGHTS = 60;
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** Days of a month laid out Monday-first, with blanks before the 1st. */
export function monthGrid(y: number, m: number): Array<string | null> {
  const first = new Date(Date.UTC(y, m, 1)).getUTCDay(); // 0 = Sun
  const lead = (first + 6) % 7;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => iso(y, m, i + 1))];
}

/**
 * Inline range calendar: tap a day to depart, tap another to return. Hovering previews the stay.
 * The stay shows as one continuous band; the ends are solid.
 */
export function RangeCalendar({
  start,
  end,
  today,
  onChange,
  readOnly = false,
  note,
  marks,
}: {
  start: string;
  end: string;
  today: string;
  onChange?: (start: string, end: string) => void;
  /** Show a range without letting you change it (e.g. a crew's date window). */
  readOnly?: boolean;
  note?: string;
  /** per-day crowd + typical weather, to tint the days */
  marks?: Record<string, DaySeason>;
}) {
  const s0 = new Date(start + "T00:00:00Z");
  const [view, setView] = useState({ y: s0.getUTCFullYear(), m: s0.getUTCMonth() });
  const [dir, setDir] = useState(0);
  const [phase, setPhase] = useState<"start" | "end">("start");
  const [hover, setHover] = useState<string | null>(null);

  const t0 = new Date(today + "T00:00:00Z");
  const canPrev = view.y > t0.getUTCFullYear() || (view.y === t0.getUTCFullYear() && view.m > t0.getUTCMonth());
  const shift = (d: number) => {
    setDir(d);
    setView((v) => {
      const n = new Date(Date.UTC(v.y, v.m + d, 1));
      return { y: n.getUTCFullYear(), m: n.getUTCMonth() };
    });
  };

  // While picking the return date, hovering shows what the stay would be.
  const previewEnd = phase === "end" && hover && hover >= start && daysBetween(start, hover) <= MAX_NIGHTS ? hover : end;

  const pick = (day: string) => {
    if (readOnly || !onChange) return;
    if (phase === "start" || day < start) {
      const nights = Math.min(MAX_NIGHTS, Math.max(1, daysBetween(start, end)));
      onChange(day, addDays(day, nights));
      setPhase("end");
      return;
    }
    const clamped = daysBetween(start, day) > MAX_NIGHTS ? addDays(start, MAX_NIGHTS) : day;
    onChange(start, clamped);
    setPhase("start");
  };

  const cells = monthGrid(view.y, view.m);

  return (
    <div className="noth-glass noth-spot rounded-[22px] p-3 sm:p-4">
      <div className="flex items-center justify-between">
        <button
          onClick={() => shift(-1)}
          disabled={!canPrev}
          aria-label="Previous month"
          className="grid h-9 w-9 place-items-center rounded-full text-ink-2 transition hover:bg-ink/[0.06] hover:text-ink disabled:opacity-25"
        >
          <ChevronLeft size={18} />
        </button>
        <div className="relative h-6 flex-1 overflow-hidden text-center">
          <AnimatePresence initial={false} custom={dir}>
            <motion.span
              key={`${view.y}-${view.m}`}
              custom={dir}
              initial={{ y: dir * 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: dir * -16, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="absolute inset-0 text-[15px] font-semibold tracking-[-0.01em]"
            >
              {monthFmt.format(new Date(Date.UTC(view.y, view.m, 1)))}
            </motion.span>
          </AnimatePresence>
        </div>
        <button
          onClick={() => shift(1)}
          aria-label="Next month"
          className="grid h-9 w-9 place-items-center rounded-full text-ink-2 transition hover:bg-ink/[0.06] hover:text-ink"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="mt-1 grid grid-cols-7 text-center text-[11px] font-medium text-ink-4 sm:mt-3">
        {DOW.map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>

      <div className="relative overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout" custom={dir}>
          <motion.div
            key={`${view.y}-${view.m}`}
            custom={dir}
            initial={{ x: dir * 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: dir * -60, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
            className="grid grid-cols-7 gap-y-0.5 sm:gap-y-1"
            onMouseLeave={() => setHover(null)}
          >
            {cells.map((day, i) => {
              if (!day) return <span key={`b${i}`} />;
              const past = day < today;
              const isStart = day === start;
              const isEnd = day === previewEnd;
              const inRange = day > start && day < previewEnd;
              const col = i % 7;
              const n = Number(day.slice(8));
              return (
                <div
                  key={day}
                  className={cn(
                    "relative h-9 sm:h-10",
                    // continuous band between the two ends
                    (inRange || ((isStart || isEnd) && start !== previewEnd)) && "bg-ink/[0.07]",
                    isStart && start !== previewEnd && "rounded-l-full",
                    isEnd && start !== previewEnd && "rounded-r-full",
                    inRange && (col === 0 || n === 1) && "rounded-l-full",
                    (inRange || (isStart && start !== previewEnd)) && (col === 6 || day === cells[cells.length - 1]) && "rounded-r-full",
                  )}
                >
                  <button
                    disabled={past || readOnly}
                    onClick={() => pick(day)}
                    onMouseEnter={() => !readOnly && setHover(day)}
                    aria-label={day}
                    title={marks?.[day] ? dayTip(marks[day]!) : undefined}
                    aria-pressed={isStart || isEnd}
                    className={cn(
                      "num relative mx-auto grid h-9 w-9 place-items-center rounded-full text-[14px] transition-colors sm:h-10 sm:w-10",
                      past && "cursor-not-allowed text-ink-4/50",
                      !past && !isStart && !isEnd && (readOnly ? "cursor-default text-ink" : "text-ink hover:bg-ink/[0.08]"),
                      (isStart || isEnd) && "bg-ink font-semibold text-on-ink",
                      col >= 5 && !past && !isStart && !isEnd && "text-ink-2",
                    )}
                  >
                    {(isStart || isEnd) && (
                      <motion.span
                        layoutId={isStart ? "cal-start" : "cal-end"}
                        className="absolute inset-0 rounded-full bg-ink"
                        transition={{ type: "spring", stiffness: 500, damping: 36 }}
                      />
                    )}
                    <span className="relative">{n}</span>
                    {marks?.[day] && !past ? (
                      // crowd forecast: green quiet · amber busy · red packed; a ring marks a public holiday
                      <span
                        className={cn("absolute bottom-[3px] h-[3px] w-3.5 rounded-full", marks[day]!.holiday && "ring-1 ring-ink/60 ring-offset-1 ring-offset-transparent")}
                        style={{ background: CROWD[marks[day]!.crowd].dot }}
                      />
                    ) : (
                      day === today && !isStart && !isEnd && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-ember" />
                    )}
                  </button>
                </div>
              );
            })}
          </motion.div>
        </AnimatePresence>
      </div>

      {marks && (
        <div className="mt-2 flex items-center justify-center gap-3 text-[11px] text-ink-3">
          {CROWD.map((c) => (
            <span key={c.label} className="inline-flex items-center gap-1">
              <span className="h-[3px] w-3 rounded-full" style={{ background: c.dot }} />
              {c.label}
            </span>
          ))}
          <span className="text-ink-4">· crowd forecast</span>
        </div>
      )}
      <p className="mt-2 text-center text-[12px] text-ink-3 sm:mt-3">{note ?? (phase === "start" ? "Tap your departure day" : "Now tap your return day")}</p>
    </div>
  );
}

function dayTip(m: DaySeason): string {
  const parts: string[] = [CROWD[m.crowd].label];
  if (m.tmax !== undefined && m.tmin !== undefined) parts.push(`${m.tmax}°/${m.tmin}°`);
  if (m.rainP !== undefined && m.rainP >= 0.4) parts.push("often rainy");
  if (m.snowP !== undefined && m.snowP >= 0.3) parts.push("often snowy");
  if (m.holiday) parts.push(m.holiday);
  return parts.join(" · ");
}
