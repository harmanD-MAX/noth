import { actorId, readSession } from "@/features/session/server";
import { crewOf } from "@/features/social/server";
import { DB_DOWN, json } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Who's on this trip (nicknames + roles). Only people on the trip can see it. */
export async function GET(_req: Request, { params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const session = await readSession();
  if (!session) return json({ error: "no_session" }, 401);
  if (!/^[a-z0-9]{8,32}$/.test(tripId)) return json({ error: "not_found" }, 404);
  const r = await crewOf(tripId, actorId(session));
  if (r === null) return DB_DOWN();
  if (r === "forbidden") return json({ error: "forbidden" }, 403);
  return json({ members: r });
}
