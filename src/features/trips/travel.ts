import { useEffect, useState } from "react";
import { haversineKm } from "@/features/discover/types";

/** Without route data, below this distance flying isn't worth it (airport time beats the drive). */
export const MIN_FLIGHT_KM = 250;

type Pt = { code?: string; lat?: number; lng?: number } | null | undefined;

/**
 * Is flying a real alternative?
 * - never when the destination shares your airport (Srinagar → Pahalgam: both "SXR") or has none;
 * - yes when a real flight connection exists between the two airports (Edmonton → Calgary);
 * - no when we know there's none (Amritsar → Dharamsala);
 * - unknown connection: only if the airports are far apart.
 */
export function flightMakesSense(from: Pt, toAirport: Pt, connected?: boolean | null): boolean {
  if (!from?.code || !toAirport?.code) return false;
  if (from.code === toAirport.code) return false;
  if (connected === true) return true;
  if (connected === false) return false;
  if (from.lat === undefined || from.lng === undefined || toAirport.lat === undefined || toAirport.lng === undefined) return true;
  return haversineKm({ lat: from.lat, lng: from.lng }, { lat: toAirport.lat, lng: toAirport.lng }) >= MIN_FLIGHT_KM;
}

const memo = new Map<string, boolean | null>();

/** Is there a flight between these airports at all? undefined while checking, null if we can't tell. */
export function useFlightRoute(from?: string, to?: string): boolean | null | undefined {
  const key = from && to && from !== to ? `${from}-${to}` : "";
  const [v, setV] = useState<boolean | null | undefined>(() => (key ? memo.get(key) : undefined));
  useEffect(() => {
    if (!key) return setV(undefined);
    if (memo.has(key)) return setV(memo.get(key));
    let alive = true;
    setV(undefined);
    fetch(`/api/flights/route?from=${from}&to=${to}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { connected: boolean | null } | null) => {
        const c = d ? d.connected : null;
        memo.set(key, c);
        if (alive) setV(c);
      })
      .catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
  }, [key, from, to]);
  return v;
}
