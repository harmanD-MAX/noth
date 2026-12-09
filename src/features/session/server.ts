import "server-only";
import { z } from "zod";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";
import { signToken, verifyToken } from "@/lib/security/hmac";

/**
 * Hybrid identity cookie:
 *  - `did`: anonymous device id (used for crew joins, squad votes, and promoter tracking without forcing guests to log in).
 *  - `uid`: authenticated creator id once signed in with Google (unlocks trip creation, cloud sync, and verified creator name).
 */

export const SESSION_COOKIE = "noth_sid";
export const OAUTH_COOKIE = "noth_oauth";
const SESSION_TTL = 60 * 60 * 24 * 365; // 1 year
const OAUTH_TTL = 60 * 10; // 10 min

export const SessionData = z.object({
  did: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/),
  uid: z.string().regex(/^[a-z0-9]{12,32}$/).optional(),
});
export type SessionData = z.infer<typeof SessionData>;

export const OAuthState = z.object({
  state: z.string().min(16).max(128),
  verifier: z.string().min(32).max(128),
  next: z.string().min(1).max(300),
});
export type OAuthState = z.infer<typeof OAuthState>;

/** Canonical owner/actor id stored in `shared_trips`, `decks`, and `crew`. */
export function actorId(s: SessionData): string {
  return s.uid ? `u:${s.uid}` : s.did;
}

/** Acceptable actor ids for the current session (supports both current user and device fallback). */
export function actorMatches(s: SessionData, stored: string): boolean {
  return stored === actorId(s) || stored === s.did;
}

export async function readSession(): Promise<SessionData | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const res = await verifyToken(serverEnv().NOTH_SECRET, "session", raw, SessionData);
  return res.ok ? res.data : null;
}

export async function issueSession(did: string, uid?: string): Promise<void> {
  const payload: SessionData = uid ? { did, uid } : { did };
  const token = await signToken(serverEnv().NOTH_SECRET, "session", payload, SESSION_TTL);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: serverEnv().NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL,
  });
}

export async function readOAuthState(): Promise<OAuthState | null> {
  const raw = (await cookies()).get(OAUTH_COOKIE)?.value;
  if (!raw) return null;
  const res = await verifyToken(serverEnv().NOTH_SECRET, "oauth", raw, OAuthState);
  return res.ok ? res.data : null;
}

export async function issueOAuthState(data: OAuthState): Promise<void> {
  const token = await signToken(serverEnv().NOTH_SECRET, "oauth", data, OAUTH_TTL);
  (await cookies()).set(OAUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: serverEnv().NODE_ENV === "production",
    path: "/",
    maxAge: OAUTH_TTL,
  });
}

export async function clearOAuthState(): Promise<void> {
  (await cookies()).delete(OAUTH_COOKIE);
}
