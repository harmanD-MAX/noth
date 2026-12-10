import { EPIC_DRIVE_H, MAX_DRIVE_H, driveHours, hiddenGem, haversineKm, type Escape, type Mood, type Reach } from "./types";

export interface Deal extends Escape {
  km: number;
  /** how you'd get there from where you are */
  travel: "drive" | "fly";
  hours: number;
  line: string;
}

/** Small seeded RNG so a "hand" is stable until you shuffle. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10_000) / 10_000;
  };
}

const LINES: Record<Mood, (e: Escape) => string> = {
  mountains: (e) => (e.elevation ? `Pine air at ${e.elevation.toLocaleString()} m. Hoodie weather.` : "Big peaks, bigger views."),
  beach: () => "Salt hair, zero plans.",
  nature: () => "Green therapy. Phone optional.",
  city: () => "Main-character city energy. Eat everything.",
  culture: () => "Old stories, new photos.",
};

/**
 * Deal a hand of escapes for where you are and what you're in the mood for.
 * Drive = up to ~6 h on the road; fly = far enough that flying from your nearest airport makes sense.
 */
export function deal(
  escapes: Escape[],
  here: { lat: number; lng: number; countryCode: string },
  reach: Reach,
  moods: Mood[],
  seed: number,
  exclude: Set<string> = new Set(),
  size = 20,
): Deal[] {
  const rand = rng(seed);
  const scored: Array<{ d: Deal; score: number }> = [];
  for (const e of escapes) {
    if (exclude.has(e.id)) continue;
    const crow = haversineKm(here, e);
    if (crow < 25) continue; // that's home, not an escape
    // Real road time when we have it (mountain roads can be 3× the straight line), else an estimate.
    const h = e.roadH === undefined ? driveHours(crow, here.countryCode, e.elevation) : e.roadH < 0 ? Infinity : e.roadH;
    const km = e.roadKm ?? crow;
    const flyable = crow >= 300;
    // Up to 6 h is a road trip; up to 10 h counts too when it's too close to fly (Manali → Kaza).
    const drivable = h <= MAX_DRIVE_H || (h <= EPIC_DRIVE_H && !flyable);
    if (reach === "drive" && !drivable) continue;
    if (reach === "fly" && !flyable) continue;
    if (reach === "any" && !drivable && !flyable) continue;
    const hits = moods.filter((m) => e.moods.includes(m));
    if (!hits.length) continue;
    const travel: "drive" | "fly" = reach === "fly" || !drivable ? "fly" : "drive";
    const hours = travel === "drive" ? h : crow / 700 + 0.75;
    // Road trips: 1.5–4.5 h is the sweet spot. Flights: anywhere is fair.
    const fit = travel === "drive" ? (h < 1 ? -1 : h <= 4.5 ? 1.5 : h <= MAX_DRIVE_H ? 1 : 0) : 0.5;
    // Fame helps, but hidden gems get a real shot so a hand isn't only the famous names.
    const score = hits.length * 3 + Math.log2(e.fame + 1) * 0.6 + (hiddenGem(e) ? 2.5 : 0) + fit + rand() * 3;
    const primary = hits[0]!;
    scored.push({ d: { ...e, km: Math.round(travel === "drive" ? km : crow), travel, hours, line: LINES[primary](e) }, score });
  }
  scored.sort((a, b) => b.score - a.score);
  // Take a generous top slice, then deal a varied hand from it.
  const pool = scored.slice(0, Math.max(size * 2, 30)).map((x) => ({ ...x, k: x.score + rand() * 4 }));
  pool.sort((a, b) => b.k - a.k);
  return pool.slice(0, size).map((x) => x.d);
}

export function fmtHours(h: number): string {
  const m = Math.max(5, Math.round((h * 60) / 5) * 5); // round to 5 min first, so 1h 58m → "2h", never "1h 60m"
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return hh ? `${hh}h${mm ? ` ${mm}m` : ""}` : `${mm}m`;
}
