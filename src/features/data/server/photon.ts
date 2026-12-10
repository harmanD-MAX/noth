import "server-only";
import { z } from "zod";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";
import type { Place } from "../types";

/**
 * Place search: MapTiler geocoding when a key is set (fast, no 1-req/s limit), else Photon (komoot,
 * free, fair use), else Nominatim. All three are OpenStreetMap data, so ids look the same (R123…).
 */

const Feature = z.object({
  properties: z.object({
    osm_type: z.string().optional(),
    osm_id: z.number().optional(),
    osm_key: z.string().optional(),
    osm_value: z.string().optional(),
    type: z.string().optional(),
    name: z.string().optional(),
    state: z.string().optional(),
    county: z.string().optional(),
    country: z.string().optional(),
    countrycode: z.string().optional(),
    extent: z.array(z.number()).length(4).optional(),
  }),
  geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
});
const Response = z.object({ features: z.array(Feature) });

/** Destination-like things only: no streets, shops or house numbers. */
const KEEP = new Set(["city", "town", "village", "state", "county", "district", "country", "island", "region", "archipelago", "province", "municipality", "locality"]);

/* ---------- Fallback: Nominatim (official OSM geocoder, max 1 request/second) ---------- */

const NomItem = z.object({
  osm_type: z.string(),
  osm_id: z.number(),
  name: z.string(),
  type: z.string(),
  addresstype: z.string().optional(),
  lat: z.string(),
  lon: z.string(),
  boundingbox: z.array(z.string()).length(4),
  address: z.record(z.string()).default({}),
});
let nomQueue: Promise<unknown> = Promise.resolve();
function nominatimSlot<T>(fn: () => Promise<T>): Promise<T> {
  const run = nomQueue.then(fn, fn);
  nomQueue = run.then(
    () => new Promise((r) => setTimeout(r, 1100)),
    () => new Promise((r) => setTimeout(r, 1100)),
  );
  return run;
}

async function nominatim(query: string): Promise<Place[]> {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=10&accept-language=en`;
  const res = await nominatimSlot(() => fetchJson(url, z.array(NomItem), { source: "nominatim", timeoutMs: 8000 }));
  const out: Place[] = [];
  const seen = new Set<string>();
  for (const r of res) {
    const addr: Record<string, string> = r.address ?? {};
    const kind = r.addresstype ?? r.type;
    const cc = addr.country_code?.toUpperCase();
    if (!cc || cc.length !== 2 || !addr.country) continue;
    if (!KEEP.has(kind) && !["administrative", "island", "archipelago"].includes(r.type)) continue;
    const key = `${r.name}|${cc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [s0, n0, w0, e0] = r.boundingbox.map(Number) as [number, number, number, number];
    out.push({
      id: `${r.osm_type[0]!.toUpperCase()}${r.osm_id}`,
      name: r.name,
      kind,
      region: kind === "state" || kind === "country" ? undefined : addr.state,
      country: addr.country,
      countryCode: cc,
      lat: Number(r.lat),
      lng: Number(r.lon),
      bbox: [w0, s0, e0, n0],
    });
    if (out.length >= 8) break;
  }
  return out;
}

/* ---------- Primary when NEXT_PUBLIC_MAPTILER_KEY is set: MapTiler geocoding (fast, generous free tier) ---------- */

const MtCtx = z.object({ id: z.string(), text: z.string().optional() });
const MtFeature = z.object({
  id: z.string(),
  text: z.string(),
  place_name: z.string(),
  place_type: z.array(z.string()).default([]),
  bbox: z.array(z.number()).length(4).optional(),
  center: z.tuple([z.number(), z.number()]),
  context: z.array(MtCtx).default([]),
  properties: z.object({ ref: z.string().optional(), country_code: z.string().optional() }).passthrough().default({}),
});
const MtRes = z.object({ features: z.array(MtFeature) });
const MT_TYPES = "country,region,subregion,county,municipality,municipal_district,locality";

/** Some regions (e.g. Ladakh) come back without a country: ask MapTiler which country that point is in. */
async function mtCountryAt(lng: number, lat: number, key: string): Promise<{ cc: string; name: string } | null> {
  return cached(`maptiler:country:v1:${lng.toFixed(1)},${lat.toFixed(1)}`, { ttl: 90 * DAY, keep: (v) => v !== null }, async () => {
    const r = await fetchJson(`https://api.maptiler.com/geocoding/${lng},${lat}.json?key=${key}&types=country&language=en`, MtRes, {
      source: "maptiler",
      timeoutMs: 5000,
    }).catch(() => null);
    const f = r?.features[0];
    const cc = (f?.properties as { country_code?: string } | undefined)?.country_code?.toUpperCase();
    return f && cc && cc.length === 2 ? { cc, name: f.text } : null;
  });
}

async function searchMapTiler(q: string, key: string, bias?: { lat: number; lng: number }): Promise<Place[]> {
  const query = q.trim().slice(0, 80);
  if (query.length < 2) return [];
  return cached(`maptiler:geo:v2:${query.toLowerCase()}`, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const url = new URL(`https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json`);
    url.searchParams.set("key", key);
    url.searchParams.set("limit", "10");
    url.searchParams.set("language", "en");
    url.searchParams.set("types", MT_TYPES);
    url.searchParams.set("autocomplete", "true");
    if (bias) url.searchParams.set("proximity", `${bias.lng},${bias.lat}`);
    const res = await fetchJson(url.toString(), MtRes, { source: "maptiler", timeoutMs: 6000 });
    const out: Place[] = [];
    const seen = new Set<string>();
    for (const f of res.features) {
      const props = f.properties ?? {};
      const types: string[] = f.place_type ?? [];
      const ctx: Array<{ id: string; text?: string }> = f.context ?? [];
      const isCountry = types.includes("country");
      let cc = props.country_code?.toUpperCase();
      let resolvedCountry: string | undefined;
      if (!cc && (types.includes("region") || types.includes("subregion"))) {
        const at = await mtCountryAt(f.center[0], f.center[1], key);
        cc = at?.cc;
        resolvedCountry = at?.name;
      }
      const country = resolvedCountry ?? (isCountry ? f.text : ctx.find((c) => c.id.startsWith("country."))?.text ?? f.place_name.split(",").pop()?.trim());
      if (!cc || cc.length !== 2 || !country) continue;
      const region = isCountry ? undefined : ctx.find((c) => c.id.startsWith("region."))?.text;
      const dedupe = `${f.text}|${region ?? ""}|${cc}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const ref = props.ref?.match(/^osm:([nwr])(\d+)$/);
      const KIND: Record<string, string> = { municipality: "city", locality: "city", region: "state", subregion: "region", municipal_district: "district", county: "county", country: "country" };
      const kind = KIND[types[0] ?? ""] ?? "place";
      out.push({
        id: ref ? `${ref[1]!.toUpperCase()}${ref[2]}` : f.id,
        name: f.text,
        kind,
        region: region && region !== f.text ? region : undefined,
        country,
        countryCode: cc,
        lng: f.center[0],
        lat: f.center[1],
        bbox: f.bbox as [number, number, number, number] | undefined,
      });
      if (out.length >= 8) break;
    }
    return out;
  });
}

export async function searchPlaces(q: string, bias?: { lat: number; lng: number }): Promise<Place[]> {
  const mt = process.env.NEXT_PUBLIC_MAPTILER_KEY;
  if (mt) {
    const r = await searchMapTiler(q, mt, bias).catch(() => null);
    if (r?.length) return r;
  }
  try {
    return await searchPhoton(q, bias);
  } catch {
    // Photon's public instance rate-limits busy clients; fall back to Nominatim (same OSM data).
    const query = q.trim().slice(0, 80);
    if (query.length < 2) return [];
    return cached(`nominatim:v1:${query.toLowerCase()}`, { ttl: 7 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, () => nominatim(query));
  }
}

async function searchPhoton(q: string, bias?: { lat: number; lng: number }): Promise<Place[]> {
  const query = q.trim().slice(0, 80);
  if (query.length < 2) return [];
  const key = `photon:v2:${query.toLowerCase()}`;

  return cached(key, { ttl: 7 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "12");
    url.searchParams.set("lang", "en");
    for (const t of ["city", "state", "country", "district", "county", "locality"]) url.searchParams.append("layer", t);
    if (bias) {
      url.searchParams.set("lat", String(bias.lat));
      url.searchParams.set("lon", String(bias.lng));
    }
    const res = await fetchJson(url.toString(), Response, { source: "photon", timeoutMs: 6000 });

    const seen = new Set<string>();
    const out: Place[] = [];
    for (const f of res.features) {
      const p = f.properties;
      const kind = p.osm_value ?? p.type ?? "";
      if (!p.name || !p.country || !p.countrycode || p.countrycode.length !== 2) continue;
      if (p.osm_key !== "place" && p.osm_key !== "boundary") continue;
      if (!KEEP.has(kind) && !KEEP.has(p.type ?? "")) continue;
      const dedupe = `${p.name}|${p.state ?? ""}|${p.countrycode}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const [lng, lat] = f.geometry.coordinates;
      const e = p.extent;
      out.push({
        id: `${p.osm_type ?? "X"}${p.osm_id ?? `${lat},${lng}`}`,
        name: p.name,
        kind: kind || "place",
        region: kind === "state" || kind === "country" ? undefined : p.state ?? p.county,
        country: p.country,
        countryCode: p.countrycode.toUpperCase(),
        lat,
        lng,
        // Photon extent is [minLon, maxLat, maxLon, minLat]
        bbox: e ? [e[0]!, e[3]!, e[2]!, e[1]!] : undefined,
      });
      if (out.length >= 8) break;
    }
    return out;
  });
}

const ReverseFeature = z.object({
  properties: z.object({
    name: z.string().optional(),
    city: z.string().optional(),
    town: z.string().optional(),
    village: z.string().optional(),
    county: z.string().optional(),
    district: z.string().optional(),
    state: z.string().optional(),
    country: z.string().optional(),
    countrycode: z.string().optional(),
  }),
});

/** "Where am I?" in words: the town/city around a point (Photon reverse geocoding, OSM data). */
export async function reversePlace(lat: number, lng: number): Promise<{ name: string; region?: string; country?: string; countryCode?: string } | null> {
  const la = lat.toFixed(2);
  const ln = lng.toFixed(2); // ~1 km: good enough to name your town, and shares cache between neighbours
  return cached(`photon:reverse:v1:${la},${ln}`, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
    const url = `https://photon.komoot.io/reverse?lat=${la}&lon=${ln}&lang=en&limit=1`;
    const res = await fetchJson(url, z.object({ features: z.array(ReverseFeature) }), { source: "photon", timeoutMs: 6000 });
    const p = res.features[0]?.properties;
    if (!p) return null;
    const name = p.city ?? p.town ?? p.village ?? p.district ?? p.county ?? p.name;
    if (!name) return null;
    return { name, region: p.state, country: p.country, countryCode: p.countrycode?.toUpperCase() };
  });
}
