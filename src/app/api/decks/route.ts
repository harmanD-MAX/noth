import { z } from "zod";
import { createDeck } from "@/features/social/server";
import { DeckOption, DeckParams } from "@/features/social/types";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

const B = z.object({
  title: z.string().trim().min(1).max(60),
  options: z.array(DeckOption).min(1).max(8),
  params: DeckParams,
  hours: z.number().int().min(1).max(24 * 7).default(48),
});

/** Start a squad vote: 1–8 destinations friends swipe on. */
export async function POST(req: Request) {
  return withSession(req, B, async (did, b) => {
    const res = await createDeck(did, b.title, b.options, b.params, b.hours);
    if (!res) return DB_DOWN();
    if (!res.ok) return json({ error: "rate_limited" }, 429);
    return json({ id: res.id, path: `/v/${res.id}` });
  });
}
