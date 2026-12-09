import { NextResponse } from "next/server";
import { getUserById, isGoogleConfigured } from "@/features/auth/server";
import { readSession } from "@/features/session/server";

export const dynamic = "force-dynamic";

/** Current creator auth status (null user when anonymous / crew-only). */
export async function GET() {
  const configured = isGoogleConfigured();
  const session = await readSession();
  if (!session?.uid) {
    return NextResponse.json({ configured, user: null }, { headers: { "Cache-Control": "no-store" } });
  }
  const user = await getUserById(session.uid);
  return NextResponse.json({ configured, user }, { headers: { "Cache-Control": "no-store" } });
}
