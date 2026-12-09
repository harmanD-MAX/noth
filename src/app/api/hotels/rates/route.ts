import { z } from "zod";
import { handle, ISODay } from "@/lib/server/api";
import { ratesFor } from "@/features/data/server/hotels";
import { previousLows } from "@/features/data/server/store";
import { mapLimit } from "@/lib/server/http";

const B = z
  .object({
    ids: z.array(z.string().regex(/^\d{3,12}$/)).min(1).max(10),
    checkIn: ISODay,
    checkOut: ISODay,
    adults: z.number().int().min(1).max(2).optional(),
  })
  .refine((b) => b.checkOut > b.checkIn, { message: "checkOut must be after checkIn" });

/** Live per-site prices for up to 10 hotels, plus the lowest price we saw earlier (price-drop signal). */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(body, B, async ({ ids, checkIn, checkOut, adults }) => {
    const [answers, prev] = await Promise.all([
      mapLimit(ids, 10, (id) => ratesFor(id, checkIn, checkOut, adults ?? 1)),
      previousLows(ids, checkIn, checkOut),
    ]);
    return {
      rates: Object.fromEntries(ids.map((id, i) => [id, answers[i]!.rates])),
      checkedAt: Object.fromEntries(ids.map((id, i) => [id, answers[i]!.checkedAt])),
      previousLow: prev,
    };
  }, { maxAge: 600 });
}
