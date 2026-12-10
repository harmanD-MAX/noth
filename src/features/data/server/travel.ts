import "server-only";
import { z } from "zod";
import { cached, DAY, HOUR } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";
import { haversineKm } from "@/lib/geo";
import type { Airport, FlightOffer, FlightsResult } from "../types";
import { sparql } from "./wiki";

/**
 * Travelpayouts / Aviasales.
 *  - Airport autocomplete + nearest-city lookup are public (no token).
 *  - Fare data needs TRAVELPAYOUTS_TOKEN (free partner signup). Without it we still return
 *    working search deep links, never fake prices.
 */

const Places2 = z.array(
  z.object({
    type: z.string(),
    code: z.string(),
    name: z.string().nullish(),
    city_name: z.string().nullish(),
    country_code: z.string().nullish(),
    coordinates: z.object({ lat: z.number(), lon: z.number() }).nullish(),
    main_airport_name: z.string().nullish(),
  }),
);

/**
 * Airports matching a typed term. Travelpayouts' airport index misses some smaller airports
 * (e.g. "Amritsar" → ATQ only exists as a *city* entry), so when it comes back empty we search
 * cities and resolve each to its real airport by location (Wikidata IATA codes).
 */
export async function searchAirports(term: string): Promise<Airport[]> {
  const q = term.trim().slice(0, 60);
  if (q.length < 2) return [];
  return cached(`tp:airports:v3:${q.toLowerCase()}`, { ttl: 30 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async (): Promise<Airport[]> => {
    const direct = await tpPlaces(q, "airport").catch(() => [] as Airport[]);
    if (direct.length) return direct;
    const cities = (await tpPlaces(q, "city").catch(() => [] as Airport[])).slice(0, 3);
    const out: Airport[] = [];
    for (const c of cities) {
      const a = await airportByLocation(c.lat, c.lng, 60).catch(() => null);
      if (a && !out.some((x) => x.code === a.code)) out.push({ ...a, countryCode: a.countryCode === "XX" ? c.countryCode : a.countryCode });
    }
    return out;
  });
}

async function tpPlaces(q: string, type: "airport" | "city"): Promise<Airport[]> {
  {
    const url = new URL("https://autocomplete.travelpayouts.com/places2");
    url.searchParams.set("term", q);
    url.searchParams.set("locale", "en");
    url.searchParams.append("types[]", type);
    const res = await fetchJson(url.toString(), Places2, { source: "travelpayouts", timeoutMs: 6000 });
    const out: Airport[] = [];
    const seen = new Set<string>();
    for (const p of res) {
      if (p.type !== type || !p.coordinates || !p.country_code || p.code.length !== 3 || seen.has(p.code)) continue;
      if (/heliport|air ?base|military/i.test(p.name ?? "")) continue;
      seen.add(p.code);
      out.push({
        code: p.code,
        name: p.name ?? p.code,
        city: p.city_name ?? p.name ?? p.code,
        countryCode: p.country_code,
        lat: p.coordinates.lat,
        lng: p.coordinates.lon,
      });
    }
    return out.slice(0, 8);
  }
}

/**
 * Best airport for a destination: name search first (Travelpayouts), then the nearest airport with an
 * IATA code by location (Wikidata) — needed for regions like "Ladakh" whose name isn't an airport city.
 */
export async function nearestAirport(name: string, lat: number, lng: number): Promise<Airport | null> {
  // Name search can be fuzzy ("Lisbon" also matches Lyon), so only trust airports that are actually nearby.
  const byName = (await searchAirports(name).catch(() => []))
    .map((a) => ({ a, d: haversineKm({ lat, lng }, a) }))
    .filter((x) => x.d < 150)
    .sort((x, y) => x.d - y.d);
  if (byName[0]) return byName[0].a;
  return airportByLocation(lat, lng).catch(() => null);
}

export async function airportByLocation(lat: number, lng: number, radiusKm = 250): Promise<Airport | null> {
  return cached(`wd:airport:v4:${radiusKm}:${lat.toFixed(2)},${lng.toFixed(2)}`, { ttl: 60 * DAY, keep: (v) => v !== null }, async () => {
    const rows = await sparql(
      `SELECT ?item ?iata ?label ?city ?dist ?links ?lat ?lon WHERE {
        SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${radiusKm}" . bd:serviceParam wikibase:distance ?dist }
        ?item wdt:P238 ?iata ; wdt:P31/wdt:P279* wd:Q1248784 ; wikibase:sitelinks ?links .
        FILTER(?links >= 5)
        ?item rdfs:label ?label FILTER(LANG(?label) = "en")
        OPTIONAL { ?item wdt:P931 ?c . ?c rdfs:label ?city FILTER(LANG(?city) = "en") }
        BIND(geof:latitude(?loc) AS ?lat) BIND(geof:longitude(?loc) AS ?lon)
      } ORDER BY ?dist LIMIT 8`,
      15_000,
    );
    // Not just the closest: a big, well-connected airport a little further away beats a tiny one next door
    // (Gurdaspur → Amritsar, not Pathankot). Size ≈ how widely the airport is documented (sitelinks);
    // every ~60 km further costs as much as being half the size.
    const score = (r: (typeof rows)[number]) => Math.log2(Number(r.links?.value ?? 1)) - Number(r.dist?.value ?? 0) / 60;
    const b = [...rows].sort((x, y) => score(y) - score(x))[0];
    if (!b?.iata || !/^[A-Z]{3}$/.test(b.iata.value)) return null;
    // Prefer the airport's own code in Travelpayouts (gives the city code fares are filed under).
    const tp = (await tpPlaces(b.iata.value, "airport").catch(() => [] as Airport[])).find((a) => a.code === b.iata!.value);
    return (
      tp ?? {
        code: b.iata.value,
        name: b.label!.value,
        city: b.city?.value ?? b.label!.value,
        countryCode: "XX",
        lat: Number(b.lat!.value),
        lng: Number(b.lon!.value),
      }
    );
  });
}

const WhereAmI = z.object({
  iata: z.string().length(3),
  name: z.string(),
  country_code: z.string().nullish(),
  coordinates: z.string().nullish(),
});

const LOCAL_IP = /^(127\.|::1$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd]|fe80:|local)/i;

/** Nearest city with an airport for the requesting IP (no token). */
export async function whereAmI(ip: string | null): Promise<Airport | null> {
  return cached(`tp:whereami:v2:${ip ?? "self"}`, { ttl: 1 * DAY }, async () => {
    const url = new URL("https://www.travelpayouts.com/whereami");
    url.searchParams.set("locale", "en");
    if (ip && !LOCAL_IP.test(ip)) url.searchParams.set("ip", ip);
    const r = await fetchJson(url.toString(), WhereAmI, { source: "travelpayouts", timeoutMs: 5000 }).catch(() => null);
    if (!r) return null;
    const [lon, lat] = (r.coordinates ?? "0:0").split(":").map(Number) as [number, number];
    // whereami gives a CITY code ("YEA" = all Edmonton airports): use the city's real main airport (YEG).
    const real = lat || lon ? await airportByLocation(lat, lon, 80).catch(() => null) : null;
    if (real) return { ...real, city: r.name, countryCode: r.country_code ?? real.countryCode };
    return { code: r.iata, name: `${r.name} (all airports)`, city: r.name, countryCode: r.country_code ?? "XX", lat, lng: lon };
  });
}

const PricesForDates = z.object({
  success: z.boolean(),
  data: z.array(
    z.object({
      origin: z.string(),
      destination: z.string(),
      price: z.number(),
      airline: z.string(),
      departure_at: z.string(),
      return_at: z.string().nullish(),
      transfers: z.number(),
      return_transfers: z.number().nullish(),
      duration: z.number().nullish(),
      link: z.string(),
    }),
  ),
});

function ymd(d: string) {
  return d.replaceAll("-", "");
}

/**
 * Deep links that open each site's own live search for these exact dates — always work, no token.
 * Indian OTAs are included when the trip touches India.
 */
export function flightSearchLinks(origin: string, dest: string, depart: string, ret: string, pax: number, india = false) {
  const [, dm, dd] = depart.split("-");
  const [, rm, rd] = ret.split("-");
  const ddmm = `${dd}${dm}`;
  const rdmm = `${rd}${rm}`;
  const o = origin.toLowerCase();
  const t = dest.toLowerCase();
  const links = [
    // Top 3 flight partners on Travelpayouts for Noth: Trip.com (1–5.5%, long cookie), Aviasales
    // (our fare data deep-links straight to the exact itinerary), Kiwi.com (virtual interlining, cheap long-haul).
    { site: "Trip.com", url: `https://www.trip.com/flights/showfarefirst?dcity=${o}&acity=${t}&ddate=${depart}&rdate=${ret}&triptype=rt&class=y&quantity=${pax}` },
    { site: "Aviasales", url: `https://www.aviasales.com/search/${origin}${ddmm}${dest}${rdmm}${pax}` },
    { site: "Kiwi.com", url: `https://www.kiwi.com/en/search/results/${o}/${t}/${depart}/${ret}?adults=${pax}` },
  ];
  void india; // Indian OTAs removed: no clear revenue-share programme worth sending traffic to
  return links;
}

function aviasalesLink(path: string, marker?: string): string {
  const base = `https://www.aviasales.com${path}`;
  if (!marker) return base;
  return `${base}${path.includes("?") ? "&" : "?"}marker=${encodeURIComponent(marker)}`;
}

/**
 * Fares from your airport; if nobody has searched that route lately (no saved fares), the same trip
 * from the bigger airports within ~450 km, clearly labelled ("from Calgary · 300 km").
 */
export async function flights(origin: string, dest: string, depart: string, ret: string, currency: string, pax: number, india = false): Promise<FlightsResult> {
  const own = await flightsFrom(origin, dest, depart, ret, currency, pax, india);
  if (own.status !== "ok" || own.offers.length) return own;
  const originMatches = await searchAirports(origin).catch(() => []);
  const home = originMatches.find((a) => a.code === origin) ?? originMatches[0];
  if (!home) return own;
  const alts = (await nearbyAirports(home.lat, home.lng).catch(() => [])).filter((a) => a.code !== origin && a.code !== dest).slice(0, 3);
  const found: FlightOffer[] = [];
  for (const a of alts) {
    const r = await flightsFrom(a.code, dest, depart, ret, currency, pax, india).catch(() => null);
    for (const o of r?.offers ?? []) found.push({ ...o, fromAlt: { code: a.code, city: a.city, km: Math.round(haversineKm(home, a)) } });
    if (found.length >= 6) break;
  }
  found.sort((a, b) => (a.offDays ?? 0) - (b.offDays ?? 0) || a.price - b.price);
  return { ...own, offers: found.slice(0, 12) };
}

/** Bigger airports (well-documented on Wikipedia) within ~450 km, nearest first. */
async function nearbyAirports(lat: number, lng: number): Promise<Airport[]> {
  return cached(`wd:airports-near:v1:${lat.toFixed(1)},${lng.toFixed(1)}`, { ttl: 60 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    const rows = await sparql(
      `SELECT ?iata ?label ?city ?dist ?lat ?lon ?links WHERE {
        SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "450" . bd:serviceParam wikibase:distance ?dist }
        ?item wdt:P238 ?iata ; wdt:P31/wdt:P279* wd:Q1248784 ; wikibase:sitelinks ?links .
        FILTER(?links >= 20)
        ?item rdfs:label ?label FILTER(LANG(?label) = "en")
        OPTIONAL { ?item wdt:P931 ?c . ?c rdfs:label ?city FILTER(LANG(?city) = "en") }
        BIND(geof:latitude(?loc) AS ?lat) BIND(geof:longitude(?loc) AS ?lon)
      } ORDER BY ?dist LIMIT 8`,
      15_000,
    );
    const seen = new Set<string>();
    return rows.flatMap((b) => {
      const code = b.iata?.value;
      if (!code || !/^[A-Z]{3}$/.test(code) || seen.has(code)) return [];
      seen.add(code);
      return [{ code, name: b.label!.value, city: b.city?.value ?? b.label!.value, countryCode: "XX", lat: Number(b.lat!.value), lng: Number(b.lon!.value) }];
    });
  });
}

async function flightsFrom(
  origin: string,
  dest: string,
  depart: string,
  ret: string,
  currency: string,
  pax: number,
  india = false,
): Promise<FlightsResult> {
  const searchLinks = flightSearchLinks(origin, dest, depart, ret, pax, india);
  const token = process.env.TRAVELPAYOUTS_TOKEN;
  if (!token) return { status: "needs_token", offers: [], searchLinks };

  const marker = process.env.TRAVELPAYOUTS_MARKER;
  try {
    const data = await cached(`tp:prices:v2:${origin}:${dest}:${depart.slice(0, 7)}:${ret.slice(0, 7)}:${currency}`, { ttl: 3 * HOUR }, async () => {
      const url = new URL("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
      Object.entries({
        origin,
        destination: dest,
        departure_at: depart.slice(0, 7),
        return_at: ret.slice(0, 7),
        currency: currency.toLowerCase(),
        sorting: "price",
        direct: "false",
        limit: "30",
        token,
      }).forEach(([k, v]) => url.searchParams.set(k, v));
      return (await fetchJson(url.toString(), PricesForDates, { source: "travelpayouts", timeoutMs: 8000 })).data;
    });
    // Long-haul round trips are often missing from the fare cache while one-ways exist: pair them up.
    if (!data.length) {
      const oneWay = (from: string, to: string, day: string) =>
        cached(`tp:oneway:v1:${from}:${to}:${day.slice(0, 7)}:${currency}`, { ttl: 3 * HOUR }, async () => {
          const url = new URL("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
          Object.entries({ origin: from, destination: to, departure_at: day.slice(0, 7), currency: currency.toLowerCase(), sorting: "price", limit: "30", token }).forEach(([k, v]) =>
            url.searchParams.set(k, v),
          );
          return (await fetchJson(url.toString(), PricesForDates, { source: "travelpayouts", timeoutMs: 8000 })).data;
        });
      const [outs, backs] = await Promise.all([oneWay(origin, dest, depart), oneWay(dest, origin, ret)]);
      const near = <T extends { departure_at: string; price: number }>(xs: T[], day: string) =>
        [...xs].sort((a, b) => dayGap(a.departure_at, day) - dayGap(b.departure_at, day) || a.price - b.price).slice(0, 4);
      const combos: FlightOffer[] = [];
      for (const o of near(outs, depart))
        for (const b of near(backs, ret)) {
          if (b.departure_at <= o.departure_at) continue;
          combos.push({
            departAt: o.departure_at,
            returnAt: b.departure_at,
            price: (o.price + b.price) * pax,
            currency: currency.toUpperCase(),
            airline: o.airline,
            transfers: o.transfers,
            returnTransfers: b.transfers,
            durationMin: o.duration ?? undefined,
            origin: o.origin,
            destination: o.destination,
            link: aviasalesLink(o.link, marker),
            offDays: dayGap(o.departure_at, depart) + dayGap(b.departure_at, ret),
            twoOneWays: true,
          });
        }
      combos.sort((a, b) => (a.offDays ?? 0) - (b.offDays ?? 0) || a.price - b.price);
      if (!combos.length) {
        // Only the outbound leg has recent fares: show those as one-way prices (clearly labelled).
        for (const o of near(outs, depart))
          combos.push({
            departAt: o.departure_at,
            price: o.price * pax,
            currency: currency.toUpperCase(),
            airline: o.airline,
            transfers: o.transfers,
            durationMin: o.duration ?? undefined,
            origin: o.origin,
            destination: o.destination,
            link: aviasalesLink(o.link, marker),
            offDays: dayGap(o.departure_at, depart),
          });
      }
      return { status: "ok", offers: combos.slice(0, 12), searchLinks };
    }
    const offers: FlightOffer[] = data.map((d) => ({
      departAt: d.departure_at,
      returnAt: d.return_at ?? undefined,
      price: d.price * pax,
      currency: currency.toUpperCase(),
      airline: d.airline,
      transfers: d.transfers,
      returnTransfers: d.return_transfers ?? undefined,
      durationMin: d.duration ?? undefined,
      origin: d.origin,
      destination: d.destination,
      link: aviasalesLink(d.link, marker),
      offDays: dayGap(d.departure_at, depart) + (d.return_at ? dayGap(d.return_at, ret) : 0),
    }));
    // The fare cache covers the whole month: your exact dates first, then the nearest, cheapest within each.
    offers.sort((a, b) => (a.offDays ?? 0) - (b.offDays ?? 0) || a.price - b.price);
    return { status: "ok", offers, searchLinks };
  } catch {
    return { status: "unavailable", offers: [], searchLinks };
  }
}

function dayGap(iso: string, day: string): number {
  return Math.abs(Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(day)) / 86_400_000));
}

/* ---------------- FX (ECB via Frankfurter) ---------------- */

const Fx = z.object({ base: z.string(), date: z.string(), rates: z.record(z.number()) });

export async function fxFromUsd(): Promise<{ date: string; rates: Record<string, number> }> {
  return cached("fx:usd:v1", { ttl: 6 * HOUR }, async () => {
    const r = await fetchJson("https://api.frankfurter.dev/v1/latest?base=USD", Fx, { source: "frankfurter", timeoutMs: 6000 });
    return { date: r.date, rates: { ...r.rates, USD: 1 } };
  });
}

/**
 * Is there a flight between two airports at all (any date, either direction, direct or with stops)?
 * Uses the same fare cache as the flight search: if travellers have found fares for this route recently,
 * it's a real connection. Cached for two weeks. null = can't tell (no token / service down).
 */
export async function hasFlightRoute(origin: string, dest: string): Promise<boolean | null> {
  const token = process.env.TRAVELPAYOUTS_TOKEN;
  if (!token || origin === dest) return origin === dest ? false : null;
  const [a, b] = [origin, dest].sort();
  return cached<boolean | null>(`tp:route:v1:${a}:${b}`, { ttl: 14 * 24 * HOUR, keep: (v) => typeof v === "boolean" }, async () => {
    const ask = async (from: string, to: string) => {
      const url = new URL("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
      Object.entries({ origin: from, destination: to, sorting: "price", limit: "1", one_way: "true", token }).forEach(([k, v]) => url.searchParams.set(k, v));
      return (await fetchJson(url.toString(), PricesForDates, { source: "travelpayouts", timeoutMs: 8000 })).data.length > 0;
    };
    try {
      return (await ask(origin, dest)) || (await ask(dest, origin));
    } catch {
      return null;
    }
  });
}
