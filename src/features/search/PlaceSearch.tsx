"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Loader2, MapPin, X } from "lucide-react";
import type { Place } from "@/features/data/types";
import { cn } from "@/lib/cn";

interface Props {
  onPick: (p: Place) => void;
  onHover?: (p: Place | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
  size?: "md" | "lg";
  className?: string;
  /** button text once a result is highlighted (default "Plan") */
  actionLabel?: string;
}

const KIND: Record<string, string> = {
  country: "Country",
  state: "Region",
  region: "Region",
  province: "Province",
  county: "County",
  district: "District",
  island: "Island",
  city: "City",
  town: "Town",
  village: "Village",
};

/** Live destination search (Photon/OSM). Debounced, abortable, keyboard-navigable. */
export function PlaceSearch({ onPick, onHover, placeholder = "City, region or country", autoFocus, size = "lg", className, actionLabel = "Plan" }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    if (autoFocus && window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      fetch(`/api/geo/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d: { places: Place[] }) => {
          setResults(d.places);
          setActive(0);
          setError(false);
          setLoading(false);
        })
        .catch((e) => {
          if (ctrl.signal.aborted) return;
          setError(true);
          setLoading(false);
          void e;
        });
    }, 160);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    onHover?.(open && results.length ? results[active] ?? null : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, results, open]);

  const pick = (p: Place) => {
    setOpen(false);
    inputRef.current?.blur();
    onPick(p);
  };

  const showList = open && q.trim().length >= 2;

  return (
    // While results are open, lift the whole search above what follows (later cards make their own layers).
    <div className={cn("relative", open && q.trim().length >= 2 && "z-50", className)}>
      {/* Stripe-style field: white pill, layered hairline shadow, indigo focus ring, inline action */}
      <div
        className={cn(
          "flex items-center gap-2.5 rounded-full border border-line-strong bg-surface pr-1.5 pl-4 transition-colors focus-within:border-ink",
          size === "lg" ? "h-14" : "h-12",
        )}
      >
        {loading ? <Loader2 size={18} className="animate-spin text-primary" /> : <MapPin size={18} strokeWidth={2} className="text-ink-3" />}
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!results.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a - 1 + results.length) % results.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const r = results[active];
              if (r) pick(r);
            } else if (e.key === "Escape") setOpen(false);
          }}
          placeholder={placeholder}
          className={cn("h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-4 focus-visible:outline-none", size === "lg" ? "text-[17px]" : "text-[16px]")}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-label="Search destinations"
        />
        {q && (
          <button onClick={() => setQ("")} aria-label="Clear" className="rounded-full p-1 text-ink-4 hover:text-ink-2">
            <X size={16} />
          </button>
        )}
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const r = results[active];
            if (r) pick(r);
            else inputRef.current?.focus();
          }}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-4 font-medium text-on-primary transition-colors hover:bg-primary-hover",
            size === "lg" ? "h-11 text-[15px]" : "h-9 text-[14px]",
          )}
        >
          {results[active] && q.trim().length >= 2 ? actionLabel : "Search"}
          <ChevronRight size={16} className="-mr-1" />
        </button>
      </div>

      <AnimatePresence>
        {showList && (
          <motion.ul
            id={listId}
            role="listbox"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-[50vh] overflow-auto rounded-[14px] border border-line bg-surface p-1 shadow-[var(--shadow-float)]"
          >
            {results.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === active}>
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left", i === active && "bg-overlay")}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-ink-2">
                    <MapPin size={17} strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{p.name}</span>
                    <span className="block truncate text-[13px] text-ink-3">
                      {[p.region, p.country].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-ink-4">{KIND[p.kind] ?? "Place"}</span>
                </button>
              </li>
            ))}
            {!loading && !error && results.length === 0 && <li className="px-3 py-5 text-center text-ink-3">No places match “{q.trim()}”.</li>}
            {error && <li className="px-3 py-5 text-center text-ink-3">Search is offline right now. Try again in a moment.</li>}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Compact, URL-safe hand-off of a picked place to /new. */
export function encodePlace(p: Place): string {
  return btoa(unescape(encodeURIComponent(JSON.stringify(p)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePlace(s: string): unknown {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))));
  } catch {
    return null;
  }
}
