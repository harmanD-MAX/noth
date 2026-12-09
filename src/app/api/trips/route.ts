import { NextResponse } from "next/server";
import { z } from "zod";
import { listUserTrips, syncUserTrips } from "@/features/auth/server";
import { readSession } from "@/features/session/server";
import { Trip } from "@/features/trips/schema";

export const dynamic = "force-dynamic";

const SyncBody = z.object({ trips: z.array(Trip).max(100) });

/** Fetch creator's synced trips across devices. */
export async function GET() {
  const session = await readSession();
  if (!session?.uid) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const trips = await listUserTrips(session.uid);
  if (!trips) return NextResponse.json({ error: "db_unavailable" }, { status: 503 });
  return NextResponse.json({ trips }, { headers: { "Cache-Control": "no-store" } });
}

/** Upsert local owner trips and return the merged list for this Google account. */
export async function PUT(req: Request) {
  const session = await readSession();
  if (!session?.uid) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const parsed = SyncBody.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 422 });
  const trips = await syncUserTrips(session.uid, parsed.data.trips);
  if (!trips) return NextResponse.json({ error: "db_unavailable" }, { status: 503 });
  return NextResponse.json({ trips }, { headers: { "Cache-Control": "no-store" } });
}
