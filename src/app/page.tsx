import { TripsHome } from "@/features/trips/components/TripsHome";
import { landingPicks, VIBES } from "@/features/landing/picks";

// Same page for everyone: build it once an hour (picks + photos), serve from cache in between.
export const revalidate = 3600;

export default async function Page() {
  // Rendered on the server so destination photos are in the HTML and start loading immediately.
  const picks = await landingPicks();
  return <TripsHome initialPicks={picks} vibes={VIBES.map((v) => ({ id: v.id, label: v.label, emoji: v.emoji, places: [...v.places] }))} />;
}
