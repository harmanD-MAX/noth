/** Date + money helpers. Dates are plain YYYY-MM-DD (trip-local), never shifted by TZ. */

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayISO(): string {
  const now = new Date();
  return toISODate(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toISODate(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000);
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dowFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

export function fmtDay(iso: string): string {
  return dayFmt.format(parseISODate(iso));
}
export function fmtDow(iso: string): string {
  return dowFmt.format(parseISODate(iso));
}

export function fmtRange(start: string, end: string): string {
  const s = parseISODate(start);
  const e = parseISODate(end);
  if (s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${s.getUTCDate()}–${dayFmt.format(e)}`;
  }
  return `${fmtDay(start)} – ${fmtDay(end)}`;
}

/** "in 12d", "today", "day 3 of 5", "ended" */
export function countdown(start: string, end: string, today = todayISO()): { label: string; tone: "upcoming" | "live" | "past" } {
  const toStart = daysBetween(today, start);
  if (toStart > 0) return { label: toStart === 1 ? "tomorrow" : `in ${toStart}d`, tone: "upcoming" };
  const toEnd = daysBetween(today, end);
  if (toEnd >= 0) {
    const day = -toStart + 1;
    return { label: `day ${day}/${daysBetween(start, end) + 1}`, tone: "live" };
  }
  return { label: "ended", tone: "past" };
}

export function fmtMoney(amount: number, currency: string, opts: { compact?: boolean } = {}): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
    notation: opts.compact ? "compact" : "standard",
  }).format(amount);
}
