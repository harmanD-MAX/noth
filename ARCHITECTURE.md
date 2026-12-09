# Noth — architecture, limits, scaling & hosting (plain language)

_Last updated: 8 Dec 2026. Prices change; check each provider's pricing page before you pay._

## How Noth is built (one paragraph)

One Next.js server does everything: web pages + an API that talks to free/cheap data services
(MapTiler, Wikipedia/Wikidata, OpenStreetMap, Xotelo, Travelpayouts, OSRM, Transitous).
Every answer from those services is **cached** (memory → Postgres) so the second person asking
about Amsterdam costs us nothing. Your trips live **in your browser** (IndexedDB); the server only
stores shared trips, group votes, crew lists, click logs and **encrypted** backups.

## What was hardened (Dec 2026)

| Area | Before | Now |
|---|---|---|
| Rate limits | one loose limit (600/min); IP read from a header anyone can fake | real client IP (proxy-appended / Cloudflare); strict per-feature limits: search 90/min, places 30/min, hotels 40/min, flights 20/min, share/vote writes 30/min, restore 10 per 10 min |
| Upstream outages | every user waited for timeouts; we kept hammering dead/limiting APIs | **circuit breaker** per service: after 4 failures (or a 429) we stop calling it for 30–60 s and use fallbacks instantly |
| Cache | per-piece caching; same area rebuilt every request | whole answers cached (places 6 h, hotels/search 1 day); shared answers are CDN-cacheable (`public, s-maxage`) |
| Database growth | cache, prices, clicks grew forever | hourly cleanup: expired cache, prices > 120 d, clicks > 400 d, votes 90 d after closing; new indexes |
| Database writes | ~230 places re-saved on **every** sights request | saved once per 6 h per area |
| Request size | unlimited | 256 KB max body; trip lists capped (500 hidden places, 40 bookings, 20 stops/day, 40 own places) |
| Abuse quotas | unlimited shares/votes per device | 300 shared trips per device, 20 group votes per device per day |
| Encryption | — | TLS to hosted Postgres; HSTS + Content-Security-Policy in production; **end-to-end encrypted backups** (AES-256-GCM; server can't read them) |
| Wikipedia / dense cities | Amsterdam timed out (no sights) | Wikipedia "nearby" fallback, partial answers never cached |
| Hotel prices | a timeout cached "no price" for an hour | timeouts are retried, not cached |

## New features in this round

- **Back up my trips** (home page): one recovery code, trips encrypted on your device, restore on any
  device at `/restore`, and you stay organiser of your group trips. No sign-up, no email.
- **Edit day**: drag to reorder, move a stop to another day, remove, add your own place, set the start time.
- **Opening hours** (OpenStreetMap): the plan never puts a museum on its closed day, waits for opening
  time, puts timed places first, and shows "open 09:00–17:00".

## Load test (production build on this Mac, 100 simultaneous users, cached data)

| Path | Requests/second | Typical (p50) | Slowest 1% (p99) | Errors |
|---|---|---|---|---|
| Home page | ~3,000 | 31 ms | 62 ms | 0 |
| Place search | ~2,300 | 39 ms | 66 ms | 0 |
| Sights for a city | ~1,300 | 67 ms | 217 ms | 0 |
| Hotels for a city | ~2,100 | 45 ms | 125 ms | 0 |

A small cloud server (Heroku Basic) is roughly 3–6× slower than this laptop, so expect ~300–800
requests/second for cached pages. Run it yourself: `npm run build && npm start`, then `npm run loadtest`.
Unit/edge-case tests: `npm test` (42 tests: planner, budgets, group dates, encryption, opening hours,
rate limits, circuit breaker, data caps).

## Where it breaks first (bottlenecks, in order)

1. **MapTiler free plan** — 100k requests + 5k map sessions a month, **non-commercial only**. One trip
   view loads dozens of map tiles, so this runs out after roughly 1,000–2,000 trip views a month, and the
   free plan doesn't allow a commercial site. When MapTiler refuses, the map falls back to free
   OpenFreeMap automatically. → Upgrade to MapTiler **Flex (~$25/mo: 500k requests, 25k sessions,
   commercial)**, or keep OpenFreeMap tiles (free, unlimited) and use MapTiler only for search.
2. **Free hotel prices (Xotelo)** — no published limit; observed ~1–2 price checks/second, and each new
   trip checks up to 32 hotels (cached 1 h per date range). ≈ 100–200 *new* trip/date combos an hour.
   → Booking/Agoda partner data feeds once approved.
3. **Routing (OSRM public demo)** — fair-use, ~1 request/second. Each new trip needs ~10 routes (cached).
   ≈ 300–500 new trips an hour. → OpenRouteService key (free 2,000/day) or self-hosted OSRM.
4. **Wikidata / Wikipedia** — anonymous apps get throttled (we saw it). Cached 14 days per area.
   → Set `NOTH_CONTACT` (site URL/email) so they treat us as a known app.
5. **One server's memory limits** — rate limits and the fast cache live in memory, per server. With two
   or more servers, limits must be shared → add Redis (Heroku Key-Value "Mini", ~$3/mo).
6. **Database size** — Heroku Essential-0 = 1 GB, 20 connections. Biggest table is the API cache
   (cleaned hourly). ≈ 10–20k cached city areas fit. → Essential-1 (10 GB) when it passes ~700 MB.

Other limits we rely on: Travelpayouts fare data 600 requests/min (plenty, cached 3 h); RapidAPI Xotelo
search 1,000/month (only for cities without a TripAdvisor id, cached 60 days); Overpass ~10k/day per IP
(cached 14 days); Nominatim 1/second (only a fallback now).

## How many users can it handle today?

- **Right now (free APIs + MapTiler free + one small server):** comfortably a few hundred people a day;
  the MapTiler free quota is the first wall (≈ 1–2k trip views/month) — and it isn't licensed for commercial use.
- **After MapTiler Flex (or OpenFreeMap tiles) + `NOTH_CONTACT` set:** ≈ 1,000–3,000 people a day,
  ~100–300 *new* trips an hour (limited by free hotel prices and routing). Repeat visits and popular
  cities are nearly free thanks to caching.
- **Beyond that:** partner hotel feeds, own routing, Redis + 2+ servers, Cloudflare in front.

## Known ways people could abuse it (and what we do)

| Abuse | Defence |
|---|---|
| Scripts burning our API quotas | per-feature, per-IP limits; caching; circuit breaker |
| Faking IPs to dodge limits | only proxy-appended/Cloudflare IPs are trusted |
| Filling the database (shares, votes) | per-device caps + size caps + 256 KB body limit |
| Vote stuffing (clearing cookies to vote again) | one vote per device per deck; **not fully preventable without accounts** — fine for friend groups |
| Fake referrals to level up | self-referrals blocked; fake devices still possible (levels are cosmetic) |
| Guessing share/vote links | 10–12 random characters (~50–60 bits); not guessable in practice |
| Reading someone's backup | server holds only ciphertext; code never leaves the device; restore is rate-limited and constant-time |
| Open redirect via affiliate links | only allow-listed partner hosts, HTTPS only |
| Clickjacking / injected scripts | `X-Frame-Options: DENY`, Content-Security-Policy |

The MapTiler key is public by design (it's in the web page). **In MapTiler → API keys → Edit, restrict it to
your domain** so others can't use your quota. Regenerate the Travelpayouts token and RapidAPI key that
appeared in screenshots.

## Hosting with your $320 Heroku credit

Heroku list prices (Dec 2026): Basic dyno $7/mo (always on, 512 MB), Standard-1X $25/mo,
Postgres Essential-0 $5/mo (1 GB, 20 connections), Essential-1 $9/mo (10 GB), Key-Value Mini ~$3/mo.

| Setup | Monthly | $320 lasts |
|---|---|---|
| Start: Basic dyno + Essential-0 Postgres | ~$12 | **~26 months** |
| Growing: Basic + Essential-1 + Key-Value Mini | ~$19 | ~16 months |
| Busier: Standard-1X ×2 + Essential-1 + Key-Value Mini | ~$62 | ~5 months |

(If your credit is a monthly allowance — e.g. a student pack of ~$13/month — the "Start" setup fits inside it.)

Other platforms (rough, no credits): Render ~$14–35/mo, Railway ~$5–25/mo (usage-based), Fly.io
~$5–25/mo, Vercel Hobby free but non-commercial (Pro $20/mo) + a separate Postgres (Neon/Supabase free tiers).

**Recommendation:** use the Heroku credit — Basic dyno + Essential-0 Postgres (PostGIS works there),
and put **Cloudflare (free)** in front for HTTPS, caching of shared API answers and DDoS protection.
Move to Render/Fly only if you outgrow it or the credit ends.

## Domain

Buy at **Cloudflare Registrar** (sells at cost, ~$10–11/yr for .com, free privacy, no renewal markup)
or **Porkbun** (cheap, simple). Avoid registrars with big renewal price jumps. `.app`/`.travel`-style names
cost more; `.com` is the safest for trust.

## Deploy checklist (Heroku)

1. `heroku create` → add **Heroku Postgres Essential-0** (sets `DATABASE_URL`).
2. Set config vars from `.env.example`: `NOTH_SECRET` (new random 32+ chars), keys, `NOTH_CONTACT`,
   `TRUSTED_PROXY_HOPS=1`, `DB_POOL_MAX=8`.
3. `git push heroku main` (Procfile runs `npm start`, which listens on Heroku's `$PORT`).
4. Point your domain via Cloudflare → Heroku; restrict the MapTiler key to that domain.
5. Run `npm test` before every deploy.
