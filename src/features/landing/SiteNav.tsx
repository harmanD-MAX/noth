"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { Wordmark } from "@/components/ui/Wordmark";
import { NavAuthButton } from "@/features/auth/AuthContext";
import { ThemeToggle } from "@/features/theme/ThemeProvider";
import { useTrips } from "@/features/trips/hooks";
import { todayISO } from "@/lib/format";
import { cn } from "@/lib/cn";

const LINKS = [
  { label: "How it works", href: "/#how" },
  { label: "Features", href: "/#features" },
  { label: "Destinations", href: "/#destinations" },
  { label: "Squads", href: "/#squad" },
];

/** Floating glass navbar shared by the landing page and My trips. */
export function SiteNav() {
  const path = usePathname();
  const trips = useTrips();
  const today = todayISO();
  const count = useMemo(() => (trips ?? []).filter((t) => t.endDate >= today).length, [trips, today]);

  return (
    <header className="sticky top-3 z-40 mx-auto max-w-[1200px] px-4 pt-3">
      <div className="noth-glass-strong flex h-14 items-center justify-between gap-3 rounded-full pr-2 pl-5">
        <Wordmark />
        <nav className="hidden items-center gap-1 text-[14px] text-ink-2 lg:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="rounded-full px-3.5 py-2 transition-colors hover:bg-ink/[0.05] hover:text-ink">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/trips"
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium transition-colors",
              path === "/trips" ? "bg-ink text-on-ink" : "text-ink-2 hover:bg-ink/[0.05] hover:text-ink",
            )}
          >
            My trips
            {count > 0 && (
              <span className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold", path === "/trips" ? "bg-on-ink text-ink" : "bg-ink text-on-ink")}>
                {count}
              </span>
            )}
          </Link>
          <ThemeToggle compact />
          <NavAuthButton compact />
        </div>
      </div>
    </header>
  );
}
