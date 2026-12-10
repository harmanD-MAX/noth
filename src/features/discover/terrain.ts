import "server-only";
import { inflateSync } from "node:zlib";
import { cached, DAY } from "@/lib/server/cache";

/**
 * Terrain relief from the open AWS "Terrarium" elevation tiles (Mapzen / AWS Open Data — free, no key, no
 * rate limit; the trip map already uses them for hill shading). One zoom-9 tile covers ~80 km, so a single
 * download measures every place in that area. Elevation = R·256 + G + B/256 − 32768 (metres).
 */

const Z = 9;
const SIZE = 256;

/** Minimal PNG decoder for 8-bit RGB/RGBA, non-interlaced (exactly what Terrarium tiles are). */
function decodePng(buf: Buffer): { width: number; height: number; channels: number; data: Uint8Array } | null {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  let off = 8;
  let width = 0;
  let height = 0;
  let channels = 3;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const color = body[9];
      if (depth !== 8 || body[12] !== 0) return null; // 8-bit, not interlaced
      channels = color === 2 ? 3 : color === 6 ? 4 : 0;
      if (!channels) return null;
    } else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[dst + x - channels]! : 0;
      const b = y > 0 ? out[dst - stride + x]! : 0;
      const c = x >= channels && y > 0 ? out[dst - stride + x - channels]! : 0;
      const v = raw[src + x]!;
      let p: number;
      if (f === 0) p = v;
      else if (f === 1) p = v + a;
      else if (f === 2) p = v + b;
      else if (f === 3) p = v + ((a + b) >> 1);
      else {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[dst + x] = p & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

const tileXY = (lat: number, lng: number) => {
  const n = 2 ** Z;
  const x = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { x, y };
};

/** One tile's elevation grid (metres), cached on disk for a long time — terrain doesn't change. */
async function tile(tx: number, ty: number): Promise<Int16Array | null> {
  return cached<number[] | null>(`terrain:z${Z}:v1:${tx}:${ty}`, { ttl: 365 * DAY, keep: (v) => v !== null }, async () => {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!r?.ok) return null;
    const png = decodePng(Buffer.from(await r.arrayBuffer()));
    if (!png || png.width !== SIZE) return null;
    // Store a 64×64 grid (every 4th pixel, ~1.2 km) — plenty for relief, and small on disk.
    const out: number[] = [];
    for (let y = 0; y < SIZE; y += 4)
      for (let x = 0; x < SIZE; x += 4) {
        const i = (y * SIZE + x) * png.channels;
        out.push(Math.round(png.data[i]! * 256 + png.data[i + 1]! + png.data[i + 2]! / 256 - 32768));
      }
    return out;
  }).then((v) => (v ? Int16Array.from(v) : null));
}

/**
 * Relief (max − min elevation within ~8 km) for each place. null where tiles couldn't be fetched.
 * Places sharing a tile share one download.
 */
export async function reliefOf(places: Array<{ lat: number; lng: number }>): Promise<{ relief: Array<number | null>; ok: boolean }> {
  const G = 64; // grid cells per tile side
  const relief: Array<number | null> = places.map(() => null);
  const byTile = new Map<string, number[]>();
  places.forEach((p, i) => {
    const { x, y } = tileXY(p.lat, p.lng);
    const k = `${Math.floor(x)}:${Math.floor(y)}`;
    if (!byTile.has(k)) byTile.set(k, []);
    byTile.get(k)!.push(i);
  });
  let failed = 0;
  const keys = [...byTile.keys()];
  for (let s = 0; s < keys.length; s += 6) {
    await Promise.all(
      keys.slice(s, s + 6).map(async (k) => {
        const [tx, ty] = k.split(":").map(Number) as [number, number];
        const grid = await tile(tx, ty);
        const idx = byTile.get(k)!;
        if (!grid) {
          failed += idx.length;
          return;
        }
        for (const i of idx) {
          const p = places[i]!;
          const { x, y } = tileXY(p.lat, p.lng);
          const gx = (x - tx) * G;
          const gy = (y - ty) * G;
          // metres per grid cell at this latitude
          const mpc = ((40_075_016 * Math.cos((p.lat * Math.PI) / 180)) / 2 ** Z / SIZE) * (SIZE / G);
          const rad = Math.max(2, Math.round(8000 / mpc));
          let lo = Infinity;
          let hi = -Infinity;
          for (let yy = Math.max(0, Math.floor(gy) - rad); yy <= Math.min(G - 1, Math.floor(gy) + rad); yy++)
            for (let xx = Math.max(0, Math.floor(gx) - rad); xx <= Math.min(G - 1, Math.floor(gx) + rad); xx++) {
              if ((xx - gx) ** 2 + (yy - gy) ** 2 > rad * rad) continue;
              const v = grid[yy * G + xx]!;
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          relief[i] = Number.isFinite(lo) ? Math.max(0, hi - Math.max(lo, -50)) : null;
        }
      }),
    );
  }
  return { relief, ok: places.length === 0 || failed / places.length < 0.2 };
}
