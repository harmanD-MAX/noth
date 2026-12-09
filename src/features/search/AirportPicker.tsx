"use client";

import { useEffect, useState } from "react";
import { LocateFixed, PlaneTakeoff, Search } from "lucide-react";
import { airportFromDevice } from "./useOrigin";
import type { Airport } from "@/features/data/types";
import { cn } from "@/lib/cn";

/** "Flying from" — Travelpayouts airport autocomplete (public, no key). */
export function AirportPicker({ value, onChange }: { value: Airport | null; onChange: (a: Airport) => void }) {
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState("");
  const [list, setList] = useState<Airport[]>([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) return setList([]);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/airports?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { airports: [] }))
        .then((d: { airports: Airport[] }) => setList(d.airports))
        .catch(() => {});
    }, 160);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  return (
    <div className="rounded-[16px] border border-line bg-surface">
      <button onClick={() => setEditing((e) => !e)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-surface-2 text-ink-2">
          <PlaneTakeoff size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] text-ink-4">Flying from</span>
          <span className="block truncate text-[15px] font-medium">{value ? value.city : "Pick your airport"}</span>
        </span>
        {value && <span className="num rounded-[6px] border border-line px-1.5 py-0.5 text-[12px] text-ink-2">{value.code}</span>}
        <span className="text-[13px] font-medium text-ink-3">{editing ? "Done" : "Change"}</span>
      </button>
      {editing && (
        <div className="border-t border-line p-2">
          <div className="flex h-10 items-center gap-2 rounded-[10px] bg-surface-2 px-3 focus-within:shadow-[0_0_0_1px_rgba(83,58,253,0.55)]">
            <Search size={15} className="text-ink-3" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="City or airport code"
              className="h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-4"
            />
          </div>
          <button
            onClick={async () => {
              setLocating(true);
              setLocError(false);
              const a = await airportFromDevice();
              setLocating(false);
              if (a) {
                onChange(a);
                setEditing(false);
              } else setLocError(true);
            }}
            className="mt-1 flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-[14px] font-medium text-primary hover:bg-overlay"
          >
            <LocateFixed size={16} /> {locating ? "Finding your nearest airport…" : "Use my current location"}
          </button>
          {locError && <p className="px-2 text-[12px] text-bad">Location is off or blocked. Allow it in your browser, or type a city.</p>}
          <ul className="mt-1">
            {list.map((a) => (
              <li key={a.code}>
                <button
                  onClick={() => {
                    onChange(a);
                    setEditing(false);
                    setQ("");
                  }}
                  className={cn("flex w-full items-center justify-between rounded-[8px] px-2 py-2 text-left hover:bg-overlay")}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium">{a.city}</span>
                    <span className="block truncate text-[12px] text-ink-3">{a.name}</span>
                  </span>
                  <span className="num text-[12px] text-ink-3">{a.code}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
