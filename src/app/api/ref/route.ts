import { z } from "zod";
import { trackRef } from "@/features/social/server";
import { json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** A friend arrived through someone's link (visit) or planned their own trip from it (plan). */
export async function POST(req: Request) {
  return withSession(req, z.object({ ref: z.string().regex(/^[a-z0-9]{8}$/), kind: z.enum(["visit", "plan"]) }), async (did, b) => {
    await trackRef(b.ref, did, b.kind);
    return json({ ok: true });
  });
}
