import "server-only";
import type { z } from "zod";

/** Identify ourselves to free/open services, as their usage policies ask. */
/**
 * Wikimedia, OSM (Nominatim/Photon) and others throttle anonymous clients hard. Their policies ask for
 * contact details in the User-Agent: set NOTH_CONTACT to your site URL or a project email.
 */
export const USER_AGENT = `Noth/0.3 (trip planner${process.env.NOTH_CONTACT ? `; ${process.env.NOTH_CONTACT}` : ""})`;

export class UpstreamError extends Error {
  constructor(
    public readonly source: string,
    message: string,
    public readonly status?: number,
  ) {
    super(`${source}: ${message}`);
  }
}

interface FetchOpts {
  source: string;
  timeoutMs?: number;
  init?: RequestInit;
}

/**
 * Per-host politeness: free services rate-limit bursts. Each host gets a max concurrency and a minimum gap
 * between request starts. Cached answers never reach this, so it only shapes real upstream traffic.
 */
const PACE: Record<string, { conc: number; gapMs: number }> = {
  "en.wikipedia.org": { conc: 2, gapMs: 150 },
  "www.wikidata.org": { conc: 2, gapMs: 150 },
  "query.wikidata.org": { conc: 2, gapMs: 250 },
  "photon.komoot.io": { conc: 2, gapMs: 200 },
  "nominatim.openstreetmap.org": { conc: 1, gapMs: 1100 },
  "data.xotelo.com": { conc: 8, gapMs: 60 },
  "xotelo-hotel-prices.p.rapidapi.com": { conc: 2, gapMs: 300 },
  "www.agoda.com": { conc: 3, gapMs: 150 },
  "api.maptiler.com": { conc: 6, gapMs: 20 },
  "api.travelpayouts.com": { conc: 4, gapMs: 120 },
  "overpass.kumi.systems": { conc: 1, gapMs: 1000 },
  "overpass-api.de": { conc: 1, gapMs: 1000 },
  "maps.mail.ru": { conc: 1, gapMs: 1000 },
  "api.transitous.org": { conc: 2, gapMs: 150 },
};
interface Lane {
  active: number;
  last: number;
  queue: Array<() => void>;
  timer?: ReturnType<typeof setTimeout>;
}
const lanes = new Map<string, Lane>();

function pumpLane(lane: Lane, rule: { conc: number; gapMs: number }) {
  if (lane.timer) {
    clearTimeout(lane.timer);
    lane.timer = undefined;
  }
  while (lane.queue.length && lane.active < rule.conc) {
    const wait = lane.last + rule.gapMs - Date.now();
    if (wait > 0) {
      lane.timer = setTimeout(() => {
        lane.timer = undefined;
        pumpLane(lane, rule);
      }, wait);
      return;
    }
    lane.active++;
    lane.last = Date.now();
    lane.queue.shift()!();
  }
}

async function withPace<T>(host: string, fn: () => Promise<T>): Promise<T> {
  const rule = PACE[host];
  if (!rule) return fn();
  let lane = lanes.get(host);
  if (!lane) {
    lane = { active: 0, last: 0, queue: [] };
    lanes.set(host, lane);
  }
  await new Promise<void>((resolve) => {
    lane.queue.push(resolve);
    pumpLane(lane, rule);
  });
  try {
    return await fn();
  } finally {
    lane.active--;
    pumpLane(lane, rule);
  }
}

/**
 * Circuit breaker per host: after 4 failures (timeouts, 5xx, 429) within a minute we stop calling that
 * service for a while and fail fast. Users get the fallback instantly instead of waiting on timeouts,
 * and we stop burning quota on an API that is down or throttling us.
 */
const breakers = new Map<string, { fails: number[]; openUntil: number }>();
const BREAK_AFTER = 4;
export function circuitState(host: string): "open" | "closed" {
  return (breakers.get(host)?.openUntil ?? 0) > Date.now() ? "open" : "closed";
}
function noteFailure(host: string, status?: number) {
  const b = breakers.get(host) ?? { fails: [], openUntil: 0 };
  const now = Date.now();
  b.fails = [...b.fails.filter((t) => t > now - 60_000), now];
  if (status === 429 || b.fails.length >= BREAK_AFTER) {
    b.openUntil = now + (status === 429 ? 60_000 : 30_000);
    b.fails = [];
  }
  breakers.set(host, b);
}
function noteSuccess(host: string) {
  const b = breakers.get(host);
  if (b) b.fails = [];
}
const countsAsFailure = (e: unknown) =>
  e instanceof UpstreamError && (e.message.endsWith("timeout") || e.message.endsWith("network") || (e.status ?? 0) >= 500 || e.status === 429);

/** fetch → JSON → Zod. Times out, never throws raw upstream junk at callers. Paced per host, circuit-broken, one retry on 429. */
export async function fetchJson<T>(url: string, schema: z.ZodType<T>, opts: FetchOpts): Promise<T> {
  const host = new URL(url).host;
  if (circuitState(host) === "open") throw new UpstreamError(opts.source, "circuit open (service failing, backing off)", 503);
  try {
    const v = await withPace(host, () => fetchJsonOnce(url, schema, opts));
    noteSuccess(host);
    return v;
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 429 && circuitState(host) === "closed") {
      await new Promise((r) => setTimeout(r, 2500));
      try {
        const v = await withPace(host, () => fetchJsonOnce(url, schema, opts));
        noteSuccess(host);
        return v;
      } catch (e2) {
        if (countsAsFailure(e2)) noteFailure(host, (e2 as UpstreamError).status);
        throw e2;
      }
    }
    if (countsAsFailure(e)) noteFailure(host, (e as UpstreamError).status);
    throw e;
  }
}

async function fetchJsonOnce<T>(url: string, schema: z.ZodType<T>, { source, timeoutMs = 10_000, init }: FetchOpts): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init?.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    throw new UpstreamError(source, e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
  }
  if (!res.ok) throw new UpstreamError(source, `HTTP ${res.status}`, res.status);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new UpstreamError(source, "invalid JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new UpstreamError(source, "unexpected shape");
  return parsed.data;
}

/** Try each upstream in order; first success wins. */
export async function firstOk<T>(attempts: Array<() => Promise<T>>): Promise<T> {
  let last: unknown;
  for (const a of attempts) {
    try {
      return await a();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Bounded concurrency map (be polite to free APIs). */
export async function mapLimit<I, O>(items: I[], limit: number, fn: (i: I) => Promise<O>): Promise<O[]> {
  const out = new Array<O>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const idx = next++;
        out[idx] = await fn(items[idx]!);
      }
    }),
  );
  return out;
}
