import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { reelMeta } from "@/features/share/reels";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const meta = await reelMeta((await params).id);
  if (!meta) return { title: "Reel not found · noth" };
  const title = `${meta.title} · a trip planned on noth`;
  return {
    title,
    description: "Every day mapped, every price compared. Plan yours free on noth.",
    openGraph: { title, type: "video.other", videos: [{ url: `/api/reels/${meta.id}`, type: meta.type, width: 1080, height: 1920 }] },
    twitter: { card: "player", title },
  };
}

/** A shared trip reel: the video, then the hook to plan your own. */
export default async function ReelPage({ params }: { params: Promise<{ id: string }> }) {
  const meta = await reelMeta((await params).id);
  if (!meta) notFound();
  return (
    <main className="noth-home relative grid min-h-dvh place-items-center px-4 py-8">
      <div className="flex w-full max-w-[420px] flex-col items-center gap-5">
        <video
          src={`/api/reels/${meta.id}`}
          autoPlay
          muted
          loop
          playsInline
          controls
          className="aspect-[9/16] w-full max-w-[min(420px,calc(78dvh*9/16))] rounded-[28px] bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10"
        />
        <div className="text-center">
          <h1 className="text-[24px] font-semibold tracking-[-0.03em]">
            {meta.title}, <span className="font-serif font-normal italic">planned on noth.</span>
          </h1>
          <p className="mt-1 text-[14px] text-ink-3">Every day mapped. Every price compared. Free.</p>
        </div>
        <Link href="/" className="inline-flex h-12 items-center rounded-full bg-ink px-6 text-[15px] font-semibold text-on-ink hover:opacity-85">
          Plan yours →
        </Link>
      </div>
    </main>
  );
}
