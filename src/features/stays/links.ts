/**
 * Hotel deep links — ONLY sites with an affiliate programme (we earn when you book).
 * Every click goes through /api/out, which adds our partner id server-side (see /api/out PARTNERS).
 * Prices from TripAdvisor's comparison are for 2 adults in 1 room, so links ask for the same
 * occupancy per room: ⌈guests/2⌉ rooms, guests split across them — the page then shows that exact stay.
 */

export interface Stay {
  hotel: string;
  city: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string;
  guests: number;
}

const rooms = (g: number) => Math.max(1, Math.ceil(g / 2));
const nights = (i: string, o: string) => Math.max(1, Math.round((Date.parse(o) - Date.parse(i)) / 86_400_000));

/** Join hotel and city without repeating the city when the hotel name already ends with it. */
export function placeQuery(hotel: string, city: string, sep = ", "): string {
  const h = hotel.trim();
  const c = city.trim();
  if (!c) return h;
  if (!h) return c;
  if (h.toLowerCase().endsWith(c.toLowerCase())) return h;
  return `${h}${sep}${c}`;
}

/**
 * Affiliate hotel partners — the three best earners on Travelpayouts for us (Booking.com 3–5%,
 * Agoda 1–6%, Trip.com 1–5.5% with a 7–30 day cookie). Keyed by TripAdvisor's comparison codes.
 */
export const HOTEL_PARTNERS: Record<string, { name: string; url: (s: Stay) => string }> = {
  BookingCom: {
    name: "Booking.com",
    url: (s) =>
      `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(placeQuery(s.hotel, s.city))}&checkin=${s.checkIn}&checkout=${s.checkOut}&group_adults=${s.guests}&no_rooms=${rooms(s.guests)}&group_children=0`,
  },
  Agoda: {
    name: "Agoda",
    url: (s) =>
      `https://www.agoda.com/search?textToSearch=${encodeURIComponent(placeQuery(s.hotel, s.city))}&hotel=${encodeURIComponent(s.hotel)}&city=${encodeURIComponent(s.city)}&checkIn=${s.checkIn}&checkOut=${s.checkOut}&los=${nights(s.checkIn, s.checkOut)}&rooms=${rooms(s.guests)}&adults=${s.guests}&children=0`,
  },
  CtripTA: {
    name: "Trip.com",
    url: (s) =>
      `https://www.trip.com/global-gssearch/searchlist/search?keyword=${encodeURIComponent(placeQuery(s.hotel, s.city, " "))}`,
  },
};

export const isHotelPartner = (code: string) => code in HOTEL_PARTNERS;

export function hotelLink(code: string, s: Stay): string | null {
  return HOTEL_PARTNERS[code]?.url(s) ?? null;
}

export function outLink(url: string, tripId: string, itemId: string): string {
  const sid = `${tripId}_${itemId.replace(/[^A-Za-z0-9:_-]/g, "").slice(0, 60)}`;
  return `/api/out?u=${encodeURIComponent(url)}&sid=${encodeURIComponent(sid)}`;
}

export const SITE_SHORT: Record<string, string> = Object.fromEntries(Object.entries(HOTEL_PARTNERS).map(([k, v]) => [k, v.name]));
