"use client";

import Link from "next/link";
import { wm } from "@/lib/img";
import { motion } from "motion/react";
import { ArrowRight, Dices, MapPin, Plane, RefreshCw } from "lucide-react";
import { PlaceSearch } from "@/features/search/PlaceSearch";
import type { Place } from "@/features/data/types";
import type { Destination } from "@/features/trips/schema";

interface Props {
  destination: Destination | null;
  loading: boolean;
  onPick: (p: Place) => void;
  onClear: () => void;
}

export function WhereStep({ destination, loading, onPick, onClear }: Props) {
  if (!destination) {
    return (
      <div>
        <h1 className="noth-frost font-semibold tracking-[-0.045em] text-[34px] leading-[1.02] md:text-[40px]">Where to?</h1>
        <p className="mt-1 text-ink-3">Any city, island, region or country.</p>
        <PlaceSearch className="mt-5" onPick={onPick} autoFocus size="md" />
        <Link href="/discover" className="noth-glass noth-spot mt-3 flex items-center gap-3 rounded-[20px] p-3 transition hover:-translate-y-0.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-ink text-on-ink">
            <Dices size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">No idea where?</span>
            <span className="block text-[13px] text-ink-3">3 taps and we’ll deal you places near you to swipe on.</span>
          </span>
          <ArrowRight size={16} className="text-ink-3" />
        </Link>
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 28 }}>
      <div className="noth-img relative aspect-[4/5] overflow-hidden rounded-[24px] border border-line sm:aspect-[16/11]">
        {destination.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={wm(destination.photo, 1280)}
            alt={destination.name}
            referrerPolicy="no-referrer"
            className="noth-kenburns h-full w-full object-cover"
          />
        ) : loading ? (
          <div className="noth-skel h-full w-full" />
        ) : (
          <div className="grid h-full w-full place-items-center bg-surface-2 text-ink-4">
            <MapPin size={44} strokeWidth={1.25} />
          </div>
        )}
        {/* Legibility scrim for the caption (photo-only, not decorative). */}
        <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5 text-white">
          <div className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.08em] text-white/80">
            {[destination.region, destination.country].filter(Boolean).join(" · ")}
            {destination.airport && (
              <span className="num inline-flex items-center gap-1 rounded-[6px] bg-white/15 px-1.5 py-0.5 normal-case tracking-normal backdrop-blur">
                <Plane size={11} /> {destination.airport.code}
              </span>
            )}
          </div>
          <h1 className="noth-frost font-semibold tracking-[-0.045em] mt-1 text-[48px] leading-[0.95] tracking-[-0.05em]">{destination.name}</h1>
          {destination.extract ? (
            <p className="mt-2 line-clamp-3 text-[14px] leading-[1.45] text-white/85">{destination.extract}</p>
          ) : loading ? (
            <div className="mt-3 h-3 w-2/3 rounded bg-white/20" />
          ) : null}
        </div>
        <button
          onClick={onClear}
          className="absolute top-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-black/45 px-3 text-[12px] font-medium text-white backdrop-blur transition-colors hover:bg-black/60"
        >
          <RefreshCw size={13} /> Change
        </button>
      </div>
      {destination.photoCredit && (
        <a href={destination.photoCredit} target="_blank" rel="noreferrer" className="mt-1.5 block text-right text-[11px] text-ink-4 hover:underline">
          Photo: Wikimedia Commons
        </a>
      )}
    </motion.div>
  );
}
