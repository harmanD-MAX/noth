"use client";

/**
 * noth motion kit — our own takes on React Bits (Spotlight Card, Tilted Card, Blur Text, Shiny Text, Count Up,
 * Star Border, Magnet, Click Spark) and MotionSites (3D cards with inertia tilt, glow-border feature cards).
 * Built on `motion` (already in the app); every effect switches off under prefers-reduced-motion.
 */

import { animate, motion, useInView, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/* ---------------- Spotlight: one page-wide listener for every .noth-spot card ---------------- */

/**
 * Lights every `.noth-spot` element near the pointer: sets --mx/--my (pointer position inside that card) so
 * the CSS glow and lit border follow the cursor, and spill onto neighbouring cards like a real light.
 */
export function SpotlightLayer() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let x = -9999;
    let y = -9999;
    const paint = () => {
      raf = 0;
      for (const el of document.querySelectorAll<HTMLElement>(".noth-spot")) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > innerHeight + 200) continue;
        el.style.setProperty("--mx", `${x - r.left}px`);
        el.style.setProperty("--my", `${y - r.top}px`);
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX;
      y = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const scroll = () => {
      if (!raf && x > -9999) raf = requestAnimationFrame(paint);
    };
    addEventListener("pointermove", move, { passive: true });
    addEventListener("scroll", scroll, { passive: true, capture: true });
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("scroll", scroll, true);
      cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}

/* ---------------- Click Spark ---------------- */

/** Little sparks burst from every button / link you click. */
export function ClickSparkLayer() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const sparks: Array<{ x: number; y: number; a: number; t: number }> = [];
    let raf = 0;
    const size = () => {
      c.width = innerWidth * devicePixelRatio;
      c.height = innerHeight * devicePixelRatio;
    };
    size();
    const draw = (now: number) => {
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]!;
        const k = (now - s.t) / 420;
        if (k >= 1) {
          sparks.splice(i, 1);
          continue;
        }
        const e = 1 - (1 - k) ** 3;
        const r0 = 6 + e * 18;
        const len = 9 * (1 - k);
        ctx.strokeStyle = `rgba(255,140,90,${1 - k})`;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(s.a) * r0, s.y + Math.sin(s.a) * r0);
        ctx.lineTo(s.x + Math.cos(s.a) * (r0 + len), s.y + Math.sin(s.a) * (r0 + len));
        ctx.stroke();
      }
      raf = sparks.length ? requestAnimationFrame(draw) : 0;
    };
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest("button:not(:disabled), a, [role=button]")) return;
      const now = performance.now();
      for (let i = 0; i < 8; i++) sparks.push({ x: e.clientX, y: e.clientY, a: (i / 8) * Math.PI * 2, t: now });
      if (!raf) raf = requestAnimationFrame(draw);
    };
    addEventListener("pointerdown", down, { passive: true });
    addEventListener("resize", size);
    return () => {
      removeEventListener("pointerdown", down);
      removeEventListener("resize", size);
      cancelAnimationFrame(raf);
    };
  }, []);
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-[200] h-full w-full" />;
}

/* ---------------- Tilt Card (3D, inertia, glare) ---------------- */

/**
 * Tilts toward the cursor with a lagging spring (MotionSites' inertia tilt) and a glare that follows it
 * (React Bits Tilted Card). Touch devices get no tilt. Children render as-is, so clicks etc. are untouched.
 */
export function TiltCard({ children, className, max = 10, glare = true }: { children: ReactNode; className?: string; max?: number; glare?: boolean }) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const sx = useSpring(px, { stiffness: 160, damping: 18, mass: 0.6 });
  const sy = useSpring(py, { stiffness: 160, damping: 18, mass: 0.6 });
  const rotateY = useTransform(sx, [0, 1], [-max, max]);
  const rotateX = useTransform(sy, [0, 1], [max, -max]);
  const gx = useTransform(sx, (v) => `${v * 100}%`);
  const gy = useTransform(sy, (v) => `${v * 100}%`);
  const glareBg = useTransform([gx, gy], ([a, b]) => `radial-gradient(circle at ${a} ${b}, rgba(255,255,255,0.28), transparent 55%)`);
  const [hover, setHover] = useState(false);
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <div style={{ perspective: 900 }} className={className}>
      <motion.div
        className="relative h-full w-full"
        style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const r = e.currentTarget.getBoundingClientRect();
          px.set((e.clientX - r.left) / r.width);
          py.set((e.clientY - r.top) / r.height);
        }}
        onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
        onPointerLeave={() => {
          setHover(false);
          px.set(0.5);
          py.set(0.5);
        }}
        animate={{ scale: hover ? 1.025 : 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 20 }}
      >
        {children}
        {glare && (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-[inherit] mix-blend-soft-light"
            style={{ background: glareBg, opacity: hover ? 1 : 0, transition: "opacity .3s" }}
          />
        )}
      </motion.div>
    </div>
  );
}

/* ---------------- Glow Border card (MotionSites "Glow Features") ---------------- */

const GLOWS = [
  "linear-gradient(137deg, #FF3D77 0%, #FFB1CE 45%, #FF9D3C 100%)",
  "linear-gradient(137deg, #FFFFFF 0%, #7DD3FC 45%, #06B6D4 100%)",
  "linear-gradient(137deg, #4361EE 0%, #E0AEFF 45%, #F72585 100%)",
];

/** A card with a gradient border and the same gradient glowing softly behind it. */
export function GlowCard({ children, className, tone = 0 }: { children: ReactNode; className?: string; tone?: number }) {
  const g = GLOWS[tone % GLOWS.length]!;
  return (
    <div className={cn("group relative", className)}>
      <div aria-hidden className="pointer-events-none absolute inset-2 rounded-[28px] opacity-35 blur-[38px] transition-opacity duration-500 group-hover:opacity-60" style={{ background: g }} />
      <div className="noth-glowcard relative h-full rounded-[26px] border-[1.5px] border-transparent" style={{ ["--glow" as string]: g }}>
        {children}
      </div>
    </div>
  );
}

/* ---------------- Blur Text / Split reveal ---------------- */

/** Words resolve from blurred to sharp, one after another, when scrolled into view (React Bits Blur Text). */
export function BlurText({ text, className, delay = 0, stagger = 0.06 }: { text: string; className?: string; delay?: number; stagger?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: "-10% 0px" });
  const reduce = useReducedMotion();
  const words = text.split(" ");
  return (
    <span ref={ref} className={className} aria-label={text}>
      {words.map((w, i) => (
        <motion.span
          key={i}
          aria-hidden
          className="inline-block whitespace-pre"
          initial={reduce ? false : { opacity: 0, filter: "blur(10px)", y: 14 }}
          animate={seen || reduce ? { opacity: 1, filter: "blur(0px)", y: 0 } : undefined}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: delay + i * stagger }}
        >
          {w}
          {i < words.length - 1 ? " " : ""}
        </motion.span>
      ))}
    </span>
  );
}

/** A sheen that sweeps across text (React Bits Shiny Text). */
export function ShinyText({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("noth-shiny", className)}>{children}</span>;
}

/* ---------------- Count Up ---------------- */

export function CountUp({ to, className, duration = 1.4, format = (n: number) => Math.round(n).toLocaleString() }: { to: number; className?: string; duration?: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const c = animate(0, to, { duration, ease: [0.16, 1, 0.3, 1], onUpdate: setV });
    return () => c.stop();
  }, [seen, to, duration]);
  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {format(v)}
    </span>
  );
}

/* ---------------- Magnet ---------------- */

/** Pulls its child gently toward the cursor, then springs back (React Bits Magnet). */
export function Magnet({ children, strength = 0.25, className }: { children: ReactNode; strength?: number; className?: string }) {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 220, damping: 15 });
  const y = useSpring(0, { stiffness: 220, damping: 15 });
  if (reduce) return <span className={className}>{children}</span>;
  return (
    <motion.span
      className={cn("inline-block", className)}
      style={{ x, y }}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - (r.left + r.width / 2)) * strength);
        y.set((e.clientY - (r.top + r.height / 2)) * strength);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.span>
  );
}

/** A spark of light that travels around the edge of its child (React Bits Star Border). */
export function StarBorder({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("noth-star", className)}>{children}</span>;
}

/* ---------------- Image guard ---------------- */

/**
 * Images can't be dragged out, right-click saved or long-press copied anywhere on the site. (A determined
 * person can still use dev tools; this stops the casual grab.)
 */
export function ImageGuard() {
  useEffect(() => {
    const isImg = (t: EventTarget | null) => t instanceof HTMLImageElement || (t instanceof Element && !!t.closest("picture, [data-noimgsave]"));
    const block = (e: Event) => {
      if (isImg(e.target)) e.preventDefault();
    };
    document.addEventListener("contextmenu", block);
    document.addEventListener("dragstart", block);
    return () => {
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("dragstart", block);
    };
  }, []);
  return null;
}
