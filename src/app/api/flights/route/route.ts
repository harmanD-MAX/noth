import { z } from "zod";
import { handle, IATA, query } from "@/lib/server/api";
import { hasFlightRoute } from "@/features/data/server/travel";

const Q = z.object({ from: IATA, to: IATA });

/** { connected: true | false | null } — is there a flight between these airports at all? */
export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ from, to }) => ({ connected: await hasFlightRoute(from, to) }), { maxAge: 86400, shared: true });
}
