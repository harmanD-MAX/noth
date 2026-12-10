import { z } from "zod";
import { Destination, ISODate, TripPrefs } from "@/features/trips/schema";

/** A card in a squad deck: a real, resolved destination (same shape trips use). */
export const DeckOption = Destination;
export type DeckOption = z.infer<typeof DeckOption>;

/** Trip settings the winning destination gets planned with. */
export const DateOption = z.object({ startDate: ISODate, endDate: ISODate }).refine((d) => d.endDate >= d.startDate);
export type DateOption = z.infer<typeof DateOption>;

export const DeckParams = z.object({
  /** organiser's first date option (kept for older decks) */
  startDate: ISODate,
  endDate: ISODate,
  travelers: z.number().int().min(2).max(30),
  /** organiser's starting pace / budget / vibe */
  prefs: TripPrefs,
  /** 1–4 date ranges the crew marks "works for me"; most votes wins */
  dateOptions: z.array(DateOption).min(1).max(4).optional(),
  /** everyone sets pace / budget / vibe; the plan uses the crew's median (older decks only — now the creator decides) */
  voteStyle: z.boolean().default(false),
  /** creator: "we go within the next week / month / 2 months" + trip length; members mark free days */
  window: z.enum(["week", "month", "2months"]).optional(),
  windowStart: ISODate.optional(),
  windowEnd: ISODate.optional(),
  nights: z.number().int().min(1).max(21).optional(),
});
export type DeckParams = z.infer<typeof DeckParams>;

export const SWIPE_EMOJI = ["🔥", "😍", "🏖️", "🏔️", "🍜", "💸", "😴"] as const;

export interface DeckView {
  id: string;
  title: string;
  options: DeckOption[];
  params: DeckParams;
  closesAt: number;
  closed: boolean;
  winner: number | null;
  leader: number | null;
  voters: number;
  nicks: string[];
  tally: Array<{ yes: number; no: number; superlikes: number; emojis: Record<string, number> }>;
  isOwner: boolean;
  myVotes: Record<string, number>;
  ref: string;
  /** date options with how many said "works for me"; `dates` = winning index */
  dateOptions: Array<DateOption & { yes: number }>;
  dates: number;
  myDates: number[] | null;
  /** availability mode: per-day free counts, your free days, and the earliest dates everyone can make */
  avail: {
    windowStart: string;
    windowEnd: string;
    nights: number;
    dayCounts: Record<string, number>;
    respondents: number;
    mine: string[] | null;
    best: { startDate: string; endDate: string; free: number; almost: number; of: number };
    /** who can't make every day of the best stretch, and how many days they're short */
    short: Array<{ nick: string | null; you: boolean; days: number }>;
  } | null;
  /** crew median of everyone's trip style (organiser's if nobody voted) */
  style: { pace: number; budget: number; vibe: number; votes: number };
  myStyle: { pace: number; budget: number; vibe: number } | null;
  /** trip planned from the winner (owner's trip id; voters join it as crew) */
  tripId: string | null;
  voted: boolean;
}

export interface PromoterStats {
  ref: string;
  visits: number;
  voted: number;
  planned: number;
  level: { name: string; emoji: string };
  next: { name: string; emoji: string; need: number } | null;
}
