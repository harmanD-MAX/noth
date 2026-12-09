import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { destinationProfile } from "@/features/data/server/wiki";
import { nearestAirport } from "@/features/data/server/travel";

const Q = z.object({
  name: z.string().min(1).max(80),
  region: z.string().max(80).optional(),
  country: z.string().min(1).max(80),
  lat: Lat,
  lng: Lng,
  /** fetch just one half so the photo can show before the (slower) airport lookup finishes */
  part: z.enum(["profile", "airport", "all"]).default("all"),
  kind: z.string().max(30).optional(),
});

/** Photo + blurb (Wikipedia) and the nearest airport (Travelpayouts) for a place. */
export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ name, region, country, lat, lng, part, kind }) => {
    const [profile, airport] = await Promise.all([
      part !== "airport" ? destinationProfile(name, region, country, { lat, lng }, kind && ["city", "town", "village"].includes(kind) ? 80 : 800).catch(() => null) : null,
      part !== "profile" ? nearestAirport(name, lat, lng).catch(() => null) : null,
    ]);
    return { profile, airport };
  }, { maxAge: 86400, shared: true });
}
