"use client";

import { ensureDeviceId, ensureServerSession } from "@/features/session/client";
import type { PromoterStats } from "./types";
import { db } from "@/lib/db/dexie";
import { Trip, type AirportRef } from "@/features/trips/schema";
import { createTrip } from "@/features/trips/repo";
import { resolveHomeAirport } from "@/features/search/useOrigin";
import { defaultCurrency } from "@/features/trips/prefs";
import type { DeckView } from "./types";

const DECKS = "noth.decks.v1";
const NICK = "noth.nick";

export interface DeckRef {
  id: string;
  title: string;
  at: number;
  role: "owner" | "voter";
  /** trip planned from this deck (owner) */
  tripId?: string;
}

export function myDecks(): DeckRef[] {
  try {
    return (JSON.parse(localStorage.getItem(DECKS) ?? "[]") as DeckRef[]).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export function rememberDeck(d: DeckRef) {
  try {
    const rest = myDecks().filter((x) => x.id !== d.id);
    const prev = myDecks().find((x) => x.id === d.id);
    localStorage.setItem(DECKS, JSON.stringify([{ ...prev, ...d, role: prev?.role === "owner" ? "owner" : d.role }, ...rest].slice(0, 30)));
  } catch {}
}

export const getNick = () => {
  try {
    return localStorage.getItem(NICK);
  } catch {
    return null;
  }
};
export const setNick = (n: string) => {
  try {
    localStorage.setItem(NICK, n);
  } catch {}
};

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  await ensureServerSession();
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((data as { error?: string }).error ?? String(r.status)), { status: r.status });
  return data as T;
}

let statsP: Promise<PromoterStats | null> | null = null;
export function promoter(refresh = false): Promise<PromoterStats | null> {
  if (refresh) statsP = null;
  statsP ??= ensureDeviceId()
    .then(() => fetch("/api/promoter", { cache: "no-store", credentials: "same-origin" }))
    .then((r) => (r.ok ? (r.json() as Promise<PromoterStats>) : null))
    .catch(() => null);
  return statsP;
}

/** Record that a friend's link brought this device in (once per kind; server ignores self-referrals). */
export function trackRef(ref: string | null | undefined, kind: "visit" | "plan") {
  if (!ref || !/^[a-z0-9]{8}$/.test(ref)) return;
  void postJson("/api/ref", { ref, kind }).catch(() => {});
}

/** Native share sheet on phones, clipboard elsewhere. */
export async function shareLink(url: string, title: string, text?: string): Promise<"shared" | "copied" | "failed"> {
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ title, text, url });
      return "shared";
    }
    await navigator.clipboard.writeText(text ? `${text} ${url}` : url);
    return "copied";
  } catch {
    return "failed";
  }
}

/* ---------------- crew + auto-planned squad votes ---------------- */


const PENDING = "noth.crew.pending.v1";

/** Save (or refresh) a friend's trip on this device as a crew copy. Your own home airport and bookings stay yours. */
export async function saveCrewTrip(snapshot: Trip, origin?: AirportRef | null): Promise<void> {
  const cur = await db().trips.get(snapshot.id);
  if (cur && cur.role !== "crew") return; // it's your own trip on this device
  const did = await ensureDeviceId();
  // Your trip starts from YOUR airport (never the organiser's): saved choice, else where you are now.
  const home =
    cur?.origin ??
    origin ??
    (await resolveHomeAirport().then((a) => (a ? { code: a.code, name: a.name, city: a.city, lat: a.lat, lng: a.lng } : undefined)));
  const next = Trip.parse({
    ...snapshot,
    role: "crew",
    ownerDeviceId: did.length >= 8 ? did : "crew-copy",
    origin: home ?? undefined,
    bookings: cur?.bookings ?? [],
    sharedAt: undefined,
  });
  await db().trips.put(next);
}

function pending(): string[] {
  try {
    return JSON.parse(localStorage.getItem(PENDING) ?? "[]") as string[];
  } catch {
    return [];
  }
}
function setPending(ids: string[]) {
  try {
    localStorage.setItem(PENDING, JSON.stringify([...new Set(ids)].slice(0, 30)));
  } catch {}
}
/** Joined, but the organiser hasn't published the plan yet: fetch it on a later visit. */
export const addPending = (tripId: string) => setPending([...pending(), tripId]);

/** Owner: turn the winning card into a trip, publish it for the crew, and link it to the vote. */
export async function planDeckTrip(deck: DeckView, origin?: AirportRef | null): Promise<string> {
  const w = deck.winner ?? deck.leader ?? 0;
  const did = await ensureDeviceId();
  const trip = await createTrip(
    {
      destination: deck.options[w]!,
      origin: origin ?? undefined,
      // Crew decided: most-voted dates, median trip style.
      startDate: deck.dateOptions[deck.dates]?.startDate ?? deck.params.startDate,
      endDate: deck.dateOptions[deck.dates]?.endDate ?? deck.params.endDate,
      mode: "group",
      travelers: Math.max(deck.params.travelers, deck.voters),
      homeCurrency: defaultCurrency(),
      prefs: { pace: deck.style.pace, budget: deck.style.budget, vibe: deck.style.vibe },
    },
    did,
  );
  try {
    await postJson("/api/share", { trip });
    await db().trips.update(trip.id, { sharedAt: Date.now() });
    await postJson(`/api/decks/${deck.id}/trip`, { tripId: trip.id, nick: getNick() });
  } catch {
    /* trip is still yours locally; crew linking retries next time the deck syncs */
  }
  rememberDeck({ id: deck.id, title: deck.title, at: Date.now(), role: "owner", tripId: trip.id });
  return trip.id;
}

/** Voter: once the organiser planned the winner, it lands in your trips as crew. */
export async function joinDeckTrip(deck: DeckView, origin?: AirportRef | null): Promise<string | null> {
  try {
    const r = await postJson<{ tripId: string; trip: Trip | null }>("/api/crew/join", { deckId: deck.id, nick: getNick() });
    if (r.trip) await saveCrewTrip(r.trip, origin);
    else addPending(r.tripId);
    rememberDeck({ id: deck.id, title: deck.title, at: Date.now(), role: "voter", tripId: r.tripId });
    return r.tripId;
  } catch {
    return null;
  }
}

export function forgetDeck(id: string) {
  try {
    localStorage.setItem(DECKS, JSON.stringify(myDecks().filter((d) => d.id !== id)));
  } catch {}
}

/**
 * Runs on the home screen: closed votes plan themselves (organiser) or join you as crew (voters) and
 * then leave the "Squad votes" list; crew copies refresh from the organiser's latest plan.
 */
let syncing: Promise<void> | null = null;
export function syncSocial(origin?: AirportRef | null): Promise<void> {
  syncing ??= runSync(origin).finally(() => (syncing = null));
  return syncing;
}

async function runSync(origin?: AirportRef | null): Promise<void> {
  await ensureDeviceId();
  for (const ref of myDecks()) {
    const r = await fetch(`/api/decks/${ref.id}`, { cache: "no-store", credentials: "same-origin" }).catch(() => null);
    if (!r) continue;
    if (r.status === 404) {
      forgetDeck(ref.id);
      continue;
    }
    if (!r.ok) continue;
    const deck = (await r.json()) as DeckView;
    if (!deck.closed) continue;
    if (deck.isOwner) {
      if (!ref.tripId && (deck.winner ?? deck.leader) !== null) await planDeckTrip(deck, origin).catch(() => null);
      else if (ref.tripId && !deck.tripId) void postJson(`/api/decks/${deck.id}/trip`, { tripId: ref.tripId, nick: getNick() }).catch(() => {});
      if (ref.tripId || deck.tripId) forgetDeck(deck.id);
    } else if (deck.tripId) {
      if (deck.voted) await joinDeckTrip(deck, origin);
      forgetDeck(deck.id);
    } else if (Date.now() - deck.closesAt > 14 * 86_400_000) {
      forgetDeck(deck.id); // organiser never planned it
    }
  }
  // Crew copies: pull the organiser's latest plan (skip unchanged payloads via ?since=).
  const allTrips = await db().trips.toArray();
  const crewById = new Map(allTrips.filter((t) => t.role === "crew").map((t) => [t.id, t.updatedAt]));
  const crewIds = [...pending(), ...crewById.keys()];
  const still: string[] = [];
  for (const id of new Set(crewIds)) {
    const since = crewById.get(id);
    const r = await fetch(`/api/share/${id}${since ? `?since=${since}` : ""}`, { cache: "no-store" }).catch(() => null);
    if (r?.ok) {
      const body = (await r.json()) as { trip?: Trip; unchanged?: boolean };
      if (body.trip) await saveCrewTrip(body.trip, origin);
    } else if (pending().includes(id)) still.push(id);
  }
  setPending(still);
}
