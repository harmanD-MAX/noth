"use client";

import { useEffect, useState } from "react";
import { db } from "@/lib/db/dexie";

/**
 * Client data fetching, offline-first:
 *   memory → IndexedDB (last good answer) → network (refresh)
 * A trip opened once keeps working with no signal.
 */

const MEM_TTL = 15 * 60_000;
const MAX_MEM = 500;
const mem = new Map<string, { v: unknown; at: number }>();
const inflight = new Map<string, Promise<unknown>>();

function readMem<T>(key: string): T | undefined {
  const e = mem.get(key);
  if (!e) return undefined;
  if (Date.now() - e.at > MEM_TTL) {
    mem.delete(key);
    return undefined;
  }
  return e.v as T;
}

function writeMem(key: string, v: unknown) {
  if (mem.size >= MAX_MEM && !mem.has(key)) mem.delete(mem.keys().next().value!);
  mem.set(key, { v, at: Date.now() });
}

export interface ApiState<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  /** true when showing a saved copy because the network failed */
  stale: boolean;
}

async function network<T>(key: string, init?: RequestInit): Promise<T> {
  const url = key.split("#")[0]!;
  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    // Our own cache layers (memory, IndexedDB, server) decide freshness; always revalidate HTTP.
    p = fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(45_000), ...init }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `HTTP ${r.status}`);
      return (await r.json()) as T;
    });
    inflight.set(key, p);
    p.finally(() => inflight.delete(key)).catch(() => {});
  }
  return p;
}

/** Answers flagged partial (some upstream failed) or empty route results are shown but never saved offline. */
function worthSaving(v: unknown): boolean {
  if (!v || typeof v !== "object") return true;
  const o = v as { partial?: unknown; route?: unknown };
  if (o.partial === true) return false;
  if ("route" in o && o.route === null) return false;
  return true;
}

export async function apiGet<T>(url: string, { persist = true }: { persist?: boolean } = {}): Promise<T> {
  const hit = readMem<T>(url);
  if (hit !== undefined) return hit;
  try {
    const v = await network<T>(url);
    if (worthSaving(v)) {
      writeMem(url, v);
      if (persist) void db().cache.put({ key: url, value: v, at: Date.now() }).catch(() => {});
    }
    return v;
  } catch (e) {
    const saved = await db().cache.get(url).catch(() => undefined);
    if (saved) return saved.value as T;
    throw e;
  }
}

export async function apiPost<T>(url: string, body: unknown, cacheKey?: string): Promise<T> {
  const key = cacheKey ?? `${url}#${JSON.stringify(body)}`;
  const hit = readMem<T>(key);
  if (hit !== undefined) return hit;
  try {
    const v = await network<T>(key, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (worthSaving(v)) {
      writeMem(key, v);
      void db().cache.put({ key, value: v, at: Date.now() }).catch(() => {});
    }
    return v;
  } catch (e) {
    const saved = await db().cache.get(key).catch(() => undefined);
    if (saved) return saved.value as T;
    throw e;
  }
}

export function useApi<T>(url: string | null): ApiState<T> {
  const cachedInit = url ? readMem<T>(url) : undefined;
  const [state, setState] = useState<ApiState<T>>(() => ({
    data: cachedInit,
    error: null,
    loading: !!url && cachedInit === undefined,
    stale: false,
  }));

  useEffect(() => {
    if (!url) {
      setState({ data: undefined, error: null, loading: false, stale: false });
      return;
    }
    const hit = readMem<T>(url);
    if (hit !== undefined) {
      setState({ data: hit, error: null, loading: false, stale: false });
      return;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    // Show the saved copy instantly, then refresh.
    void db()
      .cache.get(url)
      .then((saved) => {
        if (alive && saved && readMem(url) === undefined) setState({ data: saved.value as T, error: null, loading: true, stale: true });
      })
      .catch(() => {});
    network<T>(url)
      .then((v) => {
        if (worthSaving(v)) {
          writeMem(url, v);
          void db().cache.put({ key: url, value: v, at: Date.now() }).catch(() => {});
        }
        if (alive) setState({ data: v, error: null, loading: false, stale: false });
      })
      .catch((e: unknown) => {
        if (alive) setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : "failed" }));
      });
    return () => {
      alive = false;
    };
  }, [url]);

  return state;
}

export function qs(params: Record<string, string | number | undefined | null>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  return u.toString();
}
