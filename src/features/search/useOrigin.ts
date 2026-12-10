"use client";

import { useCallback, useEffect, useState } from "react";
import type { Airport } from "@/features/data/types";

const KEY = "noth.origin.v2";

/** Nearest airport to the device's real location (asks permission once). */
export async function airportFromDevice(): Promise<Airport | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;
  const pos = await new Promise<GeolocationPosition | null>((res) =>
    navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 10_000, maximumAge: 3_600_000 }),
  );
  if (!pos) return null;
  const r = await fetch(`/api/airports/near?lat=${pos.coords.latitude.toFixed(3)}&lng=${pos.coords.longitude.toFixed(3)}`).catch(() => null);
  if (!r?.ok) return null;
  return ((await r.json()) as { airport: Airport | null }).airport;
}

/**
 * One-shot version of useOrigin for non-React code (e.g. saving a crew copy): saved choice → nearest
 * airport to the device's location → coarse network guess. Remembers what it finds.
 */
export async function resolveHomeAirport(): Promise<Airport | null> {
  try {
    const saved = localStorage.getItem(KEY);
    const a = saved ? (JSON.parse(saved) as Airport) : null;
    if (a && !/\(all airports\)/.test(a.name)) return a;
  } catch {}
  const a =
    (await airportFromDevice().catch(() => null)) ??
    (await fetch("/api/whereami", { cache: "no-cache" })
      .then((r) => (r.ok ? (r.json() as Promise<{ airport: Airport | null }>) : null))
      .then((d) => d?.airport ?? null)
      .catch(() => null));
  if (a) {
    try {
      localStorage.setItem(KEY, JSON.stringify(a));
    } catch {}
  }
  return a;
}

/**
 * Your home airport: your own choice if you made one, else the airport nearest to where you are
 * (device location), else a coarse network guess.
 */
export function useOrigin() {
  const [origin, setOriginState] = useState<Airport | null>(null);
  const [source, setSource] = useState<"saved" | "location" | "network" | null>(null);

  const setOrigin = useCallback((a: Airport, how: "saved" | "location" = "saved") => {
    setOriginState(a);
    setSource(how);
    try {
      localStorage.setItem(KEY, JSON.stringify(a));
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.removeItem("noth.origin"); // old key (could hold a test choice)
      const saved = localStorage.getItem(KEY);
      const a = saved ? (JSON.parse(saved) as Airport) : null;
      // An old guess saved as a city code ("YEA … (all airports)") isn't a real airport: look again.
      if (a && !/\(all airports\)/.test(a.name)) {
        setOriginState(a);
        setSource("saved");
        return;
      }
    } catch {}
    let alive = true;
    void airportFromDevice().then((a) => {
      if (!alive) return;
      if (a) return setOrigin(a, "location");
      fetch("/api/whereami", { cache: "no-cache" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { airport: Airport | null } | null) => {
          if (alive && d?.airport) {
            setOriginState(d.airport);
            setSource("network");
            try {
              localStorage.setItem(KEY, JSON.stringify(d.airport));
            } catch {}
          }
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, [setOrigin]);

  return { origin, setOrigin, source };
}
