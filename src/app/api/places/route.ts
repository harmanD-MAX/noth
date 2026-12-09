import { z } from "zod";
import { cached, HOUR } from "@/lib/server/cache";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { regionSights, sightsAround } from "@/features/data/server/wiki";
import { attachHours, hoursInArea, type HoursRow } from "@/features/data/server/hours";
import { attractionsInBox, foodAround, visitorPoint } from "@/features/data/server/osm";
import { savePois } from "@/features/data/server/store";
import { mapLimit } from "@/lib/server/http";
import { reachablePoint } from "@/features/data/server/transport";
import { haversineKm } from "@/lib/geo";
import type { Poi } from "@/features/data/types";

const Q = z.object({
  lat: Lat,
  lng: Lng,
  r: z.coerce.number().min(1).max(40).default(10),
  /** destination extent "w,s,e,n" — enables region mode for big areas */
  bbox: z
    .string()
    .regex(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/)
    .transform((v) => v.split(",").map(Number) as [number, number, number, number])
    .optional(),
  wd: z.string().regex(/^Q\d+$/).optional(),
  cc: z.string().regex(/^[A-Z]{2}$/).optional(),
  /** preferred hub for region trips: the destination's airport city */
  hlat: Lat.optional(),
  hlng: Lng.optional(),
});

/** Not places you visit, even if Wikidata classes them as attractions. */
const NOT_A_SIGHT = /\b(airport|air ?base|border|line of control|ceasefire|military|cantonment|constituency|district|region of|coastal region|historical region)\b/i;

/** The busiest hub of a region (e.g. Leh in Ladakh): the sight with the most famous neighbours within 20 km. */
function hubOf(sights: Poi[]): { lat: number; lng: number } | null {
  let best: Poi | null = null;
  let bestScore = -1;
  for (const p of sights.slice(0, 60)) {
    const score = sights.reduce((a, q) => a + (haversineKm(p, q) <= 20 ? 0.3 + q.popularity : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best ? { lat: best.lat, lng: best.lng } : null;
}

function dedupe(pois: Poi[]): Poi[] {
  const out: Poi[] = [];
  for (const p of pois) {
    if (out.some((q) => q.id === p.id || (q.name.toLowerCase() === p.name.toLowerCase() && haversineKm(p, q) < 2))) continue;
    out.push(p);
  }
  return out;
}

/**
 * Sights (Wikidata, with photos) + food (OpenStreetMap). For region-scale destinations (extent > 100 km)
 * we also pull famous places anywhere in the region and named OSM viewpoints/attractions.
 */
export async function GET(req: Request) {
  return handle(query(req.url), Q, (args) => {
    // The finished answer for an area is the same for everyone: build it once, serve it for 6 hours.
    // (Partial answers — an upstream was down — are not kept, so they're retried.)
    const k = `places:v1:${args.lat.toFixed(3)},${args.lng.toFixed(3)}:${args.r}:${args.bbox?.map((n) => n.toFixed(3)).join(",") ?? ""}:${args.wd ?? ""}:${args.hlat ?? ""},${args.hlng ?? ""}`;
    return cached(k, { ttl: 6 * HOUR, keep: (v) => !(v as { partial?: boolean }).partial }, () => build(args));
  }, { maxAge: 86400, shared: true });
}

async function build({ lat, lng, r, bbox, wd, cc, hlat, hlng }: z.infer<typeof Q>) {
  {
    const diagKm = bbox ? haversineKm({ lng: bbox[0], lat: bbox[1] }, { lng: bbox[2], lat: bbox[3] }) : 0;
    const region = !!bbox && diagKm >= 100 && diagKm <= 1500;

    const val = <T,>(x: PromiseSettledResult<T[]>) => (x.status === "fulfilled" ? x.value : []);
    const clean = (ps: Poi[]) => ps.filter((p) => !NOT_A_SIGHT.test(`${p.name} ${p.description ?? ""}`));

    if (!region) {
      // Opening hours load alongside; if they're not ready a few seconds after the sights, skip them.
      const hoursP = hoursInArea(lat, lng, Math.min(r, 8)).catch(() => [] as HoursRow[]);
      const [core, food] = await Promise.allSettled([sightsAround(lat, lng, r), foodAround(lat, lng, Math.min(r, 6))]);
      const rows = await Promise.race([hoursP, new Promise<HoursRow[]>((res) => setTimeout(() => res([]), 4000))]);
      const sights = attachHours(clean(val(core)), rows);
      void savePois([...sights, ...val(food)]);
      return { sights, food: val(food), region, hub: null, partial: core.status === "rejected" || food.status === "rejected" || !sights.length };
    }

    // Region: famous places region-wide, then anchor food/core sights on the region's hub (not its empty centroid).
    const [regional, osmAttr] = await Promise.allSettled([regionSights(bbox!, wd, cc ?? ""), attractionsInBox(bbox!)]);
    // Large natural features → their visitor spot, so roads and timings are real.
    const prelimList = clean(val(regional));
    const prelimHub = hlat !== undefined && hlng !== undefined ? { lat: hlat, lng: hlng } : hubOf(prelimList) ?? { lat, lng };
    const topFamous = await mapLimit(
      prelimList.slice(0, 25),
      4,
      async (p) => {
        if (!/\b(lake|tso|valley|national park|glacier)\b/i.test(`${p.name} ${p.description ?? ""}`)) return p;
        // 1) the OSM visitor spot if the search service answers; 2) else the nearest road-reachable point.
        const v = await visitorPoint(p.name, p.lat, p.lng, prelimHub).catch(() => null);
        if (v) return { ...p, lat: v.lat, lng: v.lng };
        const r = await reachablePoint([p.lng, p.lat], [prelimHub.lng, prelimHub.lat]).catch(() => null);
        return r ? { ...p, lng: r[0], lat: r[1] } : p;
      },
    );
    const famous = [...topFamous, ...prelimList.slice(25)];
    const inBox = (p: { lat: number; lng: number }) => p.lng >= bbox![0] && p.lng <= bbox![2] && p.lat >= bbox![1] && p.lat <= bbox![3];
    const airportHub = hlat !== undefined && hlng !== undefined ? { lat: hlat, lng: hlng } : null;
    const hub = (airportHub && inBox(airportHub) ? airportHub : null) ?? hubOf(famous) ?? { lat, lng };
    const [core, food] = await Promise.allSettled([sightsAround(hub.lat, hub.lng, 12), foodAround(hub.lat, hub.lng, 6)]);
    const sights = dedupe([...famous, ...clean(val(core)), ...clean(val(osmAttr))]);
    void savePois([...sights, ...val(food)]);
    return {
      sights,
      food: val(food),
      region,
      hub,
      partial: regional.status === "rejected" || food.status === "rejected" || sights.length === 0,
    };
  }
}
