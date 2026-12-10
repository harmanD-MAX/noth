import { NextResponse, type NextRequest } from "next/server";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

/**
 * Edge gate for every /api route:
 *  - per-IP limits, stricter on the endpoints that spend paid/limited upstream quota
 *    (MapTiler search, Wikidata/Wikipedia, Xotelo, Travelpayouts) or write to the database
 *  - request body size cap (nobody needs to POST more than a trip)
 *  - same-origin check on state-changing requests (CSRF defence for cookie auth)
 * Limits are per server instance (in memory). Running several instances? Move the store to Redis
 * (see rate-limit.ts) so the limits are shared.
 */
type Rule = { name: string; match: (p: string, m: string) => boolean; limit: number; windowMs: number };

const MIN = 60_000;
const RULES: Rule[] = [
  { name: "session", match: (p) => p === "/api/session", limit: 20, windowMs: MIN },
  { name: "auth", match: (p) => p.startsWith("/api/auth/"), limit: 30, windowMs: MIN },
  { name: "trips-write", match: (p, m) => m !== "GET" && p.startsWith("/api/trips"), limit: 30, windowMs: MIN },
  { name: "invite", match: (p, m) => p === "/api/invite" && m === "POST", limit: 10, windowMs: MIN },
  { name: "social-write", match: (p, m) => m === "POST" && (p === "/api/share" || p === "/api/decks" || p.startsWith("/api/crew/") || p === "/api/backup"), limit: 30, windowMs: MIN },
  { name: "vote", match: (p, m) => m === "POST" && /^\/api\/decks\/[^/]+\/(vote|answer|close|trip)$/.test(p), limit: 120, windowMs: MIN },
  { name: "restore", match: (p) => p.startsWith("/api/backup/restore"), limit: 10, windowMs: 10 * MIN },
  // Quota-spending reads: one person planning a trip needs a few dozen of these at most.
  { name: "search", match: (p) => p.startsWith("/api/geo/") || p.startsWith("/api/airports"), limit: 90, windowMs: MIN },
  { name: "places", match: (p) => p === "/api/places" || p === "/api/destination" || p === "/api/picks" || p === "/api/discover", limit: 30, windowMs: MIN },
  { name: "hotels", match: (p) => p.startsWith("/api/hotels"), limit: 40, windowMs: MIN },
  { name: "flights", match: (p) => p === "/api/flights" || p === "/api/flights/route", limit: 40, windowMs: MIN },
  { name: "routing", match: (p) => p === "/api/route" || p === "/api/legs", limit: 120, windowMs: MIN },
  { name: "reels", match: (p, m) => p === "/api/reels" && m === "POST", limit: 6, windowMs: 10 * MIN },
  { name: "season", match: (p) => p === "/api/season", limit: 90, windowMs: MIN },
  { name: "out", match: (p) => p === "/api/out", limit: 60, windowMs: MIN },
  { name: "api", match: () => true, limit: 600, windowMs: MIN },
];

const MAX_BODY = 256 * 1024; // 256 KB

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const method = req.method;

  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) {
      return NextResponse.json({ error: "cross_origin" }, { status: 403 });
    }
    const len = Number(req.headers.get("content-length") ?? 0);
    const isReel = pathname === "/api/reels" && method === "POST"; // videos: the route enforces its own 40 MB cap
    if (len > MAX_BODY && !isReel) return NextResponse.json({ error: "too_large" }, { status: 413 });
  }

  const ip = clientKey(req.headers);
  // A request must pass its specific rule AND the overall one.
  const specific = RULES.find((r) => r.name !== "api" && r.match(pathname, method));
  const general = RULES[RULES.length - 1]!;
  for (const rule of specific ? [specific, general] : [general]) {
    const rl = rateLimit(`${rule.name}:${ip}`, rule.limit, rule.windowMs);
    if (!rl.ok) {
      const reset = String(Math.ceil((rl.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        { error: "rate_limited", retryAfterSeconds: Number(reset) },
        { status: 429, headers: { "Retry-After": reset, "RateLimit-Limit": String(rl.limit), "RateLimit-Remaining": "0" } },
      );
    }
  }
  return NextResponse.next();
}

export const config = { matcher: ["/api/:path*"] };
