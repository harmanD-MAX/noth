import "server-only";
import { createHmac } from "node:crypto";
import { customAlphabet } from "nanoid";
import { serverEnv } from "@/lib/env";
import { withDb } from "@/lib/server/db";
import { Trip } from "@/features/trips/schema";
import { DeckOption, DeckParams, type DeckView, type PromoterStats } from "./types";
import { bestDates, windowDays } from "./availability";

const newId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 10);

/** Short, stable, non-reversible promoter code for a device (goes in share links as ?ref=). */
export function refCode(did: string): string {
  return createHmac("sha256", serverEnv().NOTH_SECRET).update(`ref:${did}`).digest("base64url").replace(/[-_]/g, "").slice(0, 8).toLowerCase();
}

/* ---------------- view-only shared trips ---------------- */

/** Upsert the owner's snapshot. Only the creator that first shared a trip can update it. */
export async function shareTrip(
  owner: string,
  trip: unknown,
  creatorName: string | null = null,
): Promise<{ id: string; ref: string } | null | "forbidden"> {
  const t = Trip.parse(trip);
  // Strip what a viewer shouldn't get: device id and personal booking details.
  const snapshot = { ...t, ownerDeviceId: "shared-view", bookings: t.bookings.map((b) => ({ ...b, priceUsd: undefined })) };
  const ref = refCode(owner);
  return withDb(async (s) => {
    const rows = await s<{ owner: string }[]>`SELECT owner FROM shared_trips WHERE id = ${t.id}`;
    if (rows[0] && rows[0].owner !== owner) return "forbidden" as const;
    if (!rows[0]) {
      // One account/device can publish a generous but finite number of trips (stops database-filling scripts).
      const n = await s<{ n: number }[]>`SELECT count(*)::int AS n FROM shared_trips WHERE owner = ${owner}`;
      if ((n[0]?.n ?? 0) >= 300) return "forbidden" as const;
    }
    await s`INSERT INTO shared_trips (id, owner, ref, trip, creator_name) VALUES (${t.id}, ${owner}, ${ref}, ${s.json(snapshot as never)}, ${creatorName})
            ON CONFLICT (id) DO UPDATE SET
              trip = EXCLUDED.trip,
              creator_name = COALESCE(EXCLUDED.creator_name, shared_trips.creator_name),
              updated_at = now()`;
    return { id: t.id, ref };
  });
}

export async function getSharedTrip(id: string): Promise<{ trip: Trip; ref: string; views: number; creatorName: string | null } | "missing" | null> {
  return withDb(async (s) => {
    const rows = await s<{ trip: unknown; ref: string; views: number; creator_name: string | null }[]>`
      UPDATE shared_trips SET views = views + 1 WHERE id = ${id} RETURNING trip, ref, views, creator_name`;
    if (!rows[0]) return "missing" as const;
    const parsed = Trip.safeParse({ ...(rows[0].trip as object), ownerDeviceId: "shared-view" });
    return parsed.success
      ? { trip: parsed.data, ref: rows[0].ref, views: rows[0].views, creatorName: rows[0].creator_name ?? null }
      : ("missing" as const);
  });
}

/* ---------------- squad decks ---------------- */

export async function createDeck(
  owner: string,
  title: string,
  options: DeckOption[],
  params: DeckParams,
  hours: number,
): Promise<{ ok: true; id: string } | { ok: false; reason: "limit" } | null> {
  const id = newId();
  return withDb(async (s) => {
    const n = await s<{ n: number }[]>`SELECT count(*)::int AS n FROM decks WHERE owner = ${owner} AND created_at > now() - interval '1 day'`;
    if ((n[0]?.n ?? 0) >= 20) return { ok: false as const, reason: "limit" as const }; // 20 group votes a day per device is plenty
    await s`INSERT INTO decks (id, owner, ref, title, options, params, closes_at)
            VALUES (${id}, ${owner}, ${refCode(owner)}, ${title}, ${s.json(options as never)}, ${s.json(params as never)}, now() + make_interval(hours => ${hours}))`;
    return { ok: true as const, id };
  });
}

export async function getDeck(id: string, viewer: string | null): Promise<DeckView | "missing" | null> {
  return withDb(async (s) => {
    const rows = await s<
      { id: string; owner: string; ref: string; title: string; options: unknown; params: unknown; closes_at: Date; closed: boolean; winner: number | null; trip_id: string | null }[]
    >`SELECT id, owner, ref, title, options, params, closes_at, closed, winner, trip_id FROM decks WHERE id = ${id}`;
    const d = rows[0];
    if (!d) return "missing" as const;
    const options = DeckOption.array().parse(d.options);
    const votes = await s<{ voter: string; option: number; vote: number; emoji: string | null; nick: string | null }[]>`
      SELECT voter, option, vote, emoji, nick FROM deck_votes WHERE deck_id = ${id}`;
    const voters = new Set(votes.map((v) => v.voter));
    const tally = options.map((_, i) => {
      const mine = votes.filter((v) => v.option === i);
      const emojis: Record<string, number> = {};
      for (const v of mine) if (v.emoji) emojis[v.emoji] = (emojis[v.emoji] ?? 0) + 1;
      return {
        yes: mine.filter((v) => v.vote > 0).length,
        no: mine.filter((v) => v.vote < 0).length,
        superlikes: mine.filter((v) => v.vote > 1).length,
        emojis,
      };
    });
    const answers = await s<{ voter: string; kind: string; value: unknown; nick: string | null }[]>`
      SELECT voter, kind, value, nick FROM deck_answers WHERE deck_id = ${id}`;
    const params = DeckParams.parse(d.params);
    // Availability mode: members mark free days; the trip takes the earliest stretch everyone can make.
    let avail: DeckView["avail"] = null;
    if (params.window && params.windowStart && params.windowEnd && params.nights) {
      const rowsA = answers
        .filter((a) => a.kind === "avail")
        .map((a) => ({ voter: a.voter, nick: a.nick, days: (a.value as string[]).filter((d) => d >= params.windowStart! && d <= params.windowEnd!) }));
      const dayCounts: Record<string, number> = {};
      for (const r of rowsA) for (const d of r.days) dayCounts[d] = (dayCounts[d] ?? 0) + 1;
      const best = bestDates(params.windowStart, params.windowEnd, params.nights, rowsA.map((r) => r.days));
      const span = windowDays(best.startDate, best.endDate);
      avail = {
        windowStart: params.windowStart,
        windowEnd: params.windowEnd,
        nights: params.nights,
        dayCounts,
        respondents: rowsA.length,
        mine: viewer ? rowsA.find((r) => r.voter === viewer)?.days ?? null : null,
        best,
        short: rowsA
          .map((r) => ({ nick: r.nick, you: r.voter === viewer, days: span.filter((d) => !r.days.includes(d)).length }))
          .filter((x) => x.days > 0)
          .sort((a, b) => a.days - b.days),
      };
    }
    const dateList = avail
      ? [{ startDate: avail.best.startDate, endDate: avail.best.endDate }]
      : params.dateOptions ?? [{ startDate: params.startDate, endDate: params.endDate }];
    const dateAns = answers.filter((a) => a.kind === "dates");
    const dateOptions = dateList.map((o, i) => ({ ...o, yes: dateAns.filter((a) => (a.value as number[]).includes(i)).length }));
    // Most "works for me"; ties → the earlier (organiser's preferred) option.
    const dates = dateOptions.reduce((b, o, i) => (o.yes > dateOptions[b]!.yes ? i : b), 0);
    const styles = answers.filter((a) => a.kind === "style").map((a) => a.value as { pace: number; budget: number; vibe: number });
    const med = (xs: number[]) => {
      const v = [...xs].sort((a, b) => a - b);
      return v.length ? v[Math.floor((v.length - 1) / 2)]! : 0;
    };
    const style = styles.length
      ? { pace: med(styles.map((x) => x.pace)), budget: med(styles.map((x) => x.budget)), vibe: med(styles.map((x) => x.vibe)), votes: styles.length }
      : { ...params.prefs, votes: 0 };
    const mineA = (k: string) => (viewer ? answers.find((a) => a.voter === viewer && a.kind === k)?.value ?? null : null);
    for (const a of answers) if (a.nick) votes.push({ voter: a.voter, option: -1, vote: 0, emoji: null, nick: a.nick });
    for (const a of answers) voters.add(a.voter);
    const nicks = [...new Set(votes.flatMap((v) => (v.nick ? [v.nick] : [])))].slice(0, 12);
    const closed = d.closed || d.closes_at.getTime() <= Date.now();
    // One destination = nothing to swipe on: it's the pick.
    const lead = options.length === 1 ? 0 : leader(tally);
    return {
      id: d.id,
      title: d.title,
      options,
      params,
      closesAt: d.closes_at.getTime(),
      closed,
      winner: d.winner ?? (closed ? lead : null),
      leader: lead,
      dateOptions,
      dates,
      avail,
      myDates: mineA("dates") as number[] | null,
      style,
      myStyle: mineA("style") as DeckView["myStyle"],
      voters: voters.size,
      nicks,
      tally,
      isOwner: !!viewer && viewer === d.owner,
      myVotes: viewer ? Object.fromEntries(votes.filter((v) => v.voter === viewer && v.option >= 0).map((v) => [v.option, v.vote])) : {},
      ref: d.ref,
      tripId: d.trip_id,
      voted: !!viewer && voters.has(viewer),
    };
  });
}

/** Score: likes count, super-likes count double, passes subtract a little. Ties → earlier card. */
function leader(t: DeckView["tally"]): number | null {
  let best = -1;
  let bestS = -Infinity;
  t.forEach((x, i) => {
    const sc = x.yes + x.superlikes - x.no * 0.25;
    if (sc > bestS) {
      bestS = sc;
      best = i;
    }
  });
  return best >= 0 && t.some((x) => x.yes > 0) ? best : null;
}

export async function castVote(deckId: string, voter: string, option: number, vote: -1 | 1 | 2, emoji: string | null, nick: string | null): Promise<"ok" | "closed" | "missing" | null> {
  return withDb(async (s) => {
    const rows = await s<{ closed: boolean; closes_at: Date; n: number }[]>`
      SELECT closed, closes_at, jsonb_array_length(options) AS n FROM decks WHERE id = ${deckId}`;
    const d = rows[0];
    if (!d || option < 0 || option >= d.n) return "missing" as const;
    if (d.closed || d.closes_at.getTime() <= Date.now()) return "closed" as const;
    await s`INSERT INTO deck_votes (deck_id, voter, option, vote, emoji, nick) VALUES (${deckId}, ${voter}, ${option}, ${vote}, ${emoji}, ${nick})
            ON CONFLICT (deck_id, voter, option) DO UPDATE SET vote = EXCLUDED.vote, emoji = COALESCE(EXCLUDED.emoji, deck_votes.emoji), nick = COALESCE(EXCLUDED.nick, deck_votes.nick), at = now()`;
    return "ok" as const;
  });
}

/** Owner closes voting now; the winner is frozen so everyone sees the same result. */
export async function closeDeck(deckId: string, owner: string): Promise<number | "missing" | "forbidden" | null> {
  const view = await getDeck(deckId, owner);
  if (view === null) return null;
  if (view === "missing") return "missing";
  if (!view.isOwner) return "forbidden";
  const winner = view.winner ?? view.leader ?? 0;
  await withDb((s) => s`UPDATE decks SET closed = true, winner = ${winner} WHERE id = ${deckId}`);
  return winner;
}

/* ---------------- promoters ---------------- */

export async function trackRef(ref: string, visitor: string, kind: "visit" | "vote" | "plan"): Promise<void> {
  if (!/^[a-z0-9]{8}$/.test(ref) || refCode(visitor) === ref) return; // no self-referrals
  await withDb((s) => s`INSERT INTO referrals (ref, visitor, kind) VALUES (${ref}, ${visitor}, ${kind}) ON CONFLICT DO NOTHING`);
}

const LEVELS = [
  { at: 0, name: "Explorer", emoji: "🧭" },
  { at: 1, name: "Scout", emoji: "🛶" },
  { at: 3, name: "Crew captain", emoji: "🧢" },
  { at: 10, name: "Trailblazer", emoji: "🔥" },
  { at: 25, name: "Noth legend", emoji: "👑" },
];

export async function promoterStats(did: string): Promise<PromoterStats> {
  const ref = refCode(did);
  const rows =
    (await withDb((s) => s<{ kind: string; n: number }[]>`SELECT kind, count(*)::int AS n FROM referrals WHERE ref = ${ref} GROUP BY kind`)) ?? [];
  const n = (k: string) => rows.find((r) => r.kind === k)?.n ?? 0;
  const joined = n("vote") + n("plan");
  const lvlIdx = LEVELS.reduce((acc, l, i) => (joined >= l.at ? i : acc), 0);
  const next = LEVELS[lvlIdx + 1];
  return {
    ref,
    visits: n("visit"),
    voted: n("vote"),
    planned: n("plan"),
    level: LEVELS[lvlIdx]!,
    next: next ? { ...next, need: next.at - joined } : null,
  };
}

/** Owner planned the winner: remember the trip so voters can join it as crew. */
export async function linkDeckTrip(deckId: string, owner: string, tripId: string, nick: string | null): Promise<boolean | null> {
  return withDb(async (s) => {
    const r = await s`UPDATE decks SET trip_id = ${tripId}, closed = true WHERE id = ${deckId} AND owner = ${owner} RETURNING id`;
    if (!r.length) return false;
    await addCrew(tripId, owner, nick, "owner");
    return true;
  });
}

/* ---------------- crew ---------------- */

export async function addCrew(
  tripId: string,
  member: string,
  nick: string | null,
  role: "owner" | "crew",
  originCode?: string | null,
): Promise<void> {
  const iata = originCode && /^[A-Z]{3}$/.test(originCode) ? originCode : null;
  await withDb(
    (s) => s`INSERT INTO crew (trip_id, member, nick, role, origin_code) VALUES (${tripId}, ${member}, ${nick}, ${role}, ${iata})
             ON CONFLICT (trip_id, member) DO UPDATE SET
               nick = COALESCE(EXCLUDED.nick, crew.nick),
               origin_code = COALESCE(EXCLUDED.origin_code, crew.origin_code)`,
  );
}

/** A voter of a closed deck may join the trip planned from it. */
export async function joinFromDeck(deckId: string, member: string, nick: string | null): Promise<string | null> {
  const d = await getDeck(deckId, member);
  if (!d || d === "missing" || !d.tripId || !d.voted || d.isOwner) return null;
  await addCrew(d.tripId, member, nick, "crew");
  void trackRef(d.ref, member, "plan");
  return d.tripId;
}

/** Crew member leaves; if the organiser deletes their trip, the published copy and crew list go too. */
export async function leaveCrew(tripId: string, member: string): Promise<void> {
  await withDb(async (s) => {
    const own = await s`SELECT 1 FROM crew WHERE trip_id = ${tripId} AND member = ${member} AND role = 'owner'
                        UNION SELECT 1 FROM shared_trips WHERE id = ${tripId} AND owner = ${member}`;
    if (own.length) {
      await s`DELETE FROM crew WHERE trip_id = ${tripId}`;
      await s`DELETE FROM shared_trips WHERE id = ${tripId}`;
    } else {
      await s`DELETE FROM crew WHERE trip_id = ${tripId} AND member = ${member} AND role = 'crew'`;
    }
  });
}

export interface CrewMember {
  nick: string | null;
  role: "owner" | "crew";
  originCode: string | null;
  you: boolean;
}

/** Names on a trip — only visible to people on it. */
export async function crewOf(tripId: string, viewer: string): Promise<CrewMember[] | null | "forbidden"> {
  return withDb(async (s) => {
    const rows = await s<{ member: string; nick: string | null; role: "owner" | "crew"; origin_code: string | null }[]>`
      SELECT member, nick, role, origin_code FROM crew WHERE trip_id = ${tripId} ORDER BY (role = 'owner') DESC, joined_at`;
    const owner = await s<{ owner: string }[]>`SELECT owner FROM shared_trips WHERE id = ${tripId}`;
    const isIn = rows.some((r) => r.member === viewer) || owner[0]?.owner === viewer;
    if (!isIn) return "forbidden" as const;
    return rows.map((r) => ({ nick: r.nick, role: r.role, originCode: r.origin_code ?? null, you: r.member === viewer }));
  });
}

/** Snapshot for crew members' copies (no view counting). */
export async function sharedSnapshot(id: string): Promise<Trip | "missing" | null> {
  return withDb(async (s) => {
    const rows = await s<{ trip: unknown }[]>`SELECT trip FROM shared_trips WHERE id = ${id}`;
    if (!rows[0]) return "missing" as const;
    const parsed = Trip.safeParse({ ...(rows[0].trip as object), ownerDeviceId: "shared-view" });
    return parsed.success ? parsed.data : ("missing" as const);
  });
}

/** "These dates work for me" / "my preferred pace, budget, vibe". */
export async function answerDeck(
  deckId: string,
  voter: string,
  kind: "dates" | "style" | "avail",
  value: number[] | string[] | { pace: number; budget: number; vibe: number },
  nick: string | null,
): Promise<"ok" | "closed" | "missing" | null> {
  return withDb(async (s) => {
    const rows = await s<{ closed: boolean; closes_at: Date; params: unknown; ref: string; owner: string }[]>`
      SELECT closed, closes_at, params, ref, owner FROM decks WHERE id = ${deckId}`;
    const d = rows[0];
    if (!d) return "missing" as const;
    if (d.closed || d.closes_at.getTime() <= Date.now()) return "closed" as const;
    if (kind === "avail") {
      const p = DeckParams.parse(d.params);
      if (!p.windowStart || !p.windowEnd) return "missing" as const;
      value = (value as string[]).filter((x) => x >= p.windowStart! && x <= p.windowEnd!);
    }
    if (kind === "dates") {
      const p = DeckParams.parse(d.params);
      const n = p.dateOptions?.length ?? 1;
      if ((value as number[]).some((i) => i < 0 || i >= n)) return "missing" as const;
    }
    await s`INSERT INTO deck_answers (deck_id, voter, kind, value, nick) VALUES (${deckId}, ${voter}, ${kind}, ${s.json(value as never)}, ${nick})
            ON CONFLICT (deck_id, voter, kind) DO UPDATE SET value = EXCLUDED.value, nick = COALESCE(EXCLUDED.nick, deck_answers.nick), at = now()`;
    if (d.owner !== voter) void trackRef(d.ref, voter, "vote");
    return "ok" as const;
  });
}
