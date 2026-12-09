import { z } from "zod";
import { closeDeck } from "@/features/social/server";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Owner ends voting; the winner is frozen. The owner's device then plans that trip locally. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withSession(req, z.object({}).passthrough(), async (did) => {
    const r = await closeDeck(id, did);
    if (r === null) return DB_DOWN();
    if (r === "missing") return json({ error: "not_found" }, 404);
    if (r === "forbidden") return json({ error: "forbidden" }, 403);
    return json({ winner: r });
  });
}
