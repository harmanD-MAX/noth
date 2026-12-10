"use client";

import { motion } from "motion/react";
import { ArrowLeft, X } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";
import { NavAuthButton } from "@/features/auth/AuthContext";
import { ThemeToggle } from "@/features/theme/ThemeProvider";
import { FlightProgress } from "./FlightProgress";

const NAV_LINKS = ["How it works", "Features", "Destinations", "Squads"];

/**
 * The site navbar, turned into a progress bar for planning (solo and crew).
 * Same glass pill, same spots: back/close where the logo sits, theme + account on the right.
 * On entry the nav links lift away and the flight path draws in where they were.
 */
export function PlanHeader({ steps, step, onBack, onClose }: { steps: readonly string[]; step: number; onBack: () => void; onClose: () => void }) {
  return (
    <header className="sticky top-3 z-30 mx-auto w-full max-w-[1200px] px-4 pt-3">
      <div className="noth-glass-strong flex h-16 items-center justify-between gap-3 rounded-full pr-2 pl-2">
        <div className="flex shrink-0 items-center gap-3">
          <button
            onClick={step > 0 ? onBack : onClose}
            aria-label={step > 0 ? "Back" : "Close"}
            className="grid h-10 w-10 place-items-center rounded-full bg-ink/[0.06] text-ink transition hover:bg-ink/[0.12] active:scale-95"
          >
            {step > 0 ? <ArrowLeft size={18} /> : <X size={18} />}
          </button>
          <span className="hidden lg:inline-flex">
            <Wordmark />
          </span>
        </div>

        {/* Where the nav links were: they lift away, the flight path draws in. */}
        <div className="relative min-w-0 flex-1 lg:max-w-[560px]">
          <div className="pointer-events-none absolute inset-0 hidden items-center justify-center gap-1 text-[14px] text-ink-2 lg:flex" aria-hidden>
            {NAV_LINKS.map((l, i) => (
              <motion.span
                key={l}
                className="px-3.5"
                initial={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                animate={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                transition={{ duration: 0.35, delay: 0.05 + i * 0.05, ease: [0.4, 0, 0.2, 1] }}
              >
                {l}
              </motion.span>
            ))}
          </div>
          <motion.div
            initial={{ opacity: 0, scaleX: 0.4 }}
            animate={{ opacity: 1, scaleX: 1 }}
            transition={{ duration: 0.6, delay: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
            className="origin-center"
          >
            <FlightProgress steps={steps} step={step} compact />
          </motion.div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle compact />
          <NavAuthButton compact />
        </div>
      </div>
    </header>
  );
}
