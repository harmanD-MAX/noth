import { z } from "zod";
import { handle } from "@/lib/server/api";
import { clientKey } from "@/lib/security/rate-limit";
import { whereAmI } from "@/features/data/server/travel";

/** Nearest airport city for this visitor (IP-based, coarse). Used only to pre-fill "flying from". */
export async function GET(req: Request) {
  const ip = clientKey(req.headers);
  return handle({}, z.object({}), async () => ({ airport: await whereAmI(ip === "local" ? null : ip) }), { maxAge: 3600 });
}
