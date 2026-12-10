"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, Reorder, motion, useDragControls } from "motion/react";
import { ArrowDown, ArrowUp, GripVertical, Loader2, MapPin, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { nanoid } from "nanoid";
import { cn } from "@/lib/cn";
import type { DayPlan } from "@/features/planner/engine";
import type { CustomPlace, PlanEdits, Trip } from "../schema";

interface Item {
  id: string;
  name: string;
}

interface Props {
  trip: Trip;
  plan: DayPlan[];
  day: number;
  dayLabel: (i: number) => string;
  onClose: () => void;
  /** save edits (+ places removed from the trip) */
  onSave: (edits: PlanEdits, hide: string[]) => void;
}

const TIMES = Array.from({ length: 13 }, (_, k) => 360 + k * 30); // 6:00 … 12:00
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const sightsOf = (p?: DayPlan) => (p?.stops ?? []).filter((s) => s.slot === "sight").map((s) => ({ id: s.poi.id, name: s.poi.name }));

/**
 * Edit one day: drag (or arrow) to reorder, move a stop to another day, remove it, add your own place,
 * pick when the day starts. The automatic planner still adds meals and the hotel around your stops.
 */
export function EditDaySheet({ trip, plan, day, dayLabel, onClose, onSave }: Props) {
  const base: PlanEdits = trip.edits ?? { days: {}, custom: [], start: {} };
  const [items, setItems] = useState<Item[]>(() => sightsOf(plan[day]));
  const [moves, setMoves] = useState<Record<string, number>>({}); // id → target day
  const [removed, setRemoved] = useState<string[]>([]);
  const [custom, setCustom] = useState<CustomPlace[]>(base.custom ?? []);
  const [start, setStart] = useState<number>(base.start?.[String(day)] ?? (day === 0 ? 600 : 540));
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Array<{ id: string; name: string; address: string; lat: number; lng: number }>>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const ctrl = new AbortController();
    setSearching(true);
    const t = setTimeout(() => {
      fetch(`/api/geo/poi?q=${encodeURIComponent(query)}&lat=${trip.destination.lat}&lng=${trip.destination.lng}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { places: [] }))
        .then((d: { places: typeof results }) => setResults(d.places ?? []))
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, trip.destination.lat, trip.destination.lng]);

  const move = (i: number, d: -1 | 1) =>
    setItems((xs) => {
      const j = i + d;
      if (j < 0 || j >= xs.length) return xs;
      const next = [...xs];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  const activeCount = items.filter((x) => moves[x.id] === undefined && !removed.includes(x.id)).length;
  const dayFull = activeCount >= 20;
  const customFull = custom.length >= 40;

  const addPlace = (r: (typeof results)[number]) => {
    if (dayFull || customFull) return;
    const c: CustomPlace = { id: `custom:${nanoid(10).replace(/[^A-Za-z0-9_-]/g, "x")}`, name: r.name.slice(0, 80), lat: r.lat, lng: r.lng };
    setCustom((cs) => [...cs, c]);
    setItems((xs) => [...xs, { id: c.id, name: c.name }]);
    setQ("");
    setResults([]);
  };

  const save = () => {
    const days: Record<string, string[]> = { ...(base.days ?? {}) };
    const kept = items.filter((x) => moves[x.id] === undefined && !removed.includes(x.id)).slice(0, 20);
    days[String(day)] = kept.map((x) => x.id);
    for (const [id, target] of Object.entries(moves)) {
      const key = String(target);
      const current = days[key] ?? sightsOf(plan[target]).map((s) => s.id);
      const next = [...current.filter((x) => x !== id), id];
      if (next.length <= 20) days[key] = next;
    }
    const usedCustom = new Set(Object.values(days).flat());
    onSave(
      { days, custom: custom.filter((c) => usedCustom.has(c.id)).slice(0, 40), start: { ...(base.start ?? {}), [String(day)]: start } },
      removed.filter((id) => !id.startsWith("custom:")),
    );
  };

  const reset = () => {
    const days = { ...(base.days ?? {}) };
    delete days[String(day)];
    const start2 = { ...(base.start ?? {}) };
    delete start2[String(day)];
    onSave({ days, custom: base.custom ?? [], start: start2 }, []);
  };

  return (
    <AnimatePresence>
      <motion.div className="fixed inset-0 z-[80] grid place-items-end bg-black/30 md:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
        <motion.div
          initial={{ y: 60 }}
          animate={{ y: 0 }}
          exit={{ y: 60 }}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[88dvh] w-full max-w-[520px] overflow-y-auto rounded-t-[24px] bg-white p-5 md:rounded-[24px]"
          role="dialog"
          aria-label={`Edit ${dayLabel(day)}`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[20px] font-semibold">Edit {dayLabel(day)}</h2>
            <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full border border-line">
              <X size={16} />
            </button>
          </div>

          <label className="mt-4 flex items-center justify-between rounded-[14px] border border-line p-3">
            <span className="text-[14px] font-medium">Day starts at</span>
            <select value={start} onChange={(e) => setStart(Number(e.target.value))} className="num h-9 rounded-[10px] border border-line bg-surface-2 px-2 text-[14px]">
              {TIMES.map((t) => (
                <option key={t} value={t}>
                  {hhmm(t)}
                </option>
              ))}
            </select>
          </label>

          <div className="mt-4 text-[13px] font-semibold text-ink-3">Stops (drag to reorder)</div>
          {items.length === 0 && <p className="mt-2 text-[13px] text-ink-4">No stops yet. Add a place below, or move one here from another day.</p>}
          <Reorder.Group axis="y" values={items} onReorder={setItems} className="mt-2 grid gap-2">
            {items.map((it, i) => (
              <Row
                key={it.id}
                item={it}
                index={i}
                count={items.length}
                faded={moves[it.id] !== undefined || removed.includes(it.id)}
                move={move}
                target={moves[it.id]}
                days={plan.length}
                day={day}
                dayLabel={dayLabel}
                onMove={(t) => setMoves((m) => (t === day ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== it.id)) : { ...m, [it.id]: t }))}
                removed={removed.includes(it.id)}
                onRemove={() => setRemoved((r) => (r.includes(it.id) ? r.filter((x) => x !== it.id) : [...r, it.id]))}
              />
            ))}
          </Reorder.Group>

          <div className="mt-4 text-[13px] font-semibold text-ink-3">Add your own place</div>
          {(dayFull || customFull) && (
            <p className="mt-1 text-[12px] text-ink-4">
              {dayFull ? "Max 20 stops per day reached." : "Max 40 custom places reached for this trip."}
            </p>
          )}
          <div className="relative mt-2">
            <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-4" />
            <input
              value={q}
              disabled={dayFull || customFull}
              onChange={(e) => setQ(e.target.value.slice(0, 60))}
              placeholder={`A café, shop, viewpoint in ${trip.destination.name}…`}
              className="h-11 w-full rounded-[12px] border border-line pr-9 pl-9 text-[15px] outline-none focus:border-primary disabled:opacity-50"
            />
            {searching && <Loader2 size={16} className="absolute top-1/2 right-3 -translate-y-1/2 animate-spin text-ink-4" />}
          </div>
          {results.length > 0 && (
            <ul className="mt-1 overflow-hidden rounded-[12px] border border-line">
              {results.map((r) => (
                <li key={r.id}>
                  <button onClick={() => addPlace(r)} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface-2">
                    <MapPin size={15} className="mt-0.5 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{r.name}</span>
                      <span className="block truncate text-[12px] text-ink-4">{r.address}</span>
                    </span>
                    <Plus size={15} className="ml-auto shrink-0 text-ink-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex gap-2">
            <button onClick={save} className="h-12 flex-1 rounded-[12px] bg-primary text-[15px] font-semibold text-on-primary hover:bg-primary-hover">
              Save day
            </button>
            {base.days?.[String(day)] && (
              <button onClick={reset} className="inline-flex h-12 items-center gap-1.5 rounded-[12px] border border-line px-3 text-[14px] text-ink-2">
                <RotateCcw size={15} /> Auto
              </button>
            )}
          </div>
          <p className="mt-2 text-[12px] text-ink-4">Meals and your hotel are still added around these stops automatically.</p>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

function Row(props: {
  item: Item;
  index: number;
  count: number;
  faded: boolean;
  removed: boolean;
  target?: number;
  days: number;
  day: number;
  dayLabel: (i: number) => string;
  move: (i: number, d: -1 | 1) => void;
  onMove: (t: number) => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  const { item, index, count } = props;
  return (
    <Reorder.Item value={item} dragListener={false} dragControls={controls} className={cn("rounded-[12px] border border-line bg-white p-2", props.faded && "opacity-50")}>
      <div className="flex items-center gap-2">
        <button onPointerDown={(e) => controls.start(e)} aria-label="Drag to reorder" className="grid h-8 w-6 cursor-grab touch-none place-items-center text-ink-4">
          <GripVertical size={16} />
        </button>
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{item.name}</span>
        <button onClick={() => props.move(index, -1)} disabled={index === 0} aria-label="Move up" className="grid h-8 w-8 place-items-center rounded-full disabled:opacity-30">
          <ArrowUp size={15} />
        </button>
        <button onClick={() => props.move(index, 1)} disabled={index === count - 1} aria-label="Move down" className="grid h-8 w-8 place-items-center rounded-full disabled:opacity-30">
          <ArrowDown size={15} />
        </button>
        <button onClick={props.onRemove} aria-label={props.removed ? "Keep" : "Remove from trip"} className={cn("grid h-8 w-8 place-items-center rounded-full", props.removed ? "text-ok" : "text-ink-3 hover:text-bad")}>
          {props.removed ? <RotateCcw size={15} /> : <Trash2 size={15} />}
        </button>
      </div>
      {props.days > 1 && !props.removed && (
        <label className="mt-1 flex items-center gap-2 pl-8 text-[12px] text-ink-3">
          Move to
          <select value={props.target ?? props.day} onChange={(e) => props.onMove(Number(e.target.value))} className="h-8 rounded-[8px] border border-line bg-surface-2 px-1.5 text-[12px]">
            {Array.from({ length: props.days }, (_, d) => (
              <option key={d} value={d}>
                {props.dayLabel(d)}
              </option>
            ))}
          </select>
        </label>
      )}
    </Reorder.Item>
  );
}
