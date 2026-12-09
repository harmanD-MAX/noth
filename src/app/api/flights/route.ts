import { z } from "zod";
import { handle, IATA, ISODay, query } from "@/lib/server/api";
import { flights } from "@/features/data/server/travel";

const Q = z.object({
  from: IATA,
  to: IATA,
  depart: ISODay,
  return: ISODay,
  cur: z.string().regex(/^[A-Z]{3}$/).default("USD"),
  pax: z.coerce.number().int().min(1).max(30).default(1),
  india: z.enum(["0", "1"]).default("0"),
});

export async function GET(req: Request) {
  return handle(query(req.url), Q, (q) => flights(q.from, q.to, q.depart, q.return, q.cur, q.pax, q.india === "1"), { maxAge: 1800, shared: true });
}
