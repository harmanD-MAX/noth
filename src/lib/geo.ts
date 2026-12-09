/** Pure geo helpers shared by client + server. */

export interface LatLng {
  lat: number;
  lng: number;
}

const R = 6371; // km

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function centroid(points: LatLng[]): LatLng {
  if (!points.length) return { lat: 0, lng: 0 };
  let lat = 0;
  let lng = 0;
  for (const p of points) {
    lat += p.lat;
    lng += p.lng;
  }
  return { lat: lat / points.length, lng: lng / points.length };
}

/**
 * Door-to-door minutes for a leg. Deterministic model:
 *  ≤ 1.8 km → walk at 4.6 km/h on a 1.25 detour factor
 *  else     → ride at 22 km/h urban average + 6 min pickup/parking
 */
export function legMinutes(km: number): { minutes: number; mode: "walk" | "ride" } {
  if (km <= 1.8) return { minutes: Math.max(1, Math.round(((km * 1.25) / 4.6) * 60)), mode: "walk" };
  // City part at 22 km/h; beyond 15 km, roads wind (detour ×1.6) at ~40 km/h. Replaced by OSRM in the UI.
  const city = Math.min(km, 15);
  const open = Math.max(0, km - 15);
  return { minutes: Math.round(((city * 1.3) / 22) * 60 + ((open * 1.6) / 40) * 60 + 6), mode: "ride" };
}

/** [west, south, east, north] */
export type BBox = [number, number, number, number];

export function bboxOf(points: LatLng[], padKm = 0): BBox {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of points) {
    w = Math.min(w, p.lng);
    e = Math.max(e, p.lng);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  const dLat = padKm / 111;
  const dLng = padKm / (111 * Math.cos(((s + n) / 2) * (Math.PI / 180)) || 1);
  return [w - dLng, s - dLat, e + dLng, n + dLat];
}

/** Great-circle arc between two points as [lng, lat] pairs (for flight arcs on the globe). */
export function greatCircle(a: LatLng, b: LatLng, steps = 96): Array<[number, number]> {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const φ1 = toRad(a.lat), λ1 = toRad(a.lng), φ2 = toRad(b.lat), λ2 = toRad(b.lng);
  const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
  if (d === 0) return [[a.lng, a.lat]];
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);
    out.push([toDeg(Math.atan2(y, x)), toDeg(Math.atan2(z, Math.sqrt(x * x + y * y)))]);
  }
  // Unwrap longitudes so the line doesn't jump across the antimeridian.
  for (let i = 1; i < out.length; i++) {
    while (out[i]![0] - out[i - 1]![0] > 180) out[i]![0] -= 360;
    while (out[i]![0] - out[i - 1]![0] < -180) out[i]![0] += 360;
  }
  return out;
}

/**
 * A flight-path arc: the great circle, bowed sideways so even short hops (Delhi → Leh) read as a flight,
 * not a straight ruler line. Bow ∝ distance, always to the same side.
 */
export function flightArc(a: LatLng, b: LatLng, steps = 120): Array<[number, number]> {
  const pts = greatCircle(a, b, steps);
  if (pts.length < 3) return pts;
  const [x0, y0] = pts[0]!;
  const [x1, y1] = pts[pts.length - 1]!;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bow = Math.min(12, len * 0.18);
  return pts.map(([x, y], i) => {
    const t = i / (pts.length - 1);
    const k = Math.sin(Math.PI * t) * bow;
    return [x + nx * k, y + ny * k];
  });
}
