import { z } from "zod";
import { handle, ISODay } from "@/lib/server/api";
import { drive, transit } from "@/features/data/server/transport";
import { mapLimit } from "@/lib/server/http";

const Pt = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const B = z.object({
  legs: z
    .array(z.object({ id: z.string().max(80), from: Pt, to: Pt, date: ISODay, hour: z.number().min(0).max(23.99) }))
    .min(1)
    .max(12),
});

/** Drive time (OSRM) + next public-transport options (Transitous) for the far legs of a day. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(body, B, async ({ legs }) => {
    const out = await mapLimit(legs, 3, async (l) => {
      const [d, t] = await Promise.all([drive(l.from, l.to), transit(l.from, l.to, l.date, l.hour)]);
      return [l.id, { drive: d, transit: t }] as const;
    });
    return { legs: Object.fromEntries(out) };
  }, { maxAge: 3600 });
}
