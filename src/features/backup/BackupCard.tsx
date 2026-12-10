"use client";

import { Cloud, Pencil, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "@/features/auth/AuthContext";

/** Google-account cloud sync card (replaces recovery codes). */
export function BackupCard() {
  const { user, loading, requireSignIn, openNamePrompt } = useAuth();

  if (loading) {
    return <div className="h-[116px] rounded-[28px] border border-line bg-white/60" aria-hidden />;
  }

  return (
    <div className="rounded-[28px] border border-line bg-white/80 p-6 backdrop-blur md:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-ok-soft text-ok">
            {user ? <ShieldCheck size={22} /> : <Cloud size={22} />}
          </span>
          <div className="min-w-0">
            <h3 className="text-[20px] font-semibold tracking-[-0.02em]">
              {user ? `Synced as ${user.name ?? user.email}` : "Sync trips across devices"}
            </h3>
            <p className="mt-1 text-[14px] text-ink-2">
              {user
                ? `Signed in with ${user.email}. Your trips and edits back up automatically across phones and laptops.`
                : "Sign in with Google so your trips stay saved across devices and friends see your name when you share."}
            </p>
          </div>
        </div>

        {user ? (
          <button
            type="button"
            onClick={openNamePrompt}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-line bg-white px-4 text-[13px] font-semibold text-ink hover:border-line-strong"
          >
            <Pencil size={14} /> Edit name
          </button>
        ) : (
          <button
            type="button"
            onClick={() => requireSignIn("/")}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 text-[14px] font-semibold text-on-primary hover:bg-primary-hover"
          >
            <Sparkles size={15} /> Sign in with Google
          </button>
        )}
      </div>
    </div>
  );
}
