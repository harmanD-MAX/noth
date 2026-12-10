export type Mood = "mountains" | "beach" | "nature" | "city" | "culture";

/** A place you could escape to, inside your own country. */
export interface Escape {
  id: string; // Wikidata QID
  name: string;
  lat: number;
  lng: number;
  countryCode: string;
  elevation?: number;
  population?: number;
  /** how widely documented (Wikipedia sitelinks) — a proxy for "worth the trip" */
  fame: number;
  photo: string;
  moods: Mood[];
  /** real driving time from where you are (hours; -1 = no road), when the server could route it */
  roadH?: number;
  roadKm?: number;
}

export const MOODS: Array<{ id: Mood; label: string; emoji: string }> = [
  { id: "mountains", label: "Mountains", emoji: "🏔️" },
  { id: "beach", label: "Beach", emoji: "🏖️" },
  { id: "nature", label: "Nature", emoji: "🌲" },
  { id: "city", label: "City & food", emoji: "🌆" },
  { id: "culture", label: "Culture", emoji: "🛕" },
];

export type Reach = "drive" | "fly" | "any";

/** Countries where roads are slow (winding, busy, two-lane): India, Nepal, much of SE Asia, Andes, East/West Africa. */
const SLOW_ROADS = new Set(["IN", "NP", "BD", "PK", "LK", "ID", "PH", "VN", "KH", "LA", "MM", "PE", "BO", "KE", "TZ", "UG", "ET", "NG", "GH"]);

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * Estimated drive hours from straight-line km.
 * Highway countries (Canada, US, Europe, Australia…): ~1.25× detour at ~88 km/h — Edmonton → Jasper ≈ 4.5 h.
 * Slow-road countries: ~1.3× detour at ~42 km/h, and hill roads (≥ 1,000 m) wind and climb even slower —
 * Gurdaspur → Dalhousie ≈ 3 h.
 */
export function driveHours(km: number, countryCode: string, elevation = 0): number {
  if (!SLOW_ROADS.has(countryCode)) return (km * 1.25) / 88;
  const hills = elevation >= 1000;
  return (km * (hills ? 1.4 : 1.3)) / (42 * (hills ? 0.85 : 1));
}

/** Up to this many hours behind the wheel counts as a road trip. */
export const MAX_DRIVE_H = 6;
/** Long road trips (Manali → Spiti) for places too close to be worth a flight. */
export const EPIC_DRIVE_H = 10;

/** Scenic and not on everyone's list yet (Gurez Valley, Yusmarg, Chandra Taal) — what people make reels at. */
export function hiddenGem(e: { moods: string[]; fame: number; population?: number; elevation?: number }) {
  if (e.fame > 30 || (e.population ?? 0) >= 25_000) return false;
  // a lake/valley/park/beach, or a properly high mountain spot (not just a hill town)
  return e.moods.includes("nature") || e.moods.includes("beach") || (e.moods.includes("mountains") && (e.elevation ?? 0) >= 1500);
}
