import "server-only";
import { sparql } from "@/features/data/server/wiki";
import { mapLimit } from "@/lib/server/http";
import { reliefOf } from "./terrain";
import { roadTimes } from "./roads";
import { cached, DAY } from "@/lib/server/cache";
import { commonsThumb } from "@/features/landing/picks";
import type { Escape, Mood } from "./types";

/**
 * Travel destinations inside one country, for "No idea where?".
 * Source: every place with an English Wikivoyage guide (so: somewhere people actually travel to — towns,
 * hill stations, parks, beaches), with its photo, altitude, population and fame (Wikipedia sitelinks).
 * States/districts are left out (they have a capital). Moods come from real attributes, not a hand list.
 */

const CLASS_MOOD: Record<string, Mood[]> = {
  Q40080: ["beach"], // beach
  Q1021711: ["beach"], // seaside resort
  Q23442: ["beach", "nature"], // island
  Q46169: ["nature"], // national park
  Q23397: ["nature"], // lake
  Q211302: ["nature"], // glacial lake
  Q34038: ["nature"], // waterfall
  Q35666: ["nature", "mountains"], // glacier
  Q150784: ["nature"], // canyon
  Q177380: ["nature"], // hot spring
  Q2393184: ["mountains"], // hill station
  Q6925559: ["mountains"], // mountain resort
  Q130003: ["mountains"], // ski resort
  Q39816: ["nature", "mountains"], // valley
  Q44539: ["culture"], // temple
};

/**
 * Spots that often have no Wikivoyage guide of their own (Maligne Lake, Yusmarg, Gurez Valley), with the
 * fame each kind needs (Wikipedia sitelinks). They're only kept near somewhere travellers already go.
 */
const SPOT_CLASSES: Record<string, number> = {
  Q23397: 12, // lake
  Q211302: 8, // glacial lake
  Q34038: 10, // waterfall
  Q46169: 10, // national park
  Q35666: 10, // glacier
  Q150784: 10, // canyon
  Q177380: 10, // hot spring
  Q2393184: 3, // hill station (Yusmarg, Doodhpathri)
  Q6925559: 5, // mountain resort
  Q130003: 8, // ski resort
  Q39816: 1, // valley (Gurez Valley); needs a photo, and is kept only near a destination
};

const VALUES = Object.keys(CLASS_MOOD)
  .map((q) => `wd:${q}`)
  .join(" ");

/** Wikivoyage also has guides for whole regions ("Southeast Asia", "Western Himalaya"): not a trip. */
const BROAD = /\b(Asia|Europe|Africa|America|Oceania|Himalaya|Subcontinent|Middle East|Caribbean)\b/i;
/** Wikidata types that mean "a whole region", worldwide. */
const REGION_CLASSES = [
  "Q1149652", // district of India
  "Q46831", // mountain range
  "Q1437459", // non-geologically related mountain range
  "Q15239622", // disputed territory
  "Q82794", // geographic region
  "Q1620908", // historical region
  "Q3455524", // administrative region
  "Q2389789", // cultural region
].map((q) => `wd:${q}`).join(" ");

const file = (commonsUrl: string) => decodeURIComponent(commonsUrl.split("/Special:FilePath/")[1] ?? "");
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const point = (wkt: string) => {
  const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(wkt);
  return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null;
};

/** ISO country code → Wikidata item (cached for good; country codes don't move). */
async function countryQid(cc: string): Promise<string | null> {
  return cached<string | null>(`discover:country:v1:${cc}`, { ttl: 365 * DAY, keep: (v) => typeof v === "string" }, async () => {
    const r = await sparql(`SELECT ?c WHERE { ?c wdt:P297 "${cc}" . } LIMIT 1`, 15_000);
    return r[0]?.c?.value.split("/").pop() ?? null;
  });
}

export async function escapesIn(countryCode: string, near?: { lat: number; lng: number }): Promise<Escape[]> {
  const cc = countryCode.toUpperCase();
  const base = await cached<{ escapes: Escape[]; ok: boolean }>(`discover:base:v7:${cc}`, { ttl: 7 * DAY, keep: (v) => !!v && (v as { escapes: Escape[] }).escapes.length > 0 }, async () => {
    const q = await countryQid(cc);
    if (!q) return { escapes: [], ok: false };
    const C = `wd:${q}`;
    const [rows, clsRows, whsRows, beachRows, natRows] = await Promise.all([
      // Places people travel to: anything in the country with an English Wikivoyage guide and a photo.
      sparql(
        `SELECT ?item ?name ?coord ?elev ?pop ?links ?img WHERE {
          ?item wdt:P17 ${C}; wdt:P625 ?coord; wikibase:sitelinks ?links . FILTER(?links >= 6)
          ?wv schema:about ?item; schema:isPartOf <https://en.wikivoyage.org/>; schema:name ?name .
          ?item wdt:P18 ?img .
          OPTIONAL { ?item wdt:P2044 ?elev } OPTIONAL { ?item wdt:P1082 ?pop }
          OPTIONAL { ?item wdt:P36 ?cap } FILTER(!BOUND(?cap))
          # Whole regions aren't places you go: districts, mountain ranges, disputed/geographic/historical regions.
          FILTER NOT EXISTS { VALUES ?region { ${REGION_CLASSES} } ?item wdt:P31 ?region }
        }`,
        40_000,
      ),
      // Optional extras: if one is slow, the deck still works without it.
      sparql(
        `SELECT ?item ?cls WHERE { VALUES ?cls { ${VALUES} } ?item wdt:P31 ?cls; wdt:P17 ${C} . ?wv schema:about ?item; schema:isPartOf <https://en.wikivoyage.org/> . }`,
        30_000,
      ).catch(() => []),
      sparql(`SELECT ?item WHERE { ?item wdt:P1435 wd:Q9259; wdt:P17 ${C} . }`, 15_000).catch(() => []),
      sparql(`SELECT ?coord WHERE { ?b wdt:P31 wd:Q40080; wdt:P17 ${C}; wdt:P625 ?coord . } LIMIT 3000`, 25_000).catch(() => []),
      // One small query per kind of natural spot (fast in parallel; one big query takes ~40 s).
      Promise.all(
        Object.entries(SPOT_CLASSES).map(([cls, min]) =>
          sparql(
            `SELECT ?item ?name ?coord ?links ?img ?elev WHERE { ?item wdt:P31 wd:${cls}; wdt:P17 ${C}; wikibase:sitelinks ?links . FILTER(?links >= ${min})
              ?item wdt:P625 ?coord; wdt:P18 ?img; rdfs:label ?name FILTER(lang(?name) = "en") OPTIONAL { ?item wdt:P2044 ?elev } }`,
            20_000,
          )
            .then((r) => r.map((x) => ({ ...x, cls: { value: cls } }) as Record<string, { value: string }>))
            .catch(() => []),
        ),
      ).then((all) => all.flat()),
    ]);
    const classes = new Map<string, Set<string>>();
    for (const r of clsRows) {
      const id = r.item!.value.split("/").pop()!;
      if (!classes.has(id)) classes.set(id, new Set());
      classes.get(id)!.add(r.cls!.value.split("/").pop()!);
    }
    for (const r of whsRows) {
      const id = r.item!.value.split("/").pop()!;
      if (!classes.has(id)) classes.set(id, new Set());
      classes.get(id)!.add("WHS");
    }
    const beaches = beachRows.map((b) => point(b.coord!.value)).filter((p): p is { lat: number; lng: number } => !!p);
    const byItem = new Map<string, Escape & { _cls: Set<string> }>();
    for (const r of rows) {
      const id = r.item!.value.split("/").pop()!;
      const at = point(r.coord!.value);
      if (!at || BROAD.test(r.name!.value)) continue;
      // A whole mountain range ("Rocky Mountains") isn't somewhere you can go; a town called "Blue Mountains" is.
      const clean = r.name!.value.replace(/\s*\([^)]*\)\s*$/, "").trim(); // "Rocky Mountains (Canada)" → "Rocky Mountains"
      if (/\b(Mountains|Range|Ranges|Rockies)$/i.test(clean) && !r.pop) continue;
      let e = byItem.get(id);
      if (!e) {
        const img = file(r.img!.value);
        if (!/\.(jpe?g|png|webp)$/i.test(img)) continue;
        e = {
          id,
          // "Dalhousie (India)" → "Dalhousie", "Agra/Taj Mahal" → "Agra"
          name: r.name!.value.replace(/\s*\([^)]*\)\s*$/, "").split("/")[0]!.trim(),
          lat: at.lat,
          lng: at.lng,
          countryCode: cc,
          elevation: r.elev ? Math.round(Number(r.elev.value)) : undefined,
          population: r.pop ? Number(r.pop.value) : undefined,
          fame: Number(r.links!.value),
          photo: commonsThumb(img, 960),
          moods: [],
          _cls: new Set(),
        };
        byItem.set(id, e);
      }
      for (const c of classes.get(id) ?? []) e._cls.add(c);
      if (r.pop) e.population = Math.max(e.population ?? 0, Number(r.pop.value));
    }

    // Natural spots: only near somewhere people actually travel to (drops remote Arctic lakes).
    const towns = [...byItem.values()];
    for (const r of natRows) {
      const id = r.item!.value.split("/").pop()!;
      const at = point(r.coord!.value);
      const img = file(r.img!.value);
      if (!at || !/\.(jpe?g|png|webp)$/i.test(img)) continue;
      const cls = r.cls!.value;
      const known = byItem.get(id);
      if (known) {
        known._cls.add(cls);
        continue;
      }
      if (!towns.some((t) => km(t, at) < 60)) continue;
      if (/\b(Mountains|Range|Ranges|Rockies)$/i.test(r.name!.value.trim())) continue;
      byItem.set(id, {
        id,
        name: r.name!.value.replace(/\s*\([^)]*\)\s*$/, "").trim(),
        lat: at.lat,
        lng: at.lng,
        countryCode: cc,
        elevation: r.elev ? Math.round(Number(r.elev.value)) : undefined,
        fame: Number(r.links!.value),
        photo: commonsThumb(img, 960),
        moods: [],
        _cls: new Set([cls]),
      });
    }

    const out: Escape[] = [];
    for (const { _cls, ...e } of byItem.values()) {
      const moods = new Set<Mood>();
      for (const c of _cls) for (const m of CLASS_MOOD[c] ?? []) moods.add(m);
      if (_cls.has("WHS")) moods.add("culture");
      // Parks and lakes are filed under country-specific classes ("national park of Canada"): read the name too.
      if (/\b(National|Provincial|State|Regional) Park\b|\bNational Forest\b|\bWildlife Sanctuary\b|\bReserve\b/i.test(e.name)) moods.add("nature");
      if (/\bLakes?\b|\bFalls\b|\bValley\b|\bGorge\b|\bCanyon\b|\bGlacier\b|\bIcefield\b/i.test(e.name)) moods.add("nature");
      if (/\bBeach\b|\bIsland\b|\bBay\b/i.test(e.name)) moods.add("beach");
      if (beaches.some((b) => km(b, e) < 12)) moods.add("beach");
      if ((e.population ?? 0) >= 300_000) moods.add("city"); // city & food
      if ((e.population ?? 0) >= 150_000 && e.fame >= 40) moods.add("culture");
      out.push({ ...e, moods: [...moods] });
    }

    // A town and its park/old-town article often share a spot (Banff + Banff National Park): keep one card,
    // named after the town if there is one, with both of their moods and the higher fame.
    out.sort((a, b) => b.fame - a.fame);
    const kept: Escape[] = [];
    for (const e of out) {
      const first = (n: string) => n.split(/[\s,]/)[0]!.toLowerCase();
      // Same spot, or "Jasper" + "Jasper National Park" a few km apart: one card.
      const twin = kept.find(
        (k) =>
          km(k, e) < 3 ||
          (km(k, e) < 15 && k.name.toLowerCase() === e.name.toLowerCase()) || // "Lake Louise" the village + the lake
          (km(k, e) < 40 && first(k.name) === first(e.name) && /\bPark\b/i.test(k.name + e.name)),
      );
      if (!twin) {
        kept.push(e);
        continue;
      }
      twin.moods = [...new Set([...twin.moods, ...e.moods])];
      twin.elevation ??= e.elevation;
      if (e.population && !twin.population) {
        twin.name = e.name;
        twin.population = e.population;
        twin.lat = e.lat;
        twin.lng = e.lng;
      }
    }

    return { escapes: kept, ok: true };
  });
  if (!base.escapes.length) return [];

  // Mountains = the land around rises 500 m+ (terrain relief), not just "high up" (Alberta's prairie is ~1,000 m).
  // Surveyed per 1°×1° region around you (cached 3 months each); nobody waits more than ~5 s for it.
  // Everything within road-trip range of you (even small spots), plus the country's best-known places to fly to.
  const list = near ? base.escapes.filter((e, i) => i < 700 || km(e, near) < 650) : base.escapes.slice(0, 900);
  const closeBy = near ? list.filter((e) => km(e, near) < 600) : [];
  const [relief, roads] = await Promise.all([
    reliefAround(cc, list, near, 5000),
    near ? roadTimes(near, closeBy, cc, 6000) : Promise.resolve({} as Record<string, [number, number] | null>),
  ]);
  return list.map((e) => {
    const m = new Set(e.moods);
    const r = relief[e.id];
    const mountain = r !== null && r !== undefined ? r >= 500 : (e.elevation ?? 0) >= 1500 || ((e.elevation ?? 0) >= 1000 && SLOW_HILLS.has(cc));
    if (mountain) m.add("mountains");
    const road = roads[e.id];
    // -1 = the router found no road there
    const extra = road === undefined ? {} : road === null ? { roadH: -1 } : { roadH: Math.round(road[0] * 100) / 100, roadKm: road[1] };
    return { ...e, moods: [...m], ...extra };
  });
}

/** Countries whose 1,000 m+ towns are almost always hill stations (no high plains), for the altitude fallback. */
const SLOW_HILLS = new Set(["IN", "NP", "PK", "LK", "BT"]);

const cellJobs = new Map<string, Promise<Record<string, number | null>>>();
/** Terrain relief for every place in the 1°×1° regions within ~1,000 km of you (or the best-known places). */
async function reliefAround(cc: string, escapes: Escape[], near: { lat: number; lng: number } | undefined, budgetMs: number): Promise<Record<string, number | null>> {
  const ready: Record<string, number | null> = {};
  const cand = near ? escapes.filter((e) => km(e, near) < 1000) : escapes.slice(0, 200);
  const cellOf = (e: { lat: number; lng: number }) => `${Math.floor(e.lat)},${Math.floor(e.lng)}`;
  const cells = [...new Set(cand.map(cellOf))].sort((a, b) => {
    if (!near) return 0;
    const [la, lo] = a.split(",").map(Number) as [number, number];
    const [lb, lp] = b.split(",").map(Number) as [number, number];
    return km({ lat: la + 0.5, lng: lo + 0.5 }, near) - km({ lat: lb + 0.5, lng: lp + 0.5 }, near);
  });
  const jobs = mapLimit(cells, 2, (cell) => {
    const key = `${cc}:${cell}`;
    let job = cellJobs.get(key);
    if (!job) {
      const list = escapes.filter((e) => cellOf(e) === cell);
      job = cached<{ map: Record<string, number | null>; ok: boolean }>(
        `discover:relief:cell:v2:${key}`,
        { ttl: 90 * DAY, keep: (v) => !!v && (v as { ok?: boolean }).ok === true },
        async () => {
          const { relief, ok } = await reliefOf(list);
          return { map: Object.fromEntries(list.map((e, i) => [e.id, relief[i] ?? null])), ok };
        },
      )
        .then((v) => v.map)
        .catch(() => ({}))
        .finally(() => setTimeout(() => cellJobs.delete(key), 60_000));
      cellJobs.set(key, job);
    }
    void job.then((m) => Object.assign(ready, m)); // every region counts as soon as it's done
    return job;
  });
  // Use whatever regions are ready within the budget; the rest finish in the background for next time.
  await Promise.race([jobs, new Promise((r) => setTimeout(r, budgetMs))]);
  return { ...ready };
}
