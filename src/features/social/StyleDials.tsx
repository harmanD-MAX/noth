"use client";

import { Slider } from "@/components/ui/Slider";
import { BUDGET, PACE, vibeHint, vibeLabel } from "@/features/trips/prefs";
import type { TripPrefs } from "@/features/trips/schema";

/** Pace / stay budget / vibe — the same three dials a solo trip uses. */
export function StyleDials({ prefs, onPrefs }: { prefs: TripPrefs; onPrefs: (p: TripPrefs) => void }) {
  const pace = PACE[prefs.pace - 1]!;
  const budget = BUDGET[prefs.budget - 1]!;
  return (
    <div className="grid gap-2.5">
      <Slider label="Pace" min={1} max={5} value={prefs.pace} onChange={(v) => onPrefs({ ...prefs, pace: v })} readout={pace.label} hint={pace.hint} ends={["Slow", "Packed"]} />
      <Slider label="Stay budget" min={1} max={4} value={prefs.budget} onChange={(v) => onPrefs({ ...prefs, budget: v })} readout={budget.label} hint={budget.hint} ends={["Shoestring", "Luxe"]} />
      <Slider label="Vibe" min={0} max={100} step={5} value={prefs.vibe} onChange={(v) => onPrefs({ ...prefs, vibe: v })} readout={vibeLabel(prefs.vibe)} hint={vibeHint(prefs.vibe)} ends={["Chill", "Adventure"]} />
    </div>
  );
}
