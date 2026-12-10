"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
  BedDouble,
  Dices,
  Car,
  Clock3,
  HelpCircle,
  Map as MapIcon,
  MapPin,
  Plane,
  Plus,
  Search,
  Sparkles,
  Users,
  UtensilsCrossed,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { promoter, shareLink, syncSocial, trackRef } from "@/features/social/client";
import { useOrigin } from "@/features/search/useOrigin";
import type { PromoterStats } from "@/features/social/types";
import { Wordmark } from "@/components/ui/Wordmark";
import { PlaceSearch, encodePlace } from "@/features/search/PlaceSearch";
import type { Place } from "@/features/data/types";
import type { LandingPick } from "@/features/landing/picks";
import { AirplaneIntro } from "@/features/landing/AirplaneIntro";
import { FlightDivider } from "@/features/landing/FlightLines";
import { SiteNav } from "@/features/landing/SiteNav";
import { Reveal } from "@/features/landing/fx";
import { cn } from "@/lib/cn";

type Vibe = { id: string; label: string; emoji: string; places: string[] };

const STEPS: Array<{ n: string; title: string; body: string; icon: LucideIcon }> = [
  { n: "01", title: "Drop a place", body: "A city, an island or a whole country. We pull the spots worth seeing, real photos and the nearest airport.", icon: Search },
  { n: "02", title: "Watch it take off", body: "Your flight leaves your airport and lands at theirs. Then every day appears on the map, in order.", icon: Plane },
  { n: "03", title: "Book the cheapest", body: "Same room on five sites, side by side. Flights and ground transport sorted. You pay partners, never us.", icon: BedDouble },
];

const FAQ = [
  { q: "Is it free?", a: "Yes. When you book through a partner we may earn a small commission. It never changes your price." },
  { q: "Do I need an account?", a: "No. Trips live on your device. Sign in with Google only if you want them everywhere." },
  { q: "Does it work without internet?", a: "Once a trip is open it's saved offline: plan, map route and bookings." },
  { q: "Can I plan with friends?", a: "Start a squad vote, share one link, everyone swipes. The winner becomes a full plan for the crew." },
];

const DAY = [
  { t: "10:00", label: "Land at LIS", sub: "Humberto Delgado Airport", icon: Plane },
  { t: "10:42", label: "Check in · Blue Liberdade", sub: "Drop your bags", icon: BedDouble },
  { t: "11:30", label: "São Jorge Castle", sub: "Open 09:00–21:00", icon: MapPin },
  { t: "13:15", label: "Lunch · Time Out Market", sub: "8 min walk", icon: UtensilsCrossed },
];

const PRICES = [
  { site: "Booking.com", p: 142 },
  { site: "Agoda", p: 128 },
  { site: "Trip.com", p: 119 },
  { site: "Hotels.com", p: 151 },
];

function focusSearch() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="Search destinations"]')?.focus(), 500);
}

export function TripsHome({ initialPicks, vibes = [] }: { initialPicks: LandingPick[]; vibes?: Vibe[] }) {
  const router = useRouter();
  const [picks, setPicks] = useState(initialPicks);
  const [word, setWord] = useState(0);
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
  const names = withPhoto.length ? withPhoto.map((p) => p.name) : ["Bali", "Tokyo", "Lisbon"];
  useEffect(() => {
    const t = setInterval(() => setWord((w) => (w + 1) % names.length), 2600);
    return () => clearInterval(t);
  }, [names.length]);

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

      {/* ---------- Hero ---------- */}
      <section className="mx-auto grid max-w-[1200px] gap-12 px-4 pt-16 pb-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:pt-20">
        <div>
          <Reveal>
            <span className="noth-glass inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-ink-2">
              <span className="noth-live" />
              {origin ? `Flying from ${origin.code} · ${origin.city ?? origin.name}` : "Trips, mapped and priced"}
            </span>
          </Reveal>
          <h1 className="mt-6 text-[52px] leading-[0.95] font-semibold tracking-[-0.055em] md:text-[84px]">
            <Reveal delay={0.05}>Plan the escape</Reveal>
            <Reveal delay={0.12}>
              to{" "}
              <span key={names[word % names.length]} className="noth-word font-serif font-normal tracking-[-0.02em] italic">
                {names[word % names.length]}
              </span>
              <span className="text-ember">.</span>
            </Reveal>
          </h1>
          <Reveal delay={0.18}>
            <p className="mt-6 max-w-[480px] text-[18px] leading-[1.55] text-ink-2">
              Every day planned and mapped. Every price compared. Free, no sign-up. <span className="font-medium text-ink">You just pack.</span>
            </p>
          </Reveal>
          <Reveal delay={0.24}>
            <PlaceSearch className="mt-8 max-w-[540px]" onPick={go} placeholder="Where are we going?" autoFocus />
            <Link
              href="/discover"
              className="group noth-glass mt-3 inline-flex h-11 items-center gap-2.5 rounded-full py-1 pr-4 pl-1.5 text-[14px] font-medium text-ink transition hover:-translate-y-0.5"
            >
              <span className="grid h-8 w-8 place-items-center rounded-full bg-ink text-on-ink transition-transform duration-500 group-hover:rotate-[20deg]">
                <Dices size={15} />
              </span>
              No idea where? <span className="text-ink-3">Deal me places</span> ✨
            </Link>
          </Reveal>
        </div>

        {/* Product preview: what a planned day looks like */}
        <Reveal delay={0.2} className="relative mx-auto w-full max-w-[460px]">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.2 }}
            className="noth-glass-strong mb-5 inline-flex items-center gap-2.5 rounded-full py-2 pr-4 pl-2 text-[13px] font-medium"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-on-ink">
              <Plane size={13} />
            </span>
            <span className="num">
              {from} <span className="font-sans text-ink-3">to</span> LIS
            </span>
          </motion.div>
          <div className="noth-glass-strong rounded-[28px] p-5">
            <div className="flex items-center gap-3">
              <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[14px] bg-ink text-on-ink">
                {withPhoto[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={withPhoto.find((p) => p.name === "Lisbon")?.photo ?? withPhoto[0].photo} alt="" className="h-full w-full object-cover" />
                ) : (
                  <MapPin size={20} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-semibold tracking-[-0.02em]">Lisbon</div>
                <div className="num text-[12px] text-ink-3">29 Dec – 2 Jan · 5 days · solo</div>
              </div>
              <span className="rounded-full bg-ember-soft px-2.5 py-1 text-[12px] font-medium text-ember">in 21d</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-1 rounded-[14px] bg-ink/[0.04] p-1 text-[12px] font-medium">
              {["Plan", "Stays", "Travel"].map((t, i) => (
                <span key={t} className={cn("rounded-[10px] py-1.5 text-center", i === 0 ? "bg-surface text-ink shadow-sm" : "text-ink-3")}>
                  {t}
                </span>
              ))}
            </div>
            <div className="mt-4 text-[13px] font-semibold">Day 1 · Tue 29 Dec</div>
            <ol className="mt-3 grid gap-2">
              {DAY.map((s, i) => (
                <motion.li
                  key={s.t}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.6 + i * 0.12, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
                  className="flex items-center gap-3 rounded-[14px] bg-surface/70 p-2.5"
                >
                  <span className="num w-11 text-[12px] text-ink-3">{s.t}</span>
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-ink text-on-ink">
                    <s.icon size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium">{s.label}</span>
                    <span className="block truncate text-[12px] text-ink-3">{s.sub}</span>
                  </span>
                </motion.li>
              ))}
            </ol>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.35 }}
            className="noth-glass-strong absolute -right-4 -bottom-5 hidden items-center gap-2 rounded-full py-2 pr-4 pl-2 text-[13px] sm:flex"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ok-soft text-ok">
              <BedDouble size={13} />
            </span>
            <span>
              <b className="num font-semibold">$119</b>/night · cheapest of 5
            </span>
          </motion.div>
        </Reveal>
      </section>

      {/* ---------- How it works ---------- */}
      <FlightDivider accent />
      <Section id="how" icon={Sparkles} label="How it works" title="Three taps. Whole trip." sub="From a single search to a full plan in seconds.">
        <div className="grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 0.08} className="noth-glass noth-lift rounded-[24px] p-6">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-ink text-on-ink">
                  <s.icon size={19} />
                </span>
                <span className="num text-[13px] text-ink-4">Step {s.n}</span>
              </div>
              <h3 className="mt-8 text-[21px] font-semibold tracking-[-0.03em]">{s.title}</h3>
              <p className="mt-2 text-[15px] leading-[1.6] text-ink-3">{s.body}</p>
            </Reveal>
          ))}
        </div>
      </Section>

      {/* ---------- Features (bento) ---------- */}
      <Section id="features" icon={MapIcon} label="What you get" title="Everything a trip needs." sub="One place for the plan, the stay and the way there.">
        <div className="grid gap-5 md:grid-cols-3">
          <Reveal className="noth-glass noth-lift rounded-[24px] p-6 md:col-span-2">
            <FeatureHead icon={MapIcon} title="Days that make sense" body="Grouped by neighbourhood, timed around opening hours, lunch where you'll actually be." />
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              {DAY.map((s) => (
                <div key={s.t} className="flex items-center gap-3 rounded-[14px] bg-surface/60 p-2.5">
                  <span className="num w-11 text-[12px] text-ink-3">{s.t}</span>
                  <span className="truncate text-[14px] font-medium">{s.label}</span>
                </div>
              ))}
            </div>
          </Reveal>

          <Reveal delay={0.06} className="noth-glass noth-lift rounded-[24px] p-6">
            <FeatureHead icon={BedDouble} title="Prices, compared" body="Same room on every site. Cheapest first." />
            <div className="mt-5 grid gap-2.5">
              {PRICES.map((r, i) => {
                const best = r.p === Math.min(...PRICES.map((x) => x.p));
                return (
                  <div key={r.site}>
                    <div className="flex justify-between text-[13px]">
                      <span className={best ? "font-medium text-ink" : "text-ink-3"}>{r.site}</span>
                      <span className={cn("num", best ? "font-semibold text-ok" : "text-ink-3")}>${r.p}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink/[0.06]">
                      <motion.div
                        className={cn("h-full rounded-full", best ? "bg-ok" : "bg-ink/25")}
                        initial={{ width: 0 }}
                        whileInView={{ width: `${(r.p / 160) * 100}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.9, delay: 0.1 + i * 0.08, ease: [0.2, 0.8, 0.2, 1] }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Reveal>

          <Reveal className="noth-glass noth-lift rounded-[24px] p-6">
            <FeatureHead icon={Plane} title="Getting there" body="Fares from your airport, then car, transit or walking between stops." />
            <div className="mt-6 flex items-center gap-3 rounded-[16px] bg-surface/60 p-3.5">
              <span className="num text-[15px] font-semibold">{from}</span>
              <span className="relative h-px flex-1 border-t border-dashed border-ink/30">
                <Plane size={14} className="absolute -top-[7px] left-1/2 -translate-x-1/2 rotate-45 text-ink" />
              </span>
              <span className="num text-[15px] font-semibold">LIS</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[12px] text-ink-3">
              <Car size={13} /> 12 min to your hotel
            </div>
          </Reveal>

          <Reveal delay={0.06} className="noth-glass noth-lift rounded-[24px] p-6">
            <FeatureHead icon={WifiOff} title="Works offline" body="Open a trip once and it's on your phone. Plan, map and bookings, no signal needed." />
          </Reveal>

          <Reveal delay={0.12} className="noth-glass noth-lift rounded-[24px] p-6">
            <FeatureHead icon={Clock3} title="Never a closed door" body="Real opening hours, so the museum is open when you get there." />
          </Reveal>
        </div>
      </Section>

      {/* ---------- Destinations ---------- */}
      <FlightDivider reverse />
      {vibes.length > 0 && withPhoto.length > 0 && (
        <Section id="destinations" icon={MapPin} label="Destinations" title="Pick a mood." sub="Hand-picked escapes. Tap one and the plan builds itself.">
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
                  className="noth-glass noth-lift group rounded-[24px] p-2.5 text-left"
                >
                  <div className="aspect-[4/3] overflow-hidden rounded-[16px] bg-surface-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.photo} alt={p.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                  </div>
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
      <Section id="squad" icon={Users} label="Squads" title="Swipe on places. Majority wins." sub="Plan a group trip without the 200-message group chat.">
        <Reveal className="noth-glass grid gap-8 rounded-[28px] p-6 md:grid-cols-2 md:items-center md:p-10">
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
              <Link href="/squad/new" className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink transition-opacity hover:opacity-85">
                Start a squad vote <ArrowRight size={15} />
              </Link>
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
      <FlightDivider accent />
      <Section icon={HelpCircle} label="FAQ" title="Good to know." sub="The short answers.">
        <div className="mx-auto grid max-w-[760px] gap-3">
          {FAQ.map((f, i) => (
            <Reveal key={f.q} delay={i * 0.04} className="noth-glass rounded-[20px]">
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

      {/* ---------- Footer ---------- */}
      <footer className="mx-auto max-w-[1200px] px-4 pt-28 pb-8">
        <div className="noth-glass rounded-[28px] p-6 md:p-8">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div>
              <Wordmark />
              <p className="mt-2 text-[14px] text-ink-3">Trips, mapped and priced. Free.</p>
            </div>
            <nav className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink-2">
              <Link href="/trips" className="hover:text-ink">
                My trips
              </Link>
              <Link href="/squad/new" className="hover:text-ink">
                Squad vote
              </Link>
              <Link href="/restore" className="hover:text-ink">
                Restore trips
              </Link>
              <button onClick={focusSearch} className="hover:text-ink">
                Plan a trip
              </button>
            </nav>
          </div>
          <p className="mt-6 border-t border-ink/[0.08] pt-5 text-[12px] leading-[1.6] text-ink-4">
            Prices from Booking.com, Agoda, Trip.com, Aviasales, Kiwi.com and DiscoverCars. Noth is free. When you book through a partner we may earn a commission; it never
            changes your price. Maps © OpenStreetMap contributors, OpenFreeMap. Photos from Wikimedia Commons.
          </p>
        </div>
      </footer>
    </div>
  );
}

/** One heading style for every section: glass label, title, one-line subtitle — all centered. */
function Section({ id, icon: Icon, label, title, sub, children }: { id?: string; icon: LucideIcon; label: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-[1200px] scroll-mt-24 px-4 pt-28">
      <Reveal className="mx-auto mb-10 max-w-[680px] text-center">
        <span className="noth-glass inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-ink-2">
          <Icon size={14} /> {label}
        </span>
        <h2 className="mt-4 text-[36px] leading-[1.05] font-semibold tracking-[-0.045em] text-balance md:text-[52px]">{title}</h2>
        {sub && <p className="mt-3 text-[16px] text-ink-3">{sub}</p>}
      </Reveal>
      {children}
    </section>
  );
}

function FeatureHead({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <>
      <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-ink text-on-ink">
        <Icon size={19} />
      </span>
      <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.03em]">{title}</h3>
      <p className="mt-1.5 text-[14px] leading-[1.6] text-ink-3">{body}</p>
    </>
  );
}
