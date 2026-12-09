import { z } from "zod";
import { answerDeck } from "@/features/social/server";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

const Nick = z.string().trim().min(1).max(20).regex(/^[\p{L}\p{N} ._'-]+$/u).nullish();
const B = z.union([
  z.object({ kind: z.literal("avail"), value: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(62), nick: Nick }),
  z.object({ kind: z.literal("dates"), value: z.array(z.number().int().min(0).max(3)).max(4), nick: Nick }),
  z.object({
    kind: z.literal("style"),
    value: z.object({ pace: z.number().int().min(1).max(5), budget: z.number().int().min(1).max(4), vibe: z.number().int().min(0).max(100) }),
    nick: Nick,
  }),
]);

/** Group plan answers: the days you’re free (availability window), or older date-option / style votes. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withSession(req, B, async (did, b) => {
    const r = await answerDeck(id, did, b.kind, b.value, b.nick ?? null);
    if (r === null) return DB_DOWN();
    if (r === "missing") return json({ error: "not_found" }, 404);
    if (r === "closed") return json({ error: "closed" }, 409);
    return json({ ok: true });
  });
}
