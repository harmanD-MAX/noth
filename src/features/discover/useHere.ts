"use client";

import { useCallback, useEffect, useState } from "react";
import type { Airport } from "@/features/data/types";

const KEY = "noth.here.v1";
const FRESH_MS = 12 * 60 * 60 * 1000;

/** Where you actually are right now (not just your nearest airport). */
export interface Here {
  lat: number;
  lng: number;
  name: string; // "Gurdaspur"
  region?: string; // "Punjab"
  country?: string;
  countryCode: string;
  /** nearest airport, for trips too far to drive */
  airport: Airport | null;
  source: "gps" | "network" | "manual";
  at: number;
}

async function json<T>(url: string, init?: RequestInit): Promise<T | null> {
  const r = await fetch(url, init).catch(() => null);
  return r?.ok ? ((await r.json()) as T) : null;
}

async function locate(): Promise<Here | null> {
  const pos = await new Promise<GeolocationPosition | null>((res) =>
    typeof navigator === "undefined" || !navigator.geolocation
      ? res(null)
      : navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 10_000, maximumAge: 30 * 60_000 }),
  );
  if (pos) {
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const [place, near] = await Promise.all([
      json<{ place: { name: string; region?: string; country?: string; countryCode?: string } | null }>(`/api/geo/reverse?lat=${lat.toFixed(3)}&lng=${lng.toFixed(3)}`),
      json<{ airport: Airport | null }>(`/api/airports/near?lat=${lat.toFixed(3)}&lng=${lng.toFixed(3)}`),
    ]);
    const cc = place?.place?.countryCode ?? near?.airport?.countryCode;
    if (cc && cc !== "XX") {
      return {
        lat,
        lng,
        name: place?.place?.name ?? near?.airport?.city ?? "your location",
        region: place?.place?.region,
        country: place?.place?.country,
        countryCode: cc,
        airport: near?.airport ?? null,
        source: "gps",
        at: Date.now(),
      };
    }
  }
  // No permission / no GPS: a coarse network guess (your city's airport).
  const who = await json<{ airport: Airport | null }>("/api/whereami", { cache: "no-cache" });
  const a = who?.airport;
  if (!a || !a.countryCode || a.countryCode === "XX") return null;
  return { lat: a.lat, lng: a.lng, name: a.city ?? a.name, countryCode: a.countryCode, airport: a, source: "network", at: Date.now() };
}

export function useHere() {
  const [here, setHere] = useState<Here | null>(null);
  const [status, setStatus] = useState<"idle" | "locating" | "ready" | "failed">("idle");

  /** `quiet`: keep showing what we have while we look again (no "locating" state). */
  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setStatus("locating");
    const h = await locate();
    if (h) {
      setHere(h);
      setStatus("ready");
      try {
        localStorage.setItem(KEY, JSON.stringify(h));
      } catch {}
    } else if (!quiet) setStatus("failed");
  }, []);

  useEffect(() => {
    // You may have moved since last time: always look again. A recent answer only shows while we do.
    let hadSaved = false;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Here | null;
      if (saved && Date.now() - saved.at < FRESH_MS) {
        setHere(saved);
        setStatus("ready");
        hadSaved = true;
      }
    } catch {}
    void refresh(hadSaved);
  }, [refresh]);

  return { here, status, refresh: () => refresh(false) };
}
