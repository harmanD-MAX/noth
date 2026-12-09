import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getUserById } from "@/features/auth/server";
import { actorId, actorMatches, readSession } from "@/features/session/server";
import { InvitePayload, signInvite } from "@/features/invite/token";
import { DB_DOWN } from "@/features/social/route-helpers";
import { addCrew } from "@/features/social/server";
import { withDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";

const Nick = z.string().trim().min(1).max(30).regex(/^[\p{L}\p{N} ._'-]+$/u);
const Body = InvitePayload.extend({ nick: Nick.nullish(), originCode: z.string().regex(/^[A-Z]{3}$/).nullish() });

/** Mint a signed group-invite token. */
export async function POST(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "no_session" }, { status: 401 });
  const actor = actorId(session);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const parsed = Body.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", issues: parsed.error.flatten().fieldErrors }, { status: 422 });
  }

  // Only the organiser (whoever owns the shared trip or crew owner row) can mint invites for it.
  const allowed = await withDb(async (s) => {
    const shared = await s<{ owner: string }[]>`SELECT owner FROM shared_trips WHERE id = ${parsed.data.tid}`;
    if (shared[0] && !actorMatches(session, shared[0].owner)) return false;
    const crewOwners = await s<{ member: string }[]>`SELECT member FROM crew WHERE trip_id = ${parsed.data.tid} AND role = 'owner'`;
    if (crewOwners.some((r) => !actorMatches(session, r.member))) return false;
    return true;
  });
  if (allowed === null) return DB_DOWN();
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const { nick, originCode, ...payload } = parsed.data;
  const user = session.uid ? await getUserById(session.uid) : null;
  const ownerName = user?.name ?? nick ?? user?.googleName ?? null;
  const token = await signInvite(payload);
  // The organiser is the first name on the crew list.
  await addCrew(payload.tid, actor, ownerName, "owner", originCode);
  return NextResponse.json({ token, path: `/join/${token}` });
}
