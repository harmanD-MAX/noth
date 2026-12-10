import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Shared reel videos, kept on this server's disk (.noth-media/reels). Fine for one server; a multi-instance
 * or serverless deploy needs object storage (S3/R2) behind these same three functions.
 */
const DIR = path.join(process.cwd(), ".noth-media", "reels");
export const MAX_REEL_BYTES = 40 * 1024 * 1024;

export interface ReelMeta {
  id: string;
  type: "video/mp4" | "video/webm";
  title: string;
  createdAt: number;
}

const ID = /^[a-z0-9]{12}$/;
export const validReelId = (id: string) => ID.test(id);
const file = (id: string, ext: string) => path.join(DIR, `${id}.${ext}`);

/** Real MP4 (`ftyp` box) or WebM (EBML header)? Never trust the declared type alone. */
export function sniffVideo(buf: Uint8Array): ReelMeta["type"] | null {
  if (buf.length > 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return "video/mp4";
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "video/webm";
  return null;
}

export async function saveReel(buf: Uint8Array, title: string): Promise<ReelMeta | null> {
  const type = sniffVideo(buf);
  if (!type) return null;
  await mkdir(DIR, { recursive: true });
  const id = Array.from(randomBytes(12), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  const meta: ReelMeta = { id, type, title: title.slice(0, 80), createdAt: Date.now() };
  await writeFile(file(id, "bin"), buf);
  await writeFile(file(id, "json"), JSON.stringify(meta));
  return meta;
}

export async function reelMeta(id: string): Promise<ReelMeta | null> {
  if (!validReelId(id)) return null;
  return readFile(file(id, "json"), "utf8")
    .then((t) => JSON.parse(t) as ReelMeta)
    .catch(() => null);
}

export async function reelFile(id: string): Promise<{ path: string; size: number } | null> {
  if (!validReelId(id)) return null;
  const p = file(id, "bin");
  return stat(p)
    .then((s) => ({ path: p, size: s.size }))
    .catch(() => null);
}
