"use client";

import { useEffect, useState } from "react";
import type { SeasonResult } from "./types";

const memo = new Map<string, SeasonResult | null>();
const inflight = new Map<string, Promise<SeasonResult | null>>();

export interface SeasonQuery {
  lat?: number;
  lng?: number;
  cc: string;
  qid?: string;
  name?: string;
  from: string;
  to: string;
}

export function seasonKey(q: SeasonQuery): string {
  return [q.lat?.toFixed(2), q.lng?.toFixed(2), q.cc, q.qid, q.name, q.from, q.to].join("|");
}

/** Fetch (once, shared) the weather + crowd forecast for a place and dates. */
export function loadSeason(q: SeasonQuery): Promise<SeasonResult | null> {
  const k = seasonKey(q);
  if (memo.has(k)) return Promise.resolve(memo.get(k)!);
  let p = inflight.get(k);
  if (!p) {
    const params = new URLSearchParams({ cc: q.cc, from: q.from, to: q.to });
    if (q.lat !== undefined && q.lng !== undefined) {
      params.set("lat", q.lat.toFixed(3));
      params.set("lng", q.lng.toFixed(3));
    }
    if (q.qid && /^Q\d+$/.test(q.qid)) params.set("qid", q.qid);
    if (q.name) params.set("name", q.name.slice(0, 80));
    p = fetch(`/api/season?${params}`)
      .then((r) => (r.ok ? (r.json() as Promise<SeasonResult>) : null))
      .catch(() => null)
      .then((v) => {
        memo.set(k, v);
        inflight.delete(k);
        return v;
      });
    inflight.set(k, p);
  }
  return p;
}

export function useSeason(q: SeasonQuery | null): SeasonResult | null | undefined {
  const k = q ? seasonKey(q) : "";
  const [v, setV] = useState<SeasonResult | null | undefined>(() => (k && memo.has(k) ? memo.get(k) : undefined));
  useEffect(() => {
    if (!q) return setV(undefined);
    if (memo.has(k)) return setV(memo.get(k));
    let alive = true;
    setV(undefined);
    void loadSeason(q).then((r) => alive && setV(r));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);
  return v;
}
