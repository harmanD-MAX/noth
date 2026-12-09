import { z } from "zod";
import { castVote, getDeck, trackRef } from "@/features/social/server";
import { SWIPE_EMOJI } from "@/features/social/types";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

const B = z.object({
  option: z.number().int().min(0).max(7),
  vote: z.union([z.literal(-1), z.literal(1), z.literal(2)]),
  emoji: z.enum(SWIPE_EMOJI).nullish(),
  nick: z.string().trim().min(1).max(20).regex(/^[\p{L}\p{N} ._'-]+$/u).nullish(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withSession(req, B, async (did, b) => {
    const r = await castVote(id, did, b.option, b.vote, b.emoji ?? null, b.nick ?? null);
    if (r === null) return DB_DOWN();
    if (r === "missing") return json({ error: "not_found" }, 404);
    if (r === "closed") return json({ error: "closed" }, 409);
    // Voting through a friend's deck counts as them bringing you in.
    const deck = await getDeck(id, did);
    if (deck && deck !== "missing" && !deck.isOwner) void trackRef(deck.ref, did, "vote");
    return json({ ok: true });
  });
}
