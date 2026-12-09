import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getSharedTrip } from "@/features/social/server";
import { TripHub } from "@/features/trips/components/TripHub";
import { daysBetween, fmtRange } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const s = /^[a-z0-9]{8,32}$/.test(id) ? await getSharedTrip(id).catch(() => null) : null;
  if (!s || s === "missing") return { title: "Shared trip", robots: { index: false } };
  const t = s.trip;
  const by = s.creatorName ? `Planned by ${s.creatorName} · ` : "";
  const desc = `${by}${daysBetween(t.startDate, t.endDate)} nights · ${fmtRange(t.startDate, t.endDate)} — day plans, stays and routes, planned on Noth.`;
  return {
    title: s.creatorName ? `${s.creatorName}’s ${t.destination.name} trip` : `${t.destination.name} trip`,
    description: desc,
    robots: { index: false },
    openGraph: { title: s.creatorName ? `🗺️ ${s.creatorName}’s ${t.destination.name} trip` : `🗺️ ${t.destination.name} trip`, description: desc, images: t.destination.photo ? [t.destination.photo] : undefined },
  };
}

/** View-only shared trip: same live plan, maps and prices as the owner sees — no edits. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{8,32}$/.test(id)) notFound();
  const shared = await getSharedTrip(id).catch(() => null);
  if (!shared || shared === "missing") {
    return (
      <div className="grid min-h-dvh place-items-center px-4 text-center">
        <div>
          <p className="text-[18px] font-semibold">This shared trip isn’t available</p>
          <p className="mt-1 text-ink-3">{shared === null ? "Sharing is offline right now — try again shortly." : "The link may be wrong or was removed."}</p>
          <Link href="/" className="mt-3 inline-block font-medium text-primary underline underline-offset-4">
            Plan your own trip
          </Link>
        </div>
      </div>
    );
  }
  return (
    <Suspense>
      <TripHub id={shared.trip.id} shared={{ trip: shared.trip, ref: shared.ref, creatorName: shared.creatorName }} />
    </Suspense>
  );
}
