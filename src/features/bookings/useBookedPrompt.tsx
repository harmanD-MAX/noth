"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PartyPopper } from "lucide-react";
import type { Booking } from "@/features/trips/schema";

export type PendingBooking = Omit<Booking, "at">;

/**
 * "Did you book it?" — we never book anything ourselves, so after someone taps out to a partner site
 * we ask once, when they come back to the tab. A yes marks the hotel/flight as booked on the trip.
 */
export function useBookedPrompt(onConfirm: (b: Booking) => void) {
  const pending = useRef<{ item: PendingBooking; leftAt: number } | null>(null);
  const [ask, setAsk] = useState<PendingBooking | null>(null);

  const track = useCallback((item: PendingBooking) => {
    pending.current = { item, leftAt: Date.now() };
  }, []);

  useEffect(() => {
    const back = () => {
      const p = pending.current;
      // Only ask if they actually spent a moment on the partner site.
      if (document.visibilityState !== "visible" || !p || Date.now() - p.leftAt < 4000) return;
      pending.current = null;
      setAsk(p.item);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, []);

  const node = (
    <AnimatePresence>
      {ask && (
        <motion.div
          key="booked-ask"
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 30 }}
          className="fixed inset-x-3 bottom-4 z-[60] mx-auto max-w-[420px] rounded-[18px] border border-line bg-white p-4 shadow-[0_18px_50px_-12px_rgba(6,27,49,0.35)]"
          role="dialog"
          aria-label="Did you book it?"
        >
          <div className="text-[13px] text-ink-3">Back from {ask.site ?? "the site"}</div>
          <div className="mt-0.5 text-[16px] leading-snug font-semibold">
            Did you book {ask.kind === "stay" ? ask.name : `the ${ask.name} flight`}?
          </div>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                onConfirm({ ...ask, at: Date.now() });
                setAsk(null);
              }}
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[12px] bg-primary text-[14px] font-semibold text-on-primary hover:bg-primary-hover"
            >
              <PartyPopper size={16} /> Yes, booked
            </button>
            <button onClick={() => setAsk(null)} className="h-11 flex-1 rounded-[12px] border border-line text-[14px] font-medium text-ink-2 hover:border-line-strong">
              Not yet
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return { track, node, confirmNow: (item: PendingBooking) => onConfirm({ ...item, at: Date.now() }) };
}
