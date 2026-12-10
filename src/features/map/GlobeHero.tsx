"use client";

import { useEffect, useRef } from "react";
import type { Marker } from "maplibre-gl";
import { flightArc, type LatLng } from "@/lib/geo";
import { useTheme } from "@/features/theme/ThemeProvider";
import { setGeoJSON, useMap } from "./useMap";

export interface GlobePin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  photo?: string;
  onClick?: () => void;
}

interface Props {
  pins: GlobePin[];
  origin?: (LatLng & { label: string; countryCode?: string }) | null;
  focus?: (LatLng & { label: string; zoom?: number }) | null;
  className?: string;
}

/**
 * Home globe: slowly turning Earth, arcs from your home airport to every trip,
 * photo pins you can tap, and a fly-to whenever you hover a search result.
 */
export function GlobeHero({ pins, origin, focus, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  const { map, ready } = useMap(ref, {
    globe: true,
    look: "earth",
    center: [origin?.lng ?? 40, 18],
    zoom: 1.35,
    minZoom: 0.8,
    maxZoom: 14,
    renderWorldCopies: false,
    dragRotate: false,
    pitchWithRotate: false,
  });
  const spin = useRef(true);
  const markers = useRef<Marker[]>([]);

  // Gentle auto-rotation; stops forever once the user touches the globe or we fly somewhere.
  useEffect(() => {
    if (!map || !ready) return;
    const stop = () => (spin.current = false);
    map.on("mousedown", stop);
    map.on("touchstart", stop);
    map.on("wheel", stop);
    let raf = 0;
    let last = performance.now();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (t: number) => {
      const dt = t - last;
      last = t;
      if (spin.current && !reduced && !map.isMoving()) {
        const c = map.getCenter();
        map.setCenter([c.lng + dt * 0.0025, c.lat]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      map.off("mousedown", stop);
      map.off("touchstart", stop);
      map.off("wheel", stop);
    };
  }, [map, ready]);

  // Size the globe to its box: radius ≈ 44% of the shorter side (globe radius in px ≈ 81.5 × 2^zoom).
  useEffect(() => {
    if (!map || !ready) return;
    const fit = () => {
      const el = map.getContainer();
      const side = Math.min(el.clientWidth, el.clientHeight);
      if (side > 0 && !focus) map.setZoom(Math.max(0.5, Math.log2((0.44 * side) / 81.5)));
    };
    fit();
    // Soft blue atmosphere around the globe (MapLibre v5 sky spec).
    try {
      map.setSky(
        (theme === "dark"
          ? { "sky-color": "#07070c", "horizon-color": "#ff6a2b", "fog-color": "#6d4bff", "sky-horizon-blend": 0.6, "atmosphere-blend": 1 }
          : { "sky-color": "#fbf7f0", "horizon-color": "#ffd2b8", "fog-color": "#ffffff", "sky-horizon-blend": 0.5, "atmosphere-blend": 1 }) as never,
      );
    } catch {}
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ready, theme]);

  // Arcs + photo pins.
  useEffect(() => {
    if (!map || !ready) return;
    let cancelled = false;
    void import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelled) return;
      // Solid dark-green flight arcs from home to each trip, drawn in on load.
      const lines = origin ? pins.map((p) => flightArc(origin, p)) : [];
      const frame = (f: number): GeoJSON.FeatureCollection => ({
        type: "FeatureCollection",
        features: lines.map((coords) => ({
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: coords.slice(0, Math.max(2, Math.round(coords.length * f))) },
        })),
      });
      setGeoJSON(map, "arcs", frame(0));
      if (!map.getLayer("arcs")) {
        map.addLayer({
          id: "arcs-glow",
          type: "line",
          source: "arcs",
          paint: { "line-color": "#ffb38a", "line-width": 8, "line-opacity": 0.4, "line-blur": 3 },
          layout: { "line-cap": "round" },
        });
        map.addLayer({
          id: "arcs",
          type: "line",
          source: "arcs",
          paint: { "line-color": "#ff5a1f", "line-width": 2.6 },
          layout: { "line-cap": "round", "line-join": "round" },
        });
      }
      const t0 = performance.now();
      const draw = (t: number) => {
        if (cancelled) return;
        const f = Math.min(1, (t - t0) / 1400);
        setGeoJSON(map, "arcs", frame(1 - (1 - f) ** 3));
        if (f < 1) requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);

      markers.current.forEach((m) => m.remove());
      markers.current = [];

      if (origin) {
        const el = document.createElement("div");
        el.className = "noth-origin";
        // The only label on the globe: where you are.
        let country = "";
        try {
          country = origin.countryCode ? new Intl.DisplayNames(["en"], { type: "region" }).of(origin.countryCode) ?? "" : "";
        } catch {}
        el.innerHTML = `<span></span>${country ? `<b>You're in ${escapeHtml(country)}</b>` : ""}`;
        el.title = origin.label;
        markers.current.push(new maplibregl.Marker({ element: el }).setLngLat([origin.lng, origin.lat]).addTo(map));
      }
      for (const p of pins) {
        const el = document.createElement("button");
        el.className = "noth-photo-pin";
        el.setAttribute("aria-label", p.label);
        el.innerHTML = `${p.photo ? `<img src="${escapeHtml(p.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : `<i></i>`}<b>${escapeHtml(p.label)}</b>`;
        if (p.onClick) el.addEventListener("click", p.onClick);
        markers.current.push(new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([p.lng, p.lat]).addTo(map));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [map, ready, pins, origin]);

  // Fly to the hovered / chosen search result.
  const focusMarker = useRef<Marker | null>(null);
  useEffect(() => {
    if (!map || !ready) return;
    focusMarker.current?.remove();
    if (!focus) return;
    spin.current = false;
    map.flyTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ?? 4.2, speed: 1.4, curve: 1.5, essential: true });
    void import("maplibre-gl").then(({ default: maplibregl }) => {
      const el = document.createElement("div");
      el.className = "noth-focus";
      el.innerHTML = `<span></span><b>${escapeHtml(focus.label)}</b>`;
      focusMarker.current = new maplibregl.Marker({ element: el }).setLngLat([focus.lng, focus.lat]).addTo(map);
    });
  }, [map, ready, focus]);

  return <div ref={ref} className={className} aria-label="Interactive globe" role="region" />;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
