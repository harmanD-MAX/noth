import "server-only";
import { z } from "zod";
import { cached, DAY, HOUR } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";

/**
 * Getting between two stops that are too far to walk:
 *  - drive: OSRM car profile (routing.openstreetmap.de) → real road distance + time
 *  - transit: Transitous (transitous.org, community MOTIS over public GTFS feeds) → next departures,
 *    lines, stops, transfers, agency fare page. Coverage varies by country; empty = no feed.
 * Both free, both fair-use → cached.
 */

function haversine(a: [number, number], b: [number, number]): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const s = Math.sin(r(b[1] - a[1]) / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(r(b[0] - a[0]) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s)));
}

export interface DriveInfo {
  km: number;
  minutes: number;
}

export interface TransitStep {
  mode: string; // BUS | SUBWAY | METRO | RAIL | TRAM | FERRY | ...
  line: string;
  color?: string;
  headsign?: string;
  fromStop: string;
  departAt: string; // ISO UTC
  minutes: number;
}

export interface TransitOption {
  /** total ticket price when the feed publishes fares (GTFS Fares v2) */
  fare?: { amount: number; currency: string };
  minutes: number;
  transfers: number;
  departAt: string;
  arriveAt: string;
  walkMinutes: number;
  steps: TransitStep[];
}

export interface TransitInfo {
  /** timetable data exists, but no bus/train beats going direct for this hop */
  directIsFaster?: boolean;
  tz?: string;
  options: TransitOption[];
  fareUrl?: string;
}

const Osrm = z.object({
  code: z.string(),
  routes: z.array(z.object({ distance: z.number(), duration: z.number() })),
});

export async function drive(from: [number, number], to: [number, number]): Promise<DriveInfo | null> {
  const coords = `${from[0].toFixed(5)},${from[1].toFixed(5)};${to[0].toFixed(5)},${to[1].toFixed(5)}`;
  return cached(`osrm:car:v2:${coords}`, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
    const r = await fetchJson(`https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=false`, Osrm, {
      source: "osrm",
      timeoutMs: 8000,
    }).catch(() => null);
    const route = r?.code === "Ok" ? r.routes[0] : undefined;
    if (!route) return null;
    // Sanity: a point inside a lake or across a closed border can snap to an absurd detour. Reject those.
    const straightKm = haversine(from, to);
    if (straightKm > 5 && route.distance / 1000 > straightKm * 4) return null;
    return { km: Math.round(route.distance / 100) / 10, minutes: Math.max(1, Math.round(route.duration / 60)) };
  });
}

const Place = z.object({ name: z.string(), tz: z.string().optional(), departure: z.string().optional() });
const Leg = z.object({
  mode: z.string(),
  duration: z.number(),
  startTime: z.string(),
  from: Place,
  headsign: z.string().optional(),
  routeShortName: z.string().optional(),
  routeLongName: z.string().optional(),
  displayName: z.string().optional(),
  routeColor: z.string().optional(),
  agencyFareUrl: z.string().optional(),
});
const Product = z.object({ amount: z.number(), currency: z.string() }).passthrough();
const FareTransfer = z
  .object({
    transferProducts: z.array(Product).optional(),
    effectiveFareLegProducts: z.array(z.array(z.array(Product).or(Product))).optional(),
  })
  .passthrough();
const Plan = z.object({
  direct: z.array(z.unknown()).optional(),
  itineraries: z.array(
    z.object({
      duration: z.number(),
      startTime: z.string(),
      endTime: z.string(),
      transfers: z.number(),
      legs: z.array(Leg),
      fareTransfers: z.array(FareTransfer).optional(),
    }),
  ),
});

/** Cheapest published fare for an itinerary, or undefined when the feed has no fare data. */
function fareOf(fts: z.infer<typeof FareTransfer>[] | undefined): { amount: number; currency: string } | undefined {
  if (!fts?.length) return undefined;
  let total = 0;
  let currency: string | undefined;
  for (const ft of fts) {
    const pick = (ps: Array<{ amount: number; currency: string }>) => ps.reduce<{ amount: number; currency: string } | null>((m, p) => (!m || p.amount < m.amount ? p : m), null);
    const direct = ft.transferProducts?.length ? pick(ft.transferProducts) : null;
    if (direct) {
      total += direct.amount;
      currency ??= direct.currency;
      continue;
    }
    for (const legGroup of ft.effectiveFareLegProducts ?? []) {
      const flat = legGroup.flat() as Array<{ amount: number; currency: string }>;
      const p = pick(flat);
      if (!p) return undefined; // a leg without a price → don't show a misleading partial total
      total += p.amount;
      currency ??= p.currency;
    }
  }
  return currency && total > 0 ? { amount: Math.round(total * 100) / 100, currency } : undefined;
}

async function transitAt(from: [number, number], to: [number, number], timeIso: string): Promise<TransitInfo> {
  const key = `transitous:v3:${from.map((n) => n.toFixed(4))}:${to.map((n) => n.toFixed(4))}:${timeIso.slice(0, 13)}`;
  return cached(key, { ttl: 12 * HOUR }, async () => {
    const url = new URL("https://api.transitous.org/api/v1/plan");
    url.searchParams.set("fromPlace", `${from[1]},${from[0]}`);
    url.searchParams.set("toPlace", `${to[1]},${to[0]}`);
    url.searchParams.set("time", timeIso);
    url.searchParams.set("numItineraries", "3");
    url.searchParams.set("withFares", "true");
    const r = await fetchJson(url.toString(), Plan, { source: "transitous", timeoutMs: 9000 }).catch(() => null);
    if (!r) return { options: [] };

    let tz: string | undefined;
    let fareUrl: string | undefined;
    const options: TransitOption[] = [];
    for (const it of r.itineraries) {
      const ride = it.legs.filter((l) => l.mode !== "WALK");
      if (!ride.length) continue; // walking-only "itinerary" — not useful here
      tz ??= it.legs.find((l) => l.from.tz)?.from.tz;
      fareUrl ??= ride.find((l) => l.agencyFareUrl)?.agencyFareUrl || undefined;
      options.push({
        fare: fareOf(it.fareTransfers),
        minutes: Math.round(it.duration / 60),
        transfers: it.transfers,
        departAt: it.startTime,
        arriveAt: it.endTime,
        walkMinutes: Math.round(it.legs.filter((l) => l.mode === "WALK").reduce((a, l) => a + l.duration, 0) / 60),
        steps: ride.map((l) => ({
          mode: l.mode,
          line: l.routeShortName || l.displayName || l.routeLongName || l.mode,
          color: l.routeColor ? `#${l.routeColor}` : undefined,
          headsign: l.headsign,
          fromStop: l.from.name,
          departAt: l.from.departure ?? l.startTime,
          minutes: Math.round(l.duration / 60),
        })),
      });
    }
    options.sort((a, b) => a.departAt.localeCompare(b.departAt));
    return { tz, options: options.slice(0, 3), fareUrl, directIsFaster: !options.length && (r.direct?.length ?? 0) > 0 };
  });
}

/**
 * Departures around a *local* clock time. We first guess the UTC offset from longitude, then — once
 * Transitous tells us the real time zone — re-ask with the exact offset if the guess was off.
 */
export async function transit(from: [number, number], to: [number, number], date: string, localHour: number): Promise<TransitInfo> {
  const guess = approxUtc(date, localHour, from[0]);
  const first = await transitAt(from, to, guess);
  if (!first.tz) return first;
  const exact = utcFor(date, localHour, first.tz);
  if (!exact || Math.abs(Date.parse(exact) - Date.parse(guess)) < 30 * 60_000) return first;
  const second = await transitAt(from, to, exact);
  return second.options.length ? second : first;
}

/** UTC ISO for a local wall-clock time in an IANA zone. */
function utcFor(date: string, localHour: number, tz: string): string | null {
  try {
    const base = new Date(`${date}T00:00:00Z`);
    base.setUTCMinutes(Math.round(localHour * 60));
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(base);
    const off = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const m = off.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    const mins = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
    return new Date(base.getTime() - mins * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  } catch {
    return null;
  }
}

/** Rough local→UTC so "9:30 local" asks for morning departures before we know the exact time zone. */
export function approxUtc(date: string, localHour: number, lng: number): string {
  const offsetH = Math.round(lng / 15);
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMinutes(Math.round((localHour - offsetH) * 60));
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

const Table = z.object({
  code: z.string(),
  durations: z.array(z.array(z.number().nullable())),
  destinations: z.array(z.object({ location: z.tuple([z.number(), z.number()]) })),
});

/**
 * Big features (a lake, a valley) have one point at their centre — Pangong Tso's sits mid-lake by the border,
 * where the nearest road is on the far side (a 2,100 km "route"). Probe points between the feature and the hub,
 * let OSRM snap each to a road, and keep the fastest-to-reach one within 15 km of the feature.
 */
export async function reachablePoint(poi: [number, number], hub: [number, number]): Promise<[number, number] | null> {
  const key = `osrm:reach:v1:${poi.map((n) => n.toFixed(3))}:${hub.map((n) => n.toFixed(2))}`;
  return cached(key, { ttl: 60 * DAY, keep: (v) => v !== null }, async () => {
    const cands: Array<[number, number]> = [];
    for (const f of [0, 0.05, 0.1, 0.15]) {
      for (const dLat of [-0.08, 0, 0.08]) {
        cands.push([poi[0] + (hub[0] - poi[0]) * f, poi[1] + (hub[1] - poi[1]) * f + dLat]);
      }
    }
    const coords = [hub, ...cands].map(([x, y]) => `${x.toFixed(5)},${y.toFixed(5)}`).join(";");
    const t = await fetchJson(`https://routing.openstreetmap.de/routed-car/table/v1/driving/${coords}?sources=0`, Table, {
      source: "osrm",
      timeoutMs: 12_000,
    }).catch(() => null);
    if (!t || t.code !== "Ok") return null;
    let best: { loc: [number, number]; dur: number } | null = null;
    t.destinations.slice(1).forEach((d, i) => {
      const dur = t.durations[0]?.[i + 1];
      if (dur == null || haversine(poi, d.location) > 15) return;
      if (!best || dur < best.dur) best = { loc: d.location, dur };
    });
    return best ? (best as { loc: [number, number] }).loc : null;
  });
}
