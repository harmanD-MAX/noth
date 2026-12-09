import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { customAlphabet } from "nanoid";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { withDb } from "@/lib/server/db";
import { Trip } from "@/features/trips/schema";

const newUid = customAlphabet("0123456789abcdefghjkmnpqrstuvwxyz", 16);

export const DisplayName = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(30, "Max 30 characters")
  .regex(/^[\p{L}\p{N} ._'-]+$/u, "Use letters, numbers or spaces");

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  googleName: string | null;
  avatar: string | null;
  needsName: boolean;
}

export function isGoogleConfigured(): boolean {
  const e = serverEnv();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}

/** Accept only same-origin relative paths so OAuth `next` can never open-redirect. */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const s = raw.trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\") || s.length > 250) return "/";
  return s;
}

/** Resolve public origin for Google OAuth redirect_uri. Prefer APP_URL in prod if set. */
export function resolveAppOrigin(req: NextRequest): string {
  const configured = serverEnv().APP_URL;
  if (configured) return configured.replace(/\/+$/, "");
  const xfHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const xfProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (xfHost && (xfProto === "https" || xfProto === "http")) {
    return `${xfProto}://${xfHost}`;
  }
  return req.nextUrl.origin;
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export async function getUserById(uid: string): Promise<AuthUser | null> {
  return withDb(async (s) => {
    const rows = await s<
      { id: string; email: string; display_name: string | null; google_name: string | null; avatar: string | null }[]
    >`SELECT id, email, display_name, google_name, avatar FROM users WHERE id = ${uid}`;
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      name: r.display_name,
      googleName: r.google_name,
      avatar: r.avatar,
      needsName: !r.display_name,
    };
  });
}

export async function upsertGoogleUser(profile: {
  sub: string;
  email: string;
  name?: string | null;
  picture?: string | null;
}): Promise<AuthUser | null> {
  const id = newUid();
  return withDb(async (s) => {
    const rows = await s<
      { id: string; email: string; display_name: string | null; google_name: string | null; avatar: string | null }[]
    >`
      INSERT INTO users (id, google_sub, email, google_name, avatar)
      VALUES (${id}, ${profile.sub}, ${profile.email.toLowerCase()}, ${profile.name ?? null}, ${profile.picture ?? null})
      ON CONFLICT (google_sub) DO UPDATE SET
        email = EXCLUDED.email,
        google_name = COALESCE(EXCLUDED.google_name, users.google_name),
        avatar = COALESCE(EXCLUDED.avatar, users.avatar),
        updated_at = now()
      RETURNING id, email, display_name, google_name, avatar
    `;
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      name: r.display_name,
      googleName: r.google_name,
      avatar: r.avatar,
      needsName: !r.display_name,
    };
  });
}

export async function updateDisplayName(uid: string, rawName: string): Promise<AuthUser | null> {
  const name = DisplayName.parse(rawName);
  return withDb(async (s) => {
    const rows = await s<
      { id: string; email: string; display_name: string | null; google_name: string | null; avatar: string | null }[]
    >`
      UPDATE users SET display_name = ${name}, updated_at = now()
      WHERE id = ${uid}
      RETURNING id, email, display_name, google_name, avatar
    `;
    const r = rows[0];
    if (!r) return null;
    // Propagate updated display name to shared links and crew rosters owned by this creator.
    const actor = `u:${uid}`;
    await s`UPDATE shared_trips SET creator_name = ${name} WHERE owner = ${actor}`;
    await s`UPDATE crew SET nick = ${name} WHERE member = ${actor} AND role = 'owner'`;
    return {
      id: r.id,
      email: r.email,
      name: r.display_name,
      googleName: r.google_name,
      avatar: r.avatar,
      needsName: false,
    };
  });
}

export async function listUserTrips(uid: string): Promise<Trip[] | null> {
  return withDb(async (s) => {
    const rows = await s<{ trip: unknown }[]>`
      SELECT trip FROM user_trips WHERE user_id = ${uid} AND deleted = false ORDER BY updated_at DESC LIMIT 200
    `;
    const out: Trip[] = [];
    for (const r of rows) {
      const p = Trip.safeParse(r.trip);
      if (p.success) out.push(p.data);
    }
    return out;
  });
}

export async function syncUserTrips(uid: string, trips: Trip[]): Promise<Trip[] | null> {
  return withDb(async (s) => {
    for (const t of trips) {
      if (t.role !== "owner") continue;
      await s`
        INSERT INTO user_trips (id, user_id, trip, deleted, updated_at)
        VALUES (${t.id}, ${uid}, ${s.json(t as never)}, false, to_timestamp(${t.updatedAt} / 1000.0))
        ON CONFLICT (id, user_id) DO UPDATE SET
          trip = CASE
            WHEN user_trips.deleted = false AND (user_trips.trip->>'updatedAt')::bigint < ${t.updatedAt}
              THEN EXCLUDED.trip
            ELSE user_trips.trip
          END,
          updated_at = CASE
            WHEN user_trips.deleted = false AND (user_trips.trip->>'updatedAt')::bigint < ${t.updatedAt}
              THEN EXCLUDED.updated_at
            ELSE user_trips.updated_at
          END
      `;
    }
    const rows = await s<{ id: string; trip: unknown; deleted: boolean }[]>`
      SELECT id, trip, deleted FROM user_trips WHERE user_id = ${uid} ORDER BY updated_at DESC LIMIT 200
    `;
    const out: Trip[] = [];
    for (const r of rows) {
      if (r.deleted) continue;
      const p = Trip.safeParse(r.trip);
      if (p.success) out.push(p.data);
    }
    return out;
  });
}

export async function deleteUserTrip(uid: string, tripId: string): Promise<boolean | null> {
  return withDb(async (s) => {
    await s`
      INSERT INTO user_trips (id, user_id, trip, deleted, updated_at)
      VALUES (${tripId}, ${uid}, '{}'::jsonb, true, now())
      ON CONFLICT (id, user_id) DO UPDATE SET deleted = true, updated_at = now()
    `;
    return true;
  });
}
