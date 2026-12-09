import { NextResponse } from "next/server";
import { deleteUserTrip } from "@/features/auth/server";
import { readSession } from "@/features/session/server";

export const dynamic = "force-dynamic";

/** Tombstone a deleted trip for this signed-in creator so it doesn't return on other devices. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await readSession();
  if (!session?.uid) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!/^[a-z0-9]{8,32}$/.test(id)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const ok = await deleteUserTrip(session.uid, id);
  if (!ok) return NextResponse.json({ error: "db_unavailable" }, { status: 503 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
