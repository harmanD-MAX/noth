"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { myDecks, promoter, shareLink, syncSocial, trackRef, type DeckRef } from "@/features/social/client";
import { useOrigin } from "@/features/search/useOrigin";
import type { PromoterStats } from "@/features/social/types";
import { Wordmark } from "@/components/ui/Wordmark";
import { NavAuthButton } from "@/features/auth/AuthContext";
import { ThemeToggle } from "@/features/theme/ThemeProvider";
import { PlaceSearch, encodePlace } from "@/features/search/PlaceSearch";
import type { Place } from "@/features/data/types";
import type { LandingPick } from "@/features/landing/picks";
import { cn } from "@/lib/cn";
import { todayISO } from "@/lib/format";
import { useTrips } from "../hooks";
import { TripCard } from "./TripCard";

const STEPS = [
  { n: "01", title: "Drop a place", body: "We pull the spots worth seeing, real photos and the nearest airport. Ready in seconds.", tone: "bg-[#D7FF3D] text-[#061b31]" },
  { n: "02", title: "Get the whole plan", body: "Land, check in, then every day mapped in 3D. Hit play and watch the route drive itself.", tone: "bg-[#FF4FA3] text-white" },
  { n: "03", title: "Book the cheapest", body: "The same room on five sites, side by side. Flights and car or transit, sorted. You pay them, never us.", tone: "bg-[#5B8CFF] text-white" },
];

const PERKS = ["Fast Google sign-in", "Works offline", "You pay partners, never us"];

/** Scroll to the top search box and put the cursor in it. */
function focusSearch() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="Search destinations"]')?.focus(), 450);
}

export function TripsHome({ initialPicks }: { initialPicks: LandingPick[]; vibes?: unknown }) {
  const router = useRouter();
  const trips = useTrips();
  const today = todayISO();
  const upcoming = useMemo(() => (trips ?? []).filter((t) => t.endDate >= today), [trips, today]);
  const [picks, setPicks] = useState(initialPicks);
  const [word, setWord] = useState(0);
  const [decks, setDecks] = useState<DeckRef[]>([]);
  const [stats, setStats] = useState<PromoterStats | null>(null);
  const [shared, setShared] = useState<string | null>(null);


  const { origin } = useOrigin();
  useEffect(() => {
    setDecks(myDecks());
    trackRef(new URLSearchParams(location.search).get("ref"), "visit");
    void promoter().then(setStats);
  }, []);
  // Finished squad votes plan themselves (or land here as crew) and leave the list; crew trips refresh.
  const originKey = origin?.code ?? "";
  useEffect(() => {
    const home = origin ? { code: origin.code, name: origin.name, city: origin.city, lat: origin.lat, lng: origin.lng } : null;
    void syncSocial(home).then(() => setDecks(myDecks()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originKey]);
  const openDecks = decks.filter((d) => !d.tripId);
  const inviteFriends = async () => {
    const url = `${location.origin}/${stats ? `?ref=${stats.ref}` : ""}`;
    const r = await shareLink(url, "Noth", "✈️ I plan trips on Noth — whole days mapped, hotel prices compared, zero sign-up. Try it:");
    setShared(r === "copied" ? "Link copied!" : r === "shared" ? "Shared!" : null);
    setTimeout(() => setShared(null), 2000);
  };

  // Top up picks that weren't ready when the page rendered.
  useEffect(() => {
    if (initialPicks.filter((p) => p.photo).length >= 3) return;
    fetch("/api/picks")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { picks: LandingPick[] } | null) => d?.picks?.length && setPicks(d.picks))
      .catch(() => {});
  }, [initialPicks]);

  const withPhoto = picks.filter((p) => p.photo);
  const names = withPhoto.length ? withPhoto.map((p) => p.name) : ["Bali", "Tokyo", "Lisbon"];
  useEffect(() => {
    const t = setInterval(() => setWord((w) => (w + 1) % names.length), 2200);
    return () => clearInterval(t);
  }, [names.length]);

  const go = (p: Place) => router.push(`/new?p=${encodePlace(p)}`);
  // Hero polaroids: Dubai skyline, Ladakh, Goa (fall back to any photo if one isn't ready yet).
  const heroNames = ["Dubai", "Ladakh", "Goa"];
  const hero = [
    ...heroNames.map((n) => withPhoto.find((p) => p.name === n)).filter((p): p is LandingPick => !!p),
    ...withPhoto.filter((p) => !heroNames.includes(p.name)),
  ].slice(0, 3);

  return (
    <div className="noth-home min-h-dvh overflow-x-clip text-ink">
      {/* Floating glass navbar: logo + theme toggle + login only */}
      <header className="sticky top-3 z-30 mx-auto max-w-[1160px] px-4 pt-3">
        <div className="flex h-14 items-center justify-between gap-3 rounded-full border border-line/80 bg-surface/85 pr-2 pl-4 shadow-[0_10px_30px_-10px_rgba(6,27,49,0.16)] backdrop-blur-xl sm:pr-2.5 sm:pl-5">
          <Wordmark />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <NavAuthButton />
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-[1160px] gap-10 px-4 pt-10 pb-14 md:grid-cols-[1.1fr_1fr] md:items-center md:pt-16 md:pb-20">
        <div>
          <span className="inline-flex -rotate-2 rounded-full bg-[#061b31] px-3 py-1 text-[12px] font-semibold text-[#D7FF3D] ring-1 ring-[#D7FF3D]/30">Your out-of-office starts here</span>
          <h1 className="mt-5 text-[46px] leading-[0.98] font-semibold tracking-[-0.045em] md:text-[76px]">
            Plan the escape
            <br />
            to{" "}
            <span key={names[word % names.length]} className="noth-word inline-block rounded-[14px] bg-[#D7FF3D] px-3 pb-1 text-[#061b31]">
              {names[word % names.length]}
            </span>
          </h1>
          <p className="mt-5 max-w-[500px] text-[18px] leading-[1.5] text-ink-2">
            Days planned. Prices compared. Fast Google sign-in. <span className="font-semibold text-ink">Just go.</span>
          </p>
          <PlaceSearch className="mt-7 max-w-[560px]" onPick={go} placeholder="Where are we going?" autoFocus />
          <p className="mt-4 text-[13px] text-ink-3">{PERKS.join(" · ")}</p>
        </div>

        {/* Polaroids */}
        <div className="relative hidden h-[480px] md:block">
          {hero.map((p, k) => (
            <motion.button
              key={p.name}
              initial={{ opacity: 0, y: 30, rotate: 0 }}
              animate={{ opacity: 1, y: 0, rotate: [-6, 5, -2][k] }}
              transition={{ type: "spring", stiffness: 120, damping: 14, delay: 0.1 + k * 0.12 }}
              whileHover={{ scale: 1.04, rotate: 0, zIndex: 20 }}
              onClick={() => go(p.place)}
              className={cn(
                "noth-keep-light absolute rounded-[6px] bg-white p-2.5 pb-10 shadow-[0_20px_40px_-12px_rgba(6,27,49,0.35)]",
                ["top-4 left-0 w-[58%]", "top-0 right-0 w-[48%]", "right-[10%] bottom-0 w-[50%]"][k],
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.hero} alt={p.name} className="aspect-[4/3] w-full rounded-[3px] object-cover" fetchPriority={k === 0 ? "high" : "auto"} />
              <span className="absolute bottom-2.5 left-3 font-[cursive] text-[18px] text-[#50617a]">{p.name}</span>
            </motion.button>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-[1160px] px-4 pt-16">
        <h2 className="text-[30px] font-semibold tracking-[-0.03em] md:text-[40px]">Three taps. Whole trip.</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {STEPS.map(({ n, title, body, tone }, i) => (
            <motion.div
              key={n}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ delay: i * 0.08 }}
              className={cn("rounded-[26px] p-6", tone)}
            >
              <span className="text-[44px] leading-none font-semibold tracking-[-0.04em] opacity-90">{n}</span>
              <h3 className="mt-6 text-[22px] font-semibold tracking-[-0.02em]">{title}</h3>
              <p className="mt-2 text-[15px] leading-[1.5] opacity-85">{body}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Your trips */}
      {upcoming.length > 0 && (
        <section id="your-trips" className="mx-auto max-w-[1160px] scroll-mt-20 px-4 pt-16">
          <h2 className="text-[30px] font-semibold tracking-[-0.03em] md:text-[40px]">Your trips</h2>
          <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((t) => (
              <TripCard key={t.id} trip={t} />
            ))}
          </div>
        </section>
      )}

      {/* Squad votes you started or swiped on */}
      {openDecks.length > 0 && (
        <section className="mx-auto max-w-[1160px] px-4 pt-12">
          <h2 className="text-[24px] font-semibold tracking-[-0.03em] md:text-[30px]">Squad votes</h2>
          <div className="no-scrollbar mt-4 flex gap-3 overflow-x-auto pb-1">
            {openDecks.map((d) => (
              <Link
                key={d.id}
                href={d.tripId ? `/trip/${d.tripId}` : `/v/${d.id}`}
                className="flex w-[240px] shrink-0 items-center gap-3 rounded-[18px] border border-line bg-white p-3.5 hover:border-line-strong"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-[#FF4FA3]/15 text-[22px]">{d.tripId ? "🏆" : "🗳️"}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{d.title}</span>
                  <span className="block text-[12px] text-ink-3">{d.tripId ? "Planned — open trip" : d.role === "owner" ? "You started this · see votes" : "You voted · see results"}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Squad */}
      <section className="mx-auto max-w-[1160px] px-4 pt-16 pb-6">
        <div className="relative flex flex-col gap-6 overflow-hidden rounded-[28px] border border-white/10 bg-[#061b31] p-7 text-white md:flex-row md:items-center md:justify-between md:p-10">
          <div className="relative z-10">
            <span className="text-[13px] font-semibold text-[#D7FF3D]">Squad trip?</span>
            <h3 className="mt-2 text-[28px] leading-tight font-semibold tracking-[-0.03em] md:text-[36px]">Swipe on places. Majority wins.</h3>
            <p className="mt-2 max-w-[520px] text-[15px] text-white/70">
              Add a few destinations, drop one link in the group chat. Everyone swipes right or left with emoji reactions, the live board updates, and
              the winner turns into a full plan in your trips.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link
                href="/squad/new"
                className="inline-flex h-12 items-center justify-center rounded-full bg-[#D7FF3D] px-6 text-[15px] font-semibold text-[#061b31] hover:brightness-95"
              >
                👯 Plan a group trip
              </Link>
              <button onClick={focusSearch} className="inline-flex h-12 items-center justify-center rounded-full border border-white/25 px-6 text-[15px] font-semibold text-white hover:bg-white/10">
                Already know where? Plan it
              </button>
            </div>
          </div>
          {/* swipe stack teaser */}
          <div className="relative z-10 mx-auto h-[220px] w-[200px] shrink-0 md:mx-0">
            {(withPhoto.length >= 3 ? withPhoto.slice(0, 3) : []).map((p, k) => (
              <motion.div
                key={p.name}
                className="absolute inset-0 overflow-hidden rounded-[20px] border-4 border-white shadow-xl"
                initial={{ rotate: 0, x: 0 }}
                whileInView={{ rotate: [-10, 8, 0][k], x: [-28, 24, 0][k] }}
                viewport={{ once: true }}
                transition={{ type: "spring", stiffness: 120, damping: 12, delay: k * 0.1 }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.photo} alt="" className="h-full w-full object-cover" />
                {k === 2 && (
                  <span className="absolute top-3 left-3 -rotate-12 rounded-[8px] border-[3px] border-[#22c55e] px-2 text-[18px] font-black text-[#22c55e]">I’M IN</span>
                )}
                <span className="absolute bottom-2 left-3 text-[16px] font-semibold drop-shadow">{p.name}</span>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Promoter: bring friends, level up */}
      <section className="mx-auto max-w-[1160px] px-4 pt-6 pb-6">
        <div className="flex flex-col gap-4 rounded-[28px] bg-[#FF4FA3] p-7 text-white md:flex-row md:items-center md:justify-between md:p-9">
          <div>
            <span className="text-[13px] font-semibold opacity-90">Crew level</span>
            <h3 className="mt-1 text-[26px] leading-tight font-semibold tracking-[-0.03em] md:text-[32px]">
              {stats ? `${stats.level.emoji} ${stats.level.name}` : "🧭 Explorer"}
            </h3>
            <p className="mt-1.5 max-w-[520px] text-[15px] opacity-90">
              {stats && stats.voted + stats.planned > 0
                ? `${stats.voted + stats.planned} friend${stats.voted + stats.planned > 1 ? "s" : ""} joined through you${stats.visits ? ` · ${stats.visits} checked out your links` : ""}.`
                : "Share Noth, your trips or a squad vote. Every friend who joins levels you up."}
              {stats?.next ? ` ${stats.next.need} more to ${stats.next.emoji} ${stats.next.name}.` : ""}
            </p>
            {stats?.next && (
              <div className="mt-3 h-2 w-full max-w-[360px] overflow-hidden rounded-full bg-white/25">
                <motion.div
                  className="h-full rounded-full bg-[#D7FF3D]"
                  initial={{ width: 0 }}
                  whileInView={{ width: `${Math.max(6, (1 - stats.next.need / Math.max(1, stats.next.need + stats.voted + stats.planned)) * 100)}%` }}
                  viewport={{ once: true }}
                />
              </div>
            )}
          </div>
          <button
            onClick={inviteFriends}
            className="inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#061b31] hover:bg-white/90"
          >
            {shared ?? "Invite friends"}
          </button>
        </div>
      </section>

      <footer className="mx-auto max-w-[1160px] px-4 pt-8 pb-12 text-[12px] leading-[1.6] text-ink-4">
        <p>Prices from Booking.com, Agoda, Trip.com, Aviasales, Kiwi.com and DiscoverCars.</p>
        <p className="mt-2">
          Noth is free. When you book through a partner we may earn a commission. It never changes your price. Maps © OpenStreetMap contributors,
          OpenFreeMap. Photos from Wikimedia Commons.
        </p>
      </footer>
    </div>
  );
}
