import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { escapesIn } from "@/features/discover/server";

const Q = z.object({ cc: z.string().regex(/^[A-Za-z]{2}$/), lat: Lat.optional(), lng: Lng.optional(), fresh: z.string().optional() });

/** Every travel destination in one country; mountains checked for the region around you. */
export async function GET(req: Request) {
  return handle(
    query(req.url),
    Q,
    async ({ cc, lat, lng }) => ({ escapes: await escapesIn(cc, lat !== undefined && lng !== undefined ? { lat, lng } : undefined) }),
    { maxAge: 300, shared: true },
  );
}
