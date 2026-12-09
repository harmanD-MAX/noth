import { z } from "zod";
import { getUserById } from "@/features/auth/server";
import { shareTrip } from "@/features/social/server";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Publish (or refresh) a view-only snapshot of your trip. Returns the share path with your promoter ref. */
export async function POST(req: Request) {
  return withSession(req, z.object({ trip: z.unknown() }), async (actor, { trip }, session) => {
    const user = session.uid ? await getUserById(session.uid) : null;
    const creatorName = user?.name ?? user?.googleName ?? null;
    const r = await shareTrip(actor, trip, creatorName).catch(() => "invalid" as const);
    if (r === "invalid") return json({ error: "invalid" }, 422);
    if (r === "forbidden") return json({ error: "forbidden" }, 403);
    if (!r) return DB_DOWN();
    return json({ id: r.id, path: `/s/${r.id}?ref=${r.ref}` });
  });
}
