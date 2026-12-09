import Dexie, { type EntityTable } from "dexie";
import type { Trip } from "@/features/trips/schema";

export interface CacheRow {
  key: string;
  value: unknown;
  at: number;
}

/**
 * Local-first store (IndexedDB).
 *  - trips: the user's trips (source of truth until group sync)
 *  - cache: last API answers per trip (places, hotels, routes) → the trip works offline
 * Bump the version + add an upgrade() when the schema changes; never edit a published version.
 */
export class NothDB extends Dexie {
  trips!: EntityTable<Trip, "id">;
  cache!: EntityTable<CacheRow, "key">;

  constructor() {
    super("noth");
    this.version(1).stores({ trips: "id, startDate, updatedAt, mode" });
    this.version(2)
      .stores({ trips: "id, startDate, updatedAt, mode", cache: "key, at" })
      .upgrade(async (tx) => {
        // v1 destinations came from a static list with `iata`; v2 resolves them live.
        await tx
          .table("trips")
          .toCollection()
          .modify((t: Record<string, unknown>) => {
            const d = t.destination as Record<string, unknown>;
            if (d && typeof d.iata === "string" && !d.airport) {
              d.airport = { code: d.iata, name: `${String(d.name)} airport` };
              delete d.iata;
              delete d.currency;
              delete d.tz;
            }
            if (!Array.isArray(t.hidden)) t.hidden = [];
          });
      });
  }
}

let instance: NothDB | null = null;

export function db(): NothDB {
  if (typeof window === "undefined") throw new Error("db() is client-only");
  instance ??= new NothDB();
  return instance;
}

/** Evict stale/excess IndexedDB cache rows so client storage doesn't grow forever. */
export async function pruneCache(maxAgeMs = 14 * 86_400_000, maxRows = 300): Promise<void> {
  try {
    const c = db().cache;
    await c.where("at").below(Date.now() - maxAgeMs).delete();
    const n = await c.count();
    if (n > maxRows) {
      const oldest = await c.orderBy("at").limit(n - maxRows).primaryKeys();
      await c.bulkDelete(oldest);
    }
  } catch {
    /* best-effort cleanup */
  }
}
