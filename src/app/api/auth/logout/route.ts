import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { issueSession, readSession } from "@/features/session/server";

export const dynamic = "force-dynamic";

/** Sign out creator account while keeping the anonymous device id intact for local/crew state. */
export async function POST() {
  const existing = await readSession();
  const did = existing?.did ?? nanoid(21);
  await issueSession(did);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
