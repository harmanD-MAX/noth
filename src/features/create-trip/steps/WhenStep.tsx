"use client";

import { Minus, Plus } from "lucide-react";
import { addDays, daysBetween, fmtDay, fmtDow, todayISO } from "@/lib/format";
import { cn } from "@/lib/cn";

interface Props {
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
}

/** The date inputs are invisible overlays; desktop browsers won't open their calendar on a plain click. */
function openPicker(e: React.MouseEvent<HTMLInputElement>) {
  try {
    e.currentTarget.showPicker?.();
  } catch {
    /* older browsers: the native tap behaviour still works */
  }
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

export function WhenStep({ start, end, onChange }: Props) {
  const nights = Math.max(0, daysBetween(start, end));
  const today = todayISO();

  const setNights = (n: number) => onChange(start, addDays(start, Math.min(60, Math.max(0, n))));

  return (
    <div>
      <h1 className="display text-[28px] leading-[1.15]">When?</h1>
      <p className="mt-1 text-ink-3">Rough dates are fine. You can shift them later.</p>

      <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4">
        {PRESETS.map((p) => {
          const [s, e] = p.get();
          const active = s === start && e === end;
          return (
            <button
              key={p.id}
              onClick={() => onChange(s, e)}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
                active ? "border-primary bg-primary text-white" : "border-line bg-surface text-ink-2 hover:border-line-strong",
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Flighty-style departure/arrival board */}
      <div className="mt-4 grid grid-cols-2 overflow-hidden rounded-[16px] border border-line bg-surface">
        <label className="relative block p-4">
          <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-ink-4">Depart</span>
          <span className="num mt-1 block text-[26px] font-medium leading-none">{fmtDay(start)}</span>
          <span className="mt-1 block text-[13px] text-ink-3">{fmtDow(start)}</span>
          <input
            type="date"
            value={start}
            min={today}
            onChange={(e) => {
              const raw = e.target.value;
              if (!raw) return;
              const s = raw < today ? today : raw;
              const nextEnd = s > end ? addDays(s, nights) : daysBetween(s, end) > 60 ? addDays(s, 60) : end;
              onChange(s, nextEnd);
            }}
            onClick={openPicker}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label="Start date"
          />
        </label>
        <label className="relative block border-l border-line p-4">
          <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-ink-4">Return</span>
          <span className="num mt-1 block text-[26px] font-medium leading-none">{fmtDay(end)}</span>
          <span className="mt-1 block text-[13px] text-ink-3">{fmtDow(end)}</span>
          <input
            type="date"
            value={end}
            min={start}
            max={addDays(start, 60)}
            onChange={(e) => {
              const raw = e.target.value;
              if (!raw) return;
              const clamped = raw < start ? start : daysBetween(start, raw) > 60 ? addDays(start, 60) : raw;
              onChange(start, clamped);
            }}
            onClick={openPicker}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label="End date"
          />
        </label>
      </div>

      <div className="mt-3 flex items-center justify-between rounded-[16px] border border-line bg-surface px-4 py-3">
        <div>
          <div className="text-[15px] font-medium">
            <span className="num">{nights}</span> night{nights === 1 ? "" : "s"}
          </div>
          <div className="text-[13px] text-ink-3">
            <span className="num">{nights + 1}</span> days on the ground
          </div>
        </div>
        <div className="flex items-center gap-1">
          <StepBtn label="One night fewer" onClick={() => setNights(nights - 1)} disabled={nights <= 0}>
            <Minus size={16} />
          </StepBtn>
          <StepBtn label="One more night" onClick={() => setNights(nights + 1)} disabled={nights >= 60}>
            <Plus size={16} />
          </StepBtn>
        </div>
      </div>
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
      className="grid h-9 w-9 place-items-center rounded-full border border-line text-ink transition-colors hover:border-line-strong active:scale-95 disabled:opacity-30"
    >
      {children}
    </button>
  );
}
