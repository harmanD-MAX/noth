import { z } from "zod";
import { handle } from "@/lib/server/api";
import { fxFromUsd } from "@/features/data/server/travel";

/** ECB reference rates (Frankfurter), base USD. */
export async function GET() {
  return handle({}, z.object({}), () => fxFromUsd(), { maxAge: 3600, shared: true });
}
