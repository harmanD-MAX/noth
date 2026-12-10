import "server-only";
import { z } from "zod";
import { cached, DAY } from "@/lib/server/cache";
import { fetchJson } from "@/lib/server/http";
import type { DaySeason, SeasonResult, Verdict } from "./types";

/**
 * "Is it a good time to go?" for a place and dates — all free, all labelled as estimates:
 *  - typical weather for those exact days: 10 years of real daily weather (Open-Meteo archive, ERA5);
 *  - seasonal interest: how many people read the place's Wikipedia article each month (a proxy for tourist
 *    season — Banff peaks in July);
 *  - your country's public holidays (Nager.Date; Google's public Indian holiday calendar for India),
 *    plus weekends: domestic spots fill up on long weekends.
 * There is no free live crowd data anywhere, so crowds are a forecast from these signals, with reasons.
 */

const UA = { "User-Agent": "noth/1.0 (trip planner; contact via site)" };

async function fetchText(url: string, opts: { source: string; timeoutMs: number }): Promise<string> {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(opts.timeoutMs) });
  if (!r.ok) throw new Error(`${opts.source}: HTTP ${r.status}`);
  return r.text();
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ---------------- climate: typical weather by day of year ---------------- */

interface Climate {
  tmax: number[]; // index 0..365 = day of year
  tmin: number[];
  rainP: number[]; // share of years with ≥ 2 mm that day (±3 days)
  snowP: number[];
}

const doy = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000);
};

async function climate(lat: number, lng: number): Promise<Climate | null> {
  const la = lat.toFixed(1);
  const ln = lng.toFixed(1); // ~10 km cells: neighbours share the cache
  return cached<Climate | null>(`season:climate:v1:${la},${ln}`, { ttl: 90 * DAY, keep: (v) => v !== null }, async () => {
    const y = new Date().getUTCFullYear() - 1;
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${ln}&start_date=${y - 9}-01-01&end_date=${y}-12-31&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&timezone=auto`;
    const r = await fetchJson(
      url,
      z.object({
        daily: z.object({
          time: z.array(z.string()),
          temperature_2m_max: z.array(z.number().nullable()),
          temperature_2m_min: z.array(z.number().nullable()),
          precipitation_sum: z.array(z.number().nullable()),
          snowfall_sum: z.array(z.number().nullable()),
        }),
      }),
      { source: "open-meteo", timeoutMs: 20_000 },
    ).catch(() => null);
    if (!r) return null;
    const N = 366;
    const acc = { tmax: new Array(N).fill(0), tmin: new Array(N).fill(0), rain: new Array(N).fill(0), snow: new Array(N).fill(0), n: new Array(N).fill(0) };
    const d = r.daily;
    for (let i = 0; i < d.time.length; i++) {
      const k = Math.min(365, doy(d.time[i]!));
      // smooth over ±3 days so one odd year doesn't dominate
      for (let o = -3; o <= 3; o++) {
        const j = (k + o + N) % N;
        acc.tmax[j] += d.temperature_2m_max[i] ?? 0;
        acc.tmin[j] += d.temperature_2m_min[i] ?? 0;
        acc.rain[j] += (d.precipitation_sum[i] ?? 0) >= 2 ? 1 : 0;
        acc.snow[j] += (d.snowfall_sum[i] ?? 0) >= 1 ? 1 : 0;
        acc.n[j] += 1;
      }
    }
    const r1 = (x: number) => Math.round(x * 10) / 10;
    return {
      tmax: acc.tmax.map((v, i) => r1(v / (acc.n[i] || 1))),
      tmin: acc.tmin.map((v, i) => r1(v / (acc.n[i] || 1))),
      rainP: acc.rain.map((v, i) => Math.round((v / (acc.n[i] || 1)) * 100) / 100),
      snowP: acc.snow.map((v, i) => Math.round((v / (acc.n[i] || 1)) * 100) / 100),
    };
  });
}

/* ---------------- seasonal interest: Wikipedia readership by month ---------------- */

async function wikiTitle(qid?: string, name?: string): Promise<string | null> {
  if (qid && /^Q\d+$/.test(qid)) {
    const t = await cached<string | null>(`season:title:v1:${qid}`, { ttl: 180 * DAY, keep: (v) => v !== null }, async () => {
      const r = await fetchJson(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks&sitefilter=enwiki&format=json`,
        z.object({ entities: z.record(z.object({ sitelinks: z.record(z.object({ title: z.string() })).optional() })) }),
        { source: "wikidata", timeoutMs: 8000, init: { headers: UA } },
      ).catch(() => null);
      return r?.entities[qid]?.sitelinks?.enwiki?.title ?? null;
    });
    if (t) return t;
  }
  return name ?? null;
}

/** 12 numbers, 1.0 = an average month. Null if the article can't be found. */
async function interest(qid?: string, name?: string): Promise<number[] | null> {
  const title = await wikiTitle(qid, name);
  if (!title) return null;
  return cached<number[] | null>(`season:interest:v1:${title}`, { ttl: 30 * DAY, keep: (v) => v !== null }, async () => {
    const y = new Date().getUTCFullYear() - 1;
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(title.replace(/ /g, "_"))}/monthly/${y - 2}010100/${y}123100`;
    const r = await fetchJson(url, z.object({ items: z.array(z.object({ timestamp: z.string(), views: z.number() })) }), {
      source: "wikimedia",
      timeoutMs: 8000,
      init: { headers: UA },
    }).catch(() => null);
    if (!r || r.items.length < 12) return null;
    const by = Array.from({ length: 12 }, () => [] as number[]);
    for (const it of r.items) by[Number(it.timestamp.slice(4, 6)) - 1]!.push(it.views);
    const avg = by.map((v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0));
    const mean = avg.reduce((a, b) => a + b, 0) / 12 || 1;
    return avg.map((v) => Math.round((v / mean) * 100) / 100);
  });
}

/* ---------------- public holidays ---------------- */

/** Countries Nager.Date doesn't cover, read from Google's public holiday calendars instead. */
const GOOGLE_CAL: Record<string, string> = { IN: "en.indian", PK: "en.pk", LK: "en.lk", NP: "en.np", BD: "en.bd", AE: "en.ae", SA: "en.saudiarabian", TH: "en.th", MY: "en.malaysia", PH: "en.philippines", VN: "en.vietnamese", ID: "en.indonesian" };

async function holidays(cc: string): Promise<Record<string, string>> {
  return cached<Record<string, string>>(`season:holidays:v1:${cc}`, { ttl: 30 * DAY, keep: (v) => !!v && Object.keys(v).length > 0 }, async () => {
    const out: Record<string, string> = {};
    const y = new Date().getUTCFullYear();
    for (const year of [y, y + 1]) {
      const r = await fetchJson(
        `https://date.nager.at/api/v3/PublicHolidays/${year}/${cc}`,
        z.array(z.object({ date: z.string(), localName: z.string(), name: z.string(), global: z.boolean().optional() })),
        { source: "nager", timeoutMs: 8000 },
      ).catch(() => []);
      for (const h of r) if (h.global !== false) out[h.date] = h.name;
    }
    if (!Object.keys(out).length && GOOGLE_CAL[cc]) {
      const ics = await fetchText(`https://calendar.google.com/calendar/ical/${GOOGLE_CAL[cc]}%23holiday%40group.v.calendar.google.com/public/basic.ics`, {
        source: "google-calendar",
        timeoutMs: 10_000,
      }).catch(() => "");
      for (const ev of ics.replace(/\r\n /g, "").split("BEGIN:VEVENT").slice(1)) {
        if (!/DESCRIPTION:Public holiday/.test(ev)) continue; // skip minor observances
        const dt = /DTSTART;VALUE=DATE:(\d{4})(\d{2})(\d{2})/.exec(ev);
        const name = /SUMMARY:(.*)/.exec(ev)?.[1]?.trim();
        if (dt && name && Number(dt[1]) >= y) out[`${dt[1]}-${dt[2]}-${dt[3]}`] = name.replace(/\\,/g, ",");
      }
    }
    return out;
  });
}

/* ---------------- put it together ---------------- */

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function verdictFor(tmax: number, rain: number, snow: number): Verdict {
  if (snow >= 0.2 && tmax < 4) return { label: "Snow season", emoji: "❄️", tone: "info" };
  if (rain >= 0.5) return { label: "Rainy season", emoji: "🌧️", tone: "warn" };
  if (tmax >= 35) return { label: "Very hot", emoji: "🥵", tone: "warn" };
  if (tmax <= 5) return { label: "Cold", emoji: "🥶", tone: "warn" };
  if (tmax >= 12 && tmax <= 30 && rain < 0.35) return { label: "Great time", emoji: "☀️", tone: "ok" };
  return { label: "Okay time", emoji: "🌤️", tone: "neutral" };
}

export async function season(q: {
  lat?: number;
  lng?: number;
  cc: string;
  qid?: string;
  name?: string;
  from: string;
  to: string;
}): Promise<SeasonResult> {
  const [clim, inter, hol] = await Promise.all([
    q.lat !== undefined && q.lng !== undefined ? climate(q.lat, q.lng) : Promise.resolve(null),
    q.qid || q.name ? interest(q.qid, q.name).catch(() => null) : Promise.resolve(null),
    holidays(q.cc.toUpperCase()).catch(() => ({}) as Record<string, string>),
  ]);

  const days: DaySeason[] = [];
  for (let d = q.from, i = 0; d <= q.to && i < 400; d = addDays(d, 1), i++) {
    const k = Math.min(365, doy(d));
    const month = Number(d.slice(5, 7)) - 1;
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    const holiday = (hol as Record<string, string>)[d];
    const nearHoliday = !holiday && ((hol as Record<string, string>)[addDays(d, -1)] || (hol as Record<string, string>)[addDays(d, 1)]);
    let s = 1 + (inter ? (inter[month]! - 1) * 1.2 : 0);
    if (holiday) s += 0.5;
    else if (nearHoliday) s += 0.3;
    if (dow === 0 || dow === 6) s += 0.2;
    days.push({
      date: d,
      crowd: s < 0.95 ? 0 : s < 1.3 ? 1 : 2,
      holiday: holiday ?? undefined,
      tmax: clim ? Math.round(clim.tmax[k]!) : undefined,
      tmin: clim ? Math.round(clim.tmin[k]!) : undefined,
      rainP: clim ? clim.rainP[k] : undefined,
      snowP: clim ? clim.snowP[k] : undefined,
    });
  }

  // Range summary (for a trip's dates).
  const n = days.length || 1;
  const avg = (f: (x: DaySeason) => number | undefined) => {
    const v = days.map(f).filter((x): x is number => typeof x === "number");
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
  };
  const tmax = avg((x) => x.tmax);
  const rain = avg((x) => x.rainP) ?? 0;
  const snow = avg((x) => x.snowP) ?? 0;
  const crowdAvg = days.reduce((a, x) => a + x.crowd, 0) / n;
  const reasons: string[] = [];
  const month = Number(q.from.slice(5, 7)) - 1;
  if (inter) {
    if (inter[month]! >= 1.2) reasons.push(`Peak season (${MONTHS[month]})`);
    else if (inter[month]! <= 0.85) reasons.push(`Off-season (${MONTHS[month]})`);
  }
  const hols = [...new Set(days.filter((x) => x.holiday).map((x) => x.holiday!))];
  if (hols.length) reasons.push(hols.slice(0, 2).join(", "));
  if (days.some((x) => [0, 6].includes(new Date(`${x.date}T00:00:00Z`).getUTCDay())) && n <= 4) reasons.push("Weekend");

  // Best months: comfortable weather and not the very busiest.
  let best: string[] = [];
  if (clim) {
    const score = MONTHS.map((_, m) => {
      const ks = Array.from({ length: 30 }, (_, i) => Math.min(365, m * 30.4 + i)).map(Math.round);
      const t = ks.reduce((a, k) => a + clim.tmax[k]!, 0) / ks.length;
      const r = ks.reduce((a, k) => a + clim.rainP[k]!, 0) / ks.length;
      const comfort = -Math.abs(t - 23) / 6 - r * 3;
      return comfort - (inter ? Math.max(0, inter[m]! - 1.15) : 0);
    });
    best = score
      .map((s, m) => ({ s, m }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 3)
      .sort((a, b) => a.m - b.m)
      .map((x) => MONTHS[x.m]!);
  }

  return {
    days,
    summary: {
      tmax: tmax !== undefined ? Math.round(tmax) : undefined,
      tmin: avg((x) => x.tmin) !== undefined ? Math.round(avg((x) => x.tmin)!) : undefined,
      rainyDays: Math.round(rain * n),
      verdict: tmax !== undefined ? verdictFor(tmax, rain, snow) : undefined,
      crowd: crowdAvg < 0.6 ? 0 : crowdAvg < 1.4 ? 1 : 2,
      reasons,
      bestMonths: best,
    },
    sources: { weather: !!clim, interest: !!inter, holidays: Object.keys(hol).length > 0 },
  };
}
