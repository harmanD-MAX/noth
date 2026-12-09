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
