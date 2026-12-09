import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getDeck } from "@/features/social/server";
import { SwipeDeck } from "@/features/social/SwipeDeck";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const deck = /^[a-z0-9]{6,16}$/.test(id) ? await getDeck(id, null).catch(() => null) : null;
  if (!deck || deck === "missing") return { title: "Squad vote", robots: { index: false } };
  const names = deck.options.map((o) => o.name).join(" vs ");
  return {
    title: `${deck.title} — vote`,
    description: `🗳️ ${names}. Swipe your vote — the winner gets planned on Noth.`,
    robots: { index: false },
    openGraph: { title: `🗳️ ${deck.title}`, description: `${names} — swipe your vote on Noth` },
  };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{6,16}$/.test(id)) notFound();
  return (
    <Suspense>
      <SwipeDeck id={id} />
    </Suspense>
  );
}
