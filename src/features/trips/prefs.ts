import { stopsPerDay } from "@/features/planner/engine";
import type { HomeCurrency } from "./schema";

/** Dial labels. Numbers behind them come from live data (hotel prices, routes), never from here. */

export const PACE = [1, 2, 3, 4, 5].map((v) => ({
  v,
  label: ["Slow", "Easy", "Balanced", "Busy", "Packed"][v - 1]!,
  hint: `${stopsPerDay(v)} sights a day${v <= 2 ? ", long lunches" : v === 5 ? ", early starts" : ""}`,
}));

export const BUDGET = [
  { v: 1, label: "Shoestring", hint: "Cheapest well-rated stays" },
  { v: 2, label: "Comfort", hint: "Good value, central" },
  { v: 3, label: "Treat", hint: "Upper-mid stays" },
  { v: 4, label: "Luxe", hint: "The best in town" },
] as const;

export function vibeLabel(v: number): string {
  if (v < 20) return "Chill";
  if (v < 40) return "Laid-back";
  if (v < 60) return "Mixed";
  if (v < 80) return "Active";
  return "Adventure";
}

export function vibeHint(v: number): string {
  if (v < 40) return "More museums, churches, cafés";
  if (v < 60) return "A bit of everything";
  return "More beaches, parks, viewpoints, nightlife";
}

/** Currency for a country (e.g. your home airport's), if Noth supports it. */
export function currencyForCountry(cc?: string): HomeCurrency | null {
  if (!cc) return null;
  const map: Record<string, HomeCurrency> = {
    IN: "INR", US: "USD", GB: "GBP", AE: "AED", SG: "SGD", AU: "AUD", CA: "CAD", JP: "JPY", TH: "THB", ID: "IDR", MY: "MYR", CH: "CHF",
    DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", PT: "EUR", IE: "EUR", AT: "EUR", BE: "EUR", FI: "EUR", GR: "EUR",
  };
  return map[cc.toUpperCase()] ?? null;
}

export function defaultCurrency(): HomeCurrency {
  if (typeof navigator === "undefined") return "USD";
  const region = (navigator.language || "").split("-")[1]?.toUpperCase();
  const map: Record<string, HomeCurrency> = {
    IN: "INR", US: "USD", GB: "GBP", AE: "AED", SG: "SGD", AU: "AUD", CA: "CAD", JP: "JPY", TH: "THB", ID: "IDR", MY: "MYR", CH: "CHF",
    DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", PT: "EUR", IE: "EUR", AT: "EUR", BE: "EUR", FI: "EUR", GR: "EUR",
  };
  return (region && map[region]) || "USD";
}
