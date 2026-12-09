"use client";

import { useCallback } from "react";
import { useApi } from "@/lib/api-client";
import { fmtMoney } from "@/lib/format";

interface FxData {
  date: string;
  rates: Record<string, number>;
}

/** Live ECB rates (via /api/fx). `money(usd)` formats in the trip's home currency. */
export function useFx(currency: string) {
  const { data } = useApi<FxData>("/api/fx");
  const rate = data?.rates[currency];
  const convert = useCallback((usd: number) => (rate ? usd * rate : undefined), [rate]);
  const money = useCallback(
    (usd: number, opts?: { compact?: boolean }) => {
      const v = rate ? usd * rate : undefined;
      return v === undefined ? fmtMoney(usd, "USD", opts) : fmtMoney(v, currency, opts);
    },
    [rate, currency],
  );
  return { ready: !!rate, date: data?.date, convert, money };
}
