import { z } from "zod";
import { getUserById } from "@/features/auth/server";
import { verifyInvite } from "@/features/invite/token";
import { actorMatches } from "@/features/session/server";
import { addCrew, joinFromDeck, sharedSnapshot } from "@/features/social/server";
import { withDb } from "@/lib/server/db";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

const Nick = z.string().trim().min(1).max(30).regex(/^[\p{L}\p{N} ._'-]+$/u);
const Origin = z.string().regex(/^[A-Z]{3}$/).nullish();
const B = z.union([
  z.object({ token: z.string().min(20).max(2000), nick: Nick.nullish(), originCode: Origin }),
  z.object({ deckId: z.string().regex(/^[a-z0-9]{6,16}$/), nick: Nick.nullish(), originCode: Origin }),
]);

/**
 * Join a group trip as crew — through a signed invite link, or because you voted in the squad deck it
 * came from. Returns the organiser's latest plan snapshot (null until they've opened the trip once).
 */
export async function POST(req: Request) {
  return withSession(req, B, async (actor, b, session) => {
    const user = session.uid ? await getUserById(session.uid) : null;
    const memberNick = b.nick ?? user?.name ?? null;
    let tripId: string | null = null;
    if ("token" in b) {
      const v = await verifyInvite(b.token);
      if (!v.ok) return json({ error: v.reason === "expired" ? "expired" : "invalid" }, 410);
      tripId = v.data.tid;
      const owner = await withDb((s) => s<{ owner: string }[]>`SELECT owner FROM shared_trips WHERE id = ${tripId}`);
      if (owner === null) return DB_DOWN();
      const crewOwners = await withDb((s) => s<{ member: string }[]>`SELECT member FROM crew WHERE trip_id = ${tripId} AND role = 'owner'`);
      const isOwner = (owner[0] ? actorMatches(session, owner[0].owner) : false) || (crewOwners?.some((r) => actorMatches(session, r.member)) ?? false);
      if (!isOwner) await addCrew(tripId, actor, memberNick, "crew", b.originCode);
      const snap = await sharedSnapshot(tripId);
      if (snap === null) return DB_DOWN();
      return json({ tripId, isOwner, trip: snap === "missing" ? null : snap });
    }
    tripId = await joinFromDeck(b.deckId, actor, memberNick);
    if (!tripId) return json({ error: "not_ready" }, 409);
    if (b.originCode) void addCrew(tripId, actor, memberNick, "crew", b.originCode);
    const snap = await sharedSnapshot(tripId);
    if (snap === null) return DB_DOWN();
    return json({ tripId, isOwner: false, trip: snap === "missing" ? null : snap });
  });
}
