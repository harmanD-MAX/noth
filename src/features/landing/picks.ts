import "server-only";
import { searchPlaces } from "@/features/data/server/photon";
import { destinationProfile } from "@/features/data/server/wiki";
import { cached, DAY } from "@/lib/server/cache";
import { createHash } from "node:crypto";
import { wm } from "@/lib/img";
import { mapLimit } from "@/lib/server/http";
import type { Place } from "@/features/data/types";

/** Editorial escapes by vibe (worldwide). Everything else — photo, blurb, coordinates — is live data. */
/** The three hero photos, in order. */
export const HERO = ["Dubai", "Ladakh", "Goa"] as const;

export const VIBES = [
  { id: "beach", label: "beach reset", emoji: "🏝️", places: ["Bali", "Maldives", "Zurich", "Oia"] },
  { id: "mountain", label: "mountain therapy", emoji: "🏔️", places: ["Ladakh", "Interlaken", "Banff", "El Chaltén"] },
  { id: "city", label: "city sprint", emoji: "🌆", places: ["Tokyo", "Seoul", "New York City", "Lisbon"] },
  { id: "food", label: "food crawl", emoji: "🍜", places: ["Bangkok", "Mexico City", "Istanbul", "Naples"] },
] as const;

/**
 * Hand-picked, high-resolution photos (Wikimedia Commons Featured / Quality images, all ≥ 2400 px wide,
 * landscape). These win over the Wikipedia lead image, which is often small, cropped or off-topic.
 * Value = the Commons file name.
 */
export const CURATED: Record<string, string> = {
  "Ladakh": "Road Padum Zanskar Range Jun24 A7CR 00818.jpg",
  "Bali": "Rice terraces, Bali.jpg",
  "Maldives": "Diamonds Thudufushi Beach and Water Villas, May 2017 -09.jpg",
  "Zurich": "Zürich view Quaibrücke 20200702.jpg",
  "Oia": "1000 Three domes of Oia in Santorini Photo by Giles Laurent.jpg",
  "Interlaken": "CH.BE.Interlaken.Unterseen 2021-04-23 16x9+R 16384x9216.jpg",
  "El Chaltén": "Fitz Roy group - Laguna Capri - 01.JPG",
  "Tokyo": "Tokyo Tower, Minato City.jpg",
  "Seoul": "Gyeonghoeru (Royal Banquet Hall) at Gyeongbokgung Palace, Seoul.jpg",
  "New York City": "Lower Manhattan from Jersey City November 2016 002.jpg",
  "Lisbon": "Alfama, Lisbon (DSC03371).jpg",
  "Bangkok": "Templo Wat Arun, Bangkok, Tailandia, 2013-08-22, DD 37.jpg",
  "Naples": "View of Naples with Vesuvio.jpg",
  "Banff": "Lake Moraine-Banff National Park.jpg",
  "Mexico City": "Palaco de Bellas Artes, Mexico City, from across Eje Central Lazaro Cardenas in evening.jpg",
  "Istanbul": "Exterior of Sultan Ahmed I Mosque in Istanbul, Turkey 002.jpg",
  "Goa": "Laterite Cliffs Cola Bay Goa Jan19 DSC06161.jpg",
};

/** Direct upload.wikimedia.org thumbnail for a Commons file (no redirect), at a standard width. */
export function commonsThumb(file: string, width: number): string {
  const name = file.replace(/^File:/, "").replace(/ /g, "_");
  const md5 = createHash("md5").update(name).digest("hex");
  const enc = encodeURIComponent(name);
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${md5[0]}/${md5.slice(0, 2)}/${enc}/${width}px-${enc}`;
}

export interface LandingPick {
  vibe: string;
  name: string;
  place: Place;
  photo?: string; // ~500px card
  hero?: string; // ~960px collage
  blurb?: string;
}

async function resolve(name: string, vibe: string): Promise<LandingPick | null> {
  return cached(`landing:pick:v9:${name}`, { ttl: 14 * DAY, keep: (v) => v !== null }, async () => {
    const place = (await searchPlaces(name).catch(() => []))[0];
    if (!place) return null;
    const profile = await destinationProfile(place.name, place.region, place.country, { lat: place.lat, lng: place.lng }, ["city", "town", "village"].includes(place.kind) ? 80 : 800).catch(() => null);
    return {
      vibe,
      name: place.name,
      place,
      // Sharp on high-density screens: cards render ~300 CSS px wide, the big hero up to ~900.
      photo: CURATED[name] ? commonsThumb(CURATED[name], 960) : wm(profile?.photo?.url, 960),
      hero: CURATED[name] ? commonsThumb(CURATED[name], 1920) : wm(profile?.photo?.url, 1920),
      blurb: profile?.extract?.split(". ")[0],
    };
  });
}

/** All picks, but never block the page for more than `budgetMs` — late ones are filled in on the client. */
export async function landingPicks(budgetMs = 3500): Promise<LandingPick[]> {
  const items = [...HERO.map((n) => ({ n, v: "hero" })), ...VIBES.flatMap((v) => v.places.map((n) => ({ n, v: v.id })))].filter(
    (x, i, all) => all.findIndex((y) => y.n === x.n) === i,
  );
  // Free search APIs rate-limit bursts: resolve 3 at a time (cached picks return instantly).
  const all = mapLimit(items, 3, ({ n, v }) => resolve(n, v).catch(() => null));
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), budgetMs));
  const done = await Promise.race([all, timeout]);
  if (done) return done.filter((x): x is LandingPick => !!x);
  // Out of time: return whatever is already cached, the client tops up the rest.
  const ready = await Promise.all(items.map(({ n, v }) => Promise.race([resolve(n, v).catch(() => null), Promise.resolve(null)])));
  return ready.filter((x): x is LandingPick => !!x);
}
