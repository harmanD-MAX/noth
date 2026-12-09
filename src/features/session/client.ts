"use client";

import { useEffect, useState } from "react";
import { nanoid } from "nanoid";
import { z } from "zod";

const KEY = "noth.did";
const Response = z.object({ deviceId: z.string().min(16) });

let inflight: Promise<string> | null = null;
let sessionReady = false;

function readCached(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function fetchSession(): Promise<string> {
  if (!inflight) {
    inflight = fetch("/api/session", { method: "POST", credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const id = Response.parse(await r.json()).deviceId;
        sessionReady = true;
        try {
          localStorage.setItem(KEY, id);
        } catch {}
        return id;
      })
      .finally(() => {
        if (!sessionReady) inflight = null;
      });
  }
  return inflight;
}

/**
 * Resolve this device's id. Server-signed when online; if the first ever open is
 * offline we mint a local id so the user is never blocked (it is re-bound the
 * next time /api/session succeeds).
 */
export function ensureDeviceId(): Promise<string> {
  const cached = readCached();
  const p = fetchSession().catch(() => {
    const fallback = cached ?? `local_${nanoid(16)}`;
    try {
      localStorage.setItem(KEY, fallback);
    } catch {}
    return fallback;
  });
  // Returning users with a server-issued id get it instantly; the request above still refreshes the cookie.
  return cached && !cached.startsWith("local_") ? Promise.resolve(cached) : p;
}

/** Await a valid server-signed session cookie before state-changing API calls. */
export function ensureServerSession(): Promise<string> {
  return sessionReady && inflight ? inflight : fetchSession();
}

export function useDeviceId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    ensureDeviceId().then((v) => alive && setId(v));
    return () => {
      alive = false;
    };
  }, []);
  return id;
}
