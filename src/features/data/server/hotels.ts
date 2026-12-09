import "server-only";
import { z } from "zod";
import { cached, DAY, HOUR } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";
import { haversineKm } from "@/lib/geo";
import type { Hotel, SiteRate } from "../types";
import { sparql } from "./wiki";
import { saveRates } from "./store";
import { osmStays } from "./osm";
import { isHotelPartner } from "@/features/stays/links";

/**
 * Hotels near a destination + live per-site prices.
 *  - Discovery: Xotelo list for the destination's TripAdvisor geo (found via Wikidata P3134),
 *    plus Wikidata hotels that carry a TripAdvisor id.
 *  - Prices: Xotelo /rates (Booking.com, Agoda, Trip.com, Expedia … as TripAdvisor shows them).
 * All free, no key. Xotelo is slow/flaky, so rates are fetched separately and progressively.
 */

const XOTELO = "https://data.xotelo.com/api";

const ListItem = z.object({
  name: z.string(),
  key: z.string(),
  accommodation_type: z.string().nullish(),
  review_summary: z.object({ rating: z.number().nullish(), count: z.number().nullish() }).nullish(),
  geo: z.object({ latitude: z.number(), longitude: z.number() }).nullish(),
  image: z.string().nullish(),
  merchandising_labels: z.array(z.string()).nullish(),
});
const ListRes = z.object({ result: z.object({ list: z.array(ListItem) }).nullable() });

const RatesRes = z.object({
  result: z
    .object({
      rates: z.array(z.object({ code: z.string(), name: z.string(), rate: z.number(), tax: z.number().nullish() })),
    })
    .nullable(),
});

/** TripAdvisor geo id for the destination (Wikidata P3134), or for the nearest settlement that has one. */
async function tripadvisorGeo(lat: number, lng: number, wikidata?: string): Promise<string | null> {
  return cached(`ta:geo:v2:${wikidata ?? ""}:${lat.toFixed(2)},${lng.toFixed(2)}`, { ttl: 60 * DAY }, async () => {
    if (wikidata && /^Q\d+$/.test(wikidata)) {
      const rows = await sparql(`SELECT ?ta WHERE { wd:${wikidata} wdt:P3134 ?ta }`, 10_000).catch(() => []);
      const ta = rows[0]?.ta?.value;
      if (ta && /^\d+$/.test(ta)) return ta;
    }
    const rows = await sparql(
      `SELECT ?ta ?dist WHERE {
        SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "35" . bd:serviceParam wikibase:distance ?dist }
        ?item wdt:P3134 ?ta ; wdt:P31/wdt:P279* wd:Q486972 .
      } ORDER BY ?dist LIMIT 1`,
      20_000,
    ).catch(() => []);
    const ta = rows[0]?.ta?.value;
    return ta && /^\d+$/.test(ta) ? ta : null;
  });
}

const RapidSearch = z.object({
  result: z.object({ list: z.array(z.object({ location_key: z.string().optional(), location_id: z.union([z.string(), z.number()]).optional(), type: z.string().optional() })) }).nullable(),
});

/** Optional: Xotelo's search (RapidAPI free tier) resolves any place name → TripAdvisor geo. */
async function geoViaRapidApi(name: string): Promise<string | null> {
  const key = process.env.XOTELO_RAPIDAPI_KEY;
  if (!key) return null;
  return cached(`xotelo:rapid:geo:v1:${name.toLowerCase()}`, { ttl: 60 * DAY, keep: (v) => v !== null }, async () => {
    const res = await fetchJson(
      `https://xotelo-hotel-prices.p.rapidapi.com/api/search?query=${encodeURIComponent(name)}&location_type=accommodation`,
      RapidSearch,
      { source: "xotelo", timeoutMs: 10_000, init: { headers: { "x-rapidapi-key": key, "x-rapidapi-host": "xotelo-hotel-prices.p.rapidapi.com" } } },
    ).catch(() => null);
    const first = res?.result?.list?.find((x) => x.location_key || x.location_id);
    const id = String(first?.location_key ?? first?.location_id ?? "").replace(/^g/, "").split("-")[0];
    return id && /^\d+$/.test(id) ? id : null;
  });
}

async function listFromXotelo(geo: string): Promise<Hotel[]> {
  return cached(`xotelo:list:v1:${geo}`, { ttl: 7 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const url = `${XOTELO}/list?location_key=g${geo}&limit=60&offset=0&sort=best_value`;
    const res = await fetchJson(url, ListRes, { source: "xotelo", timeoutMs: 15_000 });
    return (res.result?.list ?? [])
      .filter((h) => h.geo)
      .map((h) => ({
        id: h.key.split("-").pop()!.replace(/^d/, ""),
        name: h.name,
        lat: h.geo!.latitude,
        lng: h.geo!.longitude,
        photo: h.image ?? undefined,
        rating: h.review_summary?.rating ?? undefined,
        reviews: h.review_summary?.count ?? undefined,
        type: h.accommodation_type ?? undefined,
        labels: h.merchandising_labels ?? [],
        rates: [],
      }));
  });
}

async function listFromWikidata(lat: number, lng: number, radiusKm: number): Promise<Hotel[]> {
  const r = Math.min(40, Math.max(5, Math.round(radiusKm)));
  return cached(`wd:hotels:v1:${lat.toFixed(3)},${lng.toFixed(3)},${r}`, { ttl: 14 * DAY }, async () => {
    const rows = await sparql(
      `SELECT ?item (SAMPLE(?label) AS ?name) (SAMPLE(?ta0) AS ?ta) (SAMPLE(?img0) AS ?img) (SAMPLE(?lat0) AS ?lat) (SAMPLE(?lon0) AS ?lon) WHERE {
        SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${r}" . }
        ?item wdt:P3134 ?ta0 ; wdt:P31/wdt:P279? wd:Q27686 .
        ?item rdfs:label ?label FILTER(LANG(?label) = "en")
        OPTIONAL { ?item wdt:P18 ?img0 }
        BIND(geof:latitude(?loc) AS ?lat0) BIND(geof:longitude(?loc) AS ?lon0)
      } GROUP BY ?item LIMIT 80`,
    ).catch(() => []);
    return rows
      .filter((b) => b.ta && /^\d+$/.test(b.ta.value) && b.name)
      .map((b) => ({
        id: b.ta!.value,
        name: b.name!.value,
        lat: Number(b.lat!.value),
        lng: Number(b.lon!.value),
        photo: b.img ? `${b.img.value.replace(/^http:/, "https:")}?width=800` : undefined,
        labels: [],
        rates: [],
      }));
  });
}

export async function hotelsNear(lat: number, lng: number, radiusKm: number, wikidata?: string, name?: string): Promise<Hotel[]> {
  const geo =
    (await tripadvisorGeo(lat, lng, wikidata).catch(() => null)) ?? (name ? await geoViaRapidApi(name).catch(() => null) : null);
  const [a, b] = await Promise.all([
    geo ? listFromXotelo(geo).catch(() => []) : Promise.resolve([]),
    listFromWikidata(lat, lng, radiusKm),
  ]);
  const byId = new Map<string, Hotel>();
  for (const h of [...a, ...b]) {
    if (haversineKm({ lat, lng }, h) > radiusKm * 1.6) continue;
    const prev = byId.get(h.id);
    byId.set(h.id, prev ? { ...h, ...prev, photo: prev.photo ?? h.photo } : h);
  }
  // Too few price-listed stays here (e.g. Leh): add real stays from OpenStreetMap, unpriced.
  if (byId.size < 12) {
    for (const h of await osmStays(lat, lng, Math.min(radiusKm, 12)).catch(() => [])) {
      if ([...byId.values()].some((x) => x.name.toLowerCase() === h.name.toLowerCase())) continue;
      byId.set(h.id, h);
    }
  }
  // Listed hotels (photos + ratings) first, then by review count.
  return [...byId.values()]
    .sort((x, y) => Number(!!y.photo) - Number(!!x.photo) || (y.reviews ?? 0) - (x.reviews ?? 0))
    .slice(0, 60);
}

export interface RatesAnswer {
  rates: SiteRate[];
  /** upstream timed out — not cached, try again */
  failed?: boolean;
  /** when this price was fetched from upstream (ms) */
  checkedAt: number;
}

/**
 * Per-night prices (average night for this exact stay) per room (1 adult solo, 2 adults otherwise),
 * as TripAdvisor's meta-search shows them for Booking.com, Agoda, Trip.com… Taxes usually not included.
 */
export async function ratesFor(hotelId: string, checkIn: string, checkOut: string, adults = 1): Promise<RatesAnswer> {
  const pax = Math.min(2, Math.max(1, Math.round(adults)));
  // A timeout/error is NOT remembered (keep), so the next look retries instead of showing "no price" for an hour.
  return cached(`xotelo:rates:v5:${hotelId}:${checkIn}:${checkOut}:${pax}`, { ttl: 1 * HOUR, keep: (v) => !(v as { failed?: boolean }).failed }, async () => {
    const url = `${XOTELO}/rates?hotel_key=g1-d${hotelId}&chk_in=${checkIn}&chk_out=${checkOut}&adults=${pax}&rooms=1`;
    const res = await fetchJson(url, RatesRes, { source: "xotelo", timeoutMs: 5_500 }).catch(() => null);
    if (!res) return { rates: [], checkedAt: Date.now(), failed: true };
    const rates = (res?.result?.rates ?? [])
      .filter((r) => r.rate > 0 && isHotelPartner(r.code)) // only sites we can earn from
      .map((r) => ({ code: r.code, name: r.name, perNightUsd: r.rate, taxUsd: r.tax ?? null }))
      .sort((x, y) => x.perNightUsd - y.perNightUsd);
    void saveRates(hotelId, checkIn, checkOut, rates);
    return { rates, checkedAt: Date.now() };
  });
}
