import { z } from "zod";

/** Domain shapes returned by our /api routes. Shared by server (producer) and client (consumer). */

export const Place = z.object({
  id: z.string(), // "R11251493" = OSM type + id
  name: z.string(),
  kind: z.string(), // city | town | state | country | ...
  region: z.string().optional(),
  country: z.string(),
  countryCode: z.string().length(2),
  lat: z.number(),
  lng: z.number(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
});
export type Place = z.infer<typeof Place>;

export const Photo = z.object({
  url: z.string().url(),
  width: z.number().optional(),
  height: z.number().optional(),
  /** Where the photo + its licence live (Wikimedia Commons / Wikipedia). */
  credit: z.string().url().optional(),
});
export type Photo = z.infer<typeof Photo>;

export const Profile = z.object({
  title: z.string(),
  extract: z.string(),
  photo: Photo.optional(),
  wikidata: z.string().optional(),
  wikipediaUrl: z.string().url().optional(),
});
export type Profile = z.infer<typeof Profile>;

export const PoiCategory = z.enum(["culture", "nature", "landmark", "food", "cafe", "nightlife"]);
export type PoiCategory = z.infer<typeof PoiCategory>;

export const Poi = z.object({
  id: z.string(),
  name: z.string(),
  category: PoiCategory,
  lat: z.number(),
  lng: z.number(),
  /** 0..1, deterministic: Wikipedia language editions for sights, tag completeness for food. */
  popularity: z.number().min(0).max(1),
  description: z.string().optional(),
  photo: z.string().url().optional(),
  url: z.string().url().optional(),
  cuisine: z.string().optional(),
  hours: z.string().optional(),
  /** weekly opening times Mon..Sun as [openMin, closeMin] (null = closed), from OpenStreetMap */
  week: z.array(z.tuple([z.number(), z.number()]).nullable()).length(7).optional(),
  source: z.enum(["wikidata", "osm"]),
});
export type Poi = z.infer<typeof Poi>;

export const Airport = z.object({
  code: z.string().length(3),
  name: z.string(),
  city: z.string(),
  countryCode: z.string().length(2),
  lat: z.number(),
  lng: z.number(),
});
export type Airport = z.infer<typeof Airport>;

export const SiteRate = z.object({
  code: z.string(), // BookingCom | Agoda | CtripTA | ...
  name: z.string(),
  perNightUsd: z.number(),
  taxUsd: z.number().nullable(),
});
export type SiteRate = z.infer<typeof SiteRate>;

export const Hotel = z.object({
  id: z.string(), // TripAdvisor "d" id
  name: z.string(),
  lat: z.number(),
  lng: z.number(),
  photo: z.string().url().optional(),
  rating: z.number().optional(),
  reviews: z.number().optional(),
  type: z.string().optional(),
  labels: z.array(z.string()).default([]),
  rates: z.array(SiteRate),
});
export type Hotel = z.infer<typeof Hotel>;

export const FlightOffer = z.object({
  departAt: z.string(),
  returnAt: z.string().optional(),
  price: z.number(),
  currency: z.string(),
  airline: z.string(),
  transfers: z.number(),
  returnTransfers: z.number().optional(),
  durationMin: z.number().optional(),
  origin: z.string(),
  destination: z.string(),
  link: z.string(),
  /** total days away from your exact dates (depart + return), 0 = exact */
  offDays: z.number().optional(),
  /** priced as two one-way tickets (no cached round-trip fare for this route) */
  twoOneWays: z.boolean().optional(),
  /** your airport had no saved fares: this one is from a nearby bigger airport */
  fromAlt: z.object({ code: z.string(), city: z.string(), km: z.number() }).optional(),
});
export type FlightOffer = z.infer<typeof FlightOffer>;

export const FlightsResult = z.object({
  status: z.enum(["ok", "needs_token", "unavailable"]),
  offers: z.array(FlightOffer),
  /** Search deep links that always work (no token needed). */
  searchLinks: z.array(z.object({ site: z.string(), url: z.string() })),
});
export type FlightsResult = z.infer<typeof FlightsResult>;
