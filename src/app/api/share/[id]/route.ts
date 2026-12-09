import { sharedSnapshot } from "@/features/social/server";
import { DB_DOWN, json } from "@/features/social/route-helpers";

export const dynamic = "force-dynamic";

/** Organiser's latest plan, for crew members' local copies to stay in sync. Supports ?since=<updatedAt> to skip unchanged payloads. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{8,32}$/.test(id)) return json({ error: "not_found" }, 404);
  const since = Number(new URL(req.url).searchParams.get("since") ?? 0);
  const trip = await sharedSnapshot(id).catch(() => null);
  if (trip === null) return DB_DOWN();
  if (trip === "missing") return json({ error: "not_found" }, 404);
  if (since > 0 && trip.updatedAt <= since) return json({ unchanged: true });
  return json({ trip });
}
