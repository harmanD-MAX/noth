"use client";

import { db } from "@/lib/db/dexie";
import { Trip } from "@/features/trips/schema";
import { ensureServerSession } from "@/features/session/client";
import { deriveIds, decryptJson, encryptJson, normalizeCode } from "./crypto";

const KEY = "noth.backup.v1";
const LOCAL_KEYS = ["noth.origin.v2", "noth.nick", "noth.decks.v1"] as const;

export interface BackupState {
  code: string;
  savedAt?: number;
  lastError?: "too_large" | "offline";
}

export function backupState(): BackupState | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as BackupState) : null;
  } catch {
    return null;
  }
}
function setState(s: BackupState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}
export function forgetBackup() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

interface Payload {
  v: 1;
  trips: unknown[];
  local: Record<string, string | null>;
}

/** Encrypt everything on this device and upload it. Returns false if offline / DB down / too large. */
export async function uploadBackup(code: string): Promise<boolean> {
  const prev = backupState();
  try {
    await ensureServerSession();
    const trips = await db().trips.toArray();
    const local = Object.fromEntries(LOCAL_KEYS.map((k) => [k, localStorage.getItem(k)]));
    const blob = await encryptJson(code, { v: 1, trips, local } satisfies Payload);
    if (blob.length > 200_000) {
      setState({ code, savedAt: prev?.savedAt, lastError: "too_large" });
      return false;
    }
    const { id, proof } = await deriveIds(code);
    const r = await fetch("/api/backup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, proof, blob }), credentials: "same-origin" }).catch(
      () => null,
    );
    if (r?.ok) {
      setState({ code, savedAt: Date.now() });
      return true;
    }
    setState({ code, savedAt: prev?.savedAt, lastError: r?.status === 413 ? "too_large" : "offline" });
    return false;
  } catch {
    setState({ code, savedAt: prev?.savedAt, lastError: "offline" });
    return false;
  }
}

export async function enableBackup(code: string): Promise<boolean> {
  setState({ code });
  return uploadBackup(code);
}

/**
 * Restore on this device: fetch + decrypt, merge trips (newer edit wins), become the same Noth identity
 * (still organiser of your group trips), and keep syncing to the same backup.
 */
export async function restoreBackup(input: string): Promise<{ ok: true; trips: number } | { ok: false; error: "bad_code" | "not_found" | "offline" | "corrupt" }> {
  const code = normalizeCode(input);
  if (!code) return { ok: false, error: "bad_code" };
  const { id, proof } = await deriveIds(code);
  const r = await fetch("/api/backup/restore", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, proof }), credentials: "same-origin" }).catch(
    () => null,
  );
  if (!r) return { ok: false, error: "offline" };
  if (r.status === 404) return { ok: false, error: "not_found" };
  if (!r.ok) return { ok: false, error: "offline" };
  const { blob, deviceId } = (await r.json()) as { blob: string; deviceId: string };
  let data: Payload;
  try {
    data = await decryptJson<Payload>(code, blob);
  } catch {
    return { ok: false, error: "corrupt" };
  }
  let n = 0;
  for (const raw of data.trips ?? []) {
    const t = Trip.safeParse(raw);
    if (!t.success) continue;
    const cur = await db().trips.get(t.data.id);
    if (!cur || cur.updatedAt <= t.data.updatedAt) await db().trips.put(t.data);
    n++;
  }
  try {
    localStorage.setItem("noth.did", deviceId);
    for (const k of LOCAL_KEYS) {
      const v = data.local?.[k];
      if (v && !localStorage.getItem(k)) localStorage.setItem(k, v);
    }
  } catch {}
  setState({ code, savedAt: Date.now() });
  return { ok: true, trips: n };
}
