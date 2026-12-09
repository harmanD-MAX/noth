import "server-only";
import { z } from "zod";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";
import type { Poi, PoiCategory, Profile } from "../types";
import { wm } from "@/lib/img";

/** Wikipedia + Wikidata: destination profiles and famous sights with real photos. Free, no key. */

const WikiPage = z.object({
  title: z.string(),
  extract: z.string().optional(),
  thumbnail: z.object({ source: z.string(), width: z.number(), height: z.number() }).optional(),
  pageprops: z.object({ wikibase_item: z.string().optional() }).optional(),
  index: z.number().optional(),
});
const WikiQuery = z.object({ query: z.object({ pages: z.record(WikiPage) }).optional() });

/* Wikipedia REST (page/summary, page/media-list) is served from Wikimedia's edge cache: fast, and far
   higher limits than the action API (which throttles busy clients). */
const Summary = z.object({
  type: z.string(),
  title: z.string(),
  extract: z.string().optional(),
  description: z.string().optional(),
  wikibase_item: z.string().optional(),
  coordinates: z.object({ lat: z.number(), lon: z.number() }).optional(),
  originalimage: z.object({ source: z.string() }).optional(),
  thumbnail: z.object({ source: z.string() }).optional(),
  content_urls: z.object({ desktop: z.object({ page: z.string() }) }).optional(),
});
const MediaList = z.object({
  items: z.array(z.object({ type: z.string(), title: z.string().optional(), srcset: z.array(z.object({ src: z.string() })).optional() })),
});

const REST = "https://en.wikipedia.org/api/rest_v1";
const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(x)));
};
const SCENIC_WORDS = /(beach|island|view|panorama|skyline|resort|harbou?r|lake|mountain|valley|old[_ ]town|street|temple|palace|bay|coast|sunset|night|sea|sand|reef|atoll|lagoon|forest|garden|square|cathedral|bridge|market|river|waterfall|aerial[_ ]view)/i;
/** Article images that are about people, paperwork or history rather than the place itself. */
const NOT_PLACE = /(portrait|minister|president|summit|signs|signing|operations|century|codice|official|meeting|dr_|king|queen|sultan|coin|stamp|manuscript|painting|engraving|soldiers|war|wreck|ship|accident|disaster|explosion|flood|earthquake|fire)/i;

export async function destinationProfile(
  name: string,
  region: string | undefined,
  country: string,
  near?: { lat: number; lng: number },
  /** how far the article's coordinates may be from `near` (tight for cities, loose for regions) */
  maxKm = 800,
): Promise<Profile | null> {
  const key = `wiki:rest:v3:${name}|${region ?? ""}|${country}|${maxKm}`;
  return cached(key, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
    const titles = [
      ...new Set([name, region && region !== name ? `${name}, ${region}` : "", `${name}, ${country}`, `${name} City`].filter(Boolean)),
    ];
    for (const t of titles) {
      const sum = await fetchJson(`${REST}/page/summary/${encodeURIComponent(t.replace(/ /g, "_"))}`, Summary, {
        source: "wikipedia",
        timeoutMs: 6000,
      }).catch(() => null);
      if (!sum || sum.type !== "standard") continue; // skip disambiguation / missing
      // Same place? (avoids e.g. "Patagonia" → Patagonia, Arizona)
      if (near && sum.coordinates && kmBetween(near, { lat: sum.coordinates.lat, lng: sum.coordinates.lon }) > maxKm) continue;
      let photoUrl = sum.originalimage && isScenic(sum.originalimage.source) ? sum.originalimage.source : undefined;
      if (!photoUrl) photoUrl = await scenicPhoto(sum.title, sum.wikibase_item).catch(() => undefined);
      const page = sum.content_urls?.desktop.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(sum.title.replace(/ /g, "_"))}`;
      return {
        title: sum.title,
        extract: (sum.extract ?? "").replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").split(/(?<=\.)\s/).slice(0, 2).join(" ").trim(),
        photo: photoUrl ? { url: wm(photoUrl, 960)!, credit: page } : undefined,
        wikidata: sum.wikibase_item,
        wikipediaUrl: page,
      } satisfies Profile;
    }
    return null;
  });
}

/** Photos only: no maps, flags, emblems, diagrams or SVG artwork. */
const NOT_PHOTO = /(\.svg|\.png|\.gif|flag|map|locator|location|coat[_ ]of[_ ]arms|seal|emblem|logo|montage|collage|relief|topograph|satellite|aerial|landsat|sentinel|diagram|chart|icon|signature)/i;
function isScenic(url: string): boolean {
  return !NOT_PHOTO.test(decodeURIComponent(url.split("/").pop() ?? ""));
}


/** Wikidata's main image (P18), else the most scenic-looking JPEG in the article (REST media-list, edge-cached). */
async function scenicPhoto(title: string, qid?: string): Promise<string | undefined> {
  if (qid) {
    const rows = await sparql(`SELECT ?img WHERE { wd:${qid} wdt:P18 ?img }`, 8000).catch(() => []);
    const img = rows.map((r) => r.img?.value).find((u) => u && isScenic(u));
    if (img) return `${img.replace(/^http:/, "https:")}?width=960`;
  }
  const ml = await fetchJson(`${REST}/page/media-list/${encodeURIComponent(title.replace(/ /g, "_"))}`, MediaList, {
    source: "wikipedia",
    timeoutMs: 6000,
  }).catch(() => null);
  const photos = (ml?.items ?? [])
    .filter((i) => i.type === "image" && i.title && /\.jpe?g$/i.test(i.title) && isScenic(i.title) && !NOT_PLACE.test(i.title) && i.srcset?.length)
    .map((i, k) => ({ i, score: (SCENIC_WORDS.test(i.title!) ? 10 : 0) - k * 0.1 }))
    .sort((a, b) => b.score - a.score);
  const src = photos[0]?.i.srcset?.[photos[0].i.srcset.length - 1]?.src;
  return src ? (src.startsWith("//") ? `https:${src}` : src) : undefined;
}

/* ---------------- Sights via Wikidata SPARQL ---------------- */

const Binding = z.record(z.object({ value: z.string() }));
const Sparql = z.object({ results: z.object({ bindings: z.array(Binding) }) });

export async function sparql(query: string, timeoutMs = 25_000) {
  const url = new URL("https://query.wikidata.org/sparql");
  url.searchParams.set("query", query);
  const res = await fetchJson(url.toString(), Sparql, {
    source: "wikidata",
    timeoutMs,
    init: { headers: { Accept: "application/sparql-results+json" } },
  });
  return res.results.bindings;
}

/** Wikidata class → our category. Order matters: first match wins. */
const CLASSES: Array<[string, PoiCategory]> = [
  ["Q33506", "culture"], // museum
  ["Q207694", "culture"], // art museum
  ["Q16970", "culture"], // church building
  ["Q2977", "culture"], // cathedral
  ["Q44539", "culture"], // temple
  ["Q32815", "culture"], // mosque
  ["Q1370598", "culture"], // place of worship
  ["Q57821", "culture"], // fortification
  ["Q23413", "culture"], // castle
  ["Q16560", "culture"], // palace
  ["Q839954", "culture"], // archaeological site
  ["Q9259", "culture"], // World Heritage Site
  ["Q40080", "nature"], // beach
  ["Q22698", "nature"], // park
  ["Q1107656", "nature"], // garden
  ["Q46169", "nature"], // national park
  ["Q34038", "nature"], // waterfall
  ["Q23442", "nature"], // island
  ["Q43501", "nature"], // zoo
  ["Q6017969", "landmark"], // scenic viewpoint
  ["Q570116", "landmark"], // tourist attraction
  ["Q4989906", "landmark"], // monument
  ["Q811979", "landmark"], // architectural structure
  ["Q12280", "landmark"], // bridge
  ["Q174782", "landmark"], // town square
  ["Q37654", "landmark"], // market
  ["Q44613", "culture"], // monastery
  ["Q1559394", "culture"], // Buddhist monastery
  ["Q180987", "culture"], // stupa
  ["Q23397", "nature"], // lake
  ["Q133056", "nature"], // mountain pass
  ["Q39816", "nature"], // valley
  ["Q177380", "nature"], // hot spring
];

/** Extra classes only used for region-scale trips (too broad inside a city). */
const REGION_ONLY: Array<[string, PoiCategory]> = [["Q82794", "nature"]]; // geographic region (e.g. Nubra Valley)

/** Things that match the classes above but aren't places you visit. */
const DENY = ["Q46831", "Q1061151", "Q8502", "Q12413618"]; // mountain range, massif, mountain, border

/** Dense cities make wide queries time out: try the requested radius, then tighter ones. */
/**
 * Region-scale trips (Ladakh, Goa, Tuscany…): famous places anywhere inside the region, not just near its
 * centre point. Wikidata box query, limited to items located in the region (P131*), plus famous items
 * with no recorded admin area in the same country (e.g. Khardung La).
 */
export async function regionSights(
  bbox: [number, number, number, number],
  regionQid: string | undefined,
  countryCode: string,
): Promise<Poi[]> {
  const [w, sLat, e, n] = bbox.map((v) => Number(v.toFixed(3))) as [number, number, number, number];
  const key = `wd:region:v1:${w},${sLat},${e},${n}:${regionQid ?? ""}:${countryCode}`;
  return cached(key, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const all = [...CLASSES, ...REGION_ONLY];
    const values = all.map(([q]) => `wd:${q}`).join(" ");
    const inRegion = regionQid && /^Q\d+$/.test(regionQid) ? `EXISTS { ?item wdt:P131* wd:${regionQid} } ||` : "";
    const cc = countryCode.replace(/[^A-Z]/g, "");
    const q = `
SELECT ?item (SAMPLE(?label) AS ?name) (SAMPLE(?d) AS ?desc) (SAMPLE(?img) AS ?image) (SAMPLE(?lat0) AS ?lat) (SAMPLE(?lon0) AS ?lon) (MAX(?links0) AS ?links) (GROUP_CONCAT(DISTINCT ?cls; separator=",") AS ?classes) (SAMPLE(?article0) AS ?article) WHERE {
  SERVICE wikibase:box { ?item wdt:P625 ?loc . bd:serviceParam wikibase:cornerWest "Point(${w} ${n})"^^geo:wktLiteral . bd:serviceParam wikibase:cornerEast "Point(${e} ${sLat})"^^geo:wktLiteral . }
  ?item wdt:P18 ?img ; wikibase:sitelinks ?links0 .
  FILTER(?links0 >= 3)
  VALUES ?cls { ${values} }
  ?item wdt:P31/wdt:P279? ?cls .
  ${DENY.map((d) => `FILTER NOT EXISTS { ?item wdt:P31 wd:${d} }`).join(" ")}
  FILTER( ${inRegion} ( ?links0 >= 10 && NOT EXISTS { ?item wdt:P131 ?any } && EXISTS { ?item wdt:P17/wdt:P297 "${cc}" } ) )
  ?item rdfs:label ?label FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?d FILTER(LANG(?d) = "en") }
  OPTIONAL { ?article0 schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  BIND(geof:latitude(?loc) AS ?lat0) BIND(geof:longitude(?loc) AS ?lon0)
} GROUP BY ?item ORDER BY DESC(?links) LIMIT 80`;
    return toPois(await sparql(q, 30_000), all);
  });
}

/**
 * Small radius first, widen only if the centre is thin. Dense cities (Amsterdam, Paris) have so many
 * tagged places that a wide query times out on Wikidata; their centre alone has plenty of sights.
 */
export async function sightsAround(lat: number, lng: number, radiusKm: number): Promise<Poi[]> {
  const max = Math.min(20, Math.max(4, Math.round(radiusKm)));
  const radii = [...new Set([4, 8, max].filter((r) => r <= max))];
  let best: Poi[] = [];
  for (const r of radii) {
    try {
      const out = await sightsAroundOnce(lat, lng, r);
      if (out.length > best.length) best = out;
      if (out.length >= 25) return out;
    } catch {
      break; // Wikidata is choking on this area (dense city): stop widening
    }
  }
  if (best.length >= 12) return best;
  // Dense cities (Amsterdam, Paris…) make Wikidata's geo query time out. Wikipedia's own "articles near
  // here" search is fast and cached; rank those by language editions, the same popularity signal.
  const viaWp = await sightsViaWikipedia(lat, lng, Math.min(10, max)).catch(() => [] as Poi[]);
  const seen = new Set(best.map((p) => p.id));
  return [...best, ...viaWp.filter((p) => !seen.has(p.id))];
}

const WpGeo = z.object({
  query: z
    .object({
      pages: z.record(
        z.object({
          title: z.string(),
          pageprops: z.object({ wikibase_item: z.string().optional() }).optional(),
          thumbnail: z.object({ source: z.string() }).optional(),
          coordinates: z.array(z.object({ lat: z.number(), lon: z.number() })).optional(),
          description: z.string().optional(),
        }),
      ),
    })
    .optional(),
});
const WdLinks = z.object({
  entities: z.record(
    z.object({ sitelinks: z.record(z.unknown()).optional(), descriptions: z.record(z.object({ value: z.string() })).optional() }),
  ),
});

/** Not places you spend time at (stations, districts, companies, survey markers…). */
const WP_SKIP =
  /\b(station|railway|metro|tram|bus|airport|street|road|avenue|company|school|university|college|hospital|hotel|restaurant|datum|demolished|ship|organisation|organization|club|stadium|office|bank|embassy|consulate|prison|cemetery|wikimedia|list of|exchange|academy|institute|society|association|headquarters|tree|newspaper|publisher|shop|store|contest|competition|festival|painting|agency|multinational|edition|album|film|song|award|election|treaty|battle|event|season|tournament|championship|summit|conference|protest|riot|fire|attack)\b/i;

/** The article IS a settlement or area ("town in North Holland"), not a sight within one. */
const WP_AREA = /^(a |an |the )?([\w-]+ ){0,2}(town|city|village|municipality|neighbou?rhood|district|borough|suburb|hamlet|quarter|capital)\b(?! (square|hall|gate|wall|park|museum|church|palace|centre|center))/i;

function wpCategory(desc: string): PoiCategory {
  if (/\b(park|garden|beach|lake|forest|zoo|botanical|island|nature|waterfall)\b/i.test(desc)) return "nature";
  if (/\b(museum|church|cathedral|basilica|temple|mosque|synagogue|palace|castle|fort|abbey|monastery|theatre|theater|gallery|library|concert hall)\b/i.test(desc))
    return "culture";
  return "landmark";
}

async function sightsViaWikipedia(lat: number, lng: number, radiusKm: number): Promise<Poi[]> {
  const key = `wp:geo:v7:${lat.toFixed(3)},${lng.toFixed(3)},${radiusKm}`;
  return cached(key, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    // Wikipedia returns the 200 nearest articles — ~1 km in a dense centre — so look from 5 points.
    const d = Math.min(3, radiusKm / 3);
    const dLat = d / 111;
    const dLng = d / (111 * Math.cos((lat * Math.PI) / 180));
    const points = [
      [lat, lng],
      [lat + dLat, lng],
      [lat - dLat, lng],
      [lat, lng + dLng],
      [lat, lng - dLng],
    ];
    const pages = new Map<string, NonNullable<z.infer<typeof WpGeo>["query"]>["pages"][string]>();
    let centreFailed = false;
    // Run the 5 geosearch points concurrently (http.ts paces en.wikipedia.org at 2 concurrent).
    const geoResults = await Promise.all(
      points.map(async ([pLat, pLng], idx) => {
        const url = new URL("https://en.wikipedia.org/w/api.php");
        Object.entries({
          action: "query",
          format: "json",
          generator: "geosearch",
          ggscoord: `${pLat!.toFixed(5)}|${pLng!.toFixed(5)}`,
          ggsradius: String(Math.round(Math.min(10, radiusKm) * 1000)),
          ggslimit: "200",
          prop: "pageprops|pageimages|coordinates|description",
          ppprop: "wikibase_item",
          piprop: "thumbnail",
          pithumbsize: "640",
          pilimit: "max",
          colimit: "max",
        }).forEach(([param, val]) => url.searchParams.set(param, val));
        const res = await fetchJson(url.toString(), WpGeo, { source: "wikipedia", timeoutMs: 12_000 }).catch(() => null);
        return { idx, res };
      }),
    );
    for (const { idx, res } of geoResults) {
      if (!res && idx === 0) centreFailed = true;
      for (const pg of Object.values(res?.query?.pages ?? {})) if (pg.pageprops?.wikibase_item) pages.set(pg.pageprops.wikibase_item, pg);
    }
    // Without the centre (rate-limited) the list misses the main sights: don't let it be cached.
    if (centreFailed) throw new Error("wikipedia: centre search failed");
    const cands = [...pages.values()].filter(
      (p) =>
        p.pageprops?.wikibase_item && p.thumbnail && p.coordinates?.[0] && !WP_SKIP.test(`${p.description ?? ""} ${p.title}`) && !WP_AREA.test(p.description ?? ""),
    );
    // Popularity = number of Wikipedia language editions (Wikidata sitelinks), 50 ids per request (paced by http.ts).
    const links: Record<string, number> = {};
    const wdDesc: Record<string, string> = {};
    const ids = cands.map((p) => p.pageprops!.wikibase_item!);
    const chunks = Array.from({ length: Math.ceil(ids.length / 50) }, (_, c) => ids.slice(c * 50, (c + 1) * 50));
    const entityBatches = await Promise.all(
      chunks.map((chunk) =>
        fetchJson(
          `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks|descriptions&languages=en&ids=${chunk.join("|")}`,
          WdLinks,
          { source: "wikidata", timeoutMs: 10_000 },
        ).catch(() => null),
      ),
    );
    for (const r of entityBatches) {
      for (const [id, e] of Object.entries(r?.entities ?? {})) {
        links[id] = Object.keys(e.sitelinks ?? {}).length;
        wdDesc[id] = e.descriptions?.en?.value ?? "";
      }
    }
    const maxLinks = Math.max(1, ...Object.values(links));
    return cands
      .map((p) => {
        const qid = p.pageprops!.wikibase_item!;
        const n = links[qid] ?? 1;
        return {
          id: `wd:${qid}`,
          name: p.title,
          category: wpCategory(`${p.description ?? ""} ${p.title}`),
          lat: p.coordinates![0]!.lat,
          lng: p.coordinates![0]!.lon,
          popularity: Math.round((Math.log(1 + n) / Math.log(1 + maxLinks)) * 1000) / 1000,
          description: p.description,
          photo: p.thumbnail!.source.split("?")[0],
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
          source: "wikidata" as const,
          links: n,
        };
      })
      .filter((p) => p.links >= 3 && !WP_SKIP.test(wdDesc[p.id.slice(3)] ?? "") && !WP_AREA.test(wdDesc[p.id.slice(3)] ?? "") && !/\bat the \d{4}\b|olympics|world cup|grand prix/i.test(p.name))
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 90)
      .map(({ links: _l, ...p }) => p);
  });
}

async function sightsAroundOnce(lat: number, lng: number, radiusKm: number): Promise<Poi[]> {
  const r = Math.min(40, Math.max(3, Math.round(radiusKm)));
  const key = `wd:sights:v4:${lat.toFixed(3)},${lng.toFixed(3)},${r}`;
  return cached(key, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const values = CLASSES.map(([q]) => `wd:${q}`).join(" ");
    const q = `
SELECT ?item (SAMPLE(?label) AS ?name) (SAMPLE(?d) AS ?desc) (SAMPLE(?img) AS ?image) (SAMPLE(?lat0) AS ?lat) (SAMPLE(?lon0) AS ?lon) (MAX(?links0) AS ?links) (GROUP_CONCAT(DISTINCT ?cls; separator=",") AS ?classes) (SAMPLE(?article0) AS ?article) WHERE {
  SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${r}" . }
  ?item wdt:P18 ?img ; wikibase:sitelinks ?links0 .
  FILTER(?links0 >= 2)
  VALUES ?cls { ${values} }
  ?item wdt:P31/wdt:P279? ?cls .
  ${DENY.map((d) => `FILTER NOT EXISTS { ?item wdt:P31 wd:${d} }`).join(" ")}
  ?item rdfs:label ?label FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?d FILTER(LANG(?d) = "en") }
  OPTIONAL { ?article0 schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  BIND(geof:latitude(?loc) AS ?lat0) BIND(geof:longitude(?loc) AS ?lon0)
} GROUP BY ?item ORDER BY DESC(?links) LIMIT 90`;
    return toPois(await sparql(q, 12_000), CLASSES);
  });
}

function toPois(rows: Array<Record<string, { value: string }>>, classes: Array<[string, PoiCategory]>): Poi[] {
  const maxLinks = Math.max(1, ...rows.map((b) => Number(b.links?.value ?? 0)));
  const out: Poi[] = [];
  for (const b of rows) {
    const name = b.name?.value;
    const lat0 = Number(b.lat?.value);
    const lon0 = Number(b.lon?.value);
    if (!name || !Number.isFinite(lat0) || !Number.isFinite(lon0)) continue;
    if (/^Q\d+$/.test(name)) continue;
    const cls = (b.classes?.value ?? "").split(",").map((c) => c.split("/").pop());
    const category = classes.find(([qid]) => cls.includes(qid))?.[1] ?? "landmark";
    const links = Number(b.links?.value ?? 0);
    const img = b.image?.value;
    out.push({
      id: `wd:${b.item!.value.split("/").pop()}`,
      name,
      category,
      lat: lat0,
      lng: lon0,
      popularity: Math.round((Math.log(1 + links) / Math.log(1 + maxLinks)) * 1000) / 1000,
      description: b.desc?.value,
      photo: img ? `${img.replace(/^http:/, "https:")}?width=640` : undefined,
      url: b.article?.value,
      source: "wikidata",
    });
  }
  return out;
}
