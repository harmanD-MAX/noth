"use client";

import { wm } from "@/lib/img";
import Link from "next/link";
import { useState } from "react";
import { motion } from "motion/react";
import { Footprints, Trash2, Users } from "lucide-react";
import { ConfirmSheet } from "@/components/ui/ConfirmSheet";
import { deleteTrip } from "../repo";
import { postJson } from "@/features/social/client";
import { Pill } from "@/components/ui/Pill";
import { TiltCard } from "@/components/fx";
import { countdown, daysBetween, fmtRange } from "@/lib/format";
import type { Trip } from "../schema";

/** Airbnb-style photo card: real destination photo, Flighty-style mono meta. */
export function TripCard({ trip }: { trip: Trip }) {
  const cd = countdown(trip.startDate, trip.endDate);
  const nights = daysBetween(trip.startDate, trip.endDate);
  const d = trip.destination;
  const [confirm, setConfirm] = useState(false);

  return (
    <motion.div className="relative" whileTap={{ scale: 0.98 }} transition={{ type: "spring", stiffness: 500, damping: 32 }}>
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setConfirm(true);
        }}
        aria-label={`Delete ${d.name} trip`}
        className="absolute right-2.5 bottom-[54px] z-10 grid h-8 w-8 place-items-center rounded-full bg-surface/90 text-ink-2 shadow-sm backdrop-blur transition-colors hover:bg-surface hover:text-bad"
      >
        <Trash2 size={15} />
      </button>
      <ConfirmSheet
        open={confirm}
        title={trip.role === "crew" ? `Leave the ${d.name} trip?` : `Delete ${d.name}?`}
        body={
          trip.role === "crew"
            ? "You’ll leave the crew. You can rejoin with the invite link."
            : "This removes the trip and its saved plan from this device. It can’t be undone."
        }
        confirmLabel={trip.role === "crew" ? "Leave trip" : "Delete trip"}
        danger
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          if (trip.mode === "group") void postJson("/api/crew/leave", { tripId: trip.id }).catch(() => {});
          if (trip.role !== "crew") void fetch(`/api/trips/${trip.id}`, { method: "DELETE", credentials: "same-origin" }).catch(() => {});
          void deleteTrip(trip.id);
        }}
      />
      <Link href={`/trip/${trip.id}`} className="group block">
        <TiltCard max={8} className="rounded-[16px]">
        <div className="noth-img relative aspect-[4/3] overflow-hidden rounded-[16px] border border-line">
          {d.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={wm(d.photo, 500)}
              alt={d.name}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-[40px] font-semibold tracking-[-0.03em] text-ink-4">{d.name.slice(0, 2)}</div>
          )}
          <div className="absolute top-2.5 left-2.5 flex gap-1.5">
            <Pill tone={cd.tone === "live" ? "ok" : cd.tone === "past" ? "neutral" : "ink"} className="shadow-sm">
              <span className="num">{cd.label}</span>
            </Pill>
            {trip.role === "crew" ? (
              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-on-primary shadow-sm">🧢 Crew</span>
            ) : trip.mode === "group" ? (
              <span className="rounded-full bg-surface/90 px-2 py-0.5 text-[11px] font-semibold text-ink shadow-sm backdrop-blur">👑 Organiser</span>
            ) : null}
          </div>
          {d.airport && (
            <span className="num absolute top-2.5 right-2.5 rounded-[6px] bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
              {d.airport.code}
            </span>
          )}
        </div>
        </TiltCard>
        <div className="mt-2 flex items-start justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold tracking-[-0.01em]">{d.name}</div>
            <div className="num truncate text-[13px] text-ink-3">
              {fmtRange(trip.startDate, trip.endDate)} · {nights}n
            </div>
          </div>
          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[12px] text-ink-3">
            {trip.mode === "solo" ? <Footprints size={13} /> : <Users size={13} />}
            {trip.mode === "solo" ? "Solo" : <span className="num">{trip.travelers}</span>}
          </span>
        </div>
      </Link>
    </motion.div>
  );
}
