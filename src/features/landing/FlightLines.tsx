"use client";

import { useEffect, useRef, useState } from "react";

/** lucide "plane" glyph; drawn turned so its nose points along +x before we rotate it along the path. */
const PLANE =
  "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z";

export interface FlightSpec {
  /** SVG path in the 1000×600 (or custom) viewBox */
  d: string;
  delay: number;
  dur: number;
  stroke: string;
  w: number;
  scale: number;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Planes flying along paths, each drawing its own contrail. One clock drives plane and trail so the
 * contrail always ends exactly at the tail. `start` gates the flight (e.g. when scrolled into view);
 * `loop` re-flies forever (trail fades out, then the next lap begins).
 */
export function FlightLines({
  flights,
  viewBox = "0 0 1000 600",
  loop = false,
  start = true,
  className,
  preserveAspectRatio = "xMidYMid slice",
}: {
  flights: FlightSpec[];
  viewBox?: string;
  loop?: boolean;
  start?: boolean;
  className?: string;
  preserveAspectRatio?: string;
}) {
  return (
    <svg viewBox={viewBox} preserveAspectRatio={preserveAspectRatio} className={className} aria-hidden>
      {flights.map((f, i) => (
        <Flight key={i} {...f} loop={loop} start={start} />
      ))}
    </svg>
  );
}

function Flight({ d, delay, dur, stroke, w, scale, loop, start }: FlightSpec & { loop: boolean; start: boolean }) {
  const path = useRef<SVGPathElement>(null);
  const plane = useRef<SVGGElement>(null);

  useEffect(() => {
    const el = path.current;
    const pl = plane.current;
    if (!el || !pl || !start) return;
    const len = el.getTotalLength();
    el.style.strokeDasharray = `${len}`;
    el.style.strokeDashoffset = `${len}`;
    el.style.opacity = "1";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lap = dur + (loop ? 0.9 : 0); // pause between laps while the old trail fades
    let raf = 0;
    let t0 = 0;
    const tick = (now: number) => {
      if (!t0) t0 = now;
      let s = (now - t0) / 1000 - delay;
      if (loop && s > 0) s = s % lap;
      const t = reduced ? 1 : Math.min(1, Math.max(0, s) / dur);
      if (s > 0 || reduced) {
        const at = ease(t) * len;
        const p = el.getPointAtLength(at);
        const q = el.getPointAtLength(Math.min(len, at + 1));
        const r = el.getPointAtLength(Math.max(0, at - 1));
        const ang = (Math.atan2(q.y - r.y, q.x - r.x) * 180) / Math.PI;
        el.style.strokeDashoffset = `${len - at}`;
        pl.setAttribute("transform", `translate(${p.x} ${p.y}) rotate(${ang})`);
        // On a loop, the finished trail and plane fade out before the next lap.
        const fade = loop && s > dur ? Math.max(0, 1 - (s - dur) / 0.6) : 1;
        el.style.opacity = String(fade);
        pl.style.opacity = String(t >= 1 && loop ? fade : 1);
      }
      if (loop || t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [delay, dur, loop, start]);

  return (
    <g>
      <path ref={path} d={d} fill="none" stroke={stroke} strokeWidth={w} strokeLinecap="round" style={{ opacity: 0 }} />
      <g ref={plane} style={{ opacity: 0 }}>
        <g transform={`scale(${scale}) rotate(45) translate(-12 -12)`}>
          <path d={PLANE} fill={stroke} stroke="var(--canvas)" strokeWidth="0.6" />
        </g>
      </g>
    </g>
  );
}

/** Section divider: one plane arcs across the page leaving a contrail, the first time it scrolls into view. */
export function FlightDivider({ reverse = false, accent = false }: { reverse?: boolean; accent?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setSeen(true), { rootMargin: "-15% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const d = reverse ? "M 1240 120 C 900 10, 320 10, -40 100" : "M -40 120 C 320 10, 900 10, 1240 100";
  return (
    <div ref={ref} className="pointer-events-none mx-auto -mb-16 h-[110px] max-w-[1200px] px-4 pt-6 md:h-[150px]" aria-hidden>
      <FlightLines
        flights={[{ d, delay: 0, dur: 3.2, stroke: accent ? "var(--ember)" : "var(--ink-4)", w: 1.2, scale: 1 }]}
        viewBox="0 0 1200 140"
        preserveAspectRatio="xMidYMid meet"
        start={seen}
        className="h-full w-full overflow-visible"
      />
    </div>
  );
}
