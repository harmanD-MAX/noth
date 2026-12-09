import type { LatLng } from "@/lib/geo";

/**
 * Ride-hailing deep links. This is integration config, not data: each app's link format is fixed by the app,
 * and there is no open source of "which apps work in which country" or of live fares (Wikidata's coverage is
 * patchy: Ola lists 1 country, Bolt 0). The app itself shows the real fare once opened with our pickup/drop.
 * `countries` = where the link is known to work; omitted = worldwide.
 */
interface Provider {
  name: string;
  note: string;
  countries?: string[];
  url: (from: LatLng, to: LatLng, toName: string) => string;
}

const PROVIDERS: Provider[] = [
  {
    name: "Uber",
    note: "See fare",
    url: (f, t, n) =>
      `https://m.uber.com/ul/?action=setPickup&pickup[latitude]=${f.lat}&pickup[longitude]=${f.lng}&dropoff[latitude]=${t.lat}&dropoff[longitude]=${t.lng}&dropoff[nickname]=${encodeURIComponent(n)}`,
  },
  {
    name: "Ola",
    note: "See fare",
    countries: ["IN"],
    url: (f, t) => `https://olawebcdn.com/assets/ola-universal-link.html?lat=${f.lat}&lng=${f.lng}&drop_lat=${t.lat}&drop_lng=${t.lng}`,
  },
  {
    name: "Google Maps",
    note: "Compare all options",
    url: (f, t) => `https://www.google.com/maps/dir/?api=1&origin=${f.lat},${f.lng}&destination=${t.lat},${t.lng}&travelmode=driving`,
  },
];

export function rideOptions(countryCode: string, from: LatLng, to: LatLng, toName: string) {
  return PROVIDERS.filter((p) => !p.countries || p.countries.includes(countryCode)).map((p) => ({
    name: p.name,
    note: p.note,
    url: p.url(from, to, toName),
  }));
}
