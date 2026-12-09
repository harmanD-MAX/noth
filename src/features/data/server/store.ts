import "server-only";
import { createHash } from "node:crypto";
import { withDb } from "@/lib/server/db";
import type { Poi, SiteRate } from "../types";

/** Persist what we learn from free APIs into Postgres/PostGIS. All calls are best-effort. */

/** Same set of places saved recently? Skip — they're already in the table (saves a big write per request). */
const recentlySaved = new Map<string, number>();

export async function savePois(all: Poi[]): Promise<void> {
  // One row per id (the same place can arrive from two sources in one batch).
  const pois = [...new Map(all.map((p) => [p.id, p])).values()];
  if (!pois.length) return;
  const sig = createHash("sha1")
    .update(pois.map((p) => p.id).sort().join(","))
    .digest("hex");
  const now = Date.now();
  if ((recentlySaved.get(sig) ?? 0) > now - 6 * 3_600_000) return;
  recentlySaved.set(sig, now);
  if (recentlySaved.size > 5000) recentlySaved.delete(recentlySaved.keys().next().value!);
  await withDb(async (s) => {
    for (let i = 0; i < pois.length; i += 200) {
      const rows = pois.slice(i, i + 200).map((p) => ({
        id: p.id,
        source: p.source,
        name: p.name,
        category: p.category,
        popularity: p.popularity,
        description: p.description ?? null,
        photo: p.photo ?? null,
        url: p.url ?? null,
        lng: p.lng,
        lat: p.lat,
      }));
      await s`
        INSERT INTO pois (id, source, name, category, popularity, description, photo, url, geom, updated_at)
        SELECT r.id, r.source, r.name, r.category, r.popularity, r.description, r.photo, r.url,
               ST_SetSRID(ST_MakePoint(r.lng, r.lat), 4326)::geography, now()
        FROM jsonb_to_recordset(${s.json(rows as never)}) AS r(
          id text, source text, name text, category text, popularity real,
          description text, photo text, url text, lng float8, lat float8)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name, category = EXCLUDED.category, popularity = EXCLUDED.popularity,
          description = COALESCE(EXCLUDED.description, pois.description),
          photo = COALESCE(EXCLUDED.photo, pois.photo), url = COALESCE(EXCLUDED.url, pois.url),
          geom = EXCLUDED.geom, updated_at = now()`;
    }
  });
}

/** Record a fresh price observation (only when the rate actually came from upstream). */
export async function saveRates(hotelId: string, checkIn: string, checkOut: string, rates: SiteRate[]): Promise<void> {
  if (!rates.length) return;
  await withDb(async (s) => {
    const rows = rates.map((r) => ({ hotel_id: hotelId, check_in: checkIn, check_out: checkOut, site: r.code, per_night_usd: r.perNightUsd }));
    await s`
      INSERT INTO rate_snapshots (hotel_id, check_in, check_out, site, per_night_usd)
      SELECT * FROM jsonb_to_recordset(${s.json(rows as never)})
        AS r(hotel_id text, check_in date, check_out date, site text, per_night_usd numeric)`;
  });
}

/**
 * Lowest per-night price we saw for each hotel at least `olderThanMin` minutes ago for the same stay.
 * Powers "↓ $12 since you last looked".
 */
export async function previousLows(ids: string[], checkIn: string, checkOut: string, olderThanMin = 60): Promise<Record<string, number>> {
  const res = await withDb(async (s) => {
    const rows = await s<{ hotel_id: string; low: string }[]>`
      SELECT DISTINCT ON (hotel_id) hotel_id, low FROM (
        SELECT hotel_id, date_trunc('minute', seen_at) AS t, MIN(per_night_usd) AS low
        FROM rate_snapshots
        WHERE hotel_id = ANY(${ids}) AND check_in = ${checkIn} AND check_out = ${checkOut}
          AND seen_at < now() - make_interval(mins => ${olderThanMin})
        GROUP BY hotel_id, t
      ) x ORDER BY hotel_id, t DESC`;
    return Object.fromEntries(rows.map((r) => [r.hotel_id, Number(r.low)]));
  });
  return res ?? {};
}

export async function logClick(subId: string, host: string): Promise<void> {
  await withDb((s) => s`INSERT INTO out_clicks (sub_id, host) VALUES (${subId}, ${host})`);
}
