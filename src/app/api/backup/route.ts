import { createHash } from "node:crypto";
import { z } from "zod";
import { withDb } from "@/lib/server/db";
import { DB_DOWN, json, withSession } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

const Hex = z.string().regex(/^[0-9a-f]{64}$/);
const B = z.object({ id: Hex, proof: Hex, blob: z.string().min(10).max(200_000).regex(/^v[12]\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/) });

/** Save (or update) this device's encrypted backup. Only the device that created it can overwrite it. */
export async function POST(req: Request) {
  return withSession(req, B, async (did, b) => {
    const verifier = createHash("sha256").update(b.proof).digest("hex");
    const r = await withDb(async (s) => {
      const rows = await s<{ owner: string; verifier: string }[]>`SELECT owner, verifier FROM backups WHERE id = ${b.id}`;
      if (rows[0] && (rows[0].owner !== did || rows[0].verifier !== verifier)) return "forbidden" as const;
      await s`INSERT INTO backups (id, owner, verifier, blob) VALUES (${b.id}, ${did}, ${verifier}, ${b.blob})
              ON CONFLICT (id) DO UPDATE SET blob = EXCLUDED.blob, updated_at = now()`;
      return "ok" as const;
    });
    if (r === null) return DB_DOWN();
    if (r === "forbidden") return json({ error: "forbidden" }, 403);
    return json({ ok: true });
  });
}
