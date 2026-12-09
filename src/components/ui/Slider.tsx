"use client";

import { useId, type CSSProperties, type ReactNode } from "react";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  /** Big right-aligned readout, e.g. "Balanced". */
  readout: ReactNode;
  hint?: ReactNode;
  ends?: [string, string];
}

/** Linear-style slider: hairline track, ink fill, crisp thumb, live readout. Native input = accessible + keyboard. */
export function Slider({ label, value, min, max, step = 1, onChange, readout, hint, ends }: SliderProps) {
  const id = useId();
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className="rounded-[16px] border border-line bg-surface p-4">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-3">
          {label}
        </label>
        <div className="text-[15px] font-semibold text-ink">{readout}</div>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="noth-range mt-2"
        style={{ "--fill": fill } as CSSProperties}
      />
      {ends && (
        <div className="flex justify-between text-[12px] text-ink-4">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
      {hint && <p className="mt-2 text-[13px] text-ink-3">{hint}</p>}
    </div>
  );
}
