import { z } from "zod";
import { getUserById } from "@/features/auth/server";
import { linkDeckTrip } from "@/features/social/server";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Owner: "the winner is planned as trip X" — voters then join it as crew automatically. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const B = z.object({ tripId: z.string().regex(/^[a-z0-9]{8,32}$/), nick: z.string().trim().min(1).max(30).nullish() });
  return withSession(req, B, async (actor, b, session) => {
    const user = session.uid ? await getUserById(session.uid) : null;
    const ownerNick = b.nick ?? user?.name ?? user?.googleName ?? null;
    const r = await linkDeckTrip(id, actor, b.tripId, ownerNick);
    if (r === null) return DB_DOWN();
    return r ? json({ ok: true }) : json({ error: "forbidden" }, 403);
  });
}
