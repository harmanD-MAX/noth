"use client";

import { tourLinks } from "@/features/tours/links";
import { outLink } from "@/features/stays/links";

import { wm } from "@/lib/img";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Pencil, Instagram } from "lucide-react";
import { EditDaySheet } from "./EditDaySheet";
import type { PlanEdits } from "../schema";
import { BedDouble, Coffee, ExternalLink, Landmark, Moon, Mountain, Plane, Play, Sparkles, Utensils, X } from "lucide-react";
import { apiPost } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { addDays, fmtDay, fmtDow } from "@/lib/format";
import type { LatLng } from "@/lib/geo";
import { DAY_COLORS, type DayPlan, type PlanStop, type RankedStay } from "@/features/planner/engine";
import type { PoiCategory } from "@/features/data/types";
import type { Trip } from "../schema";
import { LegConnector, type LegInfo } from "./LegConnector";
import { PanelLoader } from "./LoadingFlight";

const CAT: Record<PoiCategory, { label: string; icon: typeof Landmark }> = {
  culture: { label: "Culture", icon: Landmark },
  nature: { label: "Outdoors", icon: Mountain },
  landmark: { label: "Landmark", icon: Sparkles },
  food: { label: "Food", icon: Utensils },
  cafe: { label: "Café", icon: Coffee },
  nightlife: { label: "Drinks", icon: Moon },
};

interface Props {
  trip: Trip;
  plan: DayPlan[];
  activeDay: number;
  onDay: (d: number) => void;
  focusPoiId: string | null;
  onFocus: (id: string) => void;
  /** absent in view-only shared trips */
  onSkip?: (id: string) => void;
  loading: boolean;
  error: string | null;
  sightsCount: number;
  baseStay?: RankedStay;
  baseIsAuto: boolean;
  onOpenStays: () => void;
  /** play the drive/walk from stop i to stop i+1 of the active day */
  onPlay: (day: DayPlan, i: number) => void;
  /** index of the leg playing (or last played) in the active day */
  playingIndex: number | null;
  playingNow: boolean;
  /** absent in view-only/crew trips */
  onEdit?: (edits: PlanEdits, hide: string[]) => void;
}

export function PlanPanel(props: Props) {
  const { trip, plan, activeDay, onDay, loading, error, sightsCount } = props;
  const [editing, setEditing] = useState(false);
  if (loading) return <PlanSkeleton />;
  if (error) return <Empty title="Couldn’t load places right now" body="The open map services are busy. Try again in a moment." />;
  if (!sightsCount) return <Empty title="No well-known sights here yet" body="Try a nearby city or a wider region." />;

  const day = plan.find((d) => d.index === activeDay) ?? plan[0];
  if (!day) return null;
  const date = addDays(trip.startDate, day.index);
  const color = DAY_COLORS[day.index % DAY_COLORS.length]!;
  const visits = day.stops.filter((s) => s.slot === "sight").length;

  return (
    <div className="min-w-0">
      {/* Day picker */}
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:-mx-5 md:px-5" role="tablist">
        {plan.map((d) => {
          const on = d.index === day.index;
          const dDate = addDays(trip.startDate, d.index);
          return (
            <button
              key={d.index}
              role="tab"
              aria-selected={on}
              onClick={() => onDay(d.index)}
              className={cn(
                "flex h-12 min-w-[64px] shrink-0 flex-col items-center justify-center rounded-[12px] border px-3 transition-colors",
                on ? "border-transparent text-white" : "border-line bg-white text-ink-2 hover:border-line-strong",
              )}
              style={on ? { background: DAY_COLORS[d.index % DAY_COLORS.length] } : undefined}
            >
              <span className="text-[12px] font-semibold">Day {d.index + 1}</span>
              <span className={cn("num text-[11px]", on ? "text-white/85" : "text-ink-4")}>
                {fmtDow(dDate)} {fmtDay(dDate).split(" ")[0]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Base hotel */}
      {props.baseStay && (
        <button
          onClick={props.onOpenStays}
          className="mt-3 flex w-full items-center gap-3 rounded-[12px] border border-line bg-white px-3 py-2.5 text-left hover:border-line-strong"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-ember-soft text-primary">
            <BedDouble size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] text-ink-4">
              {(trip.bookings ?? []).some((b) => b.kind === "stay" && b.ref === props.baseStay!.hotel.id)
                ? "Staying at · ✅ booked"
                : props.baseIsAuto
                  ? "Staying at · top pick for your budget"
                  : "Staying at"}
            </span>
            <span className="block truncate text-[14px] font-semibold text-ink">{props.baseStay.hotel.name}</span>
          </span>
          <span className="text-[12px] font-medium text-primary">Change</span>
        </button>
      )}

      {/* Day summary & Timeline (reconciled with live OSRM road durations once loaded) */}
      <DayLegs day={day} date={date}>
        {(legs, legsLoading) => {
          const { stops: syncedStops, movingMin } = syncStopsWithLegs(day, legs);
          const end = syncedStops[syncedStops.length - 1];
          return (
            <>
              <div className="mt-4 flex items-baseline justify-between gap-2">
                <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
                  {fmtDow(date)}, {fmtDay(date)}
                </h3>
                <span className="num text-right text-[12px] text-ink-3">
                  {visits} places · {Math.round(movingMin / 6) / 10}h on the road
                  {end?.slot === "return" ? ` · back ${clock(end.at)}` : ""}
                </span>
              </div>
              {props.onEdit && (
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={() => setEditing(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-[13px] font-medium text-ink-2 hover:border-primary hover:text-primary"
                  >
                    <Pencil size={14} /> Edit day
                  </button>
                  {trip.edits?.days?.[String(activeDay)] && <span className="text-[12px] text-ink-4">Your order · meals added automatically</span>}
                </div>
              )}
              {editing && props.onEdit && (
                <EditDaySheet
                  trip={trip}
                  plan={plan}
                  day={activeDay}
                  dayLabel={(i) => `Day ${i + 1} · ${fmtDow(addDays(trip.startDate, i))}`}
                  onClose={() => setEditing(false)}
                  onSave={(e, hide) => {
                    props.onEdit!(e, hide);
                    setEditing(false);
                  }}
                />
              )}
              {day.overnightNear && (
                <p className="mt-2 rounded-[10px] bg-ember-soft px-3 py-2 text-[12px] text-ink-2">
                  Sleep near <span className="font-semibold text-ink">{day.overnightNear.name}</span> tonight — it’s{" "}
                  <span className="num">{day.overnightNear.km} km</span> from your base, and tomorrow continues from there.
                </p>
              )}

              {syncedStops.length === 0 ? (
                <p className="mt-3 rounded-[12px] border border-dashed border-line-strong p-4 text-[13px] text-ink-3">Free day — rest, wander, or slide Pace up.</p>
              ) : (
                <ol className="mt-3">
                  {syncedStops.map((s, i) => (
                    <TimelineRow
                      tours={s.slot === "sight" ? { city: trip.destination.name, tripId: trip.id } : undefined}
                      key={`${s.slot}-${s.poi.id}-${i}`}
                      stop={s}
                      index={i}
                      from={i === 0 ? day.start : syncedStops[i - 1]!.poi}
                      color={color}
                      last={i === syncedStops.length - 1}
                      leg={legs[`${day.index}:${i}`]}
                      legLoading={legsLoading}
                      countryCode={trip.destination.countryCode}
                      airportCode={trip.destination.airport?.code}
                      focused={props.focusPoiId === s.poi.id}
                      onFocus={() => props.onFocus(s.poi.id)}
                      onSkip={props.onSkip ? () => props.onSkip!(s.poi.id) : undefined}
                      onPlay={i < syncedStops.length - 1 ? () => props.onPlay(day, i) : undefined}
                      nextLabel={i < syncedStops.length - 1 ? nextName(syncedStops[i + 1]!) : undefined}
                      playState={props.playingIndex === i ? (props.playingNow ? "playing" : "done") : props.playingIndex !== null && props.playingIndex + 1 === i && !props.playingNow ? "next" : "idle"}
                    />
                  ))}
                </ol>
              )}
            </>
          );
        }}
      </DayLegs>

      <p className="mt-6 text-[11px] leading-[1.5] text-ink-4">
        Places ranked by how widely they’re documented across Wikipedia languages. Road and walking routes from OSRM; bus and train times
        from public timetables (Transitous) where available. Landing time is a placeholder until you add your flight.
      </p>
    </div>
  );
}

function TimelineRow({
  stop,
  index,
  from,
  color,
  last,
  leg,
  legLoading,
  countryCode,
  airportCode,
  focused,
  onFocus,
  onSkip,
  onPlay,
  nextLabel,
  playState,
  tours,
}: {
  onPlay?: () => void;
  nextLabel?: string;
  playState: "idle" | "playing" | "done" | "next";
  /** sights only: "Tickets & tours" links for this city */
  tours?: { city: string; tripId: string };
  stop: PlanStop;
  index: number;
  from: LatLng;
  color: string;
  last: boolean;
  leg?: LegInfo;
  legLoading: boolean;
  countryCode: string;
  airportCode?: string;
  focused: boolean;
  onFocus: () => void;
  onSkip?: () => void;
}) {
  const { poi, slot } = stop;
  const place = slot === "arrive" || slot === "hotel" || slot === "return";
  const cat = CAT[poi.category];
  const Icon = slot === "arrive" ? Plane : place ? BedDouble : cat.icon;
  const title =
    slot === "arrive"
      ? `Land at ${airportCode ?? "the airport"}`
      : slot === "hotel"
        ? index === 0
          ? `Start at ${poi.name}`
          : `Check in · ${poi.name}`
        : slot === "return"
          ? `Back to ${poi.name}`
          : poi.name;
  const meta =
    slot === "arrive"
      ? poi.name
      : slot === "hotel" && index > 0
        ? "Drop your bags"
        : slot === "lunch"
          ? `Lunch${poi.cuisine ? ` · ${poi.cuisine}` : ""}`
          : slot === "dinner"
            ? `Dinner${poi.cuisine ? ` · ${poi.cuisine}` : ""}`
            : slot === "sight"
              ? `${cat.label} · ${dur(stop.stayMin)} here${stop.hours ? ` · open ${hm(stop.hours[0])}–${hm(stop.hours[1])}` : ""}`
              : "";

  return (
    <li>
      {index > 0 && stop.legMin > 0 && (
        <LegConnector stop={stop} from={from} color={color} countryCode={countryCode} info={leg} loading={legLoading} />
      )}
      <div className="flex gap-2.5">
        <div className="w-[42px] shrink-0 pt-2.5 text-right">
          <span className="num text-[12px] font-medium text-ink-2">{clock(stop.at)}</span>
        </div>
        <div className="relative flex w-3 shrink-0 justify-center">
          <span className="absolute top-0 bottom-0 w-[2px]" style={{ background: color, opacity: 0.18 }} />
          <span
            className={cn("relative mt-3 h-3 w-3 rounded-full border-2 border-white", place && "bg-navy")}
            style={place ? undefined : { background: color, boxShadow: `0 0 0 1px ${color}` }}
          />
        </div>
        <div className={cn("min-w-0 flex-1", last ? "pb-1" : "pb-1.5")}>
          <button
            onClick={onFocus}
            className={cn("flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-left transition-colors", focused ? "bg-ember-soft" : "hover:bg-surface-2")}
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[15px] leading-tight font-semibold text-ink">{title}</span>
                {slot === "sight" && poi.photo && poi.category === "nature" && poi.popularity >= 0.1 && poi.popularity < 0.5 && (
                  <span
                    title="Hidden gem: scenic and less crowded, great for your reel"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gradient-to-tr from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] px-1.5 py-0.5 text-[10px] font-semibold text-white"
                  >
                    <Instagram size={10} strokeWidth={2.6} /> Reel spot
                  </span>
                )}
              </span>
              {meta && <span className="mt-0.5 block truncate text-[12px] text-ink-3">{meta}</span>}
            </span>
            {poi.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={wm(poi.photo, 120)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-11 w-11 shrink-0 rounded-[10px] object-cover" />
            ) : (
              <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-[10px]", place ? "bg-navy text-white" : "bg-surface-2 text-ink-3")}>
                <Icon size={18} strokeWidth={1.8} />
              </span>
            )}
          </button>
          {onPlay && (
            <button
              onClick={onPlay}
              disabled={playState === "playing"}
              aria-label={`Play the route to ${nextLabel ?? "the next stop"}`}
              className={cn(
                "mt-1 ml-2 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors",
                playState === "next" || playState === "playing"
                  ? "bg-primary text-on-primary shadow-[0_0_0_4px_rgba(255,90,31,0.15)]"
                  : "border border-line bg-white text-ink-2 hover:border-primary hover:text-primary",
              )}
            >
              <Play size={12} className="fill-current" />
              {playState === "playing" ? "Playing…" : `Play route to ${nextLabel ?? "next stop"}`}
            </button>
          )}
          <AnimatePresence initial={false}>
            {focused && !place && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="px-2 pb-2">
                  {poi.description && <p className="text-[13px] leading-[1.45] text-ink-2">{poi.description}</p>}
                  {poi.hours && <p className="mt-1 text-[12px] text-ink-3">Open {poi.hours}</p>}
                  {tours && (
                    <div className="mt-2">
                      <div className="text-[11px] font-semibold tracking-[0.04em] text-ink-4 uppercase">Tickets & tours</div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {tourLinks(poi.name, tours.city).map((t) => (
                          <a
                            key={t.site}
                            href={outLink(t.url, tours.tripId, `t-${t.site}-${poi.id}`)}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-line bg-white px-3 text-[12px] font-medium text-ink-2 hover:border-primary hover:text-primary"
                          >
                            {t.site} <ExternalLink size={11} />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="mt-2 flex gap-2">
                    {poi.url && (
                      <a
                        href={poi.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-line bg-white px-3 text-[12px] font-medium text-ink-2 hover:border-primary hover:text-primary"
                      >
                        About <ExternalLink size={11} />
                      </a>
                    )}
                    {onSkip && (
                      <button
                        onClick={onSkip}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-line bg-white px-3 text-[12px] font-medium text-ink-2 hover:border-bad hover:text-bad"
                      >
                        <X size={12} /> Skip — re-plan the day
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </li>
  );
}

function clock(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function dur(min: number) {
  return min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ""}` : `${min} min`;
}

/** Fetches road + transit details for the day's legs that are too far to walk. */
function DayLegs({ day, date, children }: { day: DayPlan; date: string; children: (legs: Record<string, LegInfo>, loading: boolean) => React.ReactNode }) {
  const [legs, setLegs] = useState<Record<string, LegInfo>>({});
  const [loading, setLoading] = useState(false);
  const far = day.stops
    .map((s, i) => ({ s, i, from: i === 0 ? day.start : day.stops[i - 1]!.poi }))
    .filter(({ s, i }) => i > 0 && s.legMode === "ride");
  const sig =
    `${day.index}:${date}:` +
    far
      .map(({ s, i, from }) => `${i}:${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${s.poi.id}@${Math.round(s.at - s.legMin)}`)
      .join("|");

  useEffect(() => {
    setLegs({});
    if (!far.length) return;
    let alive = true;
    setLoading(true);
    apiPost<{ legs: Record<string, LegInfo> }>("/api/legs", {
      legs: far.slice(0, 12).map(({ s, i, from }) => ({
        id: `${day.index}:${i}`,
        from: [Number(from.lng.toFixed(5)), Number(from.lat.toFixed(5))],
        to: [Number(s.poi.lng.toFixed(5)), Number(s.poi.lat.toFixed(5))],
        date,
        hour: Math.min(23.5, Math.max(0, (s.at - s.legMin) / 60)),
      })),
    })
      .then((r) => alive && setLegs(r.legs))
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return <>{children(legs, loading)}</>;
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[16px] border border-line bg-white p-5 text-center">
      <p className="font-medium text-ink">{title}</p>
      <p className="mt-1 text-[13px] text-ink-3">{body}</p>
    </div>
  );
}

function PlanSkeleton() {
  return <PanelLoader lines={["Finding the best places", "Checking opening hours", "Planning lunch near your stops", "Drawing your routes"]} />;
}

function nextName(s: PlanStop): string {
  const n = s.slot === "hotel" || s.slot === "return" ? "your hotel" : s.poi.name;
  return n.length > 26 ? n.slice(0, 25) + "…" : n;
}

function hm(min: number): string {
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Shifts downstream arrival times when OSRM returns a different road duration than the haversine estimate. */
function syncStopsWithLegs(day: DayPlan, legs: Record<string, LegInfo>): { stops: PlanStop[]; movingMin: number } {
  let shift = 0;
  let movingMin = 0;
  const stops = day.stops.map((s, i) => {
    const drive = s.legMode === "ride" ? legs[`${day.index}:${i}`]?.drive : undefined;
    const legMin = drive ? drive.minutes : s.legMin;
    if (i > 0) shift += legMin - s.legMin;
    if (legMin > 0) movingMin += legMin;
    const at = s.slot === "dinner" ? Math.max(19 * 60, s.at + shift) : s.at + shift;
    if (s.slot === "dinner" && at > s.at + shift) shift = at - s.at;
    return shift === 0 && legMin === s.legMin ? s : { ...s, legMin, at };
  });
  return { stops, movingMin };
}
