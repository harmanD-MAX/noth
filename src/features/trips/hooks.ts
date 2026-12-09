"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/dexie";
import type { Trip } from "./schema";

/** `undefined` while loading, then the array (live — re-renders on any change). */
export function useTrips(): Trip[] | undefined {
  return useLiveQuery(() => db().trips.orderBy("startDate").toArray(), []);
}

/** `undefined` while loading, `null` if not found. */
export function useTrip(id: string): Trip | null | undefined {
  return useLiveQuery(async () => (await db().trips.get(id)) ?? null, [id]);
}
