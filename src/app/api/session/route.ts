import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { issueSession, readSession } from "@/features/session/server";

export const dynamic = "force-dynamic";

/** Idempotent: returns the existing device id, or mints one. Never asks who you are. */
export async function POST() {
  const existing = await readSession();
  if (existing) return NextResponse.json({ deviceId: existing.did, fresh: false });

  const did = nanoid(21);
  await issueSession(did);
  return NextResponse.json({ deviceId: did, fresh: true });
}
