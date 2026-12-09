import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { withDb } from "./db";

/**
 * Two-tier cache for upstream data (free APIs must be treated gently):
 *  1. in-memory map (fast, per process)
 *  2. Postgres api_cache (shared, survives restarts) — JSON files in .noth-cache/ if the DB is down
 * Plus in-flight de-duplication so 20 parallel requests for the same key hit
 * the upstream once. Swap tier 2 for KV/Redis on deploy.
 */

interface Entry<T> {
  v: T;
  exp: number;
  bytes?: number;
}

const DIR = path.join(process.cwd(), ".noth-cache");
const mem = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_MEM = 500;
const MAX_MEM_BYTES = 48 * 1024 * 1024; // keeps Node heap safe inside 512 MB dynos
let memBytes = 0;

function estBytes(v: unknown): number {
  try {
    return (JSON.stringify(v)?.length ?? 8) * 2;
  } catch {
    return 1024;
  }
}

function setMem(key: string, v: unknown, exp: number) {
  const prev = mem.get(key);
  if (prev) {
    memBytes -= prev.bytes ?? 0;
    mem.delete(key);
  }
  const bytes = estBytes(v);
  if (bytes > 4 * 1024 * 1024) return; // giant payloads stay in Postgres / disk only
  while ((mem.size >= MAX_MEM || memBytes + bytes > MAX_MEM_BYTES) && mem.size > 0) {
    const oldestKey = mem.keys().next().value!;
    const oldest = mem.get(oldestKey);
    memBytes -= oldest?.bytes ?? 0;
    mem.delete(oldestKey);
  }
  memBytes += bytes;
  mem.set(key, { v, exp, bytes });
}

function fileFor(key: string): string {
  return path.join(DIR, createHash("sha1").update(key).digest("hex") + ".json");
}

async function readDisk<T>(key: string): Promise<Entry<T> | null> {
  const row = await withDb(async (s) => {
    const r = await s<{ value: T; exp: Date }[]>`SELECT value, expires_at AS exp FROM api_cache WHERE key = ${key} AND expires_at > now()`;
    return r[0] ? { v: r[0].value, exp: r[0].exp.getTime() } : undefined;
  });
  if (row) return row;
  if (row === undefined) return null; // DB is up and has no entry
  try {
    return JSON.parse(await readFile(fileFor(key), "utf8")) as Entry<T>;
  } catch {
    return null;
  }
}

async function writeDisk<T>(key: string, e: Entry<T>): Promise<void> {
  const ok = await withDb(async (s) => {
    await s`INSERT INTO api_cache (key, value, expires_at) VALUES (${key}, ${s.json(e.v as never)}, ${new Date(e.exp)})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at`;
    return true;
  });
  if (ok) return;
  try {
    await mkdir(DIR, { recursive: true });
    await writeFile(fileFor(key), JSON.stringify({ v: e.v, exp: e.exp }));
  } catch {
    /* disk cache is best-effort */
  }
}

export interface CacheOpts {
  /** seconds */
  ttl: number;
  /** don't cache results this predicate rejects (e.g. empty upstream answers) */
  keep?: (v: unknown) => boolean;
}

export async function cached<T>(key: string, opts: CacheOpts, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const m = mem.get(key) as Entry<T> | undefined;
  if (m) {
    if (m.exp > now) return m.v;
    memBytes -= m.bytes ?? 0;
    mem.delete(key);
  }

  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const p = (async () => {
    const d = await readDisk<T>(key);
    if (d && d.exp > now) {
      setMem(key, d.v, d.exp);
      return d.v;
    }
    const v = await load();
    if (!opts.keep || opts.keep(v)) {
      const exp = now + opts.ttl * 1000;
      setMem(key, v, exp);
      void writeDisk(key, { v, exp });
    }
    return v;
  })().finally(() => inflight.delete(key));

  inflight.set(key, p);
  return p;
}

export const DAY = 86_400;
export const HOUR = 3_600;
