"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";

interface Props {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** In-app confirmation (native confirm() is blocked in embedded browsers and looks foreign). */
export function ConfirmSheet({ open, title, body, confirmLabel, danger, onConfirm, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-[rgba(6,27,49,0.45)] p-3 backdrop-blur-[2px] sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] rounded-[20px] bg-white p-5 shadow-[var(--shadow-float)]"
          >
            <h2 id="confirm-title" className="text-[18px] font-semibold tracking-[-0.01em] text-ink">
              {title}
            </h2>
            <p className="mt-1.5 text-[14px] leading-[1.5] text-ink-2">{body}</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                autoFocus
                onClick={onClose}
                className="h-11 rounded-[10px] border border-line bg-white text-[15px] font-medium text-ink hover:border-line-strong"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onConfirm();
                  onClose();
                }}
                className={`h-11 rounded-[10px] text-[15px] font-medium text-on-primary ${danger ? "bg-bad hover:brightness-95" : "bg-primary hover:bg-primary-hover"}`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
