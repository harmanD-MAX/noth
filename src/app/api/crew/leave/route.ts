import { z } from "zod";
import { leaveCrew } from "@/features/social/server";
import { json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return withSession(req, z.object({ tripId: z.string().regex(/^[a-z0-9]{8,32}$/) }), async (did, b) => {
    await leaveCrew(b.tripId, did);
    return json({ ok: true });
  });
}
