import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { airportByLocation } from "@/features/data/server/travel";

const Q = z.object({ lat: Lat, lng: Lng });

/** Nearest commercial airport (IATA, Wikidata) to a point — used with the device's location. */
export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ lat, lng }) => ({ airport: await airportByLocation(lat, lng) }), { maxAge: 86400, shared: true });
}
