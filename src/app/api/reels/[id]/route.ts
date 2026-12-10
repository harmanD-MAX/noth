import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { reelFile, reelMeta } from "@/features/share/reels";

export const dynamic = "force-dynamic";

/** Stream a shared reel, with Range support (Safari/iOS won't play video without it). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [meta, f] = await Promise.all([reelMeta(id), reelFile(id)]);
  if (!meta || !f) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const base = { "content-type": meta.type, "accept-ranges": "bytes", "cache-control": "public, max-age=31536000, immutable" };
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, f.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), f.size - 1) : f.size - 1;
    if (start >= f.size || start > end) return new NextResponse(null, { status: 416, headers: { "content-range": `bytes */${f.size}` } });
    const body = Readable.toWeb(createReadStream(f.path, { start, end })) as ReadableStream;
    return new NextResponse(body, { status: 206, headers: { ...base, "content-range": `bytes ${start}-${end}/${f.size}`, "content-length": String(end - start + 1) } });
  }
  const body = Readable.toWeb(createReadStream(f.path)) as ReadableStream;
  return new NextResponse(body, { headers: { ...base, "content-length": String(f.size) } });
}
