"use client";

import { AnimatePresence, animate, motion, useMotionValue, useTransform, type PanInfo } from "motion/react";
import { useEffect, useState } from "react";
import { Car, Heart, Instagram, Mountain, Plane, RotateCcw, Shuffle, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { MOODS, hiddenGem } from "./types";
import { Magnet, StarBorder } from "@/components/fx";
import { loadSeason, useSeason } from "@/features/season/useSeason";
import { CROWD } from "@/features/season/types";
import { fmtHours, type Deal } from "./match";

const FLING = 110;
/** each snapshot sits at its own slight angle, like prints tossed on a table */
const TILT = [-2.5, 1.8, -1.2, 2.2, -1.8, 1.2];

/**
 * Swipe deck of "snapshot" prints: drag right to save, left to skip (or tap the buttons). The photo is
 * framed like a game's crash-screenshot (thick white border, caption strip, tilted); all the details live
 * in a readable panel underneath instead of on top of the photo.
 */
export function Deck({
  cards,
  hand,
  saved,
  airportCode,
  onSave,
  onSkip,
  onPlan,
  onShuffle,
  onUndo,
  canUndo,
  dates,
}: {
  cards: Deal[];
  hand: number;
  saved: Deal[];
  airportCode?: string;
  onSave: (d: Deal) => void;
  onSkip: (d: Deal) => void;
  onPlan: (d: Deal) => void;
  onShuffle: () => void;
  onUndo: () => void;
  canUndo: boolean;
  /** your dates: the panel shows typical weather + crowds for them */
  dates: { from: string; to: string };
}) {
  const top = cards[0];
  const [leaving, setLeaving] = useState<{ id: string; dir: 1 | -1 } | null>(null);

  // Warm the next cards' forecasts so the panel is instant when they come up.
  useEffect(() => {
    for (const c of cards.slice(1, 3)) void loadSeason({ lat: c.lat, lng: c.lng, cc: c.countryCode, qid: c.id, name: c.name, from: dates.from, to: dates.to });
  }, [cards, dates.from, dates.to]);

  const throwCard = (dir: 1 | -1) => {
    if (!top || leaving) return;
    setLeaving({ id: top.id, dir });
    setTimeout(() => {
      setLeaving(null);
      if (dir === 1) onSave(top);
      else onSkip(top);
    }, 260);
  };

  return (
    <div className="flex w-full flex-col items-center">
      <div className="relative mt-4 h-[min(42dvh,390px)] w-full max-w-[340px]">
        <AnimatePresence initial={true}>
          {cards.slice(0, 3).map((c, i) => (
            <Snapshot
              key={`${hand}-${c.id}`}
              card={c}
              depth={i}
              tilt={TILT[(cards.length - i) % TILT.length]!}
              leaving={leaving?.id === c.id ? leaving.dir : 0}
              onFling={(dir) => throwCard(dir)}
            />
          ))}
        </AnimatePresence>
        {!top && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="noth-glass absolute inset-0 grid place-items-center rounded-[28px] p-8 text-center"
          >
            <div>
              <div className="text-[40px]">🃏</div>
              <p className="mt-2 text-[18px] font-semibold">That’s the hand.</p>
              <p className="mt-1 text-[14px] text-ink-3">{saved.length ? "Plan one you saved, or shuffle for more." : "Nothing clicked? Shuffle for a fresh hand."}</p>
              <button onClick={onShuffle} className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink hover:opacity-85">
                <Shuffle size={16} /> Shuffle
              </button>
            </div>
          </motion.div>
        )}
      </div>

      {/* Details, readable, under the stack */}
      <div className="mt-7 w-full max-w-[380px]">
        <AnimatePresence mode="wait">{top && <CardInfo key={`${hand}-${top.id}`} card={top} dates={dates} airportCode={airportCode} />}</AnimatePresence>
      </div>

      {/* Controls */}
      <div className="mt-4 flex items-center gap-3">
        <RoundBtn label="Undo" onClick={onUndo} disabled={!canUndo} small>
          <RotateCcw size={16} />
        </RoundBtn>
        <RoundBtn label="Skip" onClick={() => throwCard(-1)} disabled={!top}>
          <X size={22} />
        </RoundBtn>
        {top && (
        <Magnet strength={0.2}>
          <StarBorder>
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={() => top && onPlan(top)}
          disabled={!top}
          className="inline-flex h-14 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-on-ink shadow-[var(--shadow-float)] disabled:opacity-30"
        >
          Plan this
        </motion.button>
          </StarBorder>
        </Magnet>
        )}
        <RoundBtn label="Save" onClick={() => throwCard(1)} disabled={!top} accent>
          <Heart size={22} />
        </RoundBtn>
        <RoundBtn label="Shuffle" onClick={onShuffle} small>
          <Shuffle size={16} />
        </RoundBtn>
      </div>
    </div>
  );
}

/** The photo print: thick white frame, caption strip, a tilt, and SAVE / SKIP stamps while dragging. */
function Snapshot({ card, depth, tilt, leaving, onFling }: { card: Deal; depth: number; tilt: number; leaving: 1 | -1 | 0; onFling: (dir: 1 | -1) => void }) {
  const x = useMotionValue(0);
  const drag = useTransform(x, [-220, 0, 220], [-14, 0, 14]);
  const rotate = useTransform(drag, (r) => r + tilt);
  const saveO = useTransform(x, [20, 110], [0, 1]);
  const skipO = useTransform(x, [-110, -20], [1, 0]);
  const isTop = depth === 0;

  const end = (_: unknown, info: PanInfo) => {
    const v = info.offset.x + info.velocity.x * 0.2;
    if (Math.abs(v) > FLING) onFling(v > 0 ? 1 : -1);
    else void animate(x, 0, { type: "spring", stiffness: 500, damping: 30 });
  };

  return (
    <motion.div
      className="absolute inset-0 touch-pan-y"
      style={{ x: isTop ? x : 0, rotate: isTop ? rotate : tilt, zIndex: 10 - depth }}
      drag={isTop ? "x" : false}
      onDragEnd={isTop ? end : undefined}
      // "crash screenshot" entrance: snaps in big and slightly over-rotated, then settles
      initial={{ opacity: 0, scale: 1.25, rotate: tilt * 4, y: -20 }}
      animate={
        leaving
          ? { x: leaving * 520, rotate: leaving * 26, opacity: 0, transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] } }
          : { opacity: depth > 1 ? 0.6 : 1, scale: 1 - depth * 0.05, y: -depth * 14, transition: { type: "spring", stiffness: 340, damping: 20 } }
      }
      exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
      whileDrag={{ scale: 1.03, cursor: "grabbing" }}
    >
      <div className={cn("noth-glass-strong flex h-full w-full flex-col rounded-[22px] p-2.5 pb-0 shadow-[0_26px_50px_-18px_rgba(0,0,0,0.55)]", !isTop && "pointer-events-none")}>
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-[14px] bg-ink/[0.06]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.photo} alt={card.name} draggable={false} className={cn("h-full w-full object-cover select-none", !isTop && "scale-110 blur-xl brightness-75")} />
          {isTop && reelSpot(card) && (
            <span className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-tr from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] px-2.5 py-1 text-[12px] font-semibold text-white shadow-[0_6px_16px_-6px_rgba(238,42,123,0.8)]">
              <Instagram size={13} strokeWidth={2.4} /> Reel spot
            </span>
          )}
          {isTop && (
            <>
              <motion.div style={{ opacity: saveO }} className="absolute top-5 left-4 -rotate-12 rounded-[10px] border-[3px] border-[#22c55e] bg-black/30 px-2.5 py-0.5 text-[20px] font-black tracking-wider text-[#4ade80] backdrop-blur-sm">
                SAVE ♥
              </motion.div>
              <motion.div style={{ opacity: skipO }} className="absolute top-5 right-4 rotate-12 rounded-[10px] border-[3px] border-[#f43f5e] bg-black/30 px-2.5 py-0.5 text-[20px] font-black tracking-wider text-[#fb7185] backdrop-blur-sm">
                SKIP
              </motion.div>
            </>
          )}
        </div>
        {/* caption strip */}
        <div className={cn("flex h-[64px] shrink-0 items-center justify-between gap-3 px-2", !isTop && "invisible")}>
          <span className="truncate font-serif text-[30px] leading-none italic">{card.name}</span>
          <span className="shrink-0 font-mono text-[11px] tracking-[0.12em] text-ink-3 uppercase">{card.travel === "drive" ? "road trip" : "fly"}</span>
        </div>
      </div>
    </motion.div>
  );
}

/** Everything you need to decide, readable: getting there, weather + crowds for your dates, the vibe. */
function CardInfo({ card, dates, airportCode }: { card: Deal; dates: { from: string; to: string }; airportCode?: string }) {
  const season = useSeason({ lat: card.lat, lng: card.lng, cc: card.countryCode, qid: card.id, name: card.name, from: dates.from, to: dates.to });
  const sum = season?.summary;
  const moods = MOODS.filter((m) => card.moods.includes(m.id));
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      className="noth-glass noth-spot rounded-[20px] p-3"
    >
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat icon={card.travel === "drive" ? <Car size={15} /> : <Plane size={15} />} value={`~${fmtHours(card.hours)}`} label={card.travel === "drive" ? `drive · ${card.km} km` : `flight${airportCode ? ` · ${airportCode}` : ""}`} />
        {season === undefined ? (
          <>
            <div className="noth-skel h-[52px] rounded-[12px]" />
            <div className="noth-skel h-[52px] rounded-[12px]" />
          </>
        ) : (
          <>
            <Stat icon={<span className="text-[15px] leading-none">{sum?.verdict?.emoji ?? "🌤️"}</span>} value={sum?.tmax !== undefined ? `${sum.tmax}°` : "—"} label={sum?.verdict?.label ?? "weather"} />
            <Stat
              icon={<span className="h-2.5 w-2.5 rounded-full" style={{ background: sum ? CROWD[sum.crowd].dot : "#999" }} />}
              value={sum ? CROWD[sum.crowd].label : "—"}
              label={sum?.reasons[0] ?? "crowds"}
            />
          </>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {moods.map((m) => (
          <span key={m.id} className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-[12px] font-medium">
            {m.emoji} {m.label}
          </span>
        ))}
        {card.elevation && card.elevation >= 1000 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.06] px-2.5 py-1 text-[12px] font-medium">
            <Mountain size={12} /> {card.elevation.toLocaleString()} m
          </span>
        )}
        <span className="ml-auto truncate text-[12px] text-ink-3">{card.line}</span>
      </div>
      {reelSpot(card) && (
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-2">
          <Instagram size={13} className="shrink-0 text-[#ee2a7b]" /> Hidden gem: scenic and not on everyone’s feed yet. Perfect for your reel.
        </p>
      )}
    </motion.div>
  );
}

/** Hidden gems are the reel spots: scenic, small, not on everyone's feed yet. */
export const reelSpot = hiddenGem;

function Stat({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="min-w-0 rounded-[12px] bg-ink/[0.04] px-2 py-1.5">
      <div className="flex items-center justify-center gap-1.5 text-[15px] font-semibold">
        {icon}
        <span className="truncate">{value}</span>
      </div>
      <div className="truncate text-[11px] text-ink-3">{label}</div>
    </div>
  );
}

function RoundBtn({
  children,
  onClick,
  label,
  disabled,
  small,
  accent,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
  disabled?: boolean;
  small?: boolean;
  accent?: boolean;
}) {
  return (
    <motion.button
      whileTap={{ scale: 0.88 }}
      whileHover={{ y: -2 }}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "noth-glass-strong grid place-items-center rounded-full transition-colors disabled:opacity-30",
        small ? "h-11 w-11 text-ink-2" : "h-14 w-14",
        accent ? "text-[#34d399]" : !small && "text-[#fb7185]",
      )}
    >
      {children}
    </motion.button>
  );
}
