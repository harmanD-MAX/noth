import { z } from "zod";
import { handle } from "@/lib/server/api";
import { footRoute } from "@/features/data/server/route";

const B = z.object({
  points: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2).max(14),
  profile: z.enum(["foot", "car"]).default("foot"),
});

/** Walking route geometry for one day. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(body, B, async ({ points, profile }) => ({ route: await footRoute(points, profile) }), { maxAge: 86400 });
}
