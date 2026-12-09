"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bus, Car, ChevronDown, ExternalLink, Footprints, Ship, TrainFront, TramFront } from "lucide-react";
import { cn } from "@/lib/cn";
import { fmtMoney } from "@/lib/format";
import type { LatLng } from "@/lib/geo";
import type { PlanStop } from "@/features/planner/engine";
import { rideOptions } from "@/features/rides/providers";

export interface LegInfo {
  drive: { km: number; minutes: number } | null;
  transit: {
    directIsFaster?: boolean;
    tz?: string;
    fareUrl?: string;
    options: Array<{
      fare?: { amount: number; currency: string };
      minutes: number;
      transfers: number;
      departAt: string;
      arriveAt: string;
      walkMinutes: number;
      steps: Array<{ mode: string; line: string; color?: string; headsign?: string; fromStop: string; departAt: string; minutes: number }>;
    }>;
  };
}

const MODE_ICON: Record<string, typeof Bus> = { BUS: Bus, COACH: Bus, TRAM: TramFront, FERRY: Ship };
const modeIcon = (mode: string) => MODE_ICON[mode] ?? TrainFront;

function hhmm(iso: string, tz?: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`);

interface Props {
  stop: PlanStop;
  from: LatLng;
  color: string;
  countryCode: string;
  info?: LegInfo;
  loading: boolean;
}

/** Between two timeline rows. Walkable → one quiet line. Further → road time + best transit, tap for options. */
export function LegConnector({ stop, from, color, countryCode, info, loading }: Props) {
  const [open, setOpen] = useState(false);
  const rail = (
    <div className="relative flex w-3 shrink-0 justify-center">
      <span className="absolute top-0 bottom-0 w-[2px]" style={{ background: color, opacity: 0.18 }} />
    </div>
  );

  if (stop.legMode === "walk") {
    return (
      <div className="flex gap-2.5">
        <div className="w-[42px] shrink-0" />
        {rail}
        <div className="flex items-center gap-1.5 py-1.5 pl-2 text-[12px] text-ink-4">
          <Footprints size={12} />
          <span className="num">{stop.legMin} min walk</span>
        </div>
      </div>
    );
  }

  const drive = info?.drive;
  const driveMin = drive?.minutes ?? stop.legMin;
  const best = info?.transit.options[0];
  const rides = rideOptions(countryCode, from, stop.poi, stop.poi.name);

  return (
    <div className="flex gap-2.5">
      <div className="w-[42px] shrink-0" />
      {rail}
      <div className="min-w-0 flex-1 py-1">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 rounded-[8px] px-2 py-1 text-left text-[12px] text-ink-3 hover:bg-surface-2"
        >
          <Car size={13} className="shrink-0 text-ink-2" />
          <span className="num shrink-0 font-medium text-ink-2">
            {dur(driveMin)}
            {drive ? ` · ${drive.km} km` : ""}
          </span>
          {best && (
            <span className="num flex min-w-0 items-center gap-1 truncate">
              · <LineBadge step={best.steps[0]!} /> {dur(best.minutes)}
              {best.fare ? ` · ${fmtMoney(best.fare.amount, best.fare.currency)}` : ""}
            </span>
          )}
          {loading && !info && <span className="noth-skel h-3 w-14 rounded" />}
          <ChevronDown size={14} className={cn("ml-auto shrink-0 transition-transform", open && "rotate-180")} />
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="mt-1 grid gap-3 rounded-[12px] border border-line bg-white p-3">
                <section>
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-semibold text-ink">By car or cab</span>
                    <span className="num text-ink-3">
                      {dur(driveMin)} · {drive ? `${drive.km} km by road` : "estimate"}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-1.5">
                    {rides.map((r) => (
                      <a
                        key={r.name}
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-9 items-center justify-between rounded-[8px] border border-line px-3 text-[13px] text-ink hover:border-primary"
                      >
                        <span className="font-medium">{r.name}</span>
                        <span className="inline-flex items-center gap-1 text-[12px] text-ink-3">
                          {r.note} <ExternalLink size={11} />
                        </span>
                      </a>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-4">
                    Ride apps don’t publish fares openly — tapping opens the app with pickup and drop-off filled in, showing the exact price.
                  </p>
                </section>

                <section className="border-t border-line pt-3">
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-semibold text-ink">Bus, metro & train</span>
                    {info?.transit.fareUrl && (
                      <a href={info.transit.fareUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                        Fares & passes
                      </a>
                    )}
                  </div>
                  {loading && !info ? (
                    <div className="noth-skel mt-2 h-12 rounded-[8px]" />
                  ) : info?.transit.options.length ? (
                    <ul className="mt-2 grid gap-1.5">
                      {info.transit.options.map((o, i) => (
                        <li key={i} className="rounded-[8px] bg-surface-2 px-2.5 py-2">
                          <div className="num flex items-baseline justify-between text-[13px]">
                            <span className="font-semibold text-ink">
                              {hhmm(o.departAt, info.transit.tz)} → {hhmm(o.arriveAt, info.transit.tz)}
                            </span>
                            <span className="text-[12px] text-ink-3">
                              {dur(o.minutes)} · {o.transfers === 0 ? "direct" : `${o.transfers} change${o.transfers > 1 ? "s" : ""}`}
                              {o.fare ? ` · ${fmtMoney(o.fare.amount, o.fare.currency)}` : ""}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-ink-3">
                            {o.steps.map((st, j) => (
                              <span key={j} className="inline-flex min-w-0 items-center gap-1">
                                {j > 0 && <span className="text-ink-4">›</span>}
                                <LineBadge step={st} />
                                <span className="truncate">
                                  {st.fromStop} {hhmm(st.departAt, info.transit.tz)}
                                </span>
                              </span>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1.5 text-[12px] text-ink-3">
                      {info?.transit.directIsFaster ? "No bus or train beats going direct here." : "No public timetable for this route."}
                    </p>
                  )}
                  {info?.transit.options.length && !info.transit.options.some((o) => o.fare) ? (
                    <p className="mt-1.5 text-[11px] text-ink-4">This operator doesn’t publish fares in its open timetable — see “Fares & passes”.</p>
                  ) : null}
                </section>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function LineBadge({ step }: { step: { mode: string; line: string; color?: string } }) {
  const Icon = modeIcon(step.mode);
  return (
    <span className="num inline-flex h-[18px] shrink-0 items-center gap-0.5 rounded-[4px] px-1 text-[10px] font-semibold text-white" style={{ background: step.color ?? "#0A2540" }}>
      <Icon size={10} /> {step.line.length > 12 ? step.line.slice(0, 11) + "…" : step.line}
    </span>
  );
}
