"use client";

import { Slider } from "@/components/ui/Slider";
import { BUDGET, PACE, vibeHint, vibeLabel } from "@/features/trips/prefs";
import { CURRENCIES, type HomeCurrency, type TripPrefs } from "@/features/trips/schema";

interface Props {
  prefs: TripPrefs;
  currency: HomeCurrency;
  onPrefs: (p: TripPrefs) => void;
  onCurrency: (c: HomeCurrency) => void;
}

export function VibeStep({ prefs, currency, onPrefs, onCurrency }: Props) {
  const pace = PACE[prefs.pace - 1]!;
  const budget = BUDGET[prefs.budget - 1]!;
  return (
    <div>
      <h1 className="display text-[28px] leading-[1.15]">How do you travel?</h1>
      <p className="mt-1 text-ink-3">Three dials. Move them any time and the plan re-builds live.</p>

      <div className="mt-5 grid gap-3">
        <Slider label="Pace" min={1} max={5} value={prefs.pace} onChange={(v) => onPrefs({ ...prefs, pace: v })} readout={pace.label} hint={pace.hint} ends={["Slow", "Packed"]} />
        <Slider label="Stay budget" min={1} max={4} value={prefs.budget} onChange={(v) => onPrefs({ ...prefs, budget: v })} readout={budget.label} hint={budget.hint} ends={["Shoestring", "Luxe"]} />
        <Slider label="Vibe" min={0} max={100} step={5} value={prefs.vibe} onChange={(v) => onPrefs({ ...prefs, vibe: v })} readout={vibeLabel(prefs.vibe)} hint={vibeHint(prefs.vibe)} ends={["Chill", "Adventure"]} />
      </div>

      <label className="mt-3 flex items-center justify-between rounded-[16px] border border-line bg-surface px-4 py-3">
        <span>
          <span className="block text-[15px] font-medium">Show prices in</span>
          <span className="block text-[12px] text-ink-3">Live ECB exchange rates</span>
        </span>
        <select
          value={currency}
          onChange={(e) => onCurrency(e.target.value as HomeCurrency)}
          className="num h-9 rounded-[10px] border border-line bg-surface-2 px-2 text-[14px] text-ink outline-none"
        >
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
