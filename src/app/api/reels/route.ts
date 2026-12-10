import { NextResponse } from "next/server";
import { MAX_REEL_BYTES, saveReel } from "@/features/share/reels";

export const dynamic = "force-dynamic";

/** Upload a finished reel (raw video body) → a shareable id. */
export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (!len || len > MAX_REEL_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength > MAX_REEL_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const title = new URL(req.url).searchParams.get("title") ?? "My trip";
  const meta = await saveReel(buf, title).catch(() => null);
  if (!meta) return NextResponse.json({ error: "not_a_video" }, { status: 400 });
  return NextResponse.json({ id: meta.id });
}
