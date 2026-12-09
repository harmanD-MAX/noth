/**
 * Tickets & tours for a sight — the three activity partners on Travelpayouts that pay best for us:
 * GetYourGuide (8%, 31-day cookie), Viator (8%, 30-day cookie), Klook (2–5%, strong in Asia).
 * Links open each site's own search for that place; /api/out adds our tracking.
 */
export const TOUR_SITES = ["GetYourGuide", "Viator", "Klook"] as const;

export function tourLinks(place: string, city: string): Array<{ site: (typeof TOUR_SITES)[number]; url: string }> {
  const q = encodeURIComponent(`${place} ${city}`.trim());
  return [
    { site: "GetYourGuide", url: `https://www.getyourguide.com/s/?q=${q}` },
    { site: "Viator", url: `https://www.viator.com/searchResults/all?text=${q}` },
    { site: "Klook", url: `https://www.klook.com/en-US/search/result/?query=${q}` },
  ];
}
