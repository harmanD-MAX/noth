"use client";

import { useEffect, useState, type ReactNode } from "react";
import { animate, motion, useDragControls, useMotionValue } from "motion/react";
import { cn } from "@/lib/cn";

/**
 * Apple-Maps-style sheet on phones (drag between peek / half / full with spring snap),
 * a fixed left column on desktop. Reports the visible height so the map can pad fits.
 */

export type Snap = "peek" | "half" | "full";
const FRACTION: Record<Snap, number> = { peek: 0.34, half: 0.56, full: 0.9 };

interface Props {
  header: ReactNode;
  children: ReactNode;
  snap: Snap;
  onSnap: (s: Snap) => void;
  onInset: (px: number) => void;
}

function useIsDesktop() {
  const [d, setD] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setD(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return d;
}

export function BottomSheet({ header, children, snap, onSnap, onInset }: Props) {
  const desktop = useIsDesktop();
  const [vh, setVh] = useState(800);
  const y = useMotionValue(0);
  const controls = useDragControls();

  useEffect(() => {
    const on = () => setVh(window.innerHeight);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  const full = vh * FRACTION.full;
  const offsetFor = (s: Snap) => full - vh * FRACTION[s];

  useEffect(() => {
    if (desktop) {
      onInset(0);
      return;
    }
    void animate(y, offsetFor(snap), { type: "spring", stiffness: 420, damping: 42 });
    onInset(Math.round(vh * FRACTION[snap]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, vh, desktop]);

  if (desktop) {
    return (
      <aside className="noth-panel fixed inset-y-0 left-0 z-20 flex w-[440px] flex-col border-r border-line">
        <div className="shrink-0 px-5 pt-16">{header}</div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10">{children}</div>
      </aside>
    );
  }

  return (
    <motion.section
      drag="y"
      dragListener={false}
      dragControls={controls}
      dragConstraints={{ top: 0, bottom: offsetFor("peek") }}
      dragElastic={0.08}
      style={{ y, height: full }}
      onDragEnd={(_, info) => {
        const cur = y.get() + info.velocity.y * 0.18;
        const nearest = (Object.keys(FRACTION) as Snap[]).reduce((best, s) =>
          Math.abs(offsetFor(s) - cur) < Math.abs(offsetFor(best) - cur) ? s : best,
        );
        if (nearest === snap) void animate(y, offsetFor(snap), { type: "spring", stiffness: 420, damping: 42 });
        onSnap(nearest);
      }}
      className="noth-panel fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[24px] border-t border-line shadow-[0_-10px_40px_rgba(0,0,0,0.14)]"
    >
      <div className="shrink-0 px-4">
        <button
          onPointerDown={(e) => controls.start(e)}
          onClick={() => onSnap(snap === "full" ? "half" : snap === "half" ? "full" : "half")}
          aria-label={snap === "full" ? "Shrink panel" : "Expand panel"}
          className="block w-full cursor-grab touch-none pt-2.5 pb-1 active:cursor-grabbing"
        >
          <span className="mx-auto block h-1 w-10 rounded-full bg-line-strong" />
        </button>
        <div className="pt-2">{header}</div>
      </div>
      {/*
        The sheet is always `full` tall and slid down for half/peek, so part of it sits below the screen.
        Pad the scroll area by that hidden amount, or the last items (plan stops, stays, flights) can never
        be scrolled into view.
      */}
      <div
        className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4")}
        style={{ paddingBottom: `calc(${Math.round(offsetFor(snap))}px + max(24px, env(safe-area-inset-bottom)))` }}
      >
        {children}
      </div>
    </motion.section>
  );
}
