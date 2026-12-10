"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
  Dices,
  Plus,
  Search,
} from "lucide-react";
import { promoter, shareLink, syncSocial, trackRef } from "@/features/social/client";
import { useOrigin } from "@/features/search/useOrigin";
import type { PromoterStats } from "@/features/social/types";
import { Wordmark } from "@/components/ui/Wordmark";
import { Magnet, StarBorder, TiltCard } from "@/components/fx";
import { PlaceSearch, encodePlace } from "@/features/search/PlaceSearch";
import type { Place } from "@/features/data/types";
import type { LandingPick } from "@/features/landing/picks";
import { AirplaneIntro } from "@/features/landing/AirplaneIntro";
import { FlightDivider } from "@/features/landing/FlightLines";
import { SiteNav } from "@/features/landing/SiteNav";
import { Reveal } from "@/features/landing/fx";
import { Story } from "@/features/landing/Story";
import { ReplacesApps } from "@/features/landing/ReplacesApps";
import { HeroCollage } from "@/features/landing/HeroCollage";
import { SHOWCASE } from "@/features/landing/showcase";
import { cn } from "@/lib/cn";

type Vibe = { id: string; label: string; emoji: string; places: string[] };


const FAQ = [
  { q: "Is it free?", a: "Yes. When you book through a partner we may earn a small commission. It never changes your price." },
  { q: "Do I need an account?", a: "No. Trips live on your device. Sign in with Google only if you want them everywhere." },
  { q: "Does it work without internet?", a: "Once a trip is open it's saved offline: plan, map route and bookings." },
  { q: "Can I plan with friends?", a: "Start a squad vote, share one link, everyone swipes. The winner becomes a full plan for the crew." },
];



function focusSearch() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="Search destinations"]')?.focus(), 500);
}

export function TripsHome({ initialPicks, vibes = [] }: { initialPicks: LandingPick[]; vibes?: Vibe[] }) {
  const router = useRouter();
  const [picks, setPicks] = useState(initialPicks);
  const [stats, setStats] = useState<PromoterStats | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const [vibe, setVibe] = useState(vibes[0]?.id ?? "beach");
  const [faq, setFaq] = useState<number | null>(0);

  const { origin } = useOrigin();
  useEffect(() => {
    trackRef(new URLSearchParams(location.search).get("ref"), "visit");
    void promoter().then(setStats);
  }, []);
  // Finished squad votes plan themselves (or land here as crew).
  const originKey = origin?.code ?? "";
  useEffect(() => {
    const home = origin ? { code: origin.code, name: origin.name, city: origin.city, lat: origin.lat, lng: origin.lng } : null;
    void syncSocial(home);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originKey]);
  const inviteFriends = async () => {
    const url = `${location.origin}/${stats ? `?ref=${stats.ref}` : ""}`;
    const r = await shareLink(url, "Noth", "✈️ I plan trips on Noth — whole days mapped, hotel prices compared, zero sign-up. Try it:");
    setShared(r === "copied" ? "Link copied" : r === "shared" ? "Shared" : null);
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

  const go = (p: Place) => router.push(`/new?p=${encodePlace(p)}`);

  // Each mood shows its own places: everything tagged with it, plus picks that were claimed as a hero
  // photo first (e.g. Ladakh is a hero pick and also belongs in "mountain therapy").
  const norm = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const vibePlaces = (vibes.find((v) => v.id === vibe)?.places ?? []).map(norm);
  const vibePicks = withPhoto.filter((p) => p.vibe === vibe || vibePlaces.includes(norm(p.name))).slice(0, 4);
  const from = "TOR"; // demo route shown in the previews

  return (
    <div className="noth-home min-h-dvh overflow-x-clip text-ink">
      <AirplaneIntro />
      <SiteNav />

      {/* ---------- Hero: the promise + a living globe of real places ---------- */}
      <section className="relative mx-auto grid max-w-[1240px] gap-6 px-4 pt-14 pb-10 lg:min-h-[86dvh] lg:grid-cols-[1fr_1.05fr] lg:items-center lg:pt-10">
        <div className="relative z-10">
          <Reveal>
            <span className="noth-eyebrow">The one-stop trip planner</span>
          </Reveal>
          <h1 aria-label="One app. The whole trip." className="mt-7 text-[clamp(38px,10.5vw,84px)] leading-[0.92] lg:text-[clamp(50px,5.8vw,96px)] font-semibold tracking-[-0.06em]">
            {["One app.", "The whole trip."].map((line, li) => (
              <span key={line} aria-hidden className="block whitespace-nowrap">
                {line.split(" ").map((w, wi) => (
                  <span key={wi} className="noth-rise mr-[0.22em]">
                    <motion.span
                      className={cn("inline-block", li === 1 && wi === 2 ? "font-serif font-normal tracking-[-0.03em] italic text-ember" : "noth-frost")}
                      initial={{ y: "105%" }}
                      animate={{ y: 0 }}
                      transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1], delay: 0.25 + (li * 2 + wi) * 0.09 }}
                    >
                      {w}
                    </motion.span>
                  </span>
                ))}
              </span>
            ))}
          </h1>
          <Reveal delay={0.55}>
            <p className="mt-7 max-w-[500px] text-[19px] leading-[1.55] text-ink-2">
              Find a place, plan every day, compare every stay and flight, then post it as a reel. <span className="text-ink">Free, no sign-up.</span>
            </p>
          </Reveal>
          <Reveal delay={0.65}>
            <PlaceSearch className="mt-9 max-w-[560px]" onPick={go} placeholder="Where are we going?" autoFocus />
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
              <Link href="/discover" className="group inline-flex items-center gap-2 font-medium text-ink">
                <Dices size={16} className="text-ember transition-transform duration-500 group-hover:rotate-[20deg]" />
                <span className="underline decoration-ink/25 underline-offset-4 group-hover:decoration-ember">No idea where? Get dealt places</span>
              </Link>
              {origin && (
                <span className="font-mono text-[12px] tracking-[0.14em] text-ink-3 uppercase">
                  {origin.code} <span className="text-ember">→</span> anywhere
                </span>
              )}
            </div>
          </Reveal>
        </div>

        {/* Three real places, printed and tagged with what noth works out for you */}
        <div className="relative h-[460px] sm:h-[560px] lg:h-[640px]">
          <HeroCollage picks={SHOWCASE} from={origin?.code} onPick={go} />
        </div>
      </section>

      {/* outbound: the trip leaves */}
      <FlightDivider accent />

      {/* ---------- The problem → the one tab ---------- */}
      <Section id="why" n="01" label="Why noth" title="Planning a trip shouldn’t take seven tabs." sub="It usually does. Watch.">
        <ReplacesApps />
      </Section>

      {/* ---------- The product, told in one scroll ---------- */}
      <section id="how" className="scroll-mt-24 pt-20 md:pt-28">
        <Reveal className="mx-auto mb-4 max-w-[1200px] px-4">
          <span className="noth-eyebrow">
            <b>02</b> How it works
          </span>
          <h2 className="noth-frost mt-5 max-w-[760px] text-[44px] leading-[1] font-semibold tracking-[-0.05em] md:text-[68px]">From no idea to booked. Same tab.</h2>
        </Reveal>
        <Story photos={SHOWCASE} from={origin?.code ?? from} />
      </section>

      {/* ---------- Destinations ---------- */}
      {vibes.length > 0 && withPhoto.length > 0 && (
        <Section id="destinations" n="03" label="Destinations" title="Pick a mood." sub="Hand-picked escapes. Tap one and the plan builds itself.">
          <div className="mb-8 flex justify-center">
            <div className="noth-glass no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full p-1">
              {vibes.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setVibe(v.id)}
                  className={cn("relative h-9 shrink-0 rounded-full px-4 text-[13px] font-medium capitalize transition-colors", vibe === v.id ? "text-on-ink" : "text-ink-2 hover:text-ink")}
                >
                  {vibe === v.id && <motion.span layoutId="vibe-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
                  <span className="relative">
                    {v.emoji} {v.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <AnimatePresence mode="popLayout" initial={false}>
              {vibePicks.map((p, i) => (
                <motion.button
                  key={`${vibe}-${p.name}`}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.45, delay: i * 0.05, ease: [0.2, 0.8, 0.2, 1] }}
                  onClick={() => go(p.place)}
                  className="noth-glass noth-spot noth-lift group rounded-[24px] p-2.5 text-left"
                >
                  <TiltCard max={9} className="rounded-[16px]">
                    <div className="aspect-[4/3] overflow-hidden rounded-[16px] bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.photo} alt={p.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                    </div>
                  </TiltCard>
                  <div className="px-1.5 pt-3 pb-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{p.name}</span>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink/[0.06] text-ink-2 transition group-hover:bg-ink group-hover:text-on-ink">
                        <ArrowUpRight size={14} />
                      </span>
                    </div>
                    <span className="mt-0.5 block truncate text-[12px] text-ink-3">{p.place.country}</span>
                  </div>
                </motion.button>
              ))}
            </AnimatePresence>
          </div>
        </Section>
      )}

      {/* ---------- Squad ---------- */}
      <Section id="squad" n="04" label="Squads" title="Swipe on places. Majority wins." sub="Plan a group trip without the 200-message group chat.">
        <Reveal className="noth-glass noth-spot grid gap-8 rounded-[28px] p-6 md:grid-cols-2 md:items-center md:p-10">
          <div>
            <ul className="grid gap-4">
              {[
                ["Add a few places", "Pick the options you'd be happy with."],
                ["Share one link", "Friends vote with just a name, no sign-up."],
                ["The winner gets planned", "Everyone gets the plan from their own airport."],
              ].map(([t, b], i) => (
                <li key={t} className="flex gap-3">
                  <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink text-[12px] text-on-ink">{i + 1}</span>
                  <span>
                    <span className="block text-[16px] font-medium">{t}</span>
                    <span className="block text-[14px] text-ink-3">{b}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Magnet strength={0.2}>
                <StarBorder>
                  <Link href="/squad/new" className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink transition-opacity hover:opacity-85">
                    Start a squad vote <ArrowRight size={15} />
                  </Link>
                </StarBorder>
              </Magnet>
              <button onClick={inviteFriends} className="noth-glass inline-flex h-11 items-center rounded-full px-5 text-[14px] font-medium text-ink-2 hover:text-ink">
                {shared ?? "Invite friends"}
              </button>
            </div>
            {stats && (
              <p className="mt-5 text-[13px] text-ink-3">
                {stats.level.emoji} {stats.level.name} · {stats.voted + stats.planned} joined through you
                {stats.next ? ` · ${stats.next.need} more to ${stats.next.name}` : ""}
              </p>
            )}
          </div>
          {/* live vote board preview */}
          <div className="noth-glass-strong rounded-[22px] p-5">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-semibold">Spring break 🌴</span>
              <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-3">
                <span className="noth-live" /> 4 voting
              </span>
            </div>
            <div className="mt-4 grid gap-3">
              {(withPhoto.length >= 3 ? withPhoto.slice(0, 3) : []).map((p, i) => {
                const votes = [3, 2, 1][i]!;
                return (
                  <div key={p.name} className="flex items-center gap-3">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-[12px] bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.photo} alt="" className="h-full w-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between text-[14px]">
                        <span className="font-medium">{p.name}</span>
                        <span className="num text-ink-3">{votes}/4</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/[0.06]">
                        <motion.div
                          className={cn("h-full rounded-full", i === 0 ? "bg-ink" : "bg-ink/25")}
                          initial={{ width: 0 }}
                          whileInView={{ width: `${(votes / 4) * 100}%` }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.9, delay: 0.2 + i * 0.1, ease: [0.2, 0.8, 0.2, 1] }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Reveal>
      </Section>

      {/* ---------- FAQ ---------- */}
      <Section n="05" label="FAQ" title="Good to know." sub="The short answers.">
        <div className="mx-auto grid max-w-[760px] gap-3">
          {FAQ.map((f, i) => (
            <Reveal key={f.q} delay={i * 0.04} className="noth-glass noth-spot rounded-[20px]">
              <button onClick={() => setFaq(faq === i ? null : i)} className="flex w-full items-center justify-between gap-4 p-5 text-left" aria-expanded={faq === i}>
                <span className="text-[16px] font-medium">{f.q}</span>
                <motion.span
                  animate={{ rotate: faq === i ? 45 : 0 }}
                  transition={{ duration: 0.25 }}
                  className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", faq === i ? "bg-ink text-on-ink" : "bg-ink/[0.06] text-ink-2")}
                >
                  <Plus size={16} />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {faq === i && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
                    className="overflow-hidden"
                  >
                    <p className="px-5 pb-5 text-[15px] leading-[1.6] text-ink-3">{f.a}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </Reveal>
          ))}
        </div>
      </Section>

      {/* ---------- Final call ---------- */}
      <section className="relative mx-auto max-w-[1200px] px-4 pt-24 text-center md:pt-32">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-24 mx-auto h-[320px] max-w-[760px] rounded-full bg-[radial-gradient(closest-side,rgba(255,92,26,0.28),transparent)] blur-2xl" />
        <Reveal className="relative">
          <span className="noth-eyebrow justify-center">Your move</span>
          <h2 className="noth-frost mx-auto mt-6 max-w-[900px] text-[52px] leading-[0.95] font-semibold tracking-[-0.055em] md:text-[96px]">
            Your next trip is <span className="font-serif font-normal tracking-[-0.03em] text-ember italic [-webkit-text-fill-color:currentColor]">one search</span> away.
          </h2>
        </Reveal>
      </section>

      {/* inbound: and flies home */}
      <div className="pt-10">
        <FlightDivider reverse />
      </div>

      {/* ---------- Footer ---------- */}
      <footer className="mx-auto max-w-[1200px] px-4 pt-24 pb-8">
        <div className="noth-glass noth-spot rounded-[28px] p-6 md:p-8">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div>
              <Wordmark />
              <p className="mt-2 text-[14px] text-ink-3">The one-stop trip planner. Free.</p>
            </div>
            <nav className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink-2">
              <Link href="/trips" className="hover:text-ink">
                My trips
              </Link>
              <Link href="/discover" className="hover:text-ink">
                No idea where?
              </Link>
              <Link href="/squad/new" className="hover:text-ink">
                Squad vote
              </Link>
              <button onClick={focusSearch} className="hover:text-ink">
                Plan a trip
              </button>
              <Link href="/privacy" className="hover:text-ink">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-ink">
                Terms
              </Link>
            </nav>
          </div>
          <p className="mt-6 border-t border-ink/[0.08] pt-5 text-[12px] leading-[1.6] text-ink-4">
            © {new Date().getFullYear()} noth · Prices from Booking.com, Agoda, Trip.com, Aviasales, Kiwi.com and DiscoverCars. noth is free; when you book through a partner we may
            earn a commission, which never changes your price. Maps © OpenStreetMap contributors and OpenFreeMap. Photos from Wikimedia Commons.
          </p>
        </div>
      </footer>
    </div>
  );
}

/** One heading style for every section: glass label, title, one-line subtitle — all centered. */
/** Editorial section head: hairline + number + mono label, then a big frosted title. */
function Section({ id, n, label, title, sub, children }: { id?: string; n: string; label: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-[1200px] scroll-mt-24 px-4 pt-20 md:pt-28">
      <Reveal className="mb-10 max-w-[760px]">
        <span className="noth-eyebrow">
          <b>{n}</b> {label}
        </span>
        <h2 className="noth-frost mt-5 text-[44px] leading-[1] font-semibold tracking-[-0.05em] text-balance md:text-[64px]">{title}</h2>
        {sub && <p className="mt-4 text-[17px] text-ink-3">{sub}</p>}
      </Reveal>
      {children}
    </section>
  );
}

