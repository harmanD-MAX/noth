"use client";

import type { Airport, Place, Profile } from "@/features/data/types";
import type { Destination } from "./schema";

export function placeToDestination(p: Place): Destination {
  return {
    id: p.id,
    name: p.name,
    region: p.region && p.region !== p.name ? p.region : undefined,
    country: p.country,
    countryCode: p.countryCode,
    lat: p.lat,
    lng: p.lng,
    bbox: p.bbox,
  };
}

/** Real photo + blurb (Wikipedia/Wikidata) and nearest airport for a picked place. Each part may fail alone. */
export async function enrichDestination(d: Destination, signal?: AbortSignal): Promise<Destination> {
  const q = new URLSearchParams({ name: d.name, country: d.country, lat: String(d.lat), lng: String(d.lng), ...(d.region ? { region: d.region } : {}) });
  const get = <T,>(part: string) =>
    fetch(`/api/destination?${q}&part=${part}`, { signal, cache: "no-cache" })
      .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
      .catch(() => null);
  const [p, a] = await Promise.all([get<{ profile: Profile | null }>("profile"), get<{ airport: Airport | null }>("airport")]);
  return {
    ...d,
    photo: p?.profile?.photo?.url ?? d.photo,
    photoCredit: p?.profile?.photo?.credit ?? d.photoCredit,
    extract: p?.profile?.extract ?? d.extract,
    wikidata: p?.profile?.wikidata ?? d.wikidata,
    airport: a?.airport ? { code: a.airport.code, name: a.airport.name, city: a.airport.city, lat: a.airport.lat, lng: a.airport.lng } : d.airport,
  };
}
