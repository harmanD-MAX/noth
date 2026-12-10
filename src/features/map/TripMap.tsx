"use client";

import { useEffect, useRef } from "react";
import type { LngLatBoundsLike, Map as MLMap, Marker } from "maplibre-gl";
import { bboxOf, flightArc, haversineKm, type LatLng } from "@/lib/geo";
import { DAY_COLORS, type DayPlan, type RankedStay } from "@/features/planner/engine";
import { useTheme } from "@/features/theme/ThemeProvider";
import { escapeHtml } from "./GlobeHero";
import { setGeoJSON, useMap } from "./useMap";

interface Props {
  center: LatLng;
  plan: DayPlan[];
  /** OSRM walking geometry per day index (falls back to straight lines) */
  routes: Record<number, Array<[number, number]>>;
  activeDay: number | null;
  mode: "plan" | "stays" | "flights";
  stays: RankedStay[];
  selectedStayId?: string;
  baseStayId?: string;
  priceLabel: (s: RankedStay) => string | null;
  focusPoiId?: string | null;
  onPoi?: (id: string) => void;
  onStay?: (id: string) => void;
  /** Play the lift-off: globe at origin → arc → dive into the city. */
  liftoff?: (LatLng & { code?: string }) | null;
  /** Drive-through of one leg in 3D (car follows the real road). New key = new run. */
  play?: { key: string; from: LatLng; to: LatLng; mode: "walk" | "ride" } | null;
  onPlayDone?: () => void;
  /** destination airport — where the lift-off arc lands */
  arrivalAt?: LatLng | null;
  /** IATA code of the destination airport, for the landing label */
  arrivalCode?: string;
  /** Road trip: the intro is a car driving the real road from `liftoff` (your location) to the city. */
  liftoffDrive?: boolean;
  /** name of where a road trip starts, for its label */
  startName?: string;
  onLiftoffDone?: () => void;
  /** Extra space (px) the bottom sheet covers, so fits keep content visible. */
  bottomInset: number;
}

const ICON_FOOD = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 4-3 7h3v11"/></svg>`;
const ICON_PLANE = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>`;
const ICON_CAR = `<svg viewBox="0 0 40 76" width="24" height="46" aria-hidden="true">
  <defs><filter id="carsh" x="-30%" y="-20%" width="160%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-opacity="0.35"/></filter></defs>
  <g filter="url(#carsh)">
    <rect x="4" y="3" width="32" height="70" rx="13" fill="#ffffff" stroke="#d5d8de" stroke-width="1"/>
    <path d="M9 21 Q20 13 31 21 L29.5 30 Q20 27 10.5 30 Z" fill="#2b2f36"/>
    <rect x="10" y="32" width="20" height="20" rx="5" fill="#f1f2f5"/>
    <path d="M11 55 Q20 58 29 55 L30 62 Q20 66 10 62 Z" fill="#2b2f36"/>
    <rect x="2" y="25" width="3" height="6" rx="1.5" fill="#ffffff" stroke="#d5d8de"/><rect x="35" y="25" width="3" height="6" rx="1.5" fill="#ffffff" stroke="#d5d8de"/>
    <rect x="9" y="70" width="6" height="2" rx="1" fill="#e5484d"/><rect x="25" y="70" width="6" height="2" rx="1" fill="#e5484d"/>
  </g>
</svg>`;
const ICON_WALK = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="2"/><path d="m9 20 3-6 3 3v4M7 12l3-3 4 1 3 3"/></svg>`;
const ICON_BED = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.6"/></svg>`;

export function TripMap(props: Props) {
  const { theme } = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const { map, ready } = useMap(ref, {
    globe: true,
    look: "street",
    dark: theme === "dark",
    center: props.liftoff ? [props.liftoff.lng, props.liftoff.lat] : [props.center.lng, props.center.lat],
    zoom: props.liftoff ? 5.6 : 11,
    pitch: 0,
    maxPitch: 60,
  });
  const playing = useRef(false);
  const stopMarkers = useRef<Marker[]>([]);
  const stayMarkers = useRef<Marker[]>([]);
  const latest = useRef(props);
  latest.current = props;

  /* ---------- lift-off: home airport → (camera rides with the plane) → destination airport → city ---------- */
  useEffect(() => {
    if (!map || !ready || !props.liftoff) return;
    if (props.liftoffDrive) return driveIntro(map, props.liftoff, latest, playing);
    const from = props.liftoff;
    const to = props.arrivalAt ?? props.center;
    const arc = flightArc(from, to, 240);
    playing.current = true;
    setGeoJSON(map, "liftoff", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [arc[0]!] } });
    if (!map.getLayer("liftoff")) {
      map.addLayer({
        id: "liftoff-glow",
        type: "line",
        source: "liftoff",
        paint: { "line-color": "#34d399", "line-width": 9, "line-opacity": 0.28, "line-blur": 4 },
        layout: { "line-cap": "round" },
      });
      map.addLayer({
        id: "liftoff",
        type: "line",
        source: "liftoff",
        paint: { "line-color": "#0b6b43", "line-width": 3.2 },
        layout: { "line-cap": "round", "line-join": "round" },
      });
    }
    // Faint dotted route ahead so you can see where the plane is going.
    setGeoJSON(map, "liftoff-path", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: arc } });
    if (!map.getLayer("liftoff-path")) {
      map.addLayer(
        {
          id: "liftoff-path",
          type: "line",
          source: "liftoff-path",
          paint: { "line-color": "#ffffff", "line-width": 2, "line-opacity": 0.55, "line-dasharray": [1, 2] },
          layout: { "line-cap": "round" },
        },
        "liftoff-glow",
      );
    }
    for (const id of ["liftoff", "liftoff-glow", "liftoff-path"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
    map.setPaintProperty("liftoff", "line-color", "#ff4f00");
    map.setPaintProperty("liftoff-glow", "line-color", "#ff4f00");
    map.setPaintProperty("liftoff-glow", "line-opacity", 0.18);

    let cancelled = false;
    let plane: Marker | null = null;
    const pins: Marker[] = [];
    // The plane is created synchronously-ish before the flight starts, parked on the departure airport.
    const planeReady = import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelled || !alive(map)) return;
      const el = document.createElement("div");
      el.className = "noth-plane";
      el.innerHTML = ICON_PLANE;
      plane = new maplibregl.Marker({ element: el }).setLngLat(arc[0]!).addTo(map);
      const pin = (at: [number, number], label: string, kind: "from" | "to") => {
        const p = document.createElement("div");
        p.className = `noth-airport is-${kind}`;
        p.innerHTML = `<span></span><b>${escapeHtml(label)}</b>`;
        pins.push(new maplibregl.Marker({ element: p, anchor: "left", offset: [-8, 0] }).setLngLat(at).addTo(map));
      };
      pin(arc[0]!, from.code ? `${from.code} · Take-off` : "Take-off", "from");
      pin(arc[arc.length - 1]!, latest.current.arrivalCode ? `${latest.current.arrivalCode} · Landing` : "Landing", "to");
    });

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const spanKm = haversineKm(from, to);
    // Cruise altitude of the camera: the longer the flight, the further out we pull back mid-route.
    const cruise = spanKm > 9000 ? 1.5 : spanKm > 5000 ? 2.1 : spanKm > 2000 ? 2.9 : spanKm > 700 ? 3.9 : 5.2;
    const ground = Math.max(cruise + 0.6, 5.6);
    const flyMs = reduced ? 1 : Math.round(Math.min(7200, Math.max(4200, 3600 + spanKm * 0.35)));

    // cumulative distance so the plane moves at a steady ground speed along the arc
    const cum = [0];
    for (let i = 1; i < arc.length; i++) cum.push(cum[i - 1]! + Math.hypot(arc[i]![0] - arc[i - 1]![0], arc[i]![1] - arc[i - 1]![1]));
    const total = cum[cum.length - 1] || 1;
    const at = (d: number): [number, number] => {
      let i = 1;
      while (i < cum.length - 1 && cum[i]! < d) i++;
      const a = arc[i - 1]!;
      const b = arc[i]!;
      const f = Math.min(1, Math.max(0, (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1e-9)));
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    };

    let raf = 0;
    let t0 = 0;
    const finish = () => {
      if (!alive(map)) return;
      pins.forEach((p) => p.getElement().classList.add("is-gone"));
      map.flyTo({
        center: [latest.current.center.lng, latest.current.center.lat],
        zoom: 11.2,
        pitch: 48,
        bearing: -12,
        duration: reduced ? 0 : 2600,
        curve: 1.3,
        essential: true,
        padding: { top: 0, left: 0, right: 0, bottom: clampInset(map, latest.current.bottomInset) },
      });
      map.once("moveend", () => {
        playing.current = false;
        plane?.remove();
        pins.forEach((p) => p.remove());
        safe(map, () => fitTo(map, latest.current));
        for (const id of ["liftoff", "liftoff-glow", "liftoff-path"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
        latest.current.onLiftoffDone?.();
      });
    };
    const fly = (t: number) => {
      if (cancelled || !alive(map)) return;
      if (!t0) t0 = t;
      const f = Math.min(1, (t - t0) / flyMs);
      // ease-in-out: slow roll at take-off, cruise, gentle landing
      const e = f < 0.5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2;
      const d = total * e;
      const head = at(d);
      const ahead = at(Math.min(total, d + total * 0.01));
      const behind = at(Math.max(0, d - total * 0.01));
      // Draw the flown part, ending exactly under the plane.
      const idx = cum.findIndex((c) => c > d);
      setGeoJSON(map, "liftoff", {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: [...arc.slice(0, idx < 0 ? arc.length : Math.max(1, idx)), head] },
      });
      // Camera rides along: low over the departure airport, pulled back mid-flight, low again on approach.
      const lift = Math.sin(Math.PI * e);
      map.jumpTo({ center: head, zoom: ground + (cruise - ground) * lift, pitch: 20 + 25 * (1 - lift) });
      if (plane) {
        plane.setLngLat(head);
        // Heading in screen space (correct on the globe and with pitch).
        const p1 = map.project(behind);
        const p2 = map.project(ahead);
        const ang = (Math.atan2(p2.x - p1.x, -(p2.y - p1.y)) * 180) / Math.PI;
        (plane.getElement().firstElementChild as HTMLElement | null)?.style.setProperty("transform", `rotate(${ang - 45}deg)`);
      }
      if (f < 1) raf = requestAnimationFrame(fly);
      else finish();
    };
    // Open on the departure airport, hold a beat so you see where you're leaving from, then take off.
    safe(map, () => map.jumpTo({ center: arc[0]!, zoom: ground, pitch: 45, bearing: 0 }));
    const start = setTimeout(() => void planeReady.then(() => !cancelled && (raf = requestAnimationFrame(fly))), reduced ? 0 : 1100);
    return () => {
      cancelled = true;
      clearTimeout(start);
      cancelAnimationFrame(raf);
      plane?.remove();
      pins.forEach((p) => p.remove());
    };
    // Once per departure point (it can arrive a moment after the map, when we look up your home airport).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ready, props.liftoff ? `${props.liftoff.lat},${props.liftoff.lng}` : ""]);

  /* ---------- play a leg: follow the road in 3D ---------- */
  useEffect(() => {
    const leg = props.play;
    if (!map || !ready || !leg) return;
    let cancelled = false;
    let raf = 0;
    let marker: Marker | null = null;
    let finish: Marker | null = null;
    let hadTerrain = false;
    playing.current = true;

    (async () => {
      const profile = leg.mode === "walk" ? "foot" : "car";
      const pts: Array<[number, number]> = [
        [Number(leg.from.lng.toFixed(5)), Number(leg.from.lat.toFixed(5))],
        [Number(leg.to.lng.toFixed(5)), Number(leg.to.lat.toFixed(5))],
      ];
      const r = await fetch("/api/route", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ points: pts, profile }),
      })
        .then((x) => (x.ok ? x.json() : null))
        .catch(() => null);
      if (cancelled || !alive(map)) return;
      const line: Array<[number, number]> = r?.route?.coordinates?.length > 1 ? r.route.coordinates : pts;

      // cumulative distance along the path
      const cum = [0];
      for (let i = 1; i < line.length; i++) cum.push(cum[i - 1]! + haversineKm({ lng: line[i - 1]![0], lat: line[i - 1]![1] }, { lng: line[i]![0], lat: line[i]![1] }));
      const total = cum[cum.length - 1] || 0.001;
      const at = (d: number): [number, number] => {
        let i = 1;
        while (i < cum.length - 1 && cum[i]! < d) i++;
        const a = line[i - 1]!;
        const b = line[i]!;
        const seg = cum[i]! - cum[i - 1]! || 1e-9;
        const f = Math.min(1, Math.max(0, (d - cum[i - 1]!) / seg));
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      };

      setGeoJSON(map, "play-path", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } });
      setGeoJSON(map, "play-done", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [line[0]!, line[0]!] } });
      if (!map.getLayer("play-path")) {
        // The whole road ahead (so every turn is visible before the car takes it) + the part already driven.
        map.addLayer({ id: "play-path-casing", type: "line", source: "play-path", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.95 } });
        map.addLayer({ id: "play-path", type: "line", source: "play-path", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#9aa1ad", "line-width": 5, "line-opacity": 0.9 } });
        map.addLayer({ id: "play-done", type: "line", source: "play-done", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1a73e8", "line-width": 6, "line-opacity": 1 } });
      }
      // While playing: hide the day's other lines and stop pins; show this leg's road ahead + driven part.
      for (const id of ["routes", "routes-casing"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      for (const id of ["play-path-casing", "play-path", "play-done"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
      // Terrain makes the camera wait on elevation tiles at every frame (blank map in the mountains). Off while driving.
      hadTerrain = !!map.getTerrain();
      if (hadTerrain) map.setTerrain(null);
      stopMarkers.current.forEach((m) => (m.getElement().style.visibility = "hidden"));

      const { default: maplibregl } = await import("maplibre-gl");
      if (cancelled) return;
      const el = document.createElement("div");
      el.className = leg.mode === "walk" ? "noth-mover is-walk" : "noth-mover";
      el.innerHTML = leg.mode === "walk" ? ICON_WALK : ICON_CAR;
      marker = new maplibregl.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat(line[0]!).addTo(map);
      const flag = document.createElement("div");
      flag.className = "noth-finish";
      flag.innerHTML = "<span></span>";
      finish = new maplibregl.Marker({ element: flag, anchor: "bottom" }).setLngLat(line[line.length - 1]!).addTo(map);

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const ms = reduced ? 300 : Math.min(16_000, Math.max(5_000, total * (leg.mode === "walk" ? 3500 : 700)));
      const zoom = leg.mode === "walk" ? 16.5 : total < 8 ? 15.5 : total < 40 ? 14 : 12.5;
      let bearing = map.getBearing();
      const t0 = performance.now();
      map.easeTo({ center: line[0], zoom, pitch: 62, duration: reduced ? 0 : 900 });

      const step = (t: number) => {
        if (cancelled || !alive(map)) return;
        const f = Math.min(1, Math.max(0, (t - t0 - 900) / ms));
        const ease = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
        const d = total * ease;
        const pos = at(d);
        const ahead = at(Math.min(total, d + Math.max(0.05, total * 0.03)));
        const target = (Math.atan2(ahead[0] - pos[0], ahead[1] - pos[1]) * 180) / Math.PI;
        let delta = ((target - bearing + 540) % 360) - 180;
        bearing += delta * 0.08; // smooth turning
        marker?.setLngLat(pos);
        marker?.setRotation(target - bearing);
        // Car sits in the lower third so the road ahead (and the next turn) is on screen.
        if (t - t0 > 900) map.jumpTo({ center: pos, bearing, pitch: 60, zoom, padding: { top: Math.round(map.getContainer().clientHeight * 0.3), bottom: 0, left: 0, right: 0 } });
        const doneIdx = cum.findIndex((c) => c > d);
        setGeoJSON(map, "play-done", {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: [...line.slice(0, doneIdx < 0 ? line.length : Math.max(1, doneIdx)), pos] },
        });
        if (f < 1) raf = requestAnimationFrame(step);
        else {
          playing.current = false;
          latest.current.onPlayDone?.();
        }
      };
      raf = requestAnimationFrame(step);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      marker?.remove();
      finish?.remove();
      playing.current = false;
      if (alive(map)) {
        for (const id of ["play-path-casing", "play-path", "play-done"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
        for (const id of ["routes", "routes-casing"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
        if (hadTerrain && map.getSource("terrain-dem")) safe(map, () => map.setTerrain({ source: "terrain-dem", exaggeration: 1.2 }));
        safe(map, () => map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 0 }));
      }
      stopMarkers.current.forEach((m) => (m.getElement().style.visibility = "visible"));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ready, props.play?.key]);

  /* ---------- day routes ---------- */
  useEffect(() => {
    if (!map || !ready) return;
    // One day at a time: the active day's loop (hotel → sights → hotel). Other modes show it faintly.
    const features: GeoJSON.Feature[] = props.plan
      .filter((d) => d.stops.length > 1 && (props.activeDay === null || d.index === props.activeDay))
      .map((d) => ({
        type: "Feature",
        properties: { day: d.index, color: DAY_COLORS[d.index % DAY_COLORS.length], exact: props.routes[d.index] ? 1 : 0 },
        geometry: {
          type: "LineString",
          coordinates: props.routes[d.index] ?? d.stops.map((s) => [s.poi.lng, s.poi.lat]),
        },
      }));
    setGeoJSON(map, "routes", { type: "FeatureCollection", features });
    if (!map.getLayer("routes-casing")) {
      map.addLayer({
        id: "routes-casing",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.9 },
      });
      map.addLayer({
        id: "routes",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 3.5 },
      });
    }
    map.setPaintProperty("routes", "line-opacity", props.mode === "plan" ? 0.95 : 0.25);
    map.setPaintProperty("routes-casing", "line-opacity", props.mode === "plan" ? 0.9 : 0);
  }, [map, ready, props.plan, props.routes, props.activeDay, props.mode]);

  /* ---------- stop markers ---------- */
  useEffect(() => {
    if (!map || !ready) return;
    let cancelled = false;
    void import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelled) return;
      stopMarkers.current.forEach((m) => m.remove());
      stopMarkers.current = [];
      const add = (el: HTMLElement, at: LatLng, poiId?: string) => {
        if (poiId) {
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            latest.current.onPoi?.(poiId);
          });
        }
        stopMarkers.current.push(new maplibregl.Marker({ element: el }).setLngLat([at.lng, at.lat]).addTo(map));
      };
      for (const day of props.plan) {
        if (props.activeDay !== null && day.index !== props.activeDay) continue; // one day at a time
        const dim = props.mode !== "plan";
        const color = DAY_COLORS[day.index % DAY_COLORS.length]!;
        let n = 0;
        for (const s of day.stops) {
          if (s.slot === "hotel" || s.slot === "return") continue; // the hotel pin is drawn once by the stays layer
          const el = document.createElement("button");
          el.style.setProperty("--c", color);
          el.setAttribute("aria-label", s.poi.name);
          el.title = s.poi.name;
          if (s.slot === "arrive") {
            el.className = `noth-stop is-place${dim ? " is-dim" : ""}`;
            el.innerHTML = ICON_PLANE;
          } else {
            const meal = s.slot !== "sight";
            if (!meal) n++;
            el.className = `noth-stop${dim ? " is-dim" : ""}${meal ? " is-meal" : ""}${props.focusPoiId === s.poi.id ? " is-focus" : ""}`;
            el.innerHTML = meal ? ICON_FOOD : String(n);
          }
          add(el, s.poi, s.poi.id);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [map, ready, props.plan, props.activeDay, props.mode, props.focusPoiId]);

  /* ---------- stay price pins (Airbnb-style) ---------- */
  useEffect(() => {
    if (!map || !ready) return;
    let cancelled = false;
    void import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelled) return;
      stayMarkers.current.forEach((m) => m.remove());
      stayMarkers.current = [];
      const show = props.mode === "stays" ? props.stays.slice(0, 40) : props.stays.filter((s) => s.hotel.id === props.baseStayId);
      for (const s of show) {
        const el = document.createElement("button");
        const label = props.priceLabel(s);
        const selected = s.hotel.id === props.selectedStayId;
        const base = s.hotel.id === props.baseStayId;
        el.className = `noth-price${selected ? " is-selected" : ""}${base ? " is-base" : ""}${label ? "" : " is-empty"}`;
        el.innerHTML = base && props.mode !== "stays" ? ICON_BED : label ? escapeHtml(label) : ICON_BED;
        el.setAttribute("aria-label", s.hotel.name);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          latest.current.onStay?.(s.hotel.id);
        });
        stayMarkers.current.push(new maplibregl.Marker({ element: el }).setLngLat([s.hotel.lng, s.hotel.lat]).addTo(map));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [map, ready, props.stays, props.mode, props.selectedStayId, props.baseStayId, props.priceLabel]);

  /* ---------- camera ---------- */
  // Re-frame only when what you're looking at changes (day, tab, the set of stops) — not when the same
  // plan object is rebuilt (prices landing, routes arriving), and not if you've just moved the map yourself.
  const planSig = props.plan.map((d) => d.stops.map((s) => s.poi.id).join(",")).join("|");
  const userMovedAt = useRef(0);
  const lastFit = useRef("");
  useEffect(() => {
    if (!map || !ready) return;
    const mark = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) userMovedAt.current = Date.now();
    };
    map.on("dragstart", mark);
    map.on("zoomstart", mark);
    map.on("rotatestart", mark);
    return () => {
      map.off("dragstart", mark);
      map.off("zoomstart", mark);
      map.off("rotatestart", mark);
    };
  }, [map, ready]);
  useEffect(() => {
    if (!map || !ready || playing.current) return;
    const view = `${props.activeDay}:${props.mode}`;
    const key = `${view}:${planSig}`;
    if (key === lastFit.current) return;
    const viewChanged = !lastFit.current.startsWith(`${view}:`);
    lastFit.current = key;
    if (!viewChanged && Date.now() - userMovedAt.current < 20_000) return;
    safe(map, () => fitTo(map, latest.current));
  }, [map, ready, props.activeDay, props.mode, planSig]);

  useEffect(() => {
    if (!map || !ready || playing.current || !props.focusPoiId) return;
    const s = props.plan.flatMap((d) => d.stops).find((x) => x.poi.id === props.focusPoiId);
    if (s) safe(map, () => map.easeTo({ center: [s.poi.lng, s.poi.lat], zoom: Math.max(map.getZoom(), 14), duration: 700, padding: { top: 0, left: 0, right: 0, bottom: clampInset(map, props.bottomInset) } }));
  }, [map, ready, props.focusPoiId, props.plan, props.bottomInset]);

  useEffect(() => {
    if (!map || !ready || playing.current || !props.selectedStayId) return;
    const s = props.stays.find((x) => x.hotel.id === props.selectedStayId);
    if (s) safe(map, () => map.easeTo({ center: [s.hotel.lng, s.hotel.lat], zoom: Math.max(map.getZoom(), 13), duration: 600, padding: { top: 0, left: 0, right: 0, bottom: clampInset(map, props.bottomInset) } }));
  }, [map, ready, props.selectedStayId, props.stays, props.bottomInset]);

  return (
    <div className="absolute inset-0">
      <div ref={ref} className="h-full w-full" />
    </div>
  );
}

/** Keep at least 160 px of map visible above the sheet, or MapLibre can't fit and throws. */
function clampInset(map: MLMap, px: number): number {
  const h = map.getContainer().clientHeight;
  return Math.max(0, Math.min(px, h - 90 - 160));
}

/** Camera calls on a map that was torn down (HMR, fast navigation) throw inside MapLibre. */
function alive(map: MLMap): boolean {
  try {
    return map.getContainer().isConnected && !!map.getCanvas();
  } catch {
    return false;
  }
}
function safe(map: MLMap, fn: () => void) {
  if (!alive(map)) return;
  try {
    fn();
  } catch (e) {
    console.warn("[map]", e);
  }
}

function fitTo(map: MLMap, p: Props) {
  const pts: LatLng[] =
    p.mode === "stays"
      ? p.stays.slice(0, 25).map((s) => s.hotel)
      : (p.activeDay === null ? p.plan : p.plan.filter((d) => d.index === p.activeDay)).flatMap((d) => d.stops.map((s) => s.poi));
  if (pts.length < 1) {
    map.easeTo({ center: [p.center.lng, p.center.lat], zoom: 11, duration: 600 });
    return;
  }
  const b = bboxOf(pts, 0.3);
  map.fitBounds(b as LngLatBoundsLike, {
    padding: { top: 90, left: 40, right: 40, bottom: clampInset(map, p.bottomInset + 30) },
    maxZoom: 15,
    duration: 800,
    pitch: p.mode === "plan" ? 40 : 0,
  });
}

/**
 * Road-trip intro: a car drives the real road from where you are to the city. The camera rides behind it
 * (pulled back on the long stretch, close at both ends); the road ahead is grey, the part driven fills in.
 * Returns a cleanup function.
 */
function driveIntro(map: MLMap, from: LatLng, latest: { current: Props }, playing: { current: boolean }): () => void {
  const to = latest.current.center;
  let cancelled = false;
  let raf = 0;
  let car: Marker | null = null;
  const pins: Marker[] = [];
  playing.current = true;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const finish = () => {
    if (cancelled || !alive(map)) return;
    pins.forEach((p) => p.getElement().classList.add("is-gone"));
    map.flyTo({
      center: [to.lng, to.lat],
      zoom: 11.2,
      pitch: 48,
      bearing: -12,
      duration: reduced ? 0 : 2200,
      essential: true,
      padding: { top: 0, left: 0, right: 0, bottom: clampInset(map, latest.current.bottomInset) },
    });
    map.once("moveend", () => {
      playing.current = false;
      car?.remove();
      pins.forEach((p) => p.remove());
      for (const id of ["drive-path-casing", "drive-path", "drive-done"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      safe(map, () => fitTo(map, latest.current));
      latest.current.onLiftoffDone?.();
    });
  };

  // Start low over your town while the road loads.
  safe(map, () => map.jumpTo({ center: [from.lng, from.lat], zoom: 11, pitch: 50, bearing: 0 }));

  void (async () => {
    const pts: Array<[number, number]> = [
      [Number(from.lng.toFixed(5)), Number(from.lat.toFixed(5))],
      [Number(to.lng.toFixed(5)), Number(to.lat.toFixed(5))],
    ];
    const r = await fetch("/api/route", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ points: pts, profile: "car" }) })
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null);
    if (cancelled || !alive(map)) return;
    const line: Array<[number, number]> = r?.route?.coordinates?.length > 1 ? r.route.coordinates : pts;

    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1]! + haversineKm({ lng: line[i - 1]![0], lat: line[i - 1]![1] }, { lng: line[i]![0], lat: line[i]![1] }));
    const total = cum[cum.length - 1] || 0.001;
    const at = (d: number): [number, number] => {
      let i = 1;
      while (i < cum.length - 1 && cum[i]! < d) i++;
      const a = line[i - 1]!;
      const b = line[i]!;
      const f = Math.min(1, Math.max(0, (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1e-9)));
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    };

    setGeoJSON(map, "drive-path", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } });
    setGeoJSON(map, "drive-done", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [line[0]!, line[0]!] } });
    if (!map.getLayer("drive-path")) {
      map.addLayer({ id: "drive-path-casing", type: "line", source: "drive-path", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.85 } });
      map.addLayer({ id: "drive-path", type: "line", source: "drive-path", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#9aa1ad", "line-width": 4.5 } });
      map.addLayer({ id: "drive-done", type: "line", source: "drive-done", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ff4f00", "line-width": 5.5 } });
    }
    for (const id of ["drive-path-casing", "drive-path", "drive-done"]) map.setLayoutProperty(id, "visibility", "visible");
    // Terrain makes the camera wait on elevation tiles every frame: off while driving.
    const hadTerrain = !!map.getTerrain();
    if (hadTerrain) map.setTerrain(null);

    const { default: maplibregl } = await import("maplibre-gl");
    if (cancelled || !alive(map)) return;
    const el = document.createElement("div");
    el.className = "noth-mover";
    el.innerHTML = ICON_CAR;
    car = new maplibregl.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat(line[0]!).addTo(map);
    const pin = (p: [number, number], label: string, kind: "from" | "to") => {
      const e = document.createElement("div");
      e.className = `noth-airport is-${kind}`;
      e.innerHTML = `<span></span><b>${escapeHtml(label)}</b>`;
      pins.push(new maplibregl.Marker({ element: e, anchor: "left", offset: [-8, 0] }).setLngLat(p).addTo(map));
    };
    pin(line[0]!, `${latest.current.startName ?? "You"} · Start`, "from");
    pin(line[line.length - 1]!, "Arrive", "to");

    // Longer drives: pull the camera further back mid-route.
    const cruise = total > 300 ? 8.2 : total > 120 ? 9 : total > 40 ? 10 : 11.5;
    const ground = Math.max(cruise + 1.6, 12);
    const ms = reduced ? 1 : Math.round(Math.min(9000, Math.max(5000, 4000 + total * 15)));
    let bearing = 0;
    let t0 = 0;
    const step = (t: number) => {
      if (cancelled || !alive(map)) return;
      if (!t0) t0 = t;
      const f = Math.min(1, (t - t0) / ms);
      const e = f < 0.5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2;
      const d = total * e;
      const pos = at(d);
      const ahead = at(Math.min(total, d + Math.max(0.2, total * 0.02)));
      const target = (Math.atan2(ahead[0] - pos[0], ahead[1] - pos[1]) * 180) / Math.PI;
      bearing += ((((target - bearing + 540) % 360) - 180) * 0.06);
      const lift = Math.sin(Math.PI * e);
      car?.setLngLat(pos);
      car?.setRotation(target - bearing);
      map.jumpTo({ center: pos, bearing, pitch: 55 - 15 * lift, zoom: ground + (cruise - ground) * lift });
      const idx = cum.findIndex((c) => c > d);
      setGeoJSON(map, "drive-done", { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [...line.slice(0, idx < 0 ? line.length : Math.max(1, idx)), pos] } });
      if (f < 1) raf = requestAnimationFrame(step);
      else {
        if (hadTerrain && map.getSource("terrain-dem")) safe(map, () => map.setTerrain({ source: "terrain-dem", exaggeration: 1.2 }));
        finish();
      }
    };
    setTimeout(() => !cancelled && (raf = requestAnimationFrame(step)), reduced ? 0 : 700);
  })();

  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
    car?.remove();
    pins.forEach((p) => p.remove());
    playing.current = false;
  };
}
