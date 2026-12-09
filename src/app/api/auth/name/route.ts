import { NextResponse } from "next/server";
import { z } from "zod";
import { DisplayName, updateDisplayName } from "@/features/auth/server";
import { readSession } from "@/features/session/server";

export const dynamic = "force-dynamic";

const Body = z.object({ name: DisplayName });

/** Set or update the signed-in creator's display name ("What should we call you?"). */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session?.uid) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = Body.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid name" }, { status: 422 });
  }

  const user = await updateDisplayName(session.uid, parsed.data.name);
  if (!user) return NextResponse.json({ error: "db_unavailable" }, { status: 503 });
  return NextResponse.json({ user }, { headers: { "Cache-Control": "no-store" } });
}
