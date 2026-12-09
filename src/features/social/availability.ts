/** Group availability → the earliest dates the whole crew can go. Pure, shared by server and UI. */

export const WINDOWS = { week: 7, month: 30, "2months": 60 } as const;
export type WindowKey = keyof typeof WINDOWS;

const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const isoPlus = (iso: string, n: number) => new Date(day(iso) + n * 86_400_000).toISOString().slice(0, 10);

/** Every day in the window, first → last (inclusive). */
export function windowDays(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = isoPlus(d, 1)) out.push(d);
  return out;
}

export interface BestDates {
  startDate: string;
  endDate: string;
  /** people free for the whole trip */
  free: number;
  /** people who shared their availability */
  of: number;
}

/**
 * A trip of `nights` nights covers nights+1 calendar days. Pick the earliest start where everyone who
 * answered is free on every one of those days; if no such stretch exists, the earliest stretch that the
 * most people can make. With no answers yet, the earliest possible dates.
 */
export function bestDates(windowStart: string, windowEnd: string, nights: number, answers: string[][]): BestDates {
  const sets = answers.map((a) => new Set(a));
  let best: BestDates | null = null;
  const lastStart = isoPlus(windowEnd, -nights);
  for (let s = windowStart; s <= lastStart; s = isoPlus(s, 1)) {
    const span = windowDays(s, isoPlus(s, nights));
    const free = sets.filter((set) => span.every((d) => set.has(d))).length;
    if (!best || free > best.free) best = { startDate: s, endDate: isoPlus(s, nights), free, of: sets.length };
    if (free === sets.length) break; // earliest where everyone can go
  }
  return best ?? { startDate: windowStart, endDate: isoPlus(windowStart, nights), free: 0, of: sets.length };
}
