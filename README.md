# Noth — Trip OS

Zero-AI, zero-login, website-first PWA for solo and group travel. See `DESIGN.md` for the design system.

## Run

```bash
cp .env.example .env.local   # then put a 32+ char random NOTH_SECRET in it
npm install
npm run dev                  # http://localhost:3000
```

## Live data (all free, no keys needed unless noted)

| What | Source |
|---|---|
| Map tiles, globe | MapLibre GL v5 + OpenFreeMap (positron / dark) |
| Place search | Photon (OpenStreetMap) |
| Destination photo + blurb | Wikipedia / Wikimedia Commons |
| Sights (ranked by fame, with photos) | Wikidata SPARQL |
| Restaurants, cafés, bars | OpenStreetMap via Overpass, Photon fallback |
| Walking routes | OSRM foot profile (routing.openstreetmap.de) |
| Hotel list + live per-site prices | Xotelo (TripAdvisor rates: Booking.com, Agoda, Trip.com, Expedia, Vio…) |
| Exchange rates | Frankfurter (ECB) |
| Airports, nearest airport | Travelpayouts public autocomplete / whereami |
| Flight fares | Travelpayouts Data API — needs `TRAVELPAYOUTS_TOKEN` (free partner signup). Without it: deep links to Aviasales, Skyscanner, Google Flights, Kayak |

Every answer is cached on the server (`.noth-cache/`) and in the browser (IndexedDB), so an opened trip works offline.
Every outbound booking click goes through `/api/out` (allowlisted hosts, affiliate ids from env, `sub_id = tripId_itemId`).

## Layout

```
src/
  app/api/            geo/search, destination, places, hotels, hotels/rates, flights, airports, whereami, fx, route, out, session, invite
  features/
    data/server/      one module per upstream (photon, wiki, osm, hotels, travel, route) — Zod-validated, cached
    planner/engine.ts deterministic planner: score → select → capacitated k-means days → 2-opt order → meals → stay ranking
    map/              GlobeHero (home), TripMap (routes, stops, price pins, lift-off), useMap
    trips/            schema, Dexie repo, useTripData, TripHub (map + bottom sheet), Plan/Stays/Flights panels
    create-trip/      Where (live search + photo) → When → Who (+ home airport) → Vibe
  lib/                api-client (memory → IndexedDB → network), security (HMAC, rate limit), server cache/http
```

## Build plan

1. **Foundation** ✅
2. **Live data, map, day planner, hotel comparison, flights, lift-off** ✅
3. Group sync — Postgres + PostGIS, join from invite, swipe voting, split-origin flight finder
4. Wallet — bookings, "who paid?" split in any currency
5. Auto-sync — return-tab check-in, sub_id status poller, email worker (JSON-LD + regex)
6. Offline PWA + Trip Shield — service worker, offline map packs (Protomaps), cancellation countdowns, price-drop alerts
7. Clone loop — public trip blueprints, 9:16 share cards; deploy
