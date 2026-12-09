import "server-only";
import { z } from "zod";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";

/** Walking geometry via the FOSSGIS OSRM foot profile (routing.openstreetmap.de). Free, fair use. */

const Osrm = z.object({
  code: z.string(),
  routes: z.array(
    z.object({
      distance: z.number(),
      duration: z.number(),
      geometry: z.object({ coordinates: z.array(z.tuple([z.number(), z.number()])) }),
      legs: z.array(z.object({ distance: z.number(), duration: z.number() })),
    }),
  ),
});

export interface RouteResult {
  coordinates: Array<[number, number]>;
  legs: Array<{ km: number; minutes: number }>;
}

function km(a: [number, number], b: [number, number]): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b[1] - a[1]) / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(r(b[0] - a[0]) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(x)));
}

async function osrm(points: Array<[number, number]>, profile: "foot" | "car") {
  const coords = points.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(";");
  const url = `https://routing.openstreetmap.de/routed-${profile}/route/v1/${profile === "car" ? "driving" : "foot"}/${coords}?overview=simplified&geometries=geojson`;
  const r = await fetchJson(url, Osrm, { source: "osrm", timeoutMs: 10_000 }).catch(() => null);
  return r?.code === "Ok" ? r.routes[0] : undefined;
}

/** A road leg 2.5× longer than the crow flies (and 30+ km) means the point snapped to the wrong road. */
const absurd = (roadKm: number, a: [number, number], b: [number, number]) => {
  const straight = km(a, b);
  return roadKm > 60 && roadKm > straight * 5;
};

export async function footRoute(points: Array<[number, number]>, profile: "foot" | "car" = "foot"): Promise<RouteResult | null> {
  if (points.length < 2) return null;
  const coords = points.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(";");
  return cached(`route-geom:${profile}:v4:${coords}`, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
    const route = await osrm(points, profile);
    if (!route) return null;
    const bad = route.legs.map((l, i) => absurd(l.distance / 1000, points[i]!, points[i + 1]!));
    if (!bad.some(Boolean)) {
      return {
        coordinates: route.geometry.coordinates,
        legs: route.legs.map((l) => ({ km: Math.round(l.distance / 100) / 10, minutes: Math.max(1, Math.round(l.duration / 60)) })),
      };
    }
    // Rebuild leg by leg: good legs follow roads, broken legs become a straight hop (shown, never a fake detour).
    const coordinates: Array<[number, number]> = [];
    const legs: RouteResult["legs"] = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const leg = bad[i] ? undefined : await osrm([a, b], profile);
      if (leg && !absurd(leg.distance / 1000, a, b)) {
        coordinates.push(...leg.geometry.coordinates);
        legs.push({ km: Math.round(leg.distance / 100) / 10, minutes: Math.max(1, Math.round(leg.duration / 60)) });
      } else {
        coordinates.push(a, b);
        legs.push({ km: Math.round(km(a, b) * 10) / 10, minutes: 0 });
      }
    }
    return { coordinates, legs };
  });
}
