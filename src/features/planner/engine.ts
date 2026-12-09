import { centroid, haversineKm, legMinutes, type LatLng } from "@/lib/geo";
import type { Hotel, Poi, PoiCategory, SiteRate } from "@/features/data/types";

/**
 * Noth planning engine — deterministic, zero AI. Same input → same plan.
 *
 *  1. score    sights by fame (Wikipedia editions) × vibe affinity
 *  2. select   enough sights for the pace (stops/day × days), spatially de-duplicated
 *  3. cluster  into days: capacitated k-means, farthest-point init seeded by the #1 sight
 *  4. order    each day: nearest-neighbour from the stay, then 2-opt
 *  5. eat      lunch near the route's midpoint, dinner near the last stop (distinct places)
 *  6. stays    rank hotels by true total vs. daily commute minutes to the plan
 */

export interface PlanPrefs {
  pace: number; // 1..5
  budget: number; // 1..4
  vibe: number; // 0..100 chill → adventure
}

export interface PlanStop {
  poi: Poi;
  /** minutes from the previous stop (or from the stay for the first stop) */
  legMin: number;
  legMode: "walk" | "ride";
  legKm: number;
  /** arrive = landing at the airport · hotel = start/check-in · return = back to the hotel */
  slot: "arrive" | "hotel" | "sight" | "lunch" | "dinner" | "return";
  /** planned arrival, minutes after midnight (local) */
  at: number;
  /** planned time spent here */
  stayMin: number;
  /** that day's opening hours, when known (from OpenStreetMap) */
  hours?: [number, number];
}

export interface DayPlan {
  index: number;
  stops: PlanStop[];
  center: LatLng;
  totalKm: number;
  movingMin: number;
  /** km from the base/centre to this day's first stop; > 40 suggests sleeping near the area */
  fromBaseKm: number;
  /** where the day starts (your stay, the centre, or last night's stop on a road trip) */
  start: LatLng;
  continuesFromLastNight: boolean;
  /** end of day is far from base → sleep near here */
  overnightNear?: { name: string; km: number };
}

export const DAY_COLORS = ["#E8542B", "#2F6FEB", "#08A85B", "#C2410C", "#7C5CDB", "#0E9AA7", "#D6336C", "#8A6D1F"];

/** Stops (sights) per day for the Pace dial. */
export function stopsPerDay(pace: number): number {
  return [2, 3, 4, 5, 6][Math.min(4, Math.max(0, pace - 1))]!;
}

/* ---------- 1. scoring ---------- */

/** How much each category suits the vibe (0 chill … 100 adventure). */
function affinity(cat: PoiCategory, vibe: number): number {
  const v = vibe / 100;
  switch (cat) {
    case "nature":
      return 0.75 + 0.5 * v; // adventure loves the outdoors
    case "culture":
      return 1.15 - 0.4 * v; // chill favours museums & churches
    case "landmark":
      return 1.0;
    default:
      return 0.6;
  }
}

function score(p: Poi, vibe: number): number {
  return (0.25 + p.popularity) * affinity(p.category, vibe);
}

/* ---------- 2. selection ---------- */

function selectSights(sights: Poi[], want: number, vibe: number): Poi[] {
  const ranked = [...sights].sort((a, b) => score(b, vibe) - score(a, vibe) || a.id.localeCompare(b.id));
  const picked: Poi[] = [];
  for (const p of ranked) {
    // Skip near-duplicates (e.g. "Old Goa" and "Churches of Goa" 200 m apart).
    if (picked.some((q) => haversineKm(p, q) < 0.15)) continue;
    picked.push(p);
    if (picked.length >= want) break;
  }
  return picked;
}

/* ---------- 3. clustering ---------- */

function clusterIntoDays(points: Poi[], days: number, cap: number): Poi[][] {
  const k = Math.max(1, Math.min(days, points.length));
  if (!points.length) return Array.from({ length: days }, () => []);

  // Farthest-point init, seeded by the most important sight (index 0 after selection).
  const centers: LatLng[] = [points[0]!];
  while (centers.length < k) {
    let best = points[0]!;
    let bestD = -1;
    for (const p of points) {
      const d = Math.min(...centers.map((c) => haversineKm(p, c)));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    centers.push(best);
  }

  let groups: Poi[][] = [];
  for (let iter = 0; iter < 12; iter++) {
    groups = centers.map(() => []);
    // Capacitated greedy assignment: most "decided" points first.
    const order = points
      .map((p) => {
        const ds = centers.map((c) => haversineKm(p, c)).sort((a, b) => a - b);
        return { p, regret: (ds[1] ?? ds[0]!) - ds[0]! };
      })
      .sort((a, b) => b.regret - a.regret || a.p.id.localeCompare(b.p.id));
    for (const { p } of order) {
      const byDist = centers.map((c, i) => ({ i, d: haversineKm(p, c) })).sort((a, b) => a.d - b.d);
      const slot = byDist.find(({ i }) => groups[i]!.length < cap) ?? byDist[0]!;
      groups[slot.i]!.push(p);
    }
    const next = groups.map((g, i) => (g.length ? centroid(g) : centers[i]!));
    const moved = next.some((c, i) => haversineKm(c, centers[i]!) > 0.02);
    centers.splice(0, centers.length, ...next);
    if (!moved) break;
  }
  // Pad to the number of days (short trips with few sights get free days).
  while (groups.length < days) groups.push([]);
  return groups;
}

/* ---------- 4. ordering ---------- */

function routeLength(start: LatLng, seq: LatLng[]): number {
  let d = 0;
  let prev = start;
  for (const p of seq) {
    d += haversineKm(prev, p);
    prev = p;
  }
  return d;
}

function orderDay(start: LatLng, pts: Poi[]): Poi[] {
  const left = [...pts];
  const seq: Poi[] = [];
  let cur = start;
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (haversineKm(cur, left[i]!) < haversineKm(cur, left[bi]!)) bi = i;
    cur = left[bi]!;
    seq.push(left.splice(bi, 1)[0]!);
  }
  // 2-opt
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < seq.length - 1; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        const cand = [...seq.slice(0, i), ...seq.slice(i, j + 1).reverse(), ...seq.slice(j + 1)];
        if (routeLength(start, cand) + 1e-9 < routeLength(start, seq)) {
          seq.splice(0, seq.length, ...cand);
          improved = true;
        }
      }
    }
  }
  return seq;
}

/* ---------- 5. meals ---------- */

function nearestFood(at: LatLng, food: Poi[], used: Set<string>, prefer: PoiCategory[], w = -1, clockMin = 0, stayMin = 60): Poi | undefined {
  let best: Poi | undefined;
  let bestS = Infinity;
  for (const f of food) {
    if (used.has(f.id) || !prefer.includes(f.category)) continue;
    if (w >= 0 && f.week) {
      const iv = f.week[w];
      if (!iv || clockMin < iv[0] || clockMin + Math.min(stayMin, 30) > iv[1]) continue;
    }
    // Distance penalised, documented places preferred.
    const s = haversineKm(at, f) - f.popularity * 0.6;
    if (s < bestS) {
      bestS = s;
      best = f;
    }
  }
  return best && haversineKm(at, best) < 3 ? best : undefined;
}

/** Category & fame aware dwell time (viewpoints/bridges are shorter than museums/parks). */
function dwellFor(p: Poi, base: number): number {
  const mult =
    p.category === "nature"
      ? 1.15
      : p.category === "culture"
        ? 0.95 + p.popularity * 0.25
        : p.category === "landmark"
          ? 0.65 + p.popularity * 0.25
          : 1;
  return Math.min(150, Math.max(25, Math.round(base * mult)));
}

/* ---------- region road trips ---------- */

/** En-route features (passes) are stops on the way, not where you spend a day. */
const EN_ROUTE = /\b(pass|la)\b/i;

/** Distance (km) from p to the segment a→b, on a local flat projection (fine at region scale). */
function kmToSegment(p: LatLng, a: LatLng, b: LatLng): number {
  const kx = 111 * Math.cos((a.lat * Math.PI) / 180);
  const ax = 0, ay = 0;
  const bx = (b.lng - a.lng) * kx, by = (b.lat - a.lat) * 111;
  const px = (p.lng - a.lng) * kx, py = (p.lat - a.lat) * 111;
  const len2 = bx * bx + by * by || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / len2));
  return Math.hypot(px - t * bx, py - t * by);
}

/**
 * One famous destination per day (Nubra, Pangong, Tso Moriri…), spatially distinct, plus the best
 * places near it or on the road to it. Days are then ordered as a loop from the hub.
 */
function anchorDays(pool: Poi[], hub: LatLng, nDays: number, cap: number, vibe: number): Poi[][] {
  if (nDays <= 0) return [];
  const anchorScore = (p: Poi) => score(p, vibe) * (EN_ROUTE.test(`${p.name} ${p.description ?? ""}`) ? 0.55 : 1);
  const far = pool.filter((p) => haversineKm(hub, p) > 35).sort((a, b) => anchorScore(b) - anchorScore(a) || a.id.localeCompare(b.id));
  const anchors: Poi[] = [];
  for (const p of far) {
    if (anchors.every((a) => haversineKm(a, p) > 60)) anchors.push(p);
    if (anchors.length >= nDays) break;
  }
  // Loop order from the hub.
  const ordered: Poi[] = [];
  let at: LatLng = hub;
  const left = [...anchors];
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (haversineKm(at, left[i]!) < haversineKm(at, left[bi]!)) bi = i;
    at = left[bi]!;
    ordered.push(left.splice(bi, 1)[0]!);
  }
  const used = new Set(anchors.map((a) => a.id));
  let from: LatLng = hub;
  const days = ordered.map((anchor) => {
    const companions = pool
      .filter((p) => !used.has(p.id) && (haversineKm(anchor, p) <= 35 || kmToSegment(p, from, anchor) <= 15))
      .sort((a, b) => score(b, vibe) - score(a, vibe))
      .slice(0, Math.max(0, cap - 1));
    companions.forEach((c) => used.add(c.id));
    from = anchor;
    return [...companions, anchor];
  });
  while (days.length < nDays) days.push([]);
  return days;
}

/* ---------- public API ---------- */

export interface PlanPlace extends LatLng {
  id: string;
  name: string;
}

/** Synthetic itinerary rows (airport, hotel) reuse the Poi shape so the timeline and map treat them uniformly. */
function placeRow(kind: "apt" | "hotel", p: PlanPlace): Poi {
  return { id: `${kind}:${p.id}`, name: p.name, category: "landmark", lat: p.lat, lng: p.lng, popularity: 0, source: "osm" };
}

export function buildPlan(input: {
  sights: Poi[];
  food: Poi[];
  days: number;
  prefs: PlanPrefs;
  /** your hotel: every day starts and ends here */
  stay?: PlanPlace;
  center: LatLng;
  /** destination airport: day 1 starts with landing here */
  arrival?: PlanPlace;
  /** Region trip (Ladakh, Tuscany…): fewer stops, days chained as a road trip with overnights. */
  region?: boolean;
  /** first day of the trip (YYYY-MM-DD): lets the plan respect opening days/hours */
  startDate?: string;
  /** arrival clock on day 1 (minutes after midnight, default 600 = 10:00) */
  arriveAtMin?: number;
  /** departure clock on last day (minutes after midnight) — keeps final-day sights before heading to airport */
  departAtMin?: number;
  /** hand edits: fixed sights/order per day, own places, day start times */
  edits?: {
    days?: Record<string, string[]>;
    custom?: Array<{ id: string; name: string; lat: number; lng: number }>;
    start?: Record<string, number>;
  };
}): DayPlan[] {
  const { days, prefs, region, stay, arrival } = input;
  const cap = region ? Math.max(2, Math.ceil(stopsPerDay(prefs.pace) / 2)) : stopsPerDay(prefs.pace);
  const base: LatLng = stay ?? input.center;
  // Far places must be famous enough to justify the drive (Pangong yes, a minor pass 140 km away no).
  const pool = region
    ? input.sights.filter((p) => {
        const km = haversineKm(base, p);
        return km <= 200 && (km <= 100 || p.popularity >= 0.8);
      })
    : input.sights;

  /* ----- choose + group sights into days ----- */
  let ordering: Poi[][];
  if (region && days >= 2) {
    const hubDay = selectSights(pool.filter((p) => haversineKm(base, p) <= 25), stopsPerDay(prefs.pace), prefs.vibe);
    const returnDay =
      days >= 3
        ? selectSights(pool.filter((p) => !hubDay.includes(p) && haversineKm(base, p) <= 45), Math.max(2, cap), prefs.vibe)
        : [];
    const middleDays = days - 1 - (days >= 3 ? 1 : 0);
    const taken = new Set([...hubDay, ...returnDay].map((p) => p.id));
    const middle = anchorDays(pool.filter((p) => !taken.has(p.id)), base, middleDays, cap, prefs.vibe);
    ordering = [hubDay, ...middle, ...(days >= 3 ? [returnDay] : [])];
  } else {
    const sights = selectSights(pool, days * cap, prefs.vibe);
    const groups = clusterIntoDays(sights, days, cap);
    // Each day is a loop from the hotel; nearest areas first so day 1 (arrival day) stays close.
    ordering = groups
      .map((g) => ({ g, d: g.length ? haversineKm(base, centroid(g)) : Infinity, s: g.reduce((a, p) => a + score(p, prefs.vibe), 0) }))
      .sort((a, b) => (arrival ? a.d - b.d : b.s - a.s))
      .map((x) => x.g);
  }

  // Never leave a day empty while good sights are still unplanned (e.g. a big city like Delhi).
  if (ordering.some((g) => !g.length)) {
    const planned = new Set(ordering.flat().map((p) => p.id));
    const spare = input.sights.filter((p) => !planned.has(p.id) && haversineKm(base, p) <= (region ? 60 : 30));
    for (let i = 0; i < ordering.length; i++) {
      if (ordering[i]!.length) continue;
      const pick = selectSights(spare.filter((p) => !planned.has(p.id)), cap, prefs.vibe);
      pick.forEach((p) => planned.add(p.id));
      ordering[i] = pick;
    }
  }

  /* ----- your edits win ----- */
  const edits = input.edits;
  const editedDays = new Set(Object.keys(edits?.days ?? {}).map(Number).filter((d) => d >= 0 && d < days));
  if (editedDays.size || edits?.custom?.length) {
    const custom: Poi[] = (edits?.custom ?? []).map((c) => ({ id: c.id, name: c.name, category: "landmark", lat: c.lat, lng: c.lng, popularity: 0.5, source: "osm" }));
    const byId = new Map([...input.sights, ...custom].map((p) => [p.id, p]));
    const pinned = new Set([...editedDays].flatMap((d) => edits!.days![String(d)] ?? []));
    while (ordering.length < days) ordering.push([]);
    ordering = ordering.map((g, i) =>
      editedDays.has(i) ? (edits!.days![String(i)] ?? []).flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])) : g.filter((p) => !pinned.has(p.id)),
    );
  }

  /* ----- opening days: never send you to a museum on the day it's closed ----- */
  const dow = (i: number) => {
    if (!input.startDate) return -1;
    const d = new Date(`${input.startDate}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return (d.getUTCDay() + 6) % 7; // Mon = 0
  };
  const closedOn = (p: Poi, i: number) => {
    const w = dow(i);
    return w >= 0 && !!p.week && p.week[w] === null;
  };
  if (input.startDate) {
    for (let i = 0; i < ordering.length; i++) {
      if (editedDays.has(i)) continue; // your days stay as you set them (the stop shows "closed" instead)
      const closed = ordering[i]!.filter((p) => closedOn(p, i));
      if (!closed.length) continue;
      ordering[i] = ordering[i]!.filter((p) => !closedOn(p, i));
      for (const p of closed) {
        // Nearest other day it's open on (and not yours), with room left; else swap with an open sight.
        const candidates = [...ordering.keys()]
          .filter((j) => j !== i && !editedDays.has(j) && !closedOn(p, j))
          .sort((a, b) => Math.abs(a - i) - Math.abs(b - i));
        const alt = candidates.find((j) => ordering[j]!.length < cap);
        if (alt !== undefined) {
          ordering[alt]!.push(p);
          continue;
        }
        let swapped = false;
        for (const j of candidates) {
          const qi = ordering[j]!.findIndex((q) => !closedOn(q, i));
          if (qi >= 0) {
            const [q] = ordering[j]!.splice(qi, 1, p);
            ordering[i]!.push(q!);
            swapped = true;
            break;
          }
        }
        void swapped;
      }
    }
  }

  /* ----- lay out each day on a clock ----- */
  const used = new Set<string>();
  const sightDwell = [120, 100, 80, 65, 50][prefs.pace - 1] ?? 80;
  let carry: LatLng | null = null; // region: where you slept last night (if not the hotel)

  return ordering.map((g, index) => {
    const stops: PlanStop[] = [];
    let clock = edits?.start?.[String(index)] ?? 9 * 60;
    let prev: LatLng;

    const push = (poi: Poi, slot: PlanStop["slot"], stayMin: number) => {
      const km = haversineKm(prev, poi);
      const leg = km < 0.05 ? { minutes: 0, mode: "walk" as const } : legMinutes(km);
      clock += leg.minutes;
      stops.push({ poi, slot, legKm: Math.round(km * 10) / 10, legMin: leg.minutes, legMode: leg.mode, at: clock, stayMin });
      clock += stayMin;
      prev = poi;
    };

    // Start of day
    const startsAway = region && carry && haversineKm(carry, base) > 40;
    if (index === 0 && arrival) {
      clock = edits?.start?.["0"] ?? input.arriveAtMin ?? 10 * 60; // planned landing (or your chosen start)
      prev = arrival;
      stops.push({ poi: placeRow("apt", arrival), slot: "arrive", legKm: 0, legMin: 0, legMode: "walk", at: clock, stayMin: 30 });
      clock += 30; // bags + exit
      if (stay) push(placeRow("hotel", stay), "hotel", 45); // check in, drop bags
    } else if (startsAway) {
      prev = carry!;
    } else {
      prev = base;
      if (stay) {
        stops.push({ poi: placeRow("hotel", stay), slot: "hotel", legKm: 0, legMin: 0, legMode: "walk", at: clock, stayMin: 0 });
      }
    }
    const dayStart: LatLng = prev;

    // Sights in walking order, lunch around the middle, dinner near the last sight
    // An edited day keeps your order; otherwise walking order.
    const ordered = editedDays.has(index) ? g : orderDay(dayStart, g);
    const w = dow(index);
    // Lunch goes in at lunchtime: before the first sight that would start after 12:30 (window until 15:00).
    let hadLunch = prefs.pace > 4; // "Packed" grabs food on the go
    const tryLunch = () => {
      if (hadLunch || clock < 12 * 60 || clock > 15 * 60) return;
      const lunch = nearestFood(prev, input.food, used, ["food", "cafe"], w, clock, 60);
      hadLunch = true;
      if (lunch) {
        used.add(lunch.id);
        push(lunch, "lunch", 60);
      }
    };
    let sightsDone = 0;
    const isLastDay = index === ordering.length - 1 || ordering.slice(index + 1).every((x) => !x.length);
    const cutoff = isLastDay && input.departAtMin ? Math.min(18.5 * 60, input.departAtMin - 120) : 18.5 * 60;
    // Places with set hours (museums, tickets) go first, while they're open; parks and squares fit around them.
    const withHours = ordered.filter((p) => w >= 0 && p.week?.[w]);
    const sequence = editedDays.has(index) || !withHours.length ? ordered : [...withHours, ...ordered.filter((p) => !withHours.includes(p))];
    sequence.forEach((p) => {
      if (sightsDone > 0 && clock + legMinutes(haversineKm(prev, p)).minutes > cutoff) return; // daylight / departure
      if (clock >= 12.5 * 60) tryLunch();
      const h = w >= 0 ? p.week?.[w] : undefined;
      if (h) {
        const arrive = clock + legMinutes(haversineKm(prev, p)).minutes;
        if (arrive >= h[1] - 30 && !editedDays.has(index)) return; // would arrive as it closes: skip today
        if (arrive < h[0]) clock += h[0] - arrive; // early: wait for opening
      }
      push(p, "sight", dwellFor(p, sightDwell));
      if (h) stops[stops.length - 1]!.hours = h;
      sightsDone++;
    });
    tryLunch();
    const sightStops = stops.filter((x) => x.slot === "sight").map((x) => x.poi);
    const last = sightStops[sightStops.length - 1];
    if (last && (!isLastDay || !input.departAtMin || input.departAtMin >= 20 * 60)) {
      const dinnerClock = Math.max(clock, 19 * 60);
      const dinner = nearestFood(last, input.food, used, prefs.vibe > 60 ? ["food", "nightlife"] : ["food"], w, dinnerClock, 75);
      if (dinner) {
        used.add(dinner.id);
        push(dinner, "dinner", 75);
        // Dinner is at dinner time: free time until 19:00 if the day ended early.
        const d = stops[stops.length - 1]!;
        if (d.at < 19 * 60) {
          clock += 19 * 60 - d.at;
          d.at = 19 * 60;
        }
      }
    }

    // End of day: back to the hotel, unless a road trip continues from here tomorrow
    const awayKm = last ? Math.round(haversineKm(base, last)) : 0;
    const overnightAway = region && !!last && awayKm > 40 && !isLastDay;
    if (stay && sightStops.length && !overnightAway) push(placeRow("hotel", stay), "return", 0);
    carry = overnightAway ? last! : null;

    const moving = stops.filter((x) => x.legMin > 0);
    return {
      index,
      stops,
      center: g.length ? centroid(g) : dayStart,
      totalKm: Math.round(moving.reduce((a, x) => a + x.legKm, 0) * 10) / 10,
      movingMin: moving.reduce((a, x) => a + x.legMin, 0),
      fromBaseKm: ordered[0] ? Math.round(haversineKm(base, ordered[0])) : 0,
      start: dayStart,
      continuesFromLastNight: !!startsAway,
      overnightNear: overnightAway ? { name: last!.name, km: awayKm } : undefined,
    };
  });
}

/* ---------- 6. stays ---------- */

export interface RankedStay {
  hotel: Hotel;
  best?: SiteRate;
  /** per-night × nights × rooms (taxes usually extra) */
  totalUsd?: number;
  /** door-to-door minutes per day: stay → first stop + last stop → stay */
  commuteMinPerDay: number;
  /** vs. the median-located hotel, over the whole trip */
  commuteSavedMin: number;
  /** priced inside the trip's budget band for this market */
  inBand?: boolean;
  score: number;
}

export function rankStays(hotels: Hotel[], plan: DayPlan[], nights: number, budget: number, rooms = 1): RankedStay[] {
  const visits = plan.map((d) => d.stops.filter((x) => x.slot === "sight" || x.slot === "lunch" || x.slot === "dinner"));
  const days = visits.filter((v) => v.length);
  const commute = (h: LatLng) => {
    if (!days.length) return 0;
    let total = 0;
    for (const d of days) {
      const first = d[0]!.poi;
      const last = d[d.length - 1]!.poi;
      total += legMinutes(haversineKm(h, first)).minutes + legMinutes(haversineKm(last, h)).minutes;
    }
    return Math.round(total / days.length);
  };

  const eff = (r: SiteRate) => r.perNightUsd + (r.taxUsd ?? 0);
  const rows = hotels.map((hotel) => {
    const best = hotel.rates[0];
    return { hotel, best, totalUsd: best ? eff(best) * Math.max(1, nights) * rooms : undefined, commuteMinPerDay: commute(hotel) };
  });

  const commutes = rows.map((r) => r.commuteMinPerDay).sort((a, b) => a - b);
  const median = commutes[Math.floor(commutes.length / 2)] ?? 0;
  const prices = rows.flatMap((r) => (r.best ? [eff(r.best)] : [])).sort((a, b) => a - b);
  // Budget dial → target price percentile (shoestring 15th … luxe 85th).
  const target = prices.length ? prices[Math.min(prices.length - 1, Math.floor(prices.length * [0.15, 0.4, 0.65, 0.85][budget - 1]!))]! : 0;
  const spread = prices.length > 1 ? prices[prices.length - 1]! - prices[0]! || 1 : 1;
  const maxCommute = Math.max(1, ...commutes);
  // Budget dial → a price band within this market (shoestring = cheapest third … luxe = top quarter).
  const [loP, hiP] = ([[0, 0.33], [0.2, 0.6], [0.45, 0.85], [0.7, 1]] as const)[Math.min(3, Math.max(0, budget - 1))]!;
  const at = (q: number) => prices[Math.min(prices.length - 1, Math.max(0, Math.round((prices.length - 1) * q)))] ?? 0;
  const bandLo = at(loP);
  const bandHi = at(hiP);

  return rows
    .map((r) => {
      const price = r.best ? eff(r.best) : 0;
      const priceFit = r.best ? 1 - Math.min(1, Math.abs(price - target) / spread) : 0.2;
      const commuteFit = 1 - r.commuteMinPerDay / maxCommute;
      const quality = r.hotel.rating ? (r.hotel.rating - 3) / 2 : 0.3;
      // Without a price, the stay's type is the budget signal: hostels for shoestring/solo, hotels for comfort+ and groups.
      const t = (r.hotel.type ?? "").toLowerCase();
      const typeFit = r.best
        ? 0
        : /hostel/.test(t)
          ? budget <= 1 && rooms <= 1 ? 0.15 : -0.35
          : /guest|home ?stay/.test(t + " " + r.hotel.name.toLowerCase())
            ? budget <= 2 ? 0.05 : -0.1
            : /hotel|resort/.test(t + " " + r.hotel.name.toLowerCase())
              ? budget >= 2 ? 0.15 : 0
              : 0;
      const inBand = !!r.best && price >= bandLo - 0.5 && price <= bandHi + 0.5;
      return {
        ...r,
        inBand,
        commuteSavedMin: Math.max(0, (median - r.commuteMinPerDay) * Math.max(1, days.length)),
        score: priceFit * 0.45 + commuteFit * 0.35 + quality * 0.2 + (r.best ? 0.1 : 0) + (inBand ? 0.3 : 0) + typeFit,
      };
    })
    .sort((a, b) => b.score - a.score || a.hotel.id.localeCompare(b.hotel.id));
}

/**
 * Top 3 for the trip's settings: rankStays already blends budget fit (Budget dial), time saved getting
 * to the plan, and guest rating. Priced stays first — never recommend something we can't price —
 * and skip poorly rated ones when ratings exist.
 */
export function topPicks(stays: RankedStay[], n = 3): RankedStay[] {
  const ok = (s: RankedStay) => s.hotel.rating === undefined || s.hotel.rating >= 3.8;
  // Your budget band first (so "Shoestring" really shows the cheap ones), then other priced stays.
  const band = stays.filter((s) => s.inBand && ok(s));
  const priced = stays.filter((s) => s.best && !band.includes(s) && ok(s));
  const out = [...band, ...priced].slice(0, n);
  if (out.length) return out;
  return stays.slice(0, n);
}
