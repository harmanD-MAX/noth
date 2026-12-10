export type Crowd = 0 | 1 | 2; // quiet · busy · packed

export interface DaySeason {
  date: string;
  crowd: Crowd;
  holiday?: string;
  tmax?: number;
  tmin?: number;
  rainP?: number;
  snowP?: number;
}

export interface Verdict {
  label: string;
  emoji: string;
  tone: "ok" | "warn" | "info" | "neutral";
}

export interface SeasonResult {
  days: DaySeason[];
  summary: {
    tmax?: number;
    tmin?: number;
    rainyDays: number;
    verdict?: Verdict;
    crowd: Crowd;
    reasons: string[];
    bestMonths: string[];
  };
  sources: { weather: boolean; interest: boolean; holidays: boolean };
}

export const CROWD = [
  { label: "Quiet", dot: "#34d399" },
  { label: "Busy", dot: "#fbbf24" },
  { label: "Packed", dot: "#fb7185" },
] as const;
