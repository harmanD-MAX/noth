"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { Map as MLMap, MapOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

/**
 * MapLibre GL + OpenFreeMap vector tiles (free, no key, no limits — github.com/hyperknot/openfreemap).
 * Light: "positron" restyled to Noth's canvas. Dark: OpenFreeMap "dark".
 * maplibre-gl is imported lazily so it never runs during SSR.
 */

export const STYLE_LIGHT = "https://tiles.openfreemap.org/styles/positron";
export const STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";
/**
 * Trip map style, best available:
 *  - MapTiler Streets v2 if NEXT_PUBLIC_MAPTILER_KEY is set (free key, 100k map loads/month)
 *  - else OpenFreeMap "Liberty" (free, no key, no limits, Cloudflare-cached so tiles arrive fast
 *    worldwide; colourful, with real 3D buildings). VersaTiles was prettier but its tile host is slow.
 */
const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY;
export function streetStyle(dark: boolean): string {
  if (MAPTILER_KEY) {
    return `https://api.maptiler.com/maps/streets-v2${dark ? "-dark" : ""}/style.json?key=${MAPTILER_KEY}`;
  }
  return dark ? STYLE_DARK : "https://tiles.openfreemap.org/styles/liberty";
}

const FALLBACK_STREET = "https://tiles.openfreemap.org/styles/liberty";

function fallbackStreetStyle(dark: boolean): string {
  return dark ? STYLE_DARK : FALLBACK_STREET;
}

function tune(map: MLMap, dark: boolean) {
  const set = (id: string, prop: string, value: unknown) => {
    if (map.getLayer(id)) {
      try {
        map.setPaintProperty(id, prop as never, value as never);
      } catch {}
    }
  };
  if (!dark) {
    set("background", "background-color", "#FFFFFF");
    set("water", "fill-color", "#BFD5F2");
    set("landcover_wood", "fill-color", "#E3F1E4");
    set("park", "fill-color", "#E3F1E4");
  }
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === "symbol" && /poi/.test(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
  }
}

/**
 * Real Earth for the globe: NASA Blue Marble (shaded relief + ocean bathymetry) via NASA GIBS.
 * Public domain, free, no key. No labels by design.
 */
export const EARTH_STYLE = {
  version: 8 as const,
  sources: {
    earth: {
      type: "raster" as const,
      tiles: [
        "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg",
      ],
      tileSize: 256,
      maxzoom: 8,
      attribution: "Imagery © NASA Blue Marble (GIBS)",
    },
  },
  layers: [
    { id: "bg", type: "background" as const, paint: { "background-color": "#0b2a4a" } },
    { id: "earth", type: "raster" as const, source: "earth", paint: { "raster-saturation": 0.1, "raster-contrast": 0.05 } },
  ],
};

/**
 * Street look: 3D buildings + real terrain relief (AWS open elevation tiles, free), POI clutter hidden.
 */
function enable3d(map: MLMap, dark: boolean) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === "symbol" && /poi/.test(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
  }
  try {
    if (!map.getSource("terrain-dem")) {
      map.addSource("terrain-dem", {
        type: "raster-dem",
        tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
        encoding: "terrarium",
        tileSize: 256,
        // Fewer, coarser elevation tiles: relief still reads in 3D, but the map never waits on them.
        maxzoom: 12,
        attribution: "Elevation © Mapzen, AWS Open Data",
      });
      map.addLayer(
        { id: "hills", type: "hillshade", source: "terrain-dem", paint: { "hillshade-exaggeration": MAPTILER_KEY ? 0.18 : 0.35, "hillshade-shadow-color": "#7b8794" } },
        map.getLayer("building") ? "building" : undefined,
      );
    }
    map.setTerrain({ source: "terrain-dem", exaggeration: 1.2 });
  } catch {}
  if (map.getLayer("building-3d")) map.setPaintProperty("building-3d", "fill-extrusion-opacity", 0.85);
  // MapTiler names its extrusion layer "Building 3D": keep it light grey in daylight, slate in dark mode.
  for (const id of ["Building 3D", "building_3d"]) {
    if (map.getLayer(id)) {
      try {
        map.setPaintProperty(id, "fill-extrusion-color", dark ? "#2a3650" : "#e3e5ea");
        map.setPaintProperty(id, "fill-extrusion-opacity", 0.7);
      } catch {}
    }
  }
  // VersaTiles buildings are flat: extrude them (OSM height if present, else ~3 storeys).
  if (map.getSource("versatiles-shortbread") && !map.getLayer("noth-buildings-3d")) {
    map.addLayer({
      id: "noth-buildings-3d",
      type: "fill-extrusion",
      source: "versatiles-shortbread",
      "source-layer": "buildings",
      minzoom: 14,
      paint: {
        "fill-extrusion-color": dark ? "#2a3650" : "#e7e8ec",
        "fill-extrusion-height": ["coalesce", ["get", "height"], 10],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 0.9],
      },
    });
  }
}

export interface UseMapOptions extends Omit<MapOptions, "container" | "style"> {
  globe?: boolean;
  /** "earth" = real imagery globe (NASA Blue Marble); "street" = colourful 3D streets */
  look?: "earth" | "street";
  dark?: boolean;
}

export function useMap(container: RefObject<HTMLDivElement | null>, options: UseMapOptions) {
  const [map, setMap] = useState<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const optsRef = useRef(options);

  useEffect(() => {
    let disposed = false;
    let instance: MLMap | null = null;
    const el = container.current;
    if (!el) return;

    void import("maplibre-gl").then(({ default: maplibregl }) => {
      if (disposed) return;
      const { globe, look, dark = false, ...rest } = optsRef.current;
      const style = look === "earth" ? EARTH_STYLE : look === "street" ? streetStyle(dark) : dark ? STYLE_DARK : STYLE_LIGHT;
      instance = new maplibregl.Map({
        container: el,
        style,
        attributionControl: { compact: true },
        fadeDuration: 0,
        ...rest,
      });
      // If MapTiler refuses tiles (free quota used up, or key restricted), switch to the free OpenFreeMap style once.
      let fellBack = false;
      instance.on("error", (e: { error?: { status?: number; url?: string } }) => {
        const st = e.error?.status;
        if (fellBack || !instance || typeof style !== "string" || !style.includes("maptiler") || look !== "street") return;
        if ((st === 401 || st === 403 || st === 429) && (e.error?.url ?? "").includes("maptiler")) {
          fellBack = true;
          instance.setStyle(fallbackStreetStyle(dark));
        }
      });
      instance.on("style.load", () => {
        if (!instance) return;
        if (globe) instance.setProjection({ type: "globe" });
        if (look === "street") enable3d(instance, dark);
        else if (look !== "earth") tune(instance, dark);
        setReady(true);
      });
      setMap(instance);
    });

    return () => {
      disposed = true;
      instance?.remove();
      setMap(null);
      setReady(false);
    };
  }, [container]);

  return { map, ready };
}

/** Add or replace a GeoJSON source's data. */
export function setGeoJSON(map: MLMap, id: string, data: GeoJSON.FeatureCollection | GeoJSON.Feature) {
  const src = map.getSource(id) as { setData?: (d: unknown) => void } | undefined;
  if (src?.setData) src.setData(data);
  else map.addSource(id, { type: "geojson", data });
}
