"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Plane, Plus, Vote } from "lucide-react";
import { myDecks, type DeckRef } from "@/features/social/client";
import { SiteNav } from "@/features/landing/SiteNav";
import { Reveal } from "@/features/landing/fx";
import { cn } from "@/lib/cn";
import { todayISO } from "@/lib/format";
import { useTrips } from "../hooks";
import { TripCard } from "./TripCard";

export function MyTrips() {
  const trips = useTrips();
  const today = todayISO();
  const [decks, setDecks] = useState<DeckRef[]>([]);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  // /trips?tab=past opens straight on past trips (footer link)
  useEffect(() => {
    if (new URLSearchParams(location.search).get("tab") === "past") setTab("past");
  }, []);
  useEffect(() => setDecks(myDecks().filter((d) => !d.tripId)), []);

  const upcoming = useMemo(() => (trips ?? []).filter((t) => t.endDate >= today), [trips, today]);
  const past = useMemo(() => (trips ?? []).filter((t) => t.endDate < today), [trips, today]);
  const list = tab === "upcoming" ? upcoming : past;

  return (
    <div className="noth-home min-h-dvh overflow-x-clip text-ink">
      <SiteNav />

      <main className="mx-auto max-w-[1200px] px-4 pt-14 pb-24">
        <Reveal className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <span className="noth-eyebrow">Your travel</span>
            <h1 className="noth-frost mt-5 text-[48px] leading-[1] font-semibold tracking-[-0.05em] md:text-[64px]">My trips</h1>
            <p className="mt-3 text-[16px] text-ink-3">Everything you&apos;ve planned, saved on this device.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="noth-glass flex rounded-full p-1">
              {(["upcoming", "past"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cn("h-9 rounded-full px-4 text-[13px] font-medium capitalize transition-colors", tab === t ? "bg-ink text-on-ink" : "text-ink-2 hover:text-ink")}
                >
                  {t} <span className="num opacity-60">{t === "upcoming" ? upcoming.length : past.length}</span>
                </button>
              ))}
            </div>
            <Link href="/new" className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink transition-opacity hover:opacity-85">
              <Plus size={16} /> New trip
            </Link>
          </div>
        </Reveal>

        {trips === undefined ? (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="noth-glass h-[300px] rounded-[24px]" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <Reveal className="noth-glass noth-spot mt-10 grid place-items-center rounded-[28px] px-6 py-20 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-[18px] bg-ink text-on-ink">
              <Plane size={24} className="-rotate-12" />
            </span>
            <h2 className="mt-5 text-[24px] font-semibold tracking-[-0.03em]">{tab === "upcoming" ? "No trips yet" : "No past trips"}</h2>
            <p className="mt-2 max-w-[360px] text-[15px] text-ink-3">
              {tab === "upcoming" ? "Search a city, island or country and we'll plan every day for you." : "Trips you've finished will show up here."}
            </p>
            {tab === "upcoming" && (
              <Link href="/new" className="mt-6 inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink hover:opacity-85">
                Plan your first trip
              </Link>
            )}
          </Reveal>
        ) : (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((t, i) => (
              <Reveal key={t.id} delay={i * 0.05} className="noth-glass noth-spot noth-lift rounded-[24px] p-2.5 pb-3">
                <TripCard trip={t} />
              </Reveal>
            ))}
          </div>
        )}

        {decks.length > 0 && (
          <section className="mt-16">
            <h2 className="text-[22px] font-semibold tracking-[-0.03em]">Squad votes</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {decks.map((d) => (
                <Link key={d.id} href={`/v/${d.id}`} className="noth-glass noth-spot noth-lift group flex items-center gap-3 rounded-[20px] p-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-ink text-on-ink">
                    <Vote size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{d.title}</span>
                    <span className="block text-[12px] text-ink-3">{d.role === "owner" ? "You started this · see votes" : "You voted · see results"}</span>
                  </span>
                  <ArrowUpRight size={18} className="text-ink-4 transition group-hover:text-ink" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
