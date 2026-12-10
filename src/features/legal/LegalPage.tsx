import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";

/** Shared layout for the legal pages: editorial header, readable column, plain sections. */
export function LegalPage({ label, title, updated, children }: { label: string; title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="noth-home min-h-dvh text-ink">
      <header className="mx-auto flex h-20 max-w-[760px] items-center justify-between px-4">
        <Wordmark />
        <nav className="flex gap-5 text-[14px] text-ink-3">
          <Link href="/privacy" className="hover:text-ink">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-ink">
            Terms
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-[760px] px-4 pt-10 pb-24">
        <span className="noth-eyebrow">{label}</span>
        <h1 className="noth-frost mt-5 text-[44px] leading-[1] font-semibold tracking-[-0.05em] md:text-[60px]">{title}</h1>
        <p className="mt-4 font-mono text-[12px] tracking-[0.12em] text-ink-4 uppercase">Last updated {updated}</p>
        <div className="noth-legal mt-12">{children}</div>
        <p className="mt-16 border-t border-ink/[0.08] pt-6 text-[13px] text-ink-4">
          Questions? Write to us at <a href="mailto:hello@noth.app">hello@noth.app</a>.
        </p>
      </main>
    </div>
  );
}
