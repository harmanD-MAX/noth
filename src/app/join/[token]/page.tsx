import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { verifyInvite } from "@/features/invite/token";
import { Wordmark } from "@/components/ui/Wordmark";
import { daysBetween, fmtRange } from "@/lib/format";
import { JoinCrew } from "@/features/social/JoinCrew";

export const metadata: Metadata = { title: "Trip invite", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Luma-style invite card. Verifies the HMAC server-side; a tampered link never renders trip details. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const res = await verifyInvite(decodeURIComponent(token));

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-4">
      <header className="flex h-14 items-center">
        <Wordmark />
      </header>
      <main className="grid flex-1 place-items-center pb-16">
        {res.ok ? (
          <div className="w-full rounded-[24px] border border-line bg-surface p-6 text-center shadow-[var(--shadow-float)]">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-ember-soft text-ember">
              <Users size={22} />
            </div>
            <p className="mt-4 text-[13px] font-medium uppercase tracking-[0.06em] text-ink-3">You’re invited</p>
            <h1 className="noth-frost font-semibold tracking-[-0.045em] mt-1 text-[38px] leading-[1]">{res.data.dst}</h1>
            <p className="num mt-2 text-[15px] text-ink-2">
              {fmtRange(res.data.sd, res.data.ed)} · {daysBetween(res.data.sd, res.data.ed)}n · {res.data.n} travelers
            </p>
            <JoinCrew token={decodeURIComponent(token)} tripId={res.data.tid} />
          </div>
        ) : (
          <div className="text-center">
            <h1 className="text-[20px] font-semibold">This invite doesn’t work</h1>
            <p className="mt-1 text-ink-3">
              {res.reason === "expired" ? "It has expired. Ask for a fresh link." : "The link is broken or was changed."}
            </p>
            <Link href="/" className="mt-4 inline-block font-medium underline underline-offset-4">
              Open Noth
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
