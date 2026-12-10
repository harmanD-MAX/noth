"use client";

import type { Map as MLMap } from "maplibre-gl";
import { flightArc, haversineKm, type LatLng } from "@/lib/geo";
import { corsUrls } from "@/lib/img";
import { streetStyle } from "@/features/map/useMap";
import type { DayPlan } from "@/features/planner/engine";
import type { Trip } from "@/features/trips/schema";
import { fmtRange } from "@/lib/format";

/**
 * "Main Character" story: a 9:16 (1080×1920) video of your trip, rendered and recorded in the browser.
 *   hook     · "POV: you let noth plan the whole trip" (+ the crew on group trips)
 *   take-off · your plane leaves your airport (or the car takes the real road)
 *   days     · routes draw themselves, pins pop as places are discovered, and each famous spot snaps in
 *              as a tilted photo print (a crash-screenshot frame)
 *   passport · the Trip Passport card
 *   your turn· a FOMO end card that sells noth
 * A hidden MapLibre map (labels off, frames kept readable) is composited every frame with pins, prints and
 * text onto a canvas that MediaRecorder captures.
 */

export const W = 1080;
export const H = 1920;
const MAP_W = W / 2; // CSS px; rendered at pixelRatio 2
const MAP_H = H / 2;
const ORANGE = "#ff5c1a";
const PAPER = "#fbfaf7";

export interface ReplayInput {
  trip: Trip;
  plan: DayPlan[];
  routes: Record<number, Array<[number, number]>>;
}

export interface Stats {
  days: number;
  stops: number;
  travelKm: number;
  /** everything: getting there + every day's route */
  coveredKm: number;
}

function lineKm(line: Array<[number, number]>) {
  let t = 0;
  for (let i = 1; i < line.length; i++) t += haversineKm({ lat: line[i - 1]![1], lng: line[i - 1]![0] }, { lat: line[i]![1], lng: line[i]![0] });
  return t;
}

export function statsFor(input: ReplayInput): Stats {
  const { trip, plan } = input;
  const stops = plan.reduce((a, d) => a + d.stops.filter((s) => s.slot === "sight").length, 0);
  const from = trip.travel === "drive" && trip.home ? trip.home : trip.origin?.lat !== undefined ? { lat: trip.origin.lat, lng: trip.origin.lng! } : null;
  const to = trip.destination.airport?.lat !== undefined && trip.travel !== "drive" ? { lat: trip.destination.airport.lat, lng: trip.destination.airport.lng! } : trip.destination;
  const travelKm = from ? Math.round(haversineKm(from, to)) : 0;
  const daysKm = plan.reduce((a, d) => {
    const line = input.routes[d.index];
    return a + (line && line.length > 1 ? lineKm(line) : lineKm(d.stops.map((x) => [x.poi.lng, x.poi.lat] as [number, number])));
  }, 0);
  return { days: plan.length || 1, stops, travelKm, coveredKm: Math.round(travelKm * (trip.travel === "drive" ? 2 : 1) + daysKm) };
}

/** Crew nicknames for a group trip (needs you to be on the trip); [] otherwise. */
export async function crewNames(trip: Trip): Promise<string[]> {
  if (trip.mode !== "group") return [];
  const r = await fetch(`/api/crew/${trip.id}`, { cache: "no-store", credentials: "same-origin" }).catch(() => null);
  if (!r?.ok) return [];
  const d = (await r.json().catch(() => null)) as { members?: Array<{ nick: string | null; you?: boolean }> } | null;
  return (d?.members ?? []).filter((m) => !m.you && m.nick).map((m) => m.nick!.trim()).slice(0, 4);
}

const withList = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`);

/* ---------------- fonts & drawing helpers ---------------- */

type Fonts = { sans: string; serif: string; mono: string };
function fonts(): Fonts {
  const probe = (cls: string) => {
    const el = document.createElement("span");
    el.className = cls;
    el.style.position = "absolute";
    el.style.visibility = "hidden";
    document.body.appendChild(el);
    const f = getComputedStyle(el).fontFamily;
    el.remove();
    return f;
  };
  return { sans: probe("font-sans"), serif: probe("font-serif"), mono: probe("font-mono") };
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Text with a soft shadow so it reads on any map. */
function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, font: string, color = "#fff") {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 18;
  ctx.fillText(s, x, y);
  ctx.restore();
}

function shade(ctx: CanvasRenderingContext2D) {
  const top = ctx.createLinearGradient(0, 0, 0, 420);
  top.addColorStop(0, "rgba(5,6,12,0.75)");
  top.addColorStop(1, "rgba(5,6,12,0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, 420);
  const bot = ctx.createLinearGradient(0, H - 820, 0, H);
  bot.addColorStop(0, "rgba(5,6,12,0)");
  bot.addColorStop(1, "rgba(5,6,12,0.9)");
  ctx.fillStyle = bot;
  ctx.fillRect(0, H - 820, W, 820);
}

function brand(ctx: CanvasRenderingContext2D, f: Fonts, right: string) {
  text(ctx, "noth", 72, 140, `600 54px ${f.sans}`);
  ctx.font = `600 54px ${f.sans}`;
  const w = ctx.measureText("noth").width;
  ctx.fillStyle = ORANGE;
  ctx.beginPath();
  ctx.arc(72 + w + 12, 132, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.textAlign = "right";
  text(ctx, right, W - 72, 136, `500 32px ${f.mono}`, "rgba(255,255,255,0.8)");
  ctx.restore();
}

/** Solid dark pill — readable over photos and maps alike. */
function chip(ctx: CanvasRenderingContext2D, f: Fonts, x: number, y: number, s: string, size = 30) {
  ctx.font = `600 ${size}px ${f.mono}`;
  const w = ctx.measureText(s).width + size * 1.7;
  const h = size * 2.1;
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = "rgba(10,10,16,0.82)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.fillText(s, x + size * 0.85, y + h * 0.68);
  return w;
}

function pin(ctx: CanvasRenderingContext2D, f: Fonts, x: number, y: number, label: string, pop: number) {
  const k = pop < 1 ? 0.3 + pop * 1.1 : 1; // overshoot pop
  const r = 26 * Math.min(1.25, k);
  ctx.save();
  ctx.globalAlpha = Math.min(1, pop * 2.5);
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = ORANGE;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = `700 26px ${f.mono}`;
  ctx.textAlign = "center";
  ctx.fillText(label, x, y + 9);
  ctx.restore();
}

/** The way there: a glowing green dashed arc for flights, a solid green road for drives. */
function routeLine(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>, drive: boolean) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.shadowColor = "rgba(34,197,94,0.9)";
  ctx.shadowBlur = 26;
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = drive ? 10 : 8;
  if (!drive) ctx.setLineDash([26, 14]);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

/** The place's name beside its pin, on a solid pill so it reads on any map. */
function nameTag(ctx: CanvasRenderingContext2D, f: Fonts, x: number, y: number, name: string, k: number) {
  const n = name.length > 22 ? name.slice(0, 21) + "…" : name;
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, k * 1.6 - 0.3));
  ctx.font = `600 30px ${f.sans}`;
  const w = ctx.measureText(n).width + 36;
  const left = x + 40 + w > W - 24; // flip to the left near the edge
  const bx = left ? x - 40 - w : x + 40;
  rr(ctx, bx, y - 27, w, 54, 27);
  ctx.fillStyle = "rgba(10,10,16,0.85)";
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(n, bx + 18, y + 10);
  ctx.restore();
}

function vehicle(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, drive: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 24;
  ctx.fillStyle = "#0b0b12";
  ctx.beginPath();
  ctx.arc(0, 0, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.rotate(angle);
  ctx.fillStyle = "#fff";
  if (drive) {
    rr(ctx, -13, -22, 26, 44, 9);
    ctx.fill();
    ctx.fillStyle = "#0b0b12";
    ctx.fillRect(-9, -14, 18, 8);
  } else {
    ctx.beginPath();
    for (const [px, py] of [[0, -26], [5, -6], [24, 4], [24, 10], [5, 4], [4, 18], [11, 24], [-11, 24], [-4, 18], [-5, 4], [-24, 10], [-24, 4], [-5, -6]] as const) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** A tilted photo print with a caption strip — the "crash screenshot" frame. */
function print(ctx: CanvasRenderingContext2D, f: Fonts, img: HTMLImageElement, caption: string, cx: number, cy: number, w: number, angle: number, k: number, alpha = 1) {
  const pad = 16;
  const ph = w * 0.78;
  const capH = 78;
  const h = ph + pad + capH;
  const s = k < 1 ? 1.35 - 0.35 * k : 1; // snaps in big, settles
  ctx.save();
  ctx.globalAlpha = alpha * Math.min(1, k * 2.2);
  ctx.translate(cx, cy);
  ctx.rotate(angle + (1 - Math.min(1, k)) * angle * 3);
  ctx.scale(s, s);
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = PAPER;
  rr(ctx, -w / 2 - pad, -h / 2, w + pad * 2, h, 14);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.save();
  rr(ctx, -w / 2, -h / 2 + pad, w, ph, 6);
  ctx.clip();
  const sc = Math.max(w / img.width, ph / img.height);
  ctx.drawImage(img, -w / 2 + (w - img.width * sc) / 2, -h / 2 + pad + (ph - img.height * sc) / 2, img.width * sc, img.height * sc);
  ctx.restore();
  ctx.fillStyle = "#17130e";
  ctx.font = `italic 400 ${caption.length > 20 ? 34 : 42}px ${f.serif}`;
  const c = caption.length > 26 ? caption.slice(0, 25) + "…" : caption;
  ctx.fillText(c, -w / 2 + 6, h / 2 - 26);
  ctx.restore();
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function along(line: Array<[number, number]>) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const total = cum[cum.length - 1] || 1e-9;
  const at = (f: number): [number, number] => {
    const d = total * Math.min(1, Math.max(0, f));
    let i = 1;
    while (i < cum.length - 1 && cum[i]! < d) i++;
    const a = line[i - 1]!;
    const b = line[i]!;
    const k = Math.min(1, Math.max(0, (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1e-9)));
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  const upTo = (f: number) => {
    const d = total * Math.min(1, Math.max(0, f));
    const idx = cum.findIndex((c) => c > d);
    return [...line.slice(0, idx < 0 ? line.length : Math.max(1, idx)), at(f)];
  };
  return { at, upTo };
}

function idle(map: MLMap, maxMs = 2500) {
  return new Promise<void>((res) => {
    if (map.loaded() && map.areTilesLoaded()) return res();
    const t = setTimeout(res, maxMs);
    map.once("idle", () => {
      clearTimeout(t);
      res();
    });
  });
}

function loadOne(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

/** First of the CORS-clean candidates that loads (a canvas can only record images served with CORS). */
async function loadImage(url: string | undefined, width: number): Promise<HTMLImageElement | null> {
  for (const u of corsUrls(url, width)) {
    const img = await loadOne(u);
    if (img) return img;
  }
  return null;
}

/* ---------------- the Trip Passport card ---------------- */

export interface Spot {
  img: HTMLImageElement;
  name: string;
}

export function drawPassport(
  ctx: CanvasRenderingContext2D,
  f: Fonts,
  input: ReplayInput,
  stats: Stats,
  photo: HTMLImageElement | null,
  backdrop: CanvasImageSource | null,
  crew: string[],
  k = 1,
  spots: Spot[] = [],
) {
  const { trip } = input;
  const d = trip.destination;
  // backdrop: the trip photo itself, blurred and dark, with a warm glow
  const bg = backdrop ?? photo;
  if (bg) {
    ctx.save();
    ctx.filter = "blur(36px) brightness(0.45) saturate(1.3)";
    ctx.drawImage(bg, -60, -60, W + 120, H + 120);
    ctx.restore();
  } else {
    ctx.fillStyle = "#12101f";
    ctx.fillRect(0, 0, W, H);
  }
  const glow = ctx.createRadialGradient(W * 0.85, 180, 0, W * 0.85, 180, 900);
  glow.addColorStop(0, "rgba(255,92,26,0.35)");
  glow.addColorStop(1, "rgba(255,92,26,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalAlpha = k;
  ctx.translate(0, (1 - k) * 80);
  brand(ctx, f, "TRIP PASSPORT");

  const x = 64;
  const y = 210;
  const w = W - 128;
  const h = 1510;
  // card with a glowing gradient edge
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 30;
  rr(ctx, x, y, w, h, 56);
  ctx.fillStyle = "rgba(16,14,28,0.88)";
  ctx.fill();
  ctx.restore();
  const edge = ctx.createLinearGradient(x, y, x + w, y + h);
  edge.addColorStop(0, "rgba(255,140,80,0.9)");
  edge.addColorStop(0.5, "rgba(238,42,123,0.5)");
  edge.addColorStop(1, "rgba(120,90,255,0.8)");
  rr(ctx, x, y, w, h, 56);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 4;
  ctx.stroke();

  // hero photo
  const ph = 540;
  ctx.save();
  rr(ctx, x + 24, y + 24, w - 48, ph, 40);
  ctx.clip();
  if (photo) {
    const s = Math.max((w - 48) / photo.width, ph / photo.height);
    ctx.drawImage(photo, x + 24 + (w - 48 - photo.width * s) / 2, y + 24 + (ph - photo.height * s) / 2, photo.width * s, photo.height * s);
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(x + 24, y + 24, w - 48, ph);
  }
  ctx.restore();

  // "visited" stamp hanging off the photo's corner
  ctx.save();
  ctx.translate(x + w - 150, y + ph + 10);
  ctx.rotate(-0.22);
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 24;
  ctx.fillStyle = ORANGE;
  ctx.beginPath();
  ctx.arc(0, 0, 112, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 94, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = `800 40px ${f.sans}`;
  ctx.fillText("VISITED", 0, 6);
  ctx.font = `600 24px ${f.mono}`;
  ctx.fillText(new Date(`${trip.startDate}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).toUpperCase(), 0, 44);
  ctx.textAlign = "left";
  ctx.restore();

  // route row, then the name
  const from = trip.travel === "drive" && trip.home ? trip.home.name : trip.origin?.code ?? "YOU";
  const to = trip.travel === "drive" ? d.name : d.airport?.code ?? d.name;
  chip(ctx, f, x + 48, y + ph + 56, `${from.slice(0, 16)}  ${trip.travel === "drive" ? "🚗" : "✈"}  ${to.slice(0, 16)}`, 26);
  ctx.fillStyle = "#fff";
  ctx.font = `italic 400 ${d.name.length > 11 ? 112 : 136}px ${f.serif}`;
  ctx.fillText(d.name.length > 15 ? d.name.slice(0, 14) + "…" : d.name, x + 48, y + ph + 250);
  ctx.font = `500 34px ${f.mono}`;
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fillText(`${fmtRange(trip.startDate, trip.endDate)} · ${crew.length ? `with ${withList(crew)}` : trip.mode === "solo" ? "solo" : `${trip.travelers} of us`}`.slice(0, 46), x + 48, y + ph + 312);

  // stats
  const cells: Array<[string, string]> = [
    [String(stats.days), stats.days === 1 ? "day" : "days"],
    [String(stats.stops), stats.stops === 1 ? "spot covered" : "spots covered"],
    [stats.coveredKm.toLocaleString(), "km covered"],
  ];
  const cw = (w - 96) / 3;
  cells.forEach(([v, l], i) => {
    const cx = x + 48 + i * cw;
    rr(ctx, cx, y + ph + 360, cw - 18, 150, 28);
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${v.length > 5 ? 60 : 74}px ${f.sans}`;
    ctx.fillText(v, cx + 26, y + ph + 448);
    ctx.fillStyle = i === 2 ? "#ffb48a" : "rgba(255,255,255,0.6)";
    ctx.font = `500 26px ${f.sans}`;
    ctx.fillText(l, cx + 26, y + ph + 488);
  });

  // perforation
  const py = y + ph + 548;
  // ticket notches: show the backdrop through them (never a transparent hole — PNG viewers paint that white)
  for (const sx of [x, x + w]) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, py, 26, 0, Math.PI * 2);
    ctx.clip();
    if (bg) {
      ctx.filter = "blur(36px) brightness(0.45) saturate(1.3)";
      ctx.drawImage(bg, -60, -60, W + 120, H + 120);
      ctx.filter = "none";
    } else {
      ctx.fillStyle = "#12101f";
      ctx.fillRect(sx - 30, py - 30, 60, 60);
    }
    ctx.restore();
  }
  ctx.setLineDash([14, 12]);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 44, py);
  ctx.lineTo(x + w - 44, py);
  ctx.stroke();
  ctx.setLineDash([]);

  // film strip of the spots you hit (when they have photos)
  const strip = spots.filter((sp, i) => spots.findIndex((o) => o.img.src === sp.img.src) === i).slice(0, 4);
  let cy = py + 44;
  if (strip.length) {
    const gap = 18;
    const tw = (w - 96 - gap * 3) / 4;
    strip.forEach((s, i) => {
      const tx = x + 48 + i * (tw + gap);
      ctx.save();
      ctx.translate(tx + tw / 2, cy + tw / 2);
      ctx.rotate((i % 2 ? 1 : -1) * 0.035);
      rr(ctx, -tw / 2, -tw / 2, tw, tw, 18);
      ctx.fillStyle = PAPER;
      ctx.fill();
      ctx.save();
      rr(ctx, -tw / 2 + 8, -tw / 2 + 8, tw - 16, tw - 16, 12);
      ctx.clip();
      const sc = Math.max((tw - 16) / s.img.width, (tw - 16) / s.img.height);
      ctx.drawImage(s.img, -(s.img.width * sc) / 2, -(s.img.height * sc) / 2, s.img.width * sc, s.img.height * sc);
      ctx.restore();
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.font = `500 22px ${f.sans}`;
      ctx.fillText(s.name.length > 15 ? s.name.slice(0, 14) + "…" : s.name, tx + 4, cy + tw + 34);
    });
    cy += tw + 74;
  }

  // the itinerary, day by day (fills whatever room is left)
  const room = y + h - 120 - cy;
  const rows = Math.max(0, Math.min(input.plan.length, Math.floor(room / 62), 5));
  input.plan.slice(0, rows).forEach((day, i) => {
    const ry = cy + 40 + i * 62;
    ctx.fillStyle = ORANGE;
    ctx.font = `700 26px ${f.mono}`;
    ctx.fillText(`DAY ${day.index + 1}`, x + 48, ry);
    const names = day.stops.filter((st) => st.slot === "sight").map((st) => st.poi.name);
    let line = names.join(" · ") || "Free day";
    ctx.font = `500 30px ${f.sans}`;
    while (line.length > 4 && ctx.measureText(line).width > w - 260) line = line.slice(0, -2);
    if (line !== (names.join(" · ") || "Free day")) line = line.trimEnd() + "…";
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.fillText(line, x + 190, ry);
  });
  if (rows) cy += 40 + rows * 62;

  // boarding-pass footer: trip code + barcode
  const fy = Math.max(cy + 40, y + h - 70);
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = `500 24px ${f.mono}`;
  ctx.fillText(`NOTH · ${trip.id.slice(0, 8).toUpperCase()}`, x + 48, fy + 8);
  let seed = [...trip.id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  let bx = x + w - 48 - 300;
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  while (bx < x + w - 48) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const bw = 2 + (seed % 4) * 2;
    ctx.fillRect(bx, fy - 26, bw, 46);
    bx += bw + 3 + ((seed >> 8) % 4) * 2;
  }

  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.font = `600 42px ${f.sans}`;
  ctx.textAlign = "center";
  ctx.fillText("Plan yours on noth", W / 2, H - 100);
  ctx.textAlign = "left";
  ctx.restore();
}

/** The last frames: make whoever's watching want in. */
function drawYourTurn(ctx: CanvasRenderingContext2D, f: Fonts, k: number, crew: string[]) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#0b0b12");
  g.addColorStop(0.6, "#161229");
  g.addColorStop(1, "#2a1420");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // glow
  const r = ctx.createRadialGradient(W * 0.8, H * 0.2, 0, W * 0.8, H * 0.2, 900);
  r.addColorStop(0, "rgba(255,92,26,0.35)");
  r.addColorStop(1, "rgba(255,92,26,0)");
  ctx.fillStyle = r;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalAlpha = Math.min(1, k * 1.5);
  const up = (1 - Math.min(1, k)) * 60;
  if (crew.length) {
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `500 40px ${f.mono}`;
    ctx.fillText("the whole crew, sorted.", 90, 640 + up);
  }
  ctx.fillStyle = "#fff";
  ctx.font = `600 210px ${f.sans}`;
  ctx.fillText("your", 84, 880 + up);
  ctx.font = `italic 400 230px ${f.serif}`;
  ctx.fillText("turn.", 84, 1100 + up);

  const lines = ["every day mapped ✦", "every price compared ✦", "free. no sign-up wall. ✦"];
  lines.forEach((l, i) => {
    const kk = Math.max(0, Math.min(1, k * 3 - 0.6 - i * 0.35));
    ctx.globalAlpha = kk;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = `500 46px ${f.sans}`;
    ctx.fillText(l, 90, 1260 + i * 74 + (1 - kk) * 30);
  });

  ctx.globalAlpha = Math.max(0, Math.min(1, k * 2 - 1));
  ctx.fillStyle = "#fff";
  ctx.font = `600 110px ${f.sans}`;
  ctx.fillText("noth", 90, H - 230);
  const w = ctx.measureText("noth").width;
  ctx.fillStyle = ORANGE;
  ctx.beginPath();
  ctx.arc(90 + w + 22, H - 248, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = `500 38px ${f.mono}`;
  ctx.fillText("plan yours free → link in bio", 90, H - 150);
  ctx.restore();
}

/** The best-known sights of the trip that have a photo (for the passport strip). */
function topSpots({ plan }: ReplayInput) {
  const seen = new Set<string>();
  return plan
    .flatMap((d) => d.stops.filter((s) => s.slot === "sight" && s.poi.photo).map((s) => s.poi))
    .filter((p) => !seen.has(p.id) && seen.add(p.id))
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, 4)
    .map((p) => ({ id: p.id, name: p.name, photo: p.photo! }));
}

/** Static 9:16 Trip Passport PNG. */
export async function passportImage(input: ReplayInput): Promise<Blob | null> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  await document.fonts?.ready;
  const f = fonts();
  const picks = topSpots(input);
  const [photo, crew, imgs] = await Promise.all([
    loadImage(input.trip.destination.photo, 1280),
    crewNames(input.trip),
    Promise.all(picks.map((p) => loadImage(p.photo, 400))),
  ]);
  const spots = picks.flatMap((p, i) => (imgs[i] ? [{ img: imgs[i]!, name: p.name }] : []));
  drawPassport(ctx, f, input, statsFor(input), photo, null, crew, 1, spots);
  return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
}

/* ---------------- the story ---------------- */

export interface ReplayHandle {
  stop: () => void;
  done: Promise<Blob | null>;
}

function pickMime(): string | undefined {
  const opts = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return opts.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m));
}

/** Animate `k` 0→1 over `ms`, calling `each(k)` every frame. */
function run(ms: number, each: (k: number) => void, stopped: () => boolean) {
  return new Promise<void>((res) => {
    const t0 = performance.now();
    const step = (t: number) => {
      if (stopped()) return res();
      const k = Math.min(1, (t - t0) / ms);
      each(k);
      if (k < 1) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });
}

/**
 * Play the story into `out` (a 1080×1920 canvas). With `record`, also capture it as a video Blob.
 * `mapHost` is an off-screen element the hidden map renders into.
 */
export function playReplay(input: ReplayInput, out: HTMLCanvasElement, mapHost: HTMLElement, record: boolean, onProgress?: (p: number) => void): ReplayHandle {
  let stopped = false;
  const isStopped = () => stopped;
  let map: MLMap | null = null;
  let raf = 0;
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];

  const done = (async (): Promise<Blob | null> => {
    const ctx = out.getContext("2d")!;
    await document.fonts?.ready;
    const f = fonts();
    const { trip, plan } = input;
    const stats = statsFor(input);
    const d = trip.destination;
    const drive = trip.travel === "drive" && !!trip.home;
    const days = plan.slice(0, 5);

    // Photos of the famous spots you'll visit (the ones that have a photo), and the crew.
    const spotPhotos = new Map<string, HTMLImageElement>();
    const photoLoads = days
      .flatMap((day) => day.stops.filter((s) => s.slot === "sight" && s.poi.photo))
      .slice(0, 18)
      .map((s) => loadImage(s.poi.photo, 500).then((img) => img && spotPhotos.set(s.poi.id, img)));
    const [crew, heroPhoto] = await Promise.all([crewNames(trip), loadImage(d.photo, 1280), Promise.race([Promise.all(photoLoads), wait(4000)])]);

    // hidden map: no labels (text stays readable), frames kept so we can copy them every frame
    const { default: maplibregl } = await import("maplibre-gl");
    mapHost.style.width = `${MAP_W}px`;
    mapHost.style.height = `${MAP_H}px`;
    map = new maplibregl.Map({
      container: mapHost,
      style: streetStyle(true),
      center: [d.lng, d.lat],
      zoom: 3,
      pixelRatio: 2,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    await new Promise<void>((res) => map!.once("load", () => res()));
    try {
      map.setProjection({ type: "globe" });
    } catch {}
    for (const l of map.getStyle().layers ?? []) if (l.type === "symbol") map.setLayoutProperty(l.id, "visibility", "none");

    // what's on screen, swapped per scene
    let scene: (c: CanvasRenderingContext2D, mc: HTMLCanvasElement) => void = () => {};
    const frame = () => {
      if (stopped) return;
      ctx.clearRect(0, 0, W, H);
      scene(ctx, map!.getCanvas());
      raf = requestAnimationFrame(frame);
    };
    const onMap = (overlay: (c: CanvasRenderingContext2D) => void) => (c: CanvasRenderingContext2D, mc: HTMLCanvasElement) => {
      c.drawImage(mc, 0, 0, W, H);
      shade(c);
      brand(c, f, fmtRange(trip.startDate, trip.endDate).toUpperCase());
      overlay(c);
    };
    const px = (ll: [number, number]) => {
      const p = map!.project(ll);
      return [p.x * (W / MAP_W), p.y * (H / MAP_H)] as const;
    };

    if (record) {
      const mime = pickMime();
      recorder = new MediaRecorder(out.captureStream(30), { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 8_000_000 });
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start(250);
    }
    const total = 2.4 + 3.8 + days.length * (days.length <= 3 ? 19 : 14) + 4.4 + 3.4;
    const t0 = performance.now();
    const tick = () => onProgress?.(Math.min(0.99, (performance.now() - t0) / 1000 / total));

    /* ---- hook ---- */
    const from: LatLng | null = drive ? trip.home! : trip.origin?.lat !== undefined ? { lat: trip.origin.lat, lng: trip.origin.lng! } : null;
    const toPt: LatLng = !drive && d.airport?.lat !== undefined ? { lat: d.airport.lat, lng: d.airport.lng! } : d;
    map.jumpTo({ center: from ? [from.lng, from.lat] : [d.lng, d.lat], zoom: 2.2 });
    raf = requestAnimationFrame(frame);
    await run(
      2400,
      (k) => {
        tick();
        scene = onMap((c) => {
          c.fillStyle = `rgba(5,6,12,${0.55 - k * 0.2})`;
          c.fillRect(0, 0, W, H);
          const a = Math.min(1, k * 3);
          c.save();
          c.globalAlpha = a;
          text(c, "POV:", 84, 780, `500 52px ${f.mono}`, "rgba(255,255,255,0.75)");
          text(c, "you let noth", 84, 900 - (1 - a) * 30, `600 104px ${f.sans}`);
          text(c, "plan the", 84, 1010 - (1 - a) * 30, `600 104px ${f.sans}`);
          text(c, "whole trip", 84, 1140 - (1 - a) * 30, `italic 400 124px ${f.serif}`);
          if (crew.length) text(c, `with ${withList(crew)} 👯`, 84, 1250, `500 44px ${f.sans}`, "rgba(255,255,255,0.85)");
          c.restore();
        });
      },
      isStopped,
    );

    /* ---- take-off → arrival ---- */
    if (from && !stopped) {
      let line: Array<[number, number]>;
      if (drive) {
        const r = await fetch("/api/route", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ points: [[+from.lng.toFixed(5), +from.lat.toFixed(5)], [+toPt.lng.toFixed(5), +toPt.lat.toFixed(5)]], profile: "car" }),
        })
          .then((x) => (x.ok ? x.json() : null))
          .catch(() => null);
        line = r?.route?.coordinates?.length > 1 ? r.route.coordinates : [[from.lng, from.lat], [toPt.lng, toPt.lat]];
      } else line = flightArc(from, toPt, 200);
      const path = along(line);
      const km = haversineKm(from, toPt);
      // never zoom out past the point where the globe stops filling the 9:16 frame
      const far = drive ? (km > 300 ? 7.5 : km > 100 ? 8.5 : 10) : km > 2000 ? 2.8 : km > 600 ? 3.6 : 5;
      const near = Math.max(far + 1.5, drive ? 11 : 5.5);
      if (drive) {
        // Road trips: frame the whole road once and let every tile load; then only the car and line move.
        const xs = line.map((p) => p[0]);
        const ys = line.map((p) => p[1]);
        map.fitBounds(
          [
            [Math.min(...xs), Math.min(...ys)],
            [Math.max(...xs), Math.max(...ys)],
          ],
          { padding: { top: 220, bottom: 380, left: 60, right: 60 }, pitch: 30, duration: 0, maxZoom: 12 },
        );
      } else map.jumpTo({ center: line[0], zoom: near, pitch: 30 });
      await idle(map, 8000);
      const fromLabel = drive ? trip.home!.name : trip.origin?.code ?? "";
      await run(
        3800,
        (k) => {
          tick();
          const e = ease(k);
          const pos = path.at(e);
          const ahead = path.at(Math.min(1, e + 0.01));
          const lift = Math.sin(Math.PI * e);
          if (!drive) map!.jumpTo({ center: pos, zoom: near + (far - near) * lift, pitch: 30 - 15 * lift });
          const trail = path.upTo(e);
          scene = onMap((c) => {
            routeLine(c, trail.map((p) => px(p)), drive);
            const [x1, y1] = px(pos);
            const [x2, y2] = px(ahead);
            vehicle(c, x1, y1, Math.atan2(x2 - x1, -(y2 - y1)), drive);
            chip(c, f, 72, H - 560, `${fromLabel}  ${drive ? "→" : "✈"}  ${drive ? d.name : d.airport?.code ?? d.name}`, 30);
            text(c, drive ? "road trip to" : "next stop", 76, H - 330, `500 46px ${f.mono}`, "rgba(255,255,255,0.75)");
            text(c, d.name, 72, H - 180, `italic 400 ${d.name.length > 12 ? 130 : 160}px ${f.serif}`);
          });
        },
        isStopped,
      );
    }

    /* ---- days: routes draw, pins pop, famous spots snap in as prints ---- */
    let printCount = 0;
    for (const day of days) {
      if (stopped) break;
      const pts = day.stops.map((s) => [s.poi.lng, s.poi.lat] as [number, number]);
      if (pts.length < 2) continue;
      const lngs = pts.map((p) => p[0]);
      const lats = pts.map((p) => p[1]);
      // keep the route in the lower-middle: prints live in the upper right
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: { top: 360, bottom: 300, left: 50, right: 50 }, pitch: 45, bearing: -15 + day.index * 12, duration: 700, maxZoom: 15 },
      );
      await wait(720);
      await idle(map, 6000); // every tile in before the shot (a half-loaded map looks broken on video)
      const sights = day.stops.filter((s) => s.slot === "sight");
      const dayDate = new Date(Date.parse(`${trip.startDate}T00:00:00Z`) + day.index * 86_400_000);
      const label = `DAY ${day.index + 1} · ${dayDate.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).toUpperCase()}`;
      const shownAt = new Map<string, number>();
      const pins = (c: CanvasRenderingContext2D, focus?: string) =>
        sights.forEach((s, j) => {
          const t = shownAt.get(s.poi.id);
          if (t === undefined) return;
          const [x, y] = px([s.poi.lng, s.poi.lat]);
          if (focus && focus !== s.poi.id) c.globalAlpha = 0.55;
          const pop = Math.min(1, (performance.now() - t) / 420);
          pin(c, f, x, y, String(j + 1), pop);
          if (!focus || focus === s.poi.id) nameTag(c, f, x, y, s.poi.name, pop);
          c.globalAlpha = 1;
        });
      // 1) the day's places pop onto the map, in order (no route line — just the pins)
      await run(
        Math.min(5200, 1200 + sights.length * 650),
        (k) => {
          tick();
          const e = ease(k);
          const now = performance.now();
          sights.forEach((s, j) => {
            if (j / Math.max(1, sights.length) <= e + 0.02 && !shownAt.has(s.poi.id)) shownAt.set(s.poi.id, now);
          });
          scene = onMap((c) => {
            pins(c);
            chip(c, f, 72, H - 250, label, 30);
          });
        },
        isStopped,
      );
      // 2) fly into each place you visit, then its photo eases in slowly and stays long enough to take in
      const shots = sights.filter((s) => spotPhotos.has(s.poi.id)).slice(0, days.length <= 3 ? 3 : 2);
      for (const s of shots) {
        if (stopped) break;
        const img = spotPhotos.get(s.poi.id)!;
        const angle = (printCount++ % 2 ? 1 : -1) * 0.04;
        map.flyTo({ center: [s.poi.lng, s.poi.lat], zoom: 15.2, pitch: 55, bearing: map.getBearing() + 25, duration: 1100, essential: true });
        await run(
          1150,
          () => {
            tick();
            scene = onMap((c) => {
              pins(c, s.poi.id);
              chip(c, f, 72, H - 250, label, 30);
            });
          },
          isStopped,
        );
        await idle(map, 5000);
        map.easeTo({ zoom: 15.8, bearing: map.getBearing() + 8, duration: 3200, easing: (t) => t }); // slow push-in
        const ms = 3200;
        await run(
          ms,
          (k) => {
            tick();
            const t = k * ms;
            const enter = ease(Math.min(1, t / 750));
            const out = t > ms - 420 ? (t - (ms - 420)) / 420 : 0;
            scene = onMap((c) => {
              c.fillStyle = `rgba(5,6,12,${0.3 * enter * (1 - out)})`;
              c.fillRect(0, 0, W, H);
              pins(c, s.poi.id);
              print(c, f, img, s.poi.name, W / 2 - ease(out) * 1000, 640, 620, angle, enter, 1 - out);
              chip(c, f, 72, H - 250, label, 30);
            });
          },
          isStopped,
        );
      }
      await wait(200);
    }

    /* ---- Trip Passport ---- */
    const passSpots = topSpots(input).flatMap((p) => {
      const img = spotPhotos.get(p.id);
      return img ? [{ img, name: p.name }] : [];
    });
    if (!stopped) {
      const mc = map.getCanvas();
      await run(
        4400,
        (k) => {
          tick();
          scene = (c) => drawPassport(c, f, input, stats, heroPhoto, mc, crew, ease(Math.min(1, k * 4)), passSpots);
        },
        isStopped,
      );
    }

    /* ---- your turn ---- */
    if (!stopped) {
      await run(
        3400,
        (k) => {
          tick();
          scene = (c) => drawYourTurn(c, f, k, crew);
        },
        isStopped,
      );
    }
    onProgress?.(1);

    cancelAnimationFrame(raf);
    let blob: Blob | null = null;
    if (recorder) {
      const r = recorder;
      blob = await new Promise<Blob>((res) => {
        r.onstop = () => res(new Blob(chunks, { type: r.mimeType || "video/webm" }));
        r.stop();
      });
    }
    map.remove();
    map = null;
    return stopped && !blob?.size ? null : blob;
  })();

  return {
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      if (recorder && recorder.state !== "inactive") recorder.stop();
      map?.remove();
      map = null;
    },
    done,
  };
}
