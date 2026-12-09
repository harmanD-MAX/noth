"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { BadgeCheck, BedDouble, Check, Clock3, ExternalLink, Star, TrendingDown } from "lucide-react";
import { Pill } from "@/components/ui/Pill";
import { cn } from "@/lib/cn";
import type { RankedStay } from "@/features/planner/engine";
import { SITE_SHORT, hotelLink, outLink } from "@/features/stays/links";
import type { Booking, Trip } from "../schema";
import { BUDGET } from "../prefs";
import { useBookedPrompt } from "@/features/bookings/useBookedPrompt";

interface Props {
  trip: Trip;
  stays: RankedStay[];
  nights: number;
  loading: boolean;
  error: string | null;
  progress: { checked: number; total: number; checking: boolean };
  money: (usd: number, o?: { compact?: boolean }) => string;
  selectedId?: string;
  checkedAt: Record<string, number>;
  previousLow: Record<string, number>;
  rooms: number;
  onSelect: (id: string) => void;
  onMakeBase: (id: string) => void;
  /** top 3 for this trip's budget + plan */
  picks: RankedStay[];
  /** the hotel the plan currently starts from (yours or the auto top pick) */
  baseId?: string;
  onBudget: (v: number) => void;
  /** view-only shared trip: no edits, no booking prompts */
  readOnly?: boolean;
  onBooked: (b: Booking) => void;
  onUnbook: (ref: string) => void;
  onLoadMore?: () => void;
}

export function StaysPanel({
  trip,
  stays,
  nights,
  loading,
  error,
  progress,
  money,
  selectedId,
  onSelect,
  onMakeBase,
  checkedAt,
  previousLow,
  rooms,
  picks,
  baseId,
  onBudget,
  onBooked,
  onUnbook,
  onLoadMore,
  readOnly,
}: Props) {
  const booked = new Map((trip.bookings ?? []).filter((b) => b.kind === "stay").map((b) => [b.ref, b]));
  const prompt = useBookedPrompt(onBooked);
  const [showAll, setShowAll] = useState(false);
  const city = trip.destination.airport?.city ?? trip.destination.name;
  const stayOf = (hotel: string) => ({ hotel, city, checkIn: trip.startDate, checkOut: trip.endDate, guests: trip.travelers });
  const priced = stays.filter((s) => s.best);
  const cheapest = priced.reduce<RankedStay | undefined>((m, s) => (!m || s.best!.perNightUsd < m.best!.perNightUsd ? s : m), undefined);
  const refs = useRef<Record<string, HTMLLIElement | null>>({});

  useEffect(() => {
    if (!selectedId) return;
    if (!picks.some((p) => p.hotel.id === selectedId)) {
      setShowAll(true);
      onLoadMore?.();
    }
    setTimeout(() => refs.current[selectedId]?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
  }, [selectedId, picks, onLoadMore]);

  // Crew: the organiser fixed the hotel. Show that one (with booking links), not alternatives.
  if (trip.role === "crew" && trip.base) {
    const b = trip.base;
    return (
      <div className="rounded-[16px] border border-primary bg-surface p-3">
        <div className="flex gap-3">
          <div className="noth-img grid h-[84px] w-[84px] shrink-0 place-items-center overflow-hidden rounded-[12px] text-ink-4">
            {b.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.photo} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            ) : (
              <BedDouble size={24} strokeWidth={1.5} />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-primary">🧢 The crew’s hotel</div>
            <div className="mt-0.5 line-clamp-2 text-[16px] leading-tight font-semibold">{b.name}</div>
            <p className="mt-1 text-[12px] text-ink-3">Picked by the organiser. Every day of the plan starts and ends here.</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-2.5 text-[12px]">
          <span className="mr-0.5 self-center text-ink-3">See it on:</span>
          {["BookingCom", "Agoda", "CtripTA"].map((code) => (
            <a
              key={code}
              href={outLink(hotelLink(code, stayOf(b.name))!, trip.id, `h${b.id}`)}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 font-medium text-ink-2 hover:border-primary hover:text-primary"
            >
              {SITE_SHORT[code]} <ExternalLink size={10} />
            </a>
          ))}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="grid gap-3">
        <p className="text-[13px] text-ink-3">Finding stays near your plan…</p>
        {[0, 1].map((i) => (
          <div key={i} className="noth-skel aspect-[16/9] rounded-[16px]" />
        ))}
      </div>
    );
  }
  if (error || !stays.length) {
    return (
      <div className="rounded-[16px] border border-line bg-surface p-5 text-center text-[14px] text-ink-3">
        {error ? "Hotel data is busy right now. Try again shortly." : "No listed stays found in this area yet."}
      </div>
    );
  }

  const pickIds = new Set(picks.map((p) => p.hotel.id));
  const card = (s: RankedStay, i: number, isPick: boolean) => {
          const selected = selectedId === s.hotel.id;
          const isBase = baseId === s.hotel.id;
          const h = s.hotel;
          const isBooked = booked.has(h.id);
          const item = (site?: string) => ({ kind: "stay" as const, ref: h.id, name: h.name, site, priceUsd: s.best?.perNightUsd });
          return (
            <li key={h.id} ref={(el) => void (refs.current[h.id] = el)}>
              <motion.div
                layout
                onClick={() => onSelect(h.id)}
                className={cn(
                  "cursor-pointer overflow-hidden rounded-[16px] border bg-surface transition-colors",
                  selected ? "border-primary shadow-[inset_0_0_0_1px_var(--primary)]" : "border-line hover:border-line-strong",
                )}
              >
                <div className="flex gap-3 p-2.5">
                  <div className="noth-img relative h-[92px] w-[92px] shrink-0 overflow-hidden rounded-[12px]">
                    {h.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={h.photo} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-ink-4">
                        <BedDouble size={24} strokeWidth={1.5} />
                      </div>
                    )}
                    {isPick && (
                      <span className="absolute top-1.5 left-1.5 rounded-full bg-ink px-1.5 py-0.5 text-[10px] font-semibold text-on-ink">Top pick {i + 1}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="line-clamp-2 text-[15px] leading-tight font-semibold">{h.name}</div>
                      {isBooked && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-semibold text-ok">
                          <BadgeCheck size={12} /> Booked
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
                      {h.rating && (
                        <span className="inline-flex items-center gap-0.5 text-ink-2">
                          <Star size={12} className="fill-current" /> <span className="num">{h.rating.toFixed(1)}</span>
                          {h.reviews ? <span className="num text-ink-4">({h.reviews.toLocaleString()})</span> : null}
                        </span>
                      )}
                      {h.type && <span>{h.type}</span>}
                      {/* Commute only means something for city trips; road trips move on every day. */}
                      {s.commuteMinPerDay <= 120 && (
                        <span className="inline-flex items-center gap-1">
                          <Clock3 size={12} /> <span className="num">{s.commuteMinPerDay} min</span>/day getting around
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      {s.best ? (
                        <div>
                          <div className="num text-[17px] leading-none font-semibold tracking-[-0.01em]">
                            <span className="mr-1 text-[11px] font-medium tracking-normal text-ink-3">avg</span>
                            {money(s.best.perNightUsd)}
                          </div>
                          <div className="num mt-0.5 text-[11px] text-ink-3">
                            /room/night · avg {money(s.totalUsd!)} for {nights}n{rooms > 1 ? ` × ${rooms} rooms` : ""}
                            {s.best.taxUsd != null ? " incl. taxes" : " + taxes"}
                          </div>
                          {checkedAt[h.id] && <div className="mt-0.5 text-[10px] text-ink-4">checked {ago(checkedAt[h.id]!)} · from price</div>}
                        </div>
                      ) : progress.checking && i < progress.total ? (
                        <div className="noth-skel h-5 w-24 rounded" />
                      ) : (
                        <div className="text-[12px] text-ink-4">No rooms listed for your dates (may be sold out)</div>
                      )}
                      <div className="flex flex-col items-end gap-1">
                        {s.best && previousLow[h.id] && previousLow[h.id]! - s.best.perNightUsd >= 3 && (
                          <Pill tone="ok">
                            <TrendingDown size={12} /> <span className="num">{money(previousLow[h.id]! - s.best.perNightUsd)}</span> since last check
                          </Pill>
                        )}
                        {cheapest && cheapest.hotel.id === h.id && (
                          <Pill tone="ok">
                            <TrendingDown size={12} /> Lowest
                          </Pill>
                        )}
                        {s.commuteSavedMin >= 30 && (
                          <Pill tone="ember">
                            saves <span className="num">{s.commuteSavedMin >= 90 ? `${Math.round(s.commuteSavedMin / 6) / 10}h` : `${s.commuteSavedMin}m`}</span>
                          </Pill>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Per-site comparison: tap goes to the partner site */}
                {s.hotel.rates.length > 0 ? (
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-t border-line px-2.5 py-2">
                    {s.hotel.rates.map((r, j) => (
                      <a
                        key={r.code}
                        href={outLink(hotelLink(r.code, stayOf(h.name))!, trip.id, `h${h.id}`)}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!readOnly) prompt.track({ ...item(SITE_SHORT[r.code] ?? r.name), priceUsd: r.perNightUsd });
                        }}
                        className={cn(
                          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] transition-colors",
                          j === 0 ? "border-ok bg-ok-soft text-ink" : "border-line text-ink-2 hover:border-line-strong",
                        )}
                      >
                        <span className="font-medium">{SITE_SHORT[r.code] ?? r.name}</span>
                        <span className="num">{money(r.perNightUsd, { compact: true })}</span>
                        <ExternalLink size={11} className="text-ink-4" />
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 border-t border-line px-2.5 py-2 text-[12px]">
                    <span className="mr-0.5 shrink-0 text-ink-3">Prices:</span>
                    {["BookingCom", "Agoda", "CtripTA"].map((code) => (
                      <a
                        key={code}
                        href={outLink(hotelLink(code, stayOf(h.name))!, trip.id, `h${h.id}`)}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!readOnly) prompt.track(item(SITE_SHORT[code]));
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-line px-2.5 font-medium text-ink-2 hover:border-primary hover:text-primary"
                      >
                        {SITE_SHORT[code]} <ExternalLink size={10} />
                      </a>
                    ))}
                  </div>
                )}

                {selected && !readOnly && (
                  <div className="flex gap-2 border-t border-line p-2.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onMakeBase(h.id);
                      }}
                      className={cn(
                        "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-medium",
                        isBase ? "bg-ok-soft text-ok" : "bg-primary text-white hover:bg-primary-hover",
                      )}
                    >
                      {isBase ? <Check size={16} /> : <BedDouble size={16} />}
                      {isBase ? "Your base" : "Make this my base"}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isBooked) onUnbook(h.id);
                        else {
                          prompt.confirmNow(item(s.best ? SITE_SHORT[s.best.code] : undefined));
                        }
                      }}
                      className={cn(
                        "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] border text-[14px] font-medium",
                        isBooked ? "border-ok bg-ok-soft text-ok" : "border-line text-ink-2 hover:border-primary hover:text-primary",
                      )}
                    >
                      <BadgeCheck size={16} /> {isBooked ? "Booked · undo" : "I booked this"}
                    </button>
                  </div>
                )}
              </motion.div>
            </li>
          );
  };

  return (
    <div>
      {prompt.node}
      {/* Stay budget: re-ranks the picks into that price band for this market */}
      <div className={cn("mb-3 flex gap-1.5 overflow-x-auto no-scrollbar", readOnly && "hidden")} role="radiogroup" aria-label="Stay budget">
        {BUDGET.map((b) => (
          <button
            key={b.v}
            role="radio"
            aria-checked={trip.prefs.budget === b.v}
            onClick={() => onBudget(b.v)}
            className={cn(
              "h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
              trip.prefs.budget === b.v ? "border-primary bg-primary text-white" : "border-line bg-white text-ink-2 hover:border-line-strong",
            )}
          >
            {b.label}
          </button>
        ))}
      </div>
      {/* Live comparison status */}
      <div className="rounded-[14px] border border-line bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[13px] font-medium">
            {progress.checking
              ? "Comparing live prices…"
              : priced.length
                ? `${priced.length} stays priced across sites`
                : "No live prices for this area yet — tap a site on any stay to see today’s rate"}
          </div>
          <div className="num text-[12px] text-ink-3">
            {Math.min(progress.checked, progress.total)}/{progress.total}
          </div>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-2">
          <motion.div
            className="h-full bg-primary"
            animate={{ width: `${progress.total ? (Math.min(progress.checked, progress.total) / progress.total) * 100 : 0}%` }}
            transition={{ type: "spring", stiffness: 120, damping: 20 }}
          />
        </div>
        <div className="mt-2 text-[11px] text-ink-4">Booking.com · Agoda · Trip.com. Prices are from TripAdvisor’s latest snapshot (refreshed hourly); tap any site to check live room availability and final taxes.</div>
      </div>

      {/* Top picks */}
      <h3 className="mt-4 text-[15px] font-semibold text-ink">Top picks for your trip</h3>
      <p className="text-[12px] text-ink-3">Best fit for your stay budget, closest to your day plans, well rated.</p>
      <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3">{picks.map((x, i) => card(x, i, true))}</ul>

      {stays.length > picks.length && (
        <>
          <button
            onClick={() =>
              setShowAll((v) => {
                if (!v) onLoadMore?.();
                return !v;
              })
            }
            className="mt-4 flex h-11 w-full items-center justify-center rounded-[10px] border border-line bg-white text-[14px] font-medium text-ink-2 hover:border-line-strong"
          >
            {showAll ? "Hide other stays" : `See all ${stays.length - picks.length} other stays`}
          </button>
          {showAll && (
            <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3">
              {stays
                .filter((x) => !pickIds.has(x.hotel.id))
                .slice(0, 40)
                .map((x, i) => card(x, i, false))}
            </ul>
          )}
        </>
      )}
      <p className="mt-4 text-[11px] leading-[1.5] text-ink-4">
        Average (“from”) prices per room per night (2 guests) for your exact dates, as TripAdvisor’s price comparison last saw them on each site — the
        live price on the site can differ, often a little higher, and taxes are usually extra. Converted with today’s ECB rates. Groups are priced at
        one room per 2 people. Noth
        may earn a commission when you book — it never changes your price.
      </p>
    </div>
  );
}

function ago(ms: number): string {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}
