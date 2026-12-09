import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { logClick } from "@/features/data/server/store";
import { resolvePartnerUrl } from "@/features/stays/resolve";

/**
 * Affiliate exit door. Only allowlisted partner hosts; partner ids come from env
 * (never the client); sub_id = `{tripId}_{itemId}` so bookings can be matched back.
 * Unknown hosts → 400 (no open redirect).
 */

type Partner = { hosts: RegExp; tag?: (u: URL, subId: string) => void };

const env = (k: string) => process.env[k]?.trim() || undefined;

/**
 * Only partners with an affiliate programme. Each gets our id from env (set once you're approved);
 * the param names are each programme's documented tracking parameters.
 */
const tagWith =
  (param: string, envKey: string, subParam?: string) =>
  (u: URL, s: string) => {
    const id = env(envKey);
    if (id) u.searchParams.set(param, id);
    if (subParam) u.searchParams.set(subParam, s);
  };

const PARTNERS: Partner[] = [
  // Hotels
  { hosts: /(^|\.)booking\.com$/, tag: tagWith("aid", "BOOKING_AID", "label") },
  { hosts: /(^|\.)agoda\.com$/, tag: tagWith("cid", "AGODA_CID", "tag") },
  { hosts: /(^|\.)trip\.com$/, tag: tagWith("Allianceid", "TRIPCOM_ALLIANCE_ID", "SID") },
  // Flights (+ car hire)
  {
    hosts: /(^|\.)aviasales\.(com|ru)$/,
    tag: (u, s) => {
      const m = env("TRAVELPAYOUTS_MARKER");
      if (m) u.searchParams.set("marker", `${m}.${s}`);
    },
  },
  {
    hosts: /(^|\.)kiwi\.com$/,
    tag: (u, s) => {
      const m = env("TRAVELPAYOUTS_MARKER");
      if (m) u.searchParams.set("affilid", `${m}_${s}`.slice(0, 64));
    },
  },
  // Tickets & tours — Travelpayouts programmes (wrapped below when program ids are set)
  { hosts: /(^|\.)getyourguide\.com$/ },
  { hosts: /(^|\.)viator\.com$/ },
  { hosts: /(^|\.)klook\.com$/ },
  // Car hire — Travelpayouts revenue-share programmes (wrapped below when program ids are set)
  { hosts: /(^|\.)discovercars\.com$/ },
  { hosts: /(^|\.)localrent\.com$/ },
  { hosts: /(^|\.)economybookings\.com$/ },
];

/**
 * Travelpayouts brands are tracked through tp.media with your marker + that programme's id
 * (Travelpayouts dashboard → Programs → Tools). Unset = direct link.
 */
const TP_PROGRAMS: Array<[RegExp, string]> = [
  [/(^|\.)discovercars\.com$/, "TP_P_DISCOVERCARS"],
  [/(^|\.)localrent\.com$/, "TP_P_LOCALRENT"],
  [/(^|\.)economybookings\.com$/, "TP_P_ECONOMYBOOKINGS"],
  [/(^|\.)kiwi\.com$/, "TP_P_KIWI"],
  // Hotels joined through Travelpayouts instead of each brand's own programme (one account, one payout).
  [/(^|\.)booking\.com$/, "TP_P_BOOKING"],
  [/(^|\.)agoda\.com$/, "TP_P_AGODA"],
  [/(^|\.)trip\.com$/, "TP_P_TRIPCOM"],
  [/(^|\.)aviasales\.(com|ru)$/, "TP_P_AVIASALES"],
  [/(^|\.)getyourguide\.com$/, "TP_P_GETYOURGUIDE"],
  [/(^|\.)viator\.com$/, "TP_P_VIATOR"],
  [/(^|\.)klook\.com$/, "TP_P_KLOOK"],
];
function viaTravelpayouts(target: URL, subId: string): string | null {
  const marker = env("TRAVELPAYOUTS_MARKER");
  const prog = TP_PROGRAMS.find(([re]) => re.test(target.hostname));
  const p = prog && env(prog[1]);
  if (!marker || !p) return null;
  return `https://tp.media/r?marker=${encodeURIComponent(`${marker}.${subId}`)}&p=${encodeURIComponent(p)}&u=${encodeURIComponent(target.toString())}`;
}

const Q = z.object({
  u: z.string().url().max(2000),
  sid: z.string().regex(/^[a-z0-9]{8,32}_[A-Za-z0-9:_-]{1,64}$/).optional(),
});

export async function GET(req: NextRequest) {
  const parsed = Q.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  let target: URL;
  try {
    target = new URL(parsed.data.u);
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  if (target.protocol !== "https:") return NextResponse.json({ error: "https_only" }, { status: 400 });

  const partner = PARTNERS.find((p) => p.hosts.test(target.hostname));
  if (!partner) return NextResponse.json({ error: "host_not_allowed" }, { status: 400 });

  target = await resolvePartnerUrl(target);

  const subId = parsed.data.sid ?? "direct";
  const tpUrl = viaTravelpayouts(target, subId);
  if (!tpUrl) partner.tag?.(target, subId);

  // Click log in Postgres → later matched against partner reports by sub_id.
  void logClick(subId, target.hostname);

  return NextResponse.redirect(tpUrl ?? target.toString(), {
    status: 302,
    headers: { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" },
  });
}
