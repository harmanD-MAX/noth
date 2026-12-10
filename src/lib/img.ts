/**
 * Wikimedia serves fixed thumbnail widths (cached at the edge). Asking for a standard width is
 * fast; huge originals are slow. Rewrite any Commons thumb URL to the width we actually need.
 */
const STEPS = [120, 250, 330, 500, 960, 1280, 1920] as const;

export function wm(url: string | undefined, width: number): string | undefined {
  if (!url) return url;
  const w = STEPS.find((s) => s >= width) ?? 1920;
  const u = url.replace("://thumb.wikimedia.org/", "://upload.wikimedia.org/");
  if (/\/thumb\/.+\/\d+px-[^/]+$/.test(u)) return u.replace(/\/\d+px-([^/]+)$/, `/${w}px-$1`);
  // Special:FilePath?width=… (Wikidata images)
  if (/Special:FilePath/.test(u)) return u.replace(/([?&])width=\d+/, `$1width=${w}`).replace(/^(?!.*width=)(.*)$/, `$1?width=${w}`);
  return u;
}

/* Tiny MD5 (Wikimedia's upload paths use the file name's md5), so the browser can build direct URLs. */
function md5(str: string): string {
  const bytes = new TextEncoder().encode(str);
  const n = (((bytes.length + 8) >> 6) + 1) * 16;
  const w = new Array<number>(n).fill(0);
  bytes.forEach((b, i) => (w[i >> 2]! |= b << ((i % 4) * 8)));
  w[bytes.length >> 2]! |= 0x80 << ((bytes.length % 4) * 8);
  w[n - 2] = bytes.length * 8;
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let o = 0; o < n; o += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      let f: number;
      let g: number;
      if (r === 0) [f, g] = [(b & c) | (~b & d), i];
      else if (r === 1) [f, g] = [(d & b) | (~d & c), (5 * i + 1) % 16];
      else if (r === 2) [f, g] = [b ^ c ^ d, (3 * i + 5) % 16];
      else [f, g] = [c ^ (b | ~d), (7 * i) % 16];
      const t = d;
      d = c;
      c = b;
      const x = (a + f + K[i]! + w[o + g]!) | 0;
      const s = S[r * 4 + (i % 4)]!;
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      a = t;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map((v) => Array.from({ length: 4 }, (_, i) => ((v >>> (i * 8)) & 0xff).toString(16).padStart(2, "0")).join("")).join("");
}

/**
 * URLs a canvas can draw (CORS-clean): Special:FilePath redirects carry no CORS header, so turn them into
 * direct upload.wikimedia.org links — a thumbnail first, then the original (thumbs wider than it 404).
 */
export function corsUrls(url: string | undefined, width: number): string[] {
  if (!url) return [];
  const m = url.match(/Special:FilePath\/([^?#]+)/);
  if (!m) return [wm(url, width)!];
  const name = decodeURIComponent(m[1]!).replace(/ /g, "_");
  const h = md5(name);
  const enc = encodeURIComponent(name);
  const w = STEPS.find((s) => s >= width) ?? 1920;
  const base = `https://upload.wikimedia.org/wikipedia/commons`;
  const thumb = `${base}/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/${w}px-${enc}${/\.(svg|tiff?)$/i.test(name) ? ".png" : ""}`;
  return [thumb, `${base}/${h[0]}/${h.slice(0, 2)}/${enc}`];
}
