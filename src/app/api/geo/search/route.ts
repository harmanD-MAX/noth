import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { searchPlaces } from "@/features/data/server/photon";

const Q = z.object({ q: z.string().min(1).max(80), lat: Lat.optional(), lng: Lng.optional() });

export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ q, lat, lng }) => ({
    places: await searchPlaces(q, lat !== undefined && lng !== undefined ? { lat, lng } : undefined),
  }), { maxAge: 3600, shared: true });
}
