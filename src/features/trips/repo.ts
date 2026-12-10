"use client";

import { customAlphabet } from "nanoid";
import { db } from "@/lib/db/dexie";
import { fmtRange } from "@/lib/format";
import { Trip, TripDraft } from "./schema";

/** URL-safe, unambiguous ids (no 0/O/1/l). 12 chars ≈ 64 bits. */
const newId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 12);

export async function createTrip(draftInput: TripDraft, ownerDeviceId: string): Promise<Trip> {
  const draft = TripDraft.parse(draftInput);
  const now = Date.now();
  const trip = Trip.parse({
    id: newId(),
    name: `${draft.destination.name} · ${fmtRange(draft.startDate, draft.endDate)}`,
    destination: draft.destination,
    origin: draft.origin,
    travel: draft.travel,
    home: draft.home,
    startDate: draft.startDate,
    endDate: draft.endDate,
    mode: draft.mode,
    travelers: draft.mode === "solo" ? 1 : Math.max(2, draft.travelers),
    homeCurrency: draft.homeCurrency,
    prefs: draft.prefs,
    hidden: [],
    ownerDeviceId,
    createdAt: now,
    updatedAt: now,
  });
  await db().trips.add(trip);
  return trip;
}

export async function updateTrip(id: string, patch: Partial<Omit<Trip, "id" | "createdAt">>): Promise<Trip> {
  const current = await db().trips.get(id);
  if (!current) throw new Error("Trip not found");
  const next = Trip.parse({ ...current, ...patch, updatedAt: Date.now() });
  await db().trips.put(next);
  return next;
}

export async function deleteTrip(id: string): Promise<void> {
  await db().trips.delete(id);
}
