import "server-only";
import { searchPlaces } from "@/features/data/server/photon";
import { destinationProfile } from "@/features/data/server/wiki";
import { cached, DAY } from "@/lib/server/cache";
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

export interface LandingPick {
  vibe: string;
  name: string;
  place: Place;
  photo?: string; // ~500px card
  hero?: string; // ~960px collage
  blurb?: string;
}

async function resolve(name: string, vibe: string): Promise<LandingPick | null> {
  return cached(`landing:pick:v7:${name}`, { ttl: 14 * DAY, keep: (v) => v !== null }, async () => {
    const place = (await searchPlaces(name).catch(() => []))[0];
    if (!place) return null;
    const profile = await destinationProfile(place.name, place.region, place.country, { lat: place.lat, lng: place.lng }, ["city", "town", "village"].includes(place.kind) ? 80 : 800).catch(() => null);
    return {
      vibe,
      name: place.name,
      place,
      photo: wm(profile?.photo?.url, 500),
      hero: wm(profile?.photo?.url, 960),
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
