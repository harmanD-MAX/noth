import { actorId, readSession } from "@/features/session/server";
import { promoterStats } from "@/features/social/server";
import { json } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Your promoter card: friends you brought in and your level. */
export async function GET() {
  const session = await readSession();
  if (!session) return json({ error: "no_session" }, 401);
  return json(await promoterStats(actorId(session)));
}
