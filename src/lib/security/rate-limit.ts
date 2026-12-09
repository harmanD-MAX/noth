/**
 * Sliding-window rate limiter (in-memory, per server instance).
 * Good for local dev and a single node. Swap the store for Cloudflare KV /
 * Durable Objects / Upstash when we deploy (Step 9) — the interface stays.
 */

export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // epoch ms
}

interface Bucket {
  hits: number[];
}

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const since = now - windowMs;

  // Opportunistic sweep so idle keys don't leak memory.
  if (now - lastSweep > 60_000) {
    for (const [k, b] of buckets) if (!b.hits.length || b.hits[b.hits.length - 1]! < since) buckets.delete(k);
    lastSweep = now;
  }

  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => t > since);

  const ok = bucket.hits.length < limit;
  if (ok) bucket.hits.push(now);
  buckets.set(key, bucket);

  const oldest = bucket.hits[0] ?? now;
  return { ok, limit, remaining: Math.max(0, limit - bucket.hits.length), resetAt: oldest + windowMs };
}

/**
 * The caller's IP, without trusting what the caller can forge. Clients can put anything in
 * X-Forwarded-For; proxies APPEND the address they saw. So we take the entry added by the last
 * trusted proxy: TRUSTED_PROXY_HOPS from the right (1 on Heroku/Render/Fly, which add one hop).
 * Cloudflare's own header wins when present (it can't be set by the client through Cloudflare).
 */
export function clientKey(headers: Headers): string {
  const cf = headers.get("cf-connecting-ip");
  if (cf) return cf;
  // 0 = no proxy in front (local dev): X-Forwarded-For can only be client-forged, so ignore it.
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? (process.env.NODE_ENV === "production" ? 1 : 0));
  if (!hops) return headers.get("x-real-ip") ?? "local";
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return chain[chain.length - hops] ?? headers.get("x-real-ip") ?? "local";
}
