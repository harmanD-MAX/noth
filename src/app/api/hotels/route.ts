import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { hotelsNear } from "@/features/data/server/hotels";

const Q = z.object({
  lat: Lat,
  lng: Lng,
  r: z.coerce.number().min(2).max(40).default(12),
  wd: z.string().regex(/^Q\d+$/).optional(),
  name: z.string().max(80).optional(),
});

/** Hotel list (no prices yet — those stream in via /api/hotels/rates). */
export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ lat, lng, r, wd, name }) => ({ hotels: await hotelsNear(lat, lng, r, wd, name) }), { maxAge: 86400, shared: true });
}
