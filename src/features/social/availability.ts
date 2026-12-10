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
  /** people free for all but one day of it (usually the travel day) */
  almost: number;
  /** people who shared their availability */
  of: number;
}

/**
 * A trip of `nights` nights covers nights+1 calendar days (arrive → leave). For every possible stretch in the
 * window, score: (1) people free for all of it, (2) total free person-days inside it, (3) people free on its
 * first day (so a missing day falls on the trip's end, not its start), (4) earliest. With nobody fully free we
 * still land on the stretch that fits the most days — never a stretch that fits no one.
 */
export function bestDates(windowStart: string, windowEnd: string, nights: number, answers: string[][]): BestDates {
  const sets = answers.map((a) => new Set(a));
  const lastStart = isoPlus(windowEnd, -nights);
  let best: (BestDates & { score: number; first: number }) | null = null;
  for (let s = windowStart; s <= lastStart; s = isoPlus(s, 1)) {
    const span = windowDays(s, isoPlus(s, nights));
    const covered = sets.map((set) => span.filter((d) => set.has(d)).length);
    const free = covered.filter((c) => c === span.length).length;
    const almost = covered.filter((c) => c === span.length - 1).length;
    const score = covered.reduce((a, c) => a + c, 0);
    const first = sets.filter((set) => set.has(s)).length;
    const better = !best || free > best.free || (free === best.free && (score > best.score || (score === best.score && first > best.first)));
    if (better) best = { startDate: s, endDate: isoPlus(s, nights), free, almost, of: sets.length, score, first };
    if (free === sets.length && sets.length > 0) break; // earliest stretch where everyone can go
  }
  if (!best) return { startDate: windowStart, endDate: isoPlus(windowStart, nights), free: 0, almost: 0, of: sets.length };
  const { score: _s, first: _f, ...out } = best;
  return out;
}

/** Longest run of consecutive days in a set of ISO dates. */
export function longestRun(days: string[]): number {
  const sorted = [...new Set(days)].sort();
  let bestRun = 0;
  let run = 0;
  let prev = "";
  for (const d of sorted) {
    run = prev && isoPlus(prev, 1) === d ? run + 1 : 1;
    bestRun = Math.max(bestRun, run);
    prev = d;
  }
  return bestRun;
}
