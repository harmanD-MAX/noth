import { z } from "zod";
import { handle, ISODay, Lat, Lng, query } from "@/lib/server/api";
import { season } from "@/features/season/server";

const Q = z.object({
  lat: Lat.optional(),
  lng: Lng.optional(),
  cc: z.string().regex(/^[A-Za-z]{2}$/),
  qid: z.string().regex(/^Q\d+$/).optional(),
  name: z.string().max(80).optional(),
  from: ISODay,
  to: ISODay,
});

/** Typical weather + crowd forecast for a place and dates (or just holidays/weekends when no place yet). */
export async function GET(req: Request) {
  return handle(query(req.url), Q, (q) => season(q), { maxAge: 6 * 3600, shared: true });
}
