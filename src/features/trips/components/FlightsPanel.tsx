"use client";

import { useEffect, useState } from "react";
import { ArrowRight, BadgeCheck, Car, ExternalLink, Plane, TrainFront } from "lucide-react";
import { useBookedPrompt } from "@/features/bookings/useBookedPrompt";
import { apiPost } from "@/lib/api-client";
import { addDays } from "@/lib/format";
import type { DayPlan } from "@/features/planner/engine";
import type { LegInfo } from "./LegConnector";
import { AirportPicker } from "@/features/search/AirportPicker";
import { updateTrip } from "../repo";
import { Pill } from "@/components/ui/Pill";
import { fmtDay, fmtDow, fmtMoney } from "@/lib/format";
import { outLink } from "@/features/stays/links";
import { flightMakesSense, useFlightRoute } from "../travel";
import type { FlightsResult } from "@/features/data/types";
import type { Booking, Trip } from "../schema";

interface Props {
  plan: DayPlan[];
  region: boolean;
  trip: Trip;
  data: FlightsResult | undefined;
  loading: boolean;
  money?: (usd: number, o?: { compact?: boolean }) => string;
  onBooked: (b: Booking) => void;
  onUnbook: (ref: string) => void;
  readOnly?: boolean;
}

function hm(min?: number) {
  if (!min) return null;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

export function FlightsPanel(props: Props) {
  const { trip } = props;
  const roadTrip = trip.travel === "drive" && !!trip.home;
  // A road trip only shows flights when the destination has its own airport worth flying to.
  const connected = useFlightRoute(trip.origin?.code, trip.destination.airport?.code);
  const showFlights = !roadTrip || flightMakesSense(trip.origin, trip.destination.airport, connected);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {roadTrip && <RoadTrip trip={trip} />}
      {roadTrip && showFlights && <div className="mt-1 text-[13px] font-semibold text-ink-3">Rather fly?</div>}
      {showFlights && !props.readOnly && (
        <AirportPicker
          value={trip.origin ? { code: trip.origin.code, name: trip.origin.name, city: trip.origin.city ?? trip.origin.name, countryCode: "XX", lat: trip.origin.lat ?? 0, lng: trip.origin.lng ?? 0 } : null}
          onChange={(a) => void updateTrip(trip.id, { origin: { code: a.code, name: a.name, city: a.city, lat: a.lat, lng: a.lng } })}
        />
      )}
      {showFlights && <FlightResults {...props} />}
      <GettingAround trip={trip} plan={props.plan} region={props.region} />
    </div>
  );
}

/** Road trip from where you are: the real road distance and drive time (OSRM), plus directions. */
function RoadTrip({ trip }: { trip: Trip }) {
  const home = trip.home!;
  const to = trip.destination;
  const [leg, setLeg] = useState<{ km: number; minutes: number } | null>(null);
  useEffect(() => {
    let alive = true;
    void apiPost<{ route: { legs: Array<{ km: number; minutes: number }> } | null }>("/api/route", {
      points: [
        [Number(home.lng.toFixed(5)), Number(home.lat.toFixed(5))],
        [Number(to.lng.toFixed(5)), Number(to.lat.toFixed(5))],
      ],
      profile: "car",
    })
      .then((r) => alive && r?.route?.legs?.[0] && setLeg(r.route.legs[0]))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [home.lat, home.lng, to.lat, to.lng]);
  const h = leg ? Math.floor(leg.minutes / 60) : 0;
  const m = leg ? leg.minutes % 60 : 0;
  const maps = `https://www.google.com/maps/dir/?api=1&origin=${home.lat},${home.lng}&destination=${to.lat},${to.lng}&travelmode=driving`;
  return (
    <div className="noth-glass noth-spot rounded-[20px] p-4">
      <div className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.04em] text-ink-4 uppercase">
        <Car size={14} /> Road trip
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <div className="min-w-0">
          <div className="truncate text-[20px] leading-tight font-semibold">{home.name}</div>
          <div className="text-[12px] text-ink-3">start</div>
        </div>
        <Car size={18} className="text-ink-2" />
        <div className="min-w-0 text-right">
          <div className="truncate text-[20px] leading-tight font-semibold">{to.name}</div>
          <div className="text-[12px] text-ink-3">arrive</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {leg ? (
          <>
            <Pill tone="neutral">
              <span className="num">{h ? `${h}h ${m}m` : `${m}m`}</span> drive
            </Pill>
            <Pill tone="neutral">
              <span className="num">{Math.round(leg.km)}</span> km
            </Pill>
          </>
        ) : (
          <div className="noth-skel h-[22px] w-40 rounded-full" />
        )}
      </div>
      <a
        href={maps}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[14px] font-medium text-on-ink hover:opacity-85"
      >
        Open directions <ExternalLink size={14} />
      </a>
    </div>
  );
}

/**
 * Getting around: should you rely on public transport or rent a car? Deterministic, from your plan:
 * how far the longer hops are, and whether real timetables (Transitous) cover them.
 */
function GettingAround({ trip, plan, region }: { trip: Trip; plan: DayPlan[]; region: boolean }) {
  const [coverage, setCoverage] = useState<{ checked: number; withTransit: number; avgTransitMin: number } | null>(null);

  const rides = plan.flatMap((d) =>
    d.stops.map((s, i) => ({ s, i, d, from: i === 0 ? d.start : d.stops[i - 1]!.poi })).filter((x) => x.i > 0 && x.s.legMode === "ride"),
  );
  const days = plan.filter((d) => d.stops.length).length || 1;
  const rideKmPerDay = Math.round(rides.reduce((a, x) => a + x.s.legKm, 0) / days);
  const sig =
    `${trip.startDate}:` +
    rides.map((x) => `${x.d.index}:${x.from.lat.toFixed(4)},${x.from.lng.toFixed(4)}>${x.s.poi.id}@${Math.round(x.s.at - x.s.legMin)}`).join("|");

  useEffect(() => {
    const sample = rides.filter((_, k) => k % Math.max(1, Math.ceil(rides.length / 6)) === 0).slice(0, 6);
    if (!sample.length) return setCoverage({ checked: 0, withTransit: 0, avgTransitMin: 0 });
    let alive = true;
    apiPost<{ legs: Record<string, LegInfo> }>("/api/legs", {
      legs: sample.map((x) => ({
        id: `${x.d.index}:${x.i}`,
        from: [Number(x.from.lng.toFixed(5)), Number(x.from.lat.toFixed(5))],
        to: [Number(x.s.poi.lng.toFixed(5)), Number(x.s.poi.lat.toFixed(5))],
        date: addDays(trip.startDate, x.d.index),
        hour: Math.min(23.5, Math.max(0, (x.s.at - x.s.legMin) / 60)),
      })),
    })
      .then((r) => {
        if (!alive) return;
        const vals = Object.values(r.legs);
        const ok = vals.filter((v) => v.transit.options.length);
        setCoverage({
          checked: vals.length,
          withTransit: ok.length,
          avgTransitMin: ok.length ? Math.round(ok.reduce((a, v) => a + v.transit.options[0]!.minutes, 0) / ok.length) : 0,
        });
      })
      .catch(() => alive && setCoverage({ checked: 0, withTransit: 0, avgTransitMin: 0 }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const share = coverage && coverage.checked ? coverage.withTransit / coverage.checked : 0;
  let pick: "car" | "transit" | "mixed";
  const why: string[] = [];
  if (!rides.length) {
    pick = "transit";
    why.push("Everything in your plan is within walking distance.");
  } else if (region || rideKmPerDay > 80) {
    pick = "car";
    why.push(`Your days cover about ${rideKmPerDay} km of road each.`);
    if (coverage) why.push(coverage.withTransit ? `Only ${coverage.withTransit} of ${coverage.checked} longer hops have a bus or train.` : "No public timetables cover these routes.");
  } else if (coverage && share >= 0.6) {
    pick = "transit";
    why.push(`${coverage.withTransit} of ${coverage.checked} longer hops have a bus, metro or train (about ${coverage.avgTransitMin} min each).`);
    why.push(`Only ~${rideKmPerDay} km a day — parking and fuel would cost more than tickets.`);
  } else if (trip.travelers >= 3) {
    pick = "car";
    why.push(`${trip.travelers} people share one car — usually cheaper than ${trip.travelers} transit tickets or two cabs.`);
    if (coverage) why.push(`${coverage.withTransit} of ${coverage.checked} longer hops have public transport.`);
  } else {
    pick = "mixed";
    why.push(coverage ? `${coverage.withTransit} of ${coverage.checked} longer hops have public transport; the rest are easier by cab.` : "Some hops have buses, others are easier by cab.");
  }
  const title = { car: "Rent a car", transit: "Use public transport", mixed: "Public transport + a few cabs" }[pick];

  return (
    <section className="rounded-[16px] border border-line bg-white p-4">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-[8px] bg-ember-soft text-primary">{pick === "car" ? <Car size={16} /> : <TrainFront size={16} />}</span>
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-4">Getting around · our pick</div>
          <h3 className="text-[16px] font-semibold text-ink">{coverage === null && rides.length ? "Checking timetables…" : title}</h3>
        </div>
      </div>
      {(coverage !== null || !rides.length) && (
        <ul className="mt-2 grid gap-1 text-[13px] text-ink-2">
          {why.map((w) => (
            <li key={w} className="flex gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              {w}
            </li>
          ))}
        </ul>
      )}
      {(pick === "car" || pick === "mixed") && <CarRental trip={trip} />}
      {pick === "transit" && (
        <p className="mt-2 text-[12px] text-ink-3">Each day in Plan shows the exact bus, metro or train and next departures for every longer hop.</p>
      )}
    </section>
  );
}

/**
 * Car hire through revenue-share partners only (Travelpayouts network):
 * DiscoverCars ~60% of their commission, EconomyBookings ~60%, Localrent 50% (local firms — strong in India, Georgia, Turkey…).
 * No open price feed exists; each opens its own live results.
 */
function CarRental({ trip }: { trip: Trip }) {
  const apt = trip.destination.airport;
  const place = apt?.city ?? trip.destination.name;
  const sites = [
    { site: "DiscoverCars", note: "Big brands, free cancellation", url: `https://www.discovercars.com/?pick_up=${encodeURIComponent(place)}&pick_up_date=${trip.startDate}&drop_off_date=${trip.endDate}` },
    { site: "Localrent", note: "Local firms, no deposit options", url: `https://localrent.com/en/?search=${encodeURIComponent(place)}&date_from=${trip.startDate}&date_to=${trip.endDate}` },
    { site: "EconomyBookings", note: "All-inclusive prices", url: `https://www.economybookings.com/?location=${encodeURIComponent(place)}&from=${trip.startDate}&to=${trip.endDate}` },
  ];
  return (
    <div className="mt-3 border-t border-line pt-3">
      <p className="num text-[12px] text-ink-3">
        Rent in {place} · {fmtDay(trip.startDate)} → {fmtDay(trip.endDate)}
        {apt ? ` · pick up at ${apt.code}` : ""}
      </p>
      <div className="mt-2 grid gap-2">
        {sites.map((x) => (
          <a
            key={x.site}
            href={outLink(x.url, trip.id, `car-${x.site}`)}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="flex h-12 items-center justify-between rounded-[10px] border border-line px-3 hover:border-primary"
          >
            <span>
              <span className="block text-[14px] font-semibold text-ink">{x.site}</span>
              <span className="block text-[11px] text-ink-3">{x.note}</span>
            </span>
            <ExternalLink size={14} className="text-ink-4" />
          </a>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-ink-4">Rental prices aren’t published openly — each partner shows the live total, insurance included, when opened.</p>
    </div>
  );
}

function FlightResults({ trip, data, loading, onBooked, onUnbook, readOnly }: Props) {
  const from = trip.origin;
  const to = trip.destination.airport;
  const prompt = useBookedPrompt(onBooked);
  const ref = from && to ? `${from.code}-${to.code}-${trip.startDate}` : "";
  const booked = (trip.bookings ?? []).find((b) => b.kind === "flight" && b.ref === ref);
  const allOffers = data?.status === "ok" ? data.offers : [];
  // Average and lowest fare near YOUR dates (within 2 days), not the whole month.
  const near = allOffers.filter((o) => (o.offDays ?? 0) <= 2);
  const offers = near.length ? near : allOffers;
  const avg = offers.length ? Math.round(offers.reduce((a, o) => a + o.price, 0) / offers.length) : null;
  const low = offers.length ? Math.min(...offers.map((o) => o.price)) : null;
  const cur = offers[0]?.currency;
  // Cheapest departure dates from the already-fetched monthly fare dataset (zero extra API calls).
  const byDay = new Map<string, { day: string; price: number; exact: boolean }>();
  for (const o of allOffers) {
    if (o.fromAlt) continue;
    const day = o.departAt.slice(0, 10);
    const prev = byDay.get(day);
    if (!prev || o.price < prev.price) byDay.set(day, { day, price: o.price, exact: (o.offDays ?? 0) === 0 });
  }
  const dayDeals = [...byDay.values()].sort((a, b) => a.price - b.price).slice(0, 5);
  const flightItem = (site?: string) => ({ kind: "flight" as const, ref, name: `${from?.code} → ${to?.code}`, site });

  if (!from || !to) {
    return (
      <div className="rounded-[16px] border border-line bg-surface p-5 text-[14px] text-ink-3">
        {!to ? `No airport found near ${trip.destination.name}.` : "Pick your home airport above to compare flights."}
      </div>
    );
  }
  if (from.code === to.code) {
    return <div className="rounded-[16px] border border-line bg-surface p-5 text-[14px] text-ink-3">You’re already there — no flight needed.</div>;
  }

  return (
    <div>
      {/* Flighty-style route header */}
      <div className="noth-spot rounded-[16px] border border-line bg-surface p-4">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <div>
            <div className="num text-[28px] leading-none font-semibold">{from.code}</div>
            <div className="mt-1 truncate text-[12px] text-ink-3">{from.city ?? from.name}</div>
          </div>
          <div className="flex items-center gap-1 px-3 text-ink-4">
            <span className="h-px w-8 bg-line-strong" />
            <Plane size={15} className="text-ink-2" />
            <span className="h-px w-8 bg-line-strong" />
          </div>
          <div className="text-right">
            <div className="num text-[28px] leading-none font-semibold">{to.code}</div>
            <div className="mt-1 truncate text-[12px] text-ink-3">{trip.destination.name}</div>
          </div>
        </div>
        <div className="num mt-3 flex justify-between border-t border-line pt-3 text-[12px] text-ink-3">
          <span>
            {fmtDow(trip.startDate)} {fmtDay(trip.startDate)} → {fmtDow(trip.endDate)} {fmtDay(trip.endDate)}
          </span>
          <span>{trip.travelers} pax · return</span>
        </div>
        {avg !== null && cur && (
          <div className="num mt-3 flex items-baseline justify-between border-t border-line pt-3">
            <span className="text-[12px] text-ink-3">
              avg <span className="text-[17px] font-semibold text-ink">{fmtMoney(avg, cur)}</span>
            </span>
            <span className="text-[12px] text-ink-3">lowest {fmtMoney(low!, cur)}</span>
          </div>
        )}
        {!readOnly && <button
          onClick={() => (booked ? onUnbook(ref) : prompt.confirmNow(flightItem()))}
          className={
            booked
              ? "mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] border border-ok bg-ok-soft text-[14px] font-semibold text-ok"
              : "mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] border border-line text-[14px] font-medium text-ink-2 hover:border-primary hover:text-primary"
          }
        >
          <BadgeCheck size={16} /> {booked ? `Flight booked${booked.site ? ` on ${booked.site}` : ""} · undo` : "I booked my flight"}
        </button>}
      </div>
      {prompt.node}

      {loading && <div className="noth-skel mt-3 h-24 rounded-[16px]" />}

      {dayDeals.length > 1 && cur && (
        <div className="mt-3 rounded-[14px] border border-line bg-surface p-3">
          <div className="text-[11px] font-semibold tracking-[0.04em] text-ink-4 uppercase">Cheapest departure days this month</div>
          <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
            {dayDeals.map((d, idx) => (
              <div
                key={d.day}
                className={
                  idx === 0 || d.exact
                    ? "shrink-0 rounded-[10px] border border-ok bg-ok-soft px-2.5 py-1.5 text-[12px]"
                    : "shrink-0 rounded-[10px] border border-line bg-white px-2.5 py-1.5 text-[12px]"
                }
              >
                <div className="num font-medium text-ink-2">
                  {fmtDay(d.day)}
                  {d.exact ? " · yours" : ""}
                </div>
                <div className="num font-semibold text-ink">{fmtMoney(d.price, cur)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {data?.status === "ok" && data.offers.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {allOffers.slice(0, 12).map((o, i) => (
            <li key={`${o.departAt}-${o.airline}-${i}`}>
              <a
                href={outLink(o.link, trip.id, `f${i}`)}
                target="_blank"
                rel="noopener noreferrer nofollow"
                onClick={() => !readOnly && prompt.track(flightItem(o.airline))}
                className="flex items-start gap-3 noth-spot rounded-[16px] border border-line bg-surface p-3 transition-colors hover:border-line-strong"
              >
                <div className="num grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-[12px] font-semibold">{o.airline}</div>
                <div className="min-w-0 flex-1">
                  {/* Dates and price share the first line; tags wrap underneath instead of squeezing into each other. */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="num pt-0.5 text-[14px] font-medium whitespace-nowrap">
                      {fmtDay(o.departAt.slice(0, 10))} <ArrowRight size={12} className="inline" /> {o.returnAt ? fmtDay(o.returnAt.slice(0, 10)) : "one-way"}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="num text-[17px] leading-tight font-semibold">{fmtMoney(o.price, o.currency)}</div>
                      <div className="text-[11px] text-ink-4">total · from</div>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Pill tone={o.transfers === 0 ? "ok" : o.transfers === 1 ? "warn" : "bad"}>
                      {o.transfers === 0 ? "Non-stop" : `${o.transfers} stop${o.transfers > 1 ? "s" : ""}`}
                    </Pill>
                    {hm(o.durationMin) && <span className="num text-[12px] whitespace-nowrap text-ink-3">{hm(o.durationMin)}</span>}
                    {o.fromAlt && (
                      <Pill tone="warn">
                        from {o.fromAlt.city} · {o.fromAlt.km} km
                      </Pill>
                    )}
                    {o.twoOneWays && <Pill tone="neutral">2 one-ways</Pill>}
                    {o.offDays !== undefined && (
                      <Pill tone={o.offDays === 0 ? "ok" : "neutral"}>{o.offDays === 0 ? "Your dates" : `±${o.offDays} day${o.offDays > 1 ? "s" : ""}`}</Pill>
                    )}
                  </div>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}

      {data?.status === "ok" && data.offers.length === 0 && (
        <p className="mt-3 rounded-[14px] border border-dashed border-line-strong p-3 text-[13px] text-ink-3">
          No recent fares saved for {from.city ?? from.code} → {trip.destination.name}. Fare data comes from what travellers searched lately, and this route is
          rarely searched. Tap a site below for live prices for your dates.
        </p>
      )}

      {data && data.status !== "ok" && (
        <p className="mt-3 rounded-[14px] border border-dashed border-line-strong p-3 text-[13px] text-ink-3">
          {data.status === "needs_token"
            ? "Compare live fares for these exact dates on every site below. Each opens its own search pre-filled. (A cheapest-dates calendar switches on once the Travelpayouts partner token is added.)"
            : "Fare data is busy right now. Compare live fares for these exact dates on:"}
        </p>
      )}

      {data && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {data.searchLinks.map((l) => (
            <a
              key={l.site}
              href={outLink(l.url, trip.id, `fs-${l.site.replace(/\s/g, "")}`)}
              target="_blank"
              rel="noopener noreferrer nofollow"
              onClick={() => !readOnly && prompt.track(flightItem(l.site))}
              className="flex h-12 items-center justify-between rounded-[12px] border border-line bg-surface px-3 text-[14px] font-medium transition-colors hover:border-line-strong"
            >
              {l.site}
              <ExternalLink size={14} className="text-ink-4" />
            </a>
          ))}
        </div>
      )}

      <p className="mt-4 text-[11px] leading-[1.5] text-ink-4">
        Fares are the lowest recently seen for these dates (Aviasales data) and can change at checkout. Noth may earn a commission — it never changes
        your price.
      </p>
    </div>
  );
}
