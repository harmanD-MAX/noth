import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { reversePlace } from "@/features/data/server/photon";

const Q = z.object({ lat: Lat, lng: Lng });

/** Name the town/city at a point (your device location → "Gurdaspur, Punjab"). */
export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ lat, lng }) => ({ place: await reversePlace(lat, lng) }), { maxAge: 86400, shared: true });
}
