import { z } from "zod";
import { handle, Lat, Lng, query } from "@/lib/server/api";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";

/** "Add my own place": any named spot (café, shop, viewpoint) near the trip, via MapTiler search. */
const Q = z.object({ q: z.string().trim().min(2).max(60), lat: Lat, lng: Lng });
const Res = z.object({
  features: z.array(z.object({ id: z.string(), text: z.string(), place_name: z.string(), center: z.tuple([z.number(), z.number()]) })),
});

export async function GET(req: Request) {
  return handle(
    query(req.url),
    Q,
    async ({ q, lat, lng }) => {
      const key = process.env.NEXT_PUBLIC_MAPTILER_KEY;
      if (!key) return { places: [] };
      const places = await cached(`maptiler:poi:v1:${q.toLowerCase()}:${lat.toFixed(2)},${lng.toFixed(2)}`, { ttl: 7 * DAY, keep: (v) => Array.isArray(v) && v.length > 0 }, async () => {
        const url = new URL(`https://api.maptiler.com/geocoding/${encodeURIComponent(q)}.json`);
        url.searchParams.set("key", key);
        url.searchParams.set("types", "poi,address");
        url.searchParams.set("proximity", `${lng},${lat}`);
        // Only results within ~40 km of the trip.
        url.searchParams.set("bbox", [lng - 0.5, lat - 0.35, lng + 0.5, lat + 0.35].map((n) => n.toFixed(4)).join(","));
        url.searchParams.set("limit", "8");
        url.searchParams.set("language", "en");
        const r = await fetchJson(url.toString(), Res, { source: "maptiler", timeoutMs: 6000 });
        return r.features.map((f) => ({ id: f.id, name: f.text, address: f.place_name, lng: f.center[0], lat: f.center[1] }));
      });
      return { places };
    },
    { maxAge: 3600, shared: true },
  );
}
