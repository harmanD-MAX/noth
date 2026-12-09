"use client";

import { useEffect, useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/dexie";
import type { Trip } from "@/features/trips/schema";
import { useAuth } from "@/features/auth/AuthContext";

/**
 * Automatic cloud sync for signed-in creators:
 *  - On login / mount, pulls synced trips from `/api/trips` and merges newer edits into IndexedDB.
 *  - Pushes local owner trip changes to `/api/trips` automatically (no recovery codes needed).
 */
export function BackupSync() {
  const { user } = useAuth();
  const sig = useLiveQuery(
    async () =>
      (await db().trips.toArray())
        .filter((t) => t.role !== "crew")
        .map((t) => `${t.id}:${t.updatedAt}`)
        .join("|"),
    [],
  );
  const pulledFor = useRef<string | null>(null);
  const lastPushed = useRef<string>("");

  useEffect(() => {
    if (!user) {
      pulledFor.current = null;
      return;
    }
    if (pulledFor.current === user.id) return;
    pulledFor.current = user.id;

    let alive = true;
    void (async () => {
      try {
        const localAll = await db().trips.toArray();
        const ownerTrips = localAll.filter((t) => t.role !== "crew");
        const res = await fetch("/api/trips", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ trips: ownerTrips }),
        });
        if (!res.ok || !alive) return;
        const data = (await res.json()) as { trips?: Trip[] };
        for (const remote of data.trips ?? []) {
          const cur = await db().trips.get(remote.id);
          if (!cur || remote.updatedAt > cur.updatedAt) {
            await db().trips.put(remote);
          }
        }
      } catch {
        /* offline — keep working from IndexedDB */
      }
    })();

    return () => {
      alive = false;
    };
  }, [user]);

  useEffect(() => {
    if (!user || sig === undefined || !sig) return;
    if (lastPushed.current === `${user.id}:${sig}`) return;
    const timer = setTimeout(async () => {
      try {
        const ownerTrips = (await db().trips.toArray()).filter((t) => t.role !== "crew");
        if (!ownerTrips.length) return;
        const res = await fetch("/api/trips", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ trips: ownerTrips }),
        });
        if (res.ok) lastPushed.current = `${user.id}:${sig}`;
      } catch {}
    }, 1500);
    return () => clearTimeout(timer);
  }, [user, sig]);

  return null;
}
