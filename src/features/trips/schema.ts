import { z } from "zod";

export const ISODate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const TripMode = z.enum(["solo", "group"]);
export type TripMode = z.infer<typeof TripMode>;

export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "JPY", "THB", "IDR", "MYR", "CHF"] as const;
export const HomeCurrency = z.enum(CURRENCIES);
export type HomeCurrency = z.infer<typeof HomeCurrency>;

export const TripPrefs = z.object({
  pace: z.number().int().min(1).max(5),
  budget: z.number().int().min(1).max(4),
  vibe: z.number().int().min(0).max(100),
});
export type TripPrefs = z.infer<typeof TripPrefs>;

export const AirportRef = z.object({
  code: z.string().length(3),
  name: z.string(),
  city: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});
export type AirportRef = z.infer<typeof AirportRef>;

/** Where a road trip starts: your own location, not an airport. */
export const HomePoint = z.object({ name: z.string().trim().min(1).max(80), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export type HomePoint = z.infer<typeof HomePoint>;
/** How you get there: fly from your airport, or drive from home. */
export const TravelMode = z.enum(["fly", "drive"]);

/** A destination resolved from live data (Photon + Wikipedia + Travelpayouts). */
export const Destination = z.object({
  id: z.string(),
  name: z.string(),
  region: z.string().optional(),
  country: z.string(),
  countryCode: z.string().length(2),
  lat: z.number(),
  lng: z.number(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  photo: z.string().url().optional(),
  photoCredit: z.string().url().optional(),
  extract: z.string().optional(),
  wikidata: z.string().optional(),
  airport: AirportRef.optional(),
});
export type Destination = z.infer<typeof Destination>;

/** A place you added yourself ("add my own place"). */
export const CustomPlace = z.object({
  id: z.string().regex(/^custom:[A-Za-z0-9_-]{4,40}$/),
  name: z.string().trim().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type CustomPlace = z.infer<typeof CustomPlace>;

/**
 * Your changes on top of the automatic plan. A day listed in `days` keeps exactly those sights in that
 * order (meals and hotel are still added around them); other days are auto-planned without them.
 */
export const PlanEdits = z.object({
  days: z.record(z.string().regex(/^\d{1,2}$/), z.array(z.string().max(80)).max(20)).default({}),
  custom: z.array(CustomPlace).max(40).default([]),
  /** minutes after midnight the day starts (e.g. 540 = 9:00) */
  start: z.record(z.string().regex(/^\d{1,2}$/), z.number().int().min(300).max(720)).default({}),
});
export type PlanEdits = z.infer<typeof PlanEdits>;

/** Something the user told us they booked on a partner site (we never book or take payment). */
export const Booking = z.object({
  kind: z.enum(["stay", "flight"]),
  /** hotel id, or flight route key like "DEL-ATQ-2026-12-20" */
  ref: z.string().max(80),
  name: z.string().max(120),
  site: z.string().max(40).optional(),
  priceUsd: z.number().nonnegative().optional(),
  at: z.number().int(),
});
export type Booking = z.infer<typeof Booking>;

export const Trip = z
  .object({
    id: z.string().min(8).max(32),
    name: z.string().trim().min(1).max(80),
    destination: Destination,
    origin: AirportRef.optional(),
    /** "drive" = a road trip from `home`; missing = fly (older trips) */
    travel: TravelMode.optional(),
    home: HomePoint.optional(),
    startDate: ISODate,
    endDate: ISODate,
    mode: TripMode,
    travelers: z.number().int().min(1).max(30),
    homeCurrency: HomeCurrency,
    prefs: TripPrefs,
    /** Places the user skipped — the plan re-flows without them. */
    hidden: z.array(z.string().max(80)).max(500).default([]),
    /** your hand edits to the plan (reorder, move between days, own places, start times) */
    edits: PlanEdits.optional(),
    /** Hotel the user picked as base (TripAdvisor id). Days start/end here. */
    stayId: z.string().optional(),
    /** group trips: the organiser's hotel, pinned so every crew copy stays at the same place */
    base: z.object({ id: z.string(), name: z.string(), lat: z.number(), lng: z.number(), photo: z.string().url().optional() }).optional(),
    /** What the user confirmed they booked (hotel, flights). */
    bookings: z.array(Booking).max(40).default([]),
    /** set once the owner shared a view-only link; later edits re-sync the shared copy */
    sharedAt: z.number().int().optional(),
    /** "crew" = a friend's trip you joined: view-only copy synced from the organiser */
    role: z.enum(["owner", "crew"]).default("owner"),
    ownerDeviceId: z.string().min(8),
    createdAt: z.number().int(),
    updatedAt: z.number().int(),
  })
  .refine((t) => t.endDate >= t.startDate, { message: "Trip must end on or after it starts", path: ["endDate"] })
  .refine((t) => (t.mode === "solo" ? t.travelers === 1 : t.travelers >= 2), {
    message: "Solo trips have 1 traveler; group trips have 2+",
    path: ["travelers"],
  });
export type Trip = z.infer<typeof Trip>;

export const TripDraft = z.object({
  destination: Destination,
  origin: AirportRef.optional(),
  travel: TravelMode.optional(),
  home: HomePoint.optional(),
  startDate: ISODate,
  endDate: ISODate,
  mode: TripMode,
  travelers: z.number().int().min(1).max(30),
  homeCurrency: HomeCurrency,
  prefs: TripPrefs,
});
export type TripDraft = z.infer<typeof TripDraft>;

/** Search radius for sights/hotels, from the place's extent (city ≈ 10 km, state up to 35 km). */
export function tripRadiusKm(d: Destination): number {
  if (!d.bbox) return 10;
  const [w, s, e, n] = d.bbox;
  const h = (n - s) * 111;
  const wkm = (e - w) * 111 * Math.cos((d.lat * Math.PI) / 180);
  return Math.round(Math.min(35, Math.max(5, Math.sqrt(h * h + wkm * wkm) / 2)));
}
