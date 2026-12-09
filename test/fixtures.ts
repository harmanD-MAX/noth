import type { Hotel, Poi } from "@/features/data/types";

let n = 0;
export function poi(over: Partial<Poi> = {}): Poi {
  n++;
  return { id: `wd:Q${n}`, name: `Sight ${n}`, category: "culture", lat: 52.37 + (n % 7) * 0.004, lng: 4.89 + (n % 5) * 0.004, popularity: 1 - (n % 10) / 20, source: "wikidata", ...over };
}
export function food(over: Partial<Poi> = {}): Poi {
  n++;
  return { id: `osm:n${n}`, name: `Food ${n}`, category: "food", lat: 52.371 + (n % 6) * 0.003, lng: 4.891 + (n % 4) * 0.003, popularity: 0.5, source: "osm", ...over };
}
export function hotel(id: string, price?: number, over: Partial<Hotel> = {}): Hotel {
  return {
    id,
    name: `Hotel ${id}`,
    lat: 52.37,
    lng: 4.89,
    labels: [],
    rates: price === undefined ? [] : [{ code: "BookingCom", name: "Booking.com", perNightUsd: price, taxUsd: null }],
    rating: 4.3,
    ...over,
  };
}
