import "server-only";
import { z } from "zod";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";

const Table = z.object({
  code: z.string(),
  durations: z.array(z.array(z.number().nullable())).optional(),
  distances: z.array(z.array(z.number().nullable())).optional(),
});

/** Roads that real traffic, hairpins and checkposts make slower than the router thinks. */
const SLOW = new Set(["IN", "NP", "PK", "LK", "BT", "BD", "ID", "PH", "VN"]);

/**
 * Real driving time from `from` to each place (FOSSGIS OSRM table, free). `[hours, km]`, or null when
 * there's no road (islands, closed passes the router knows about). Cached per ~10 km start area.
 */
export async function roadTimes(
  from: { lat: number; lng: number },
  places: Array<{ id: string; lat: number; lng: number }>,
  cc: string,
  budgetMs: number,
): Promise<Record<string, [number, number] | null>> {
  const ready: Record<string, [number, number] | null> = {};
  const start = `${from.lng.toFixed(1)},${from.lat.toFixed(1)}`;
  const slow = SLOW.has(cc) ? 1.2 : 1;
  const batches: Array<typeof places> = [];
  for (let i = 0; i < places.length; i += 80) batches.push(places.slice(i, i + 80));
  const jobs = Promise.all(
    batches.map(async (b, n) => {
      await new Promise((r) => setTimeout(r, n * 250)); // gentle on a free server
      const key = `roads:v1:${start}:${b.map((p) => p.id).join(",")}`;
      const map = await cached<Record<string, [number, number] | null> | null>(key, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
        const coords = [start, ...b.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`)].join(";");
        const r = await fetchJson(`https://routing.openstreetmap.de/routed-car/table/v1/driving/${coords}?sources=0&annotations=duration,distance`, Table, {
          source: "osrm",
          timeoutMs: 15_000,
        }).catch(() => null);
        if (r?.code !== "Ok" || !r.durations?.[0]) return null;
        const d = r.durations[0];
        const k = r.distances?.[0] ?? [];
        return Object.fromEntries(b.map((p, i) => [p.id, d[i + 1] == null ? null : [(d[i + 1]! / 3600) * slow, Math.round((k[i + 1] ?? 0) / 1000)]]));
      }).catch(() => null);
      if (map) Object.assign(ready, map);
    }),
  );
  await Promise.race([jobs, new Promise((r) => setTimeout(r, budgetMs))]);
  return { ...ready };
}
