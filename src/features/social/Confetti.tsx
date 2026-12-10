"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";

const COLORS = ["#ff5a1f", "#ff6ec7", "#22c55e", "#f5a623", "#00d4ff", "#c4f042"];

/** A short burst of confetti each time `fire` increments. Respects reduced motion. */
export function Confetti({ fire }: { fire: number }) {
  const [pieces, setPieces] = useState<Array<{ id: number; x: number; r: number; c: string; d: number; s: number }>>([]);
  useEffect(() => {
    if (!fire || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const base = Date.now();
    setPieces(
      Array.from({ length: 70 }, (_, i) => ({
        id: base + i,
        x: (Math.random() - 0.5) * 2,
        r: Math.random() * 720 - 360,
        c: COLORS[i % COLORS.length]!,
        d: 0.9 + Math.random() * 0.9,
        s: 6 + Math.random() * 7,
      })),
    );
    const t = setTimeout(() => setPieces([]), 2200);
    return () => clearTimeout(t);
  }, [fire]);
  if (!pieces.length) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden>
      {pieces.map((p) => (
        <motion.span
          key={p.id}
          className="absolute top-[35%] left-1/2 block rounded-[2px]"
          style={{ width: p.s, height: p.s * 0.5, background: p.c }}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{ x: p.x * 420, y: [0, -260 - Math.random() * 160, 700], rotate: p.r, opacity: [1, 1, 0] }}
          transition={{ duration: p.d + 0.8, ease: "easeOut" }}
        />
      ))}
    </div>
  );
}
