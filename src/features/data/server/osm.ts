import "server-only";
import { z } from "zod";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson, firstOk } from "@/lib/server/http";
import type { Poi } from "../types";
import { weekFrom } from "./hours";

/** OpenStreetMap via Overpass — restaurants, cafés, bars. Free, ODbL. Mirrors tried in order. */

const MIRRORS = ["https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter"];

const Element = z.object({
  type: z.string(),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string()).optional(),
});
const Res = z.object({ elements: z.array(Element) });

/** Quality proxy without reviews: how well-documented a venue is in OSM. Deterministic. */
function completeness(t: Record<string, string>): number {
  let s = 0;
  if (t.cuisine) s += 2;
  if (t.opening_hours) s += 2;
  if (t.website || t["contact:website"]) s += 2;
  if (t.phone || t["contact:phone"]) s += 1;
  if (t.wikidata || t.brand === undefined) s += 1; // independent places rank above chains
  if (t["name:en"]) s += 1;
  if (t.outdoor_seating === "yes") s += 0.5;
  if (t.wheelchair === "yes") s += 0.5;
  return s / 10;
}

const PhotonRes = z.object({
  features: z.array(
    z.object({
      properties: z.object({ osm_type: z.string(), osm_id: z.number(), name: z.string().optional(), osm_value: z.string() }),
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
    }),
  ),
});

async function photonFood(lat: number, lng: number, km: number): Promise<z.infer<typeof Res>> {
  const dLat = km / 111;
  const dLng = km / (111 * Math.cos((lat * Math.PI) / 180));
  const bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map((n) => n.toFixed(4)).join(",");
  const kinds = [
    ["restaurant", "amenity:restaurant"],
    ["cafe", "amenity:cafe"],
    ["bar", "amenity:bar"],
    ["pub", "amenity:pub"],
  ] as const;
  const batches = await Promise.all(
    kinds.map(([q, tag]) =>
      fetchJson(
        `https://photon.komoot.io/api/?q=${q}&osm_tag=${tag}&bbox=${bbox}&limit=50&lang=en`,
        PhotonRes,
        { source: "photon", timeoutMs: 8000 },
      ).catch(() => ({ features: [] })),
    ),
  );
  const elements = batches.flatMap((b, i) =>
    b.features.map((f) => ({
      type: f.properties.osm_type === "N" ? "node" : f.properties.osm_type === "W" ? "way" : "relation",
      id: f.properties.osm_id,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      tags: { name: f.properties.name ?? "", amenity: kinds[i]![0] },
    })),
  );
  if (!elements.length) throw new Error("photon: no food");
  return { elements };
}

async function nominatimFood(lat: number, lng: number, km: number): Promise<z.infer<typeof Res>> {
  const d = Math.min(km, 6);
  const dLat = d / 111;
  const dLng = d / (111 * Math.cos((lat * Math.PI) / 180));
  const box = [lng - dLng, lat + dLat, lng + dLng, lat - dLat].map((n) => n.toFixed(4)).join(",");
  const Row = z.array(z.object({ osm_type: z.string(), osm_id: z.number(), name: z.string().optional(), type: z.string(), lat: z.string(), lon: z.string() }));
  const elements: z.infer<typeof Element>[] = [];
  for (const q of ["restaurant", "cafe"]) {
    const rows = await fetchJson(
      `https://nominatim.openstreetmap.org/search?q=${q}&viewbox=${box}&bounded=1&format=jsonv2&limit=40&accept-language=en`,
      Row,
      { source: "nominatim", timeoutMs: 8000 },
    ).catch(() => []);
    for (const r of rows) {
      if (!r.name || !["restaurant", "cafe", "fast_food", "bar", "pub"].includes(r.type)) continue;
      elements.push({ type: r.osm_type, id: r.osm_id, lat: Number(r.lat), lon: Number(r.lon), tags: { name: r.name, amenity: r.type === "fast_food" ? "restaurant" : r.type } });
    }
  }
  if (!elements.length) throw new Error("nominatim: no food");
  return { elements };
}

export async function foodAround(lat: number, lng: number, radiusKm: number): Promise<Poi[]> {
  const r = Math.round(Math.min(12, Math.max(1.5, radiusKm)) * 1000);
  const key = `osm:food:v2:${lat.toFixed(3)},${lng.toFixed(3)},${r}`;
  return cached(key, { ttl: 7 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const q = `[out:json][timeout:20];
(
  nwr["amenity"~"^(restaurant|cafe|bar|pub)$"]["name"](around:${r},${lat},${lng});
);
out center tags 400;`;
    const body = new URLSearchParams({ data: q }).toString();
    const res = await firstOk([
      ...MIRRORS.map((m) => () =>
        fetchJson(m, Res, {
          source: "overpass",
          timeoutMs: 6_000,
          init: { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } },
        }),
      ),
      // Public Overpass is often at capacity: fall back to Photon's OSM index (same data, tag-filtered).
      () => photonFood(lat, lng, r / 1000),
      // …and to Nominatim's "restaurant"/"cafe" special phrases when both are down.
      () => nominatimFood(lat, lng, r / 1000),
    ]);

    const out: Poi[] = [];
    for (const e of res.elements) {
      const t = e.tags ?? {};
      const la = e.lat ?? e.center?.lat;
      const lo = e.lon ?? e.center?.lon;
      const name = t["name:en"] ?? t.name;
      if (!name || la === undefined || lo === undefined) continue;
      const category = t.amenity === "cafe" ? "cafe" : t.amenity === "bar" || t.amenity === "pub" ? "nightlife" : "food";
      out.push({
        id: `osm:${e.type[0]}${e.id}`,
        name,
        category,
        lat: la,
        lng: lo,
        popularity: completeness(t),
        cuisine: t.cuisine?.split(";").slice(0, 2).join(", ").replace(/_/g, " "),
        hours: t.opening_hours,
        week: t.opening_hours ? (weekFrom(t.opening_hours) ?? undefined) : undefined,
        url: t.website ?? t["contact:website"],
        source: "osm",
      });
    }
    return out.sort((a, b) => b.popularity - a.popularity).slice(0, 150);
  });
}

/**
 * Named viewpoints / attractions from OpenStreetMap inside a region (catches places Wikidata lacks,
 * e.g. "Sangam Point" or "Magnetic Hill" in Ladakh). Overpass only; soft-fails when servers are busy.
 */
export async function attractionsInBox(bbox: [number, number, number, number]): Promise<Poi[]> {
  const [w, s, e, n] = bbox.map((v) => v.toFixed(3));
  const key = `osm:attr:v1:${w},${s},${e},${n}`;
  return cached(key, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const q = `[out:json][timeout:20];
(
  nwr["tourism"~"^(attraction|viewpoint)$"]["name"](${s},${w},${n},${e});
);
out center tags 300;`;
    const body = new URLSearchParams({ data: q }).toString();
    const res = await firstOk(
      MIRRORS.map((m) => () =>
        fetchJson(m, Res, {
          source: "overpass",
          timeoutMs: 8_000,
          init: { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } },
        }),
      ),
    );
    const out: Poi[] = [];
    for (const el of res.elements) {
      const t = el.tags ?? {};
      const la = el.lat ?? el.center?.lat;
      const lo = el.lon ?? el.center?.lon;
      const name = t["name:en"] ?? t.name;
      if (!name || la === undefined || lo === undefined) continue;
      // Documented, named places only; Wikipedia-linked ones rank higher.
      const pop = (t.wikipedia || t.wikidata ? 0.45 : 0.2) + (t.description ? 0.05 : 0);
      out.push({
        id: t.wikidata ? `wd:${t.wikidata}` : `osm:${el.type[0]}${el.id}`,
        name,
        category: t.tourism === "viewpoint" ? "landmark" : t.natural ? "nature" : "landmark",
        lat: la,
        lng: lo,
        popularity: pop,
        description: t.description ?? (t.tourism === "viewpoint" ? "Viewpoint" : undefined),
        source: "osm",
      });
    }
    return out;
  });
}

/**
 * Hotels / guest houses / hostels from OpenStreetMap (via Photon's tag index). No prices — used when the
 * price-comparison source doesn't cover a place (e.g. Leh), so travellers still get real options with
 * price-check links on booking sites.
 */
export async function osmStays(lat: number, lng: number, km: number): Promise<import("../types").Hotel[]> {
  const key = `osm:stays:v2:${lat.toFixed(3)},${lng.toFixed(3)},${Math.round(km)}`;
  return cached(key, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const viaPhoton = await photonStays(lat, lng, km).catch(() => []);
    if (viaPhoton.length) return viaPhoton;
    const viaOverpass = await overpassStays(lat, lng, km).catch(() => []);
    if (viaOverpass.length) return viaOverpass;
    return nominatimStays(lat, lng, km).catch(() => []);
  });
}

const NomStay = z.array(z.object({ osm_type: z.string(), osm_id: z.number(), name: z.string().optional(), type: z.string(), lat: z.string(), lon: z.string() }));

/** Last resort: Nominatim's "hotel"/"hostel"/"guest house" special phrases inside the area (1 req/s, paced). */
async function nominatimStays(lat: number, lng: number, km: number): Promise<import("../types").Hotel[]> {
  const dLat = Math.min(km, 8) / 111;
  const dLng = Math.min(km, 8) / (111 * Math.cos((lat * Math.PI) / 180));
  const box = [lng - dLng, lat + dLat, lng + dLng, lat - dLat].map((n) => n.toFixed(4)).join(",");
  const TYPE: Record<string, string> = { hotel: "Hotel", guest_house: "Guest house", hostel: "Hostel", apartment: "Apartment" };
  const out: import("../types").Hotel[] = [];
  const seen = new Set<string>();
  for (const q of ["hotel", "hostel", "guest house"]) {
    const rows = await fetchJson(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&viewbox=${box}&bounded=1&format=jsonv2&limit=40&accept-language=en`,
      NomStay,
      { source: "nominatim", timeoutMs: 8000 },
    ).catch(() => []);
    for (const r of rows) {
      if (!r.name || !TYPE[r.type] || seen.has(r.name.toLowerCase())) continue;
      seen.add(r.name.toLowerCase());
      out.push({ id: `osm-${r.osm_type}${r.osm_id}`, name: r.name, lat: Number(r.lat), lng: Number(r.lon), type: TYPE[r.type], labels: [], rates: [] });
    }
  }
  return out.slice(0, 80);
}

/** Overpass fallback (Photon is sometimes unreachable): named hotels / guest houses / hostels. */
async function overpassStays(lat: number, lng: number, km: number): Promise<import("../types").Hotel[]> {
  const r = Math.round(Math.min(12, Math.max(2, km)) * 1000);
  const q = `[out:json][timeout:20];
nwr["tourism"~"^(hotel|guest_house|hostel|apartment)$"]["name"](around:${r},${lat},${lng});
out center tags 200;`;
  const body = new URLSearchParams({ data: q }).toString();
  const res = await firstOk(
    MIRRORS.map((m) => () =>
      fetchJson(m, Res, {
        source: "overpass",
        timeoutMs: 5_000,
        init: { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } },
      }),
    ),
  );
  const TYPE: Record<string, string> = { hotel: "Hotel", guest_house: "Guest house", hostel: "Hostel", apartment: "Apartment" };
  const seen = new Set<string>();
  const out: import("../types").Hotel[] = [];
  for (const e of res.elements) {
    const t = e.tags ?? {};
    const name = t["name:en"] ?? t.name;
    const la = e.lat ?? e.center?.lat;
    const lo = e.lon ?? e.center?.lon;
    if (!name || la === undefined || lo === undefined || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ id: `osm-${e.type}${e.id}`, name, lat: la, lng: lo, type: TYPE[t.tourism ?? ""] ?? "Stay", labels: [], rates: [] });
  }
  // Better-documented (website, stars) first.
  return out.slice(0, 80);
}

async function photonStays(lat: number, lng: number, km: number): Promise<import("../types").Hotel[]> {
  {
    const dLat = km / 111;
    const dLng = km / (111 * Math.cos((lat * Math.PI) / 180));
    const bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map((n) => n.toFixed(4)).join(",");
    const kinds = [
      ["hotel", "Hotel"],
      ["guest_house", "Guest house"],
      ["hostel", "Hostel"],
      ["apartment", "Apartment"],
    ] as const;
    const batches = await Promise.all(
      kinds.map(([k]) =>
        fetchJson(`https://photon.komoot.io/api/?q=${k.replace("_", " ")}&osm_tag=tourism:${k}&bbox=${bbox}&limit=40&lang=en`, PhotonRes, {
          source: "photon",
          timeoutMs: 8000,
        }).catch(() => ({ features: [] })),
      ),
    );
    const seen = new Set<string>();
    return batches.flatMap((b, i) =>
      b.features
        .filter((f) => f.properties.name && !seen.has(f.properties.name.toLowerCase()) && seen.add(f.properties.name.toLowerCase()))
        .map((f) => ({
          id: `osm-${f.properties.osm_type}${f.properties.osm_id}`,
          name: f.properties.name!,
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
          type: kinds[i]![1],
          labels: [],
          rates: [],
        })),
    );
  }
}

/**
 * Big features (lakes, valleys, parks) sit at their geometric centre in Wikidata — often far from any road
 * (Pangong Tso's centre is mid-lake near the border). OpenStreetMap usually has the visitor spot
 * (tourism=attraction/viewpoint "Pangong Lake"). Use it when it's clearly the same place.
 */
export async function visitorPoint(
  name: string,
  lat: number,
  lng: number,
  from?: { lat: number; lng: number },
): Promise<{ lat: number; lng: number } | null> {
  const key = `osm:visit:v4:${name.toLowerCase()}:${lat.toFixed(2)},${lng.toFixed(2)}:${from ? `${from.lat.toFixed(2)},${from.lng.toFixed(2)}` : ""}`;
  return cached(key, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
    const core = name
      .replace(/\b(tso|lake|valley|national park|glacier|la|pass)\b/gi, "")
      .trim()
      .split(/\s+/)[0];
    if (!core || core.length < 3) return null;
    const r = await fetchJson(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(core)}&osm_tag=tourism&lat=${lat}&lon=${lng}&limit=8&lang=en`,
      PhotonRes,
      { source: "photon", timeoutMs: 6000 },
    ).catch(() => null);
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dist = (a: number, b: number) =>
      2 * 6371 * Math.asin(Math.sqrt(Math.sin(toRad(a - lat) / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(a)) * Math.sin(toRad(b - lng) / 2) ** 2));
    // Same kind of thing too: "Pangong Tso" ↔ "Pangong Lake", but never "Hemis National Park" ↔ "Hemis Shukpachan".
    const kind = /tso|lake/i.test(name) ? /lake|tso|view/i : /valley/i.test(name) ? /valley|view/i : /park/i.test(name) ? /park|gate|entrance/i : /glacier/i.test(name) ? /glacier|view/i : /./;
    const hit = (r?.features ?? [])
      .filter((f) => {
        const n = (f.properties.name ?? "").toLowerCase();
        return n.includes(core.toLowerCase()) && kind.test(n);
      })
      .map((f) => ({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }))
      .filter((p) => dist(p.lat, p.lng) <= 80)
      // Visitor spots face the way travellers arrive: nearest to the hub (e.g. Leh), else nearest the feature.
      .sort((a, b) =>
        from
          ? (a.lat - from.lat) ** 2 + (a.lng - from.lng) ** 2 - ((b.lat - from.lat) ** 2 + (b.lng - from.lng) ** 2)
          : dist(a.lat, a.lng) - dist(b.lat, b.lng),
      )[0];
    return hit ?? null;
  });
}
