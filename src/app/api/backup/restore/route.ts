import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { withDb } from "@/lib/server/db";
import { issueSession } from "@/features/session/server";
import { DB_DOWN, json } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

const Hex = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * Restore on any device: prove you hold the recovery code, get the encrypted blob back, and become the
 * same Noth identity again (so you're still the organiser of your group trips). Rate-limited hard.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const p = z.object({ id: Hex, proof: Hex }).safeParse(body);
  if (!p.success) return json({ error: "invalid" }, 422);
  const rows = await withDb((s) => s<{ owner: string; verifier: string; blob: string }[]>`SELECT owner, verifier, blob FROM backups WHERE id = ${p.data.id}`);
  if (rows === null) return DB_DOWN();
  const row = rows[0];
  // Constant-time compare (also when there's no row) so timing doesn't reveal which ids exist.
  const want = Buffer.from(row ? row.verifier : "0".repeat(64), "hex");
  const got = createHash("sha256").update(p.data.proof).digest();
  if (!timingSafeEqual(want, got) || !row) return json({ error: "not_found" }, 404);
  await issueSession(row.owner);
  return json({ blob: row.blob, deviceId: row.owner });
}
