import { z } from "zod";
import { handle } from "@/lib/server/api";
import { landingPicks } from "@/features/landing/picks";

/** Client top-up for picks that weren't ready when the page rendered. */
export async function GET() {
  return handle({}, z.object({}), async () => ({ picks: await landingPicks(15_000) }), { maxAge: 3600 });
}
