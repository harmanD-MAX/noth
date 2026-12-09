import { actorId, readSession } from "@/features/session/server";
import { getDeck } from "@/features/social/server";
import { DB_DOWN, json } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Live deck state: cards, tally, whether you've voted, whether you own it. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{6,16}$/.test(id)) return json({ error: "not_found" }, 404);
  const session = await readSession();
  const deck = await getDeck(id, session ? actorId(session) : null).catch(() => null);
  if (deck === null) return DB_DOWN();
  if (deck === "missing") return json({ error: "not_found" }, 404);
  return json(deck);
}
