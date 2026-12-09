import "server-only";
import { z } from "zod";
import OpeningHours from "opening_hours";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson, firstOk } from "@/lib/server/http";
import { haversineKm } from "@/lib/geo";
import type { Poi } from "../types";

/**
 * Opening hours from OpenStreetMap for a whole area in ONE Overpass query (cached 14 days), turned
 * into a simple weekly schedule per sight. Never blocks the plan: if Overpass is down, sights just
 * have no hours and the planner works as before.
 */
const MIRRORS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

const Res = z.object({
  elements: z.array(
    z.object({ lat: z.number().optional(), lon: z.number().optional(), center: z.object({ lat: z.number(), lon: z.number() }).optional(), tags: z.record(z.string()).optional() }),
  ),
});

type Week = Array<[number, number] | null>;
interface Row {
  name: string;
  lat: number;
  lng: number;
  week: Week;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)|,.*$/g, "")
    .replace(/\b(the|museum|of|de|het|la|le|el)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/** Weekly schedule (Mon..Sun) for a typical week. Returns null if the rule can't be parsed. */
export function weekFrom(rule: string): Week | null {
  try {
    const oh = new OpeningHours(rule, null, 0);
    const week: Week = [];
    // The parser works in the server's local clock, so measure from LOCAL midnights of a normal
    // Mon–Sun week (4–10 Jan 2027: no holidays, no daylight-saving change). 9:00 then means 9:00.
    for (let d = 0; d < 7; d++) {
      const from = new Date(2027, 0, 4 + d);
      const to = new Date(2027, 0, 5 + d);
      const iv = oh.getOpenIntervals(from, to);
      if (!iv.length) {
        week.push(null);
        continue;
      }
      // If split hours (e.g. midday closure), keep the longest continuous open window so stops aren't booked during the break.
      const best = iv.reduce((a, b) => (b[1].getTime() - b[0].getTime() > a[1].getTime() - a[0].getTime() ? b : a));
      const start = (best[0].getTime() - from.getTime()) / 60_000;
      const end = (best[1].getTime() - from.getTime()) / 60_000;
      week.push([Math.max(0, Math.round(start)), Math.min(1440, Math.round(end))]);
    }
    return week;
  } catch {
    return null;
  }
}

export async function hoursInArea(lat: number, lng: number, km: number): Promise<Row[]> {
  const r = Math.round(Math.min(10, Math.max(2, km)) * 1000);
  return cached(`osm:hours:v3:${lat.toFixed(2)},${lng.toFixed(2)},${r}`, { ttl: 14 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
    // One union, one output (without the parentheses Overpass would print only the last statement).
    const q = `[out:json][timeout:25];
(
  nwr["opening_hours"]["name"]["tourism"~"^(museum|attraction|gallery|zoo|aquarium|theme_park|viewpoint)$"](around:${r},${lat},${lng});
  nwr["opening_hours"]["name"]["historic"](around:${r},${lat},${lng});
  nwr["opening_hours"]["name"]["amenity"~"^(place_of_worship|theatre|arts_centre)$"](around:${r},${lat},${lng});
  nwr["opening_hours"]["name"]["leisure"~"^(park|garden)$"](around:${r},${lat},${lng});
);
out tags center 1500;`;
    const body = new URLSearchParams({ data: q }).toString();
    const res = await firstOk(
      MIRRORS.map((m) => () =>
        fetchJson(m, Res, { source: "overpass", timeoutMs: 4_500, init: { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } } }),
      ),
    );
    const out: Row[] = [];
    for (const e of res.elements) {
      const t = e.tags ?? {};
      const la = e.lat ?? e.center?.lat;
      const lo = e.lon ?? e.center?.lon;
      const name = t["name:en"] ?? t.name;
      if (!name || la === undefined || lo === undefined || !t.opening_hours) continue;
      const week = weekFrom(t.opening_hours);
      if (week) out.push({ name, lat: la, lng: lo, week });
    }
    return out;
  });
}

export type HoursRow = Row;

/** Attach weekly hours to sights we can match by name (within 500 m). */
export function attachHours(sights: Poi[], rows: Row[]): Poi[] {
  if (!rows.length) return sights;
  return sights.map((p) => {
    const n = norm(p.name);
    if (n.length < 3) return p;
    const hit = rows
      .map((r) => ({ r, km: haversineKm(p, r), rn: norm(r.name) }))
      .filter((x) => x.km < 0.5 && x.rn.length >= 3 && (x.rn.includes(n) || n.includes(x.rn)))
      .sort((a, b) => a.km - b.km)[0];
    return hit ? { ...p, week: hit.r.week } : p;
  });
}
