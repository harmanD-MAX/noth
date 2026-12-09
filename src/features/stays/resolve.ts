import "server-only";
import { z } from "zod";
import { HOUR, cached } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";
import { placeQuery } from "@/features/stays/links";

const AgodaSuggestItem = z.object({
  IsHotel: z.boolean().optional(),
  IsDefault: z.boolean().optional(),
  CityId: z.number().optional(),
  Name: z.string().nullable().optional(),
  CityName: z.string().nullable().optional(),
  ResultUrl: z.string().nullable().optional(),
  DisplayNames: z
    .object({
      Name: z.string().nullable().optional(),
      GeoHierarchyName: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const AgodaSuggestRes = z.object({
  ViewModelList: z.array(AgodaSuggestItem).optional(),
});

type SuggestItem = z.infer<typeof AgodaSuggestItem>;

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function addDaysISO(checkIn: string, losStr: string | null): string | null {
  const los = Number(losStr);
  const ts = Date.parse(`${checkIn}T00:00:00Z`);
  if (!Number.isFinite(ts) || !Number.isFinite(los) || los < 1 || los > 60) return null;
  return new Date(ts + Math.round(los) * 86_400_000).toISOString().slice(0, 10);
}

/** Pick the best hotel (or city) ResultUrl from Agoda's suggest payload. */
export function pickAgodaResult(list: SuggestItem[], hotel: string, city: string, allowCityFallback = true): string | null {
  const wantCity = norm(city);
  const wantHotel = norm(hotel);
  const hotels = list.filter((x) => x.IsHotel && x.ResultUrl?.startsWith("/search?"));

  if (hotels.length) {
    const scored = hotels.map((x) => {
      const name = norm(x.DisplayNames?.Name ?? x.Name ?? "");
      const place = norm(`${x.CityName ?? ""} ${x.DisplayNames?.GeoHierarchyName ?? ""}`);
      let score = 0;
      if (wantCity && place.includes(wantCity)) score += 4;
      if (wantHotel && (name === wantHotel || name.includes(wantHotel) || wantHotel.includes(name))) score += 4;
      return { url: x.ResultUrl!, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0]!.url;
  }

  if (!allowCityFallback) return null;
  const cityHit = list.find(
    (x) => !x.IsDefault && (x.CityId ?? 0) > 0 && x.ResultUrl?.startsWith("/search?") && x.ResultUrl.includes("city="),
  );
  return cityHit?.ResultUrl ?? null;
}

async function fetchAgodaSuggest(searchText: string): Promise<SuggestItem[]> {
  const key = `agoda:suggest:v1:${norm(searchText)}`;
  return cached(
    key,
    { ttl: 12 * HOUR, keep: (v) => Array.isArray(v) && v.length > 0 },
    async () => {
      const url = `https://www.agoda.com/api/cronos/search/GetUnifiedSuggestResult/3/1/1/0/en-us/?searchText=${encodeURIComponent(searchText)}`;
      const res = await fetchJson(url, AgodaSuggestRes, {
        source: "agoda",
        timeoutMs: 3_500,
        init: { headers: { Accept: "application/json" } },
      }).catch(() => null);
      return res?.ViewModelList ?? [];
    },
  );
}

/**
 * Resolve Agoda `/search?textToSearch=...` links to a real `/search?hotel=...&asq=...` URL so Agoda
 * lands on the property page with dates/guests intact instead of bouncing to the blank homepage.
 */
async function resolveAgodaUrl(target: URL): Promise<URL> {
  if (target.pathname !== "/search") return target;
  if (target.searchParams.has("hotel") && target.searchParams.has("asq")) return target;

  const hotel = target.searchParams.get("hotel")?.trim() ?? "";
  const city = target.searchParams.get("city")?.trim() ?? "";
  const textToSearch = target.searchParams.get("textToSearch")?.trim() ?? "";
  const primaryQuery = hotel ? placeQuery(hotel, city) : textToSearch;
  if (!primaryQuery) return target;

  let resultPath = pickAgodaResult(await fetchAgodaSuggest(primaryQuery), hotel || textToSearch, city, !city);
  if (!resultPath && city) {
    resultPath = pickAgodaResult(await fetchAgodaSuggest(city), "", city, true);
  }

  if (!resultPath) {
    const clean = new URL(target.toString());
    clean.searchParams.delete("hotel");
    clean.searchParams.delete("city");
    clean.searchParams.delete("checkOut");
    return clean;
  }

  let resolved: URL;
  try {
    resolved = new URL(resultPath, "https://www.agoda.com");
  } catch {
    return target;
  }
  if (resolved.protocol !== "https:" || !/(^|\.)agoda\.com$/.test(resolved.hostname)) return target;

  const checkIn = target.searchParams.get("checkIn");
  const los = target.searchParams.get("los");
  const checkOut = target.searchParams.get("checkOut") ?? (checkIn ? addDaysISO(checkIn, los) : null);
  for (const [k, v] of [
    ["checkIn", checkIn],
    ["checkOut", checkOut],
    ["los", los],
    ["rooms", target.searchParams.get("rooms")],
    ["adults", target.searchParams.get("adults")],
    ["children", target.searchParams.get("children")],
  ] as const) {
    if (v) resolved.searchParams.set(k, v);
  }
  return resolved;
}

/**
 * Upgrade partner search links that require an upstream numeric id / session token (currently Agoda)
 * just before /api/out redirects or wraps them for affiliate tracking.
 */
export async function resolvePartnerUrl(target: URL): Promise<URL> {
  if (/(^|\.)agoda\.com$/.test(target.hostname)) {
    return resolveAgodaUrl(target);
  }
  return target;
}
