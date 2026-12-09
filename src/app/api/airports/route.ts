import { z } from "zod";
import { handle, query } from "@/lib/server/api";
import { searchAirports } from "@/features/data/server/travel";

const Q = z.object({ q: z.string().min(2).max(60) });

export async function GET(req: Request) {
  return handle(query(req.url), Q, async ({ q }) => ({ airports: await searchAirports(q) }), { maxAge: 86400, shared: true });
}
