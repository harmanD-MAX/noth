"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiPost, qs, useApi } from "@/lib/api-client";
import { daysBetween } from "@/lib/format";
import { haversineKm } from "@/lib/geo";
import { buildPlan, rankStays, topPicks, type DayPlan, type RankedStay } from "@/features/planner/engine";
import type { FlightsResult, Hotel, Poi, SiteRate } from "@/features/data/types";
import { tripRadiusKm, type Trip } from "./schema";

/** TripAdvisor prices are for 2 adults in 1 room → a group needs ⌈people/2⌉ rooms. */
export function roomsFor(travelers: number): number {
  return Math.max(1, Math.ceil(travelers / 2));
}

interface PlacesRes {
  sights: Poi[];
  food: Poi[];
  partial: boolean;
  region?: boolean;
  hub?: { lat: number; lng: number } | null;
}

/** Same rule as the server: big extents are planned region-wide around a hub. */
function isRegion(bbox?: [number, number, number, number]): boolean {
  if (!bbox) return false;
  const diag = haversineKm({ lng: bbox[0], lat: bbox[1] }, { lng: bbox[2], lat: bbox[3] });
  return diag >= 100 && diag <= 1500;
}

/**
 * Everything a trip screen needs, from live data:
 *   places → plan (deterministic, re-runs instantly on dial changes)
 *   hotels → live per-site rates streamed in batches → ranked by true total vs commute
 *   walking routes per day (OSRM), flights (Travelpayouts / deep links)
 * All answers are cached in IndexedDB, so a trip opened once works offline.
 */
export function useTripData(trip: Trip | null | undefined, activeDay = 0) {
  const d = trip?.destination;
  const radius = d ? tripRadiusKm(d) : 10;
  const nights = trip ? Math.max(1, daysBetween(trip.startDate, trip.endDate)) : 1;
  const days = trip ? daysBetween(trip.startDate, trip.endDate) + 1 : 1;

  const places = useApi<PlacesRes>(
    d
      ? `/api/places?${qs({
          lat: d.lat.toFixed(4),
          lng: d.lng.toFixed(4),
          r: radius,
          bbox: d.bbox?.map((v) => v.toFixed(3)).join(","),
          wd: d.wikidata,
          cc: d.countryCode,
          hlat: d.airport?.lat?.toFixed(4),
          hlng: d.airport?.lng?.toFixed(4),
        })}`
      : null,
  );
  const region = isRegion(d?.bbox);
  // Region trips (e.g. Ladakh) centre stays + day starts on the hub (Leh), not the empty centroid.
  const hubLat = region ? places.data?.hub?.lat : d?.lat;
  const hubLng = region ? places.data?.hub?.lng : d?.lng;
  const hub = useMemo(() => (hubLat !== undefined && hubLng !== undefined ? { lat: hubLat, lng: hubLng } : null), [hubLat, hubLng]);
  const hotelsRes = useApi<{ hotels: Hotel[] }>(
    d && hub
      ? `/api/hotels?${qs({ lat: hub.lat.toFixed(4), lng: hub.lng.toFixed(4), r: region ? 15 : radius, wd: region ? undefined : d.wikidata, name: region ? d.airport?.city ?? d.name : d.name })}`
      : null,
  );

  /* ---------- plan ---------- */
  const hidden = useMemo(() => new Set(trip?.hidden ?? []), [trip?.hidden]);
  const sights = useMemo(() => (places.data?.sights ?? []).filter((p) => !hidden.has(p.id)), [places.data, hidden]);
  const food = useMemo(() => (places.data?.food ?? []).filter((p) => !hidden.has(p.id)), [places.data, hidden]);
  // Pass 1: plan without a hotel — used to rank stays by how close they are to what you'll do.
  const draftPlan: DayPlan[] = useMemo(() => {
    if (!trip || !d) return [];
    return buildPlan({ sights, food, days, prefs: trip.prefs, center: hub ?? d, region, edits: trip.edits, startDate: trip.startDate });
  }, [trip, d, sights, food, days, region, hub]);
  const plan = draftPlan; // replaced below once a base hotel is known

  /* ---------- live hotel rates (progressive) ---------- */
  const [rates, setRates] = useState<Record<string, SiteRate[]>>({});
  const [checkedAt, setCheckedAt] = useState<Record<string, number>>({});
  const [previousLow, setPreviousLow] = useState<Record<string, number>>({});
  const [checked, setChecked] = useState(0);
  const [checking, setChecking] = useState(false);
  const [loadedExtra, setLoadedExtra] = useState(false);
  const perRoomAdults = trip ? Math.min(2, Math.max(1, trip.travelers)) : 1;
  const ratesKey = trip ? `${trip.id}:${trip.startDate}:${trip.endDate}:${perRoomAdults}` : "";
  const started = useRef<string>("");
  const tripRef = useRef(trip);
  tripRef.current = trip;

  // Order hotels by location fit first so the best candidates get prices first.
  const preRanked = useMemo(
    () =>
      hotelsRes.data
        ? rankStays(hotelsRes.data.hotels, plan, nights, trip?.prefs.budget ?? 2)
            .map((r) => r.hotel)
            .filter((h) => /^\d+$/.test(h.id)) // only TripAdvisor-listed stays have live prices
        : [],
    // Only re-order when the hotel list or plan shape changes, not on every rate arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hotelsRes.data, plan.length],
  );

  const initialTotal = Math.min(16, preRanked.length);

  useEffect(() => {
    const trip = tripRef.current;
    if (!trip || !preRanked.length) return;
    const runKey = `${ratesKey}:${preRanked.length}`;
    if (started.current === runKey) return;
    started.current = runKey;
    let alive = true;
    const ids = preRanked.slice(0, 16).map((h) => h.id);
    const batches: string[][] = [];
    // Small first batch (6) for fast base pick, then 10; remaining 16 load lazily when "See all" is opened.
    batches.push(ids.slice(0, 6));
    for (let i = 6; i < ids.length; i += 10) batches.push(ids.slice(i, i + 10));
    setRates({});
    setChecked(0);
    setLoadedExtra(false);
    setChecking(true);
    (async () => {
      for (const batch of batches) {
        if (!alive) return;
        try {
          const r = await apiPost<{
            rates: Record<string, SiteRate[]>;
            checkedAt?: Record<string, number>;
            previousLow?: Record<string, number>;
          }>("/api/hotels/rates", {
            ids: batch,
            checkIn: trip.startDate,
            checkOut: trip.endDate,
            adults: Math.min(2, Math.max(1, trip.travelers)),
          });
          if (!alive) return;
          setRates((prev) => ({ ...prev, ...r.rates }));
          setCheckedAt((prev) => ({ ...prev, ...(r.checkedAt ?? {}) }));
          setPreviousLow((prev) => ({ ...prev, ...(r.previousLow ?? {}) }));
        } catch {
          /* keep going — partial prices are still useful */
        }
        if (alive) setChecked((c) => c + batch.length);
      }
      if (alive) setChecking(false);
    })();
    return () => {
      alive = false;
      started.current = "";
    };
  }, [preRanked, ratesKey]);

  const loadMoreRates = () => {
    const t = tripRef.current;
    if (!t || loadedExtra || preRanked.length <= 16) return;
    setLoadedExtra(true);
    const extra = preRanked.slice(16, 32).map((h) => h.id);
    if (!extra.length) return;
    setChecking(true);
    const batches = [extra.slice(0, 8), extra.slice(8, 16)].filter((b) => b.length);
    void (async () => {
      for (const batch of batches) {
        try {
          const r = await apiPost<{
            rates: Record<string, SiteRate[]>;
            checkedAt?: Record<string, number>;
            previousLow?: Record<string, number>;
          }>("/api/hotels/rates", {
            ids: batch,
            checkIn: t.startDate,
            checkOut: t.endDate,
            adults: Math.min(2, Math.max(1, t.travelers)),
          });
          setRates((prev) => ({ ...prev, ...r.rates }));
          setCheckedAt((prev) => ({ ...prev, ...(r.checkedAt ?? {}) }));
          setPreviousLow((prev) => ({ ...prev, ...(r.previousLow ?? {}) }));
        } catch {}
        setChecked((c) => c + batch.length);
      }
      setChecking(false);
    })();
  };

  const stays: RankedStay[] = useMemo(() => {
    if (!hotelsRes.data || !trip) return [];
    const withRates = hotelsRes.data.hotels.map((h) => ({ ...h, rates: rates[h.id] ?? h.rates }));
    return rankStays(withRates, plan, nights, trip.prefs.budget, roomsFor(trip.travelers));
  }, [hotelsRes.data, rates, plan, nights, trip]);

  /* ---------- base hotel + final plan ---------- */
  // Your pick, or — once prices are in — the top pick for your budget. Days start and end there.
  // Region trips: your base is in the hub town (e.g. Leh), not a camp 20 km out.
  const picks = useMemo(() => {
    if (region && hub) {
      const inTown = stays.filter((x) => haversineKm(hub, x.hotel) <= 6);
      if (inTown.length >= 3) return topPicks(inTown);
    }
    return topPicks(stays);
  }, [stays, region, hub]);
  // Your pick — or, on a crew copy, the organiser's pinned hotel even if it's not in this device's list.
  const pinned = trip?.base && trip.stayId === trip.base.id ? trip.base : undefined;
  const pinnedStay = useMemo<RankedStay | undefined>(
    () => (pinned ? { hotel: { ...pinned, labels: [], rates: [] }, commuteMinPerDay: 0, commuteSavedMin: 0, score: 0 } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pinned?.id],
  );
  const chosen = stays.find((x) => x.hotel.id === trip?.stayId) ?? pinnedStay;
  // Auto-pick as soon as the first batch of prices is in (not after all 32), then lock it so the
  // plan and map don't jump every time another batch lands. Re-pick only when the budget changes.
  const autoLock = useRef<{ key: string; id: string } | null>(null);
  const lockKey = `${ratesKey}:${trip?.prefs.budget ?? 2}`;
  const ready = !checking || checked >= 6 || preRanked.length === 0;
  let auto: RankedStay | undefined;
  if (autoLock.current?.key === lockKey) auto = stays.find((x) => x.hotel.id === autoLock.current!.id);
  if (!auto && ready && picks[0]) {
    auto = picks[0];
    autoLock.current = { key: lockKey, id: auto.hotel.id };
  }
  const baseStay = chosen ?? auto;
  const baseId = baseStay?.hotel.id;
  const stayPlace = useMemo(
    () => (baseStay ? { id: baseStay.hotel.id, name: baseStay.hotel.name, lat: baseStay.hotel.lat, lng: baseStay.hotel.lng } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseId],
  );
  const apt = d?.airport;
  const arrival = useMemo(
    () => (apt?.lat !== undefined && apt.lng !== undefined ? { id: apt.code, name: `${apt.city ?? apt.name} airport (${apt.code})`, lat: apt.lat, lng: apt.lng } : undefined),
    [apt?.code, apt?.lat, apt?.lng, apt?.city, apt?.name],
  );
  const finalPlan: DayPlan[] = useMemo(() => {
    if (!trip || !d) return [];
    if (!stayPlace && !arrival) return draftPlan;
    return buildPlan({ sights, food, days, prefs: trip.prefs, center: hub ?? d, region, stay: stayPlace, arrival, edits: trip.edits, startDate: trip.startDate });
  }, [trip, d, sights, food, days, region, hub, stayPlace, arrival, draftPlan]);

  /* ---------- walking routes (active day + next day prefetch) ---------- */
  const [routes, setRoutes] = useState<Record<number, Array<[number, number]>>>({});
  const routesForSig = useRef<string>("");
  const fetchedDays = useRef<Set<number>>(new Set());
  const routeSig = finalPlan.map((day) => day.stops.map((s) => s.poi.id).join(",")).join("|");
  useEffect(() => {
    if (routesForSig.current !== routeSig) {
      routesForSig.current = routeSig;
      fetchedDays.current = new Set();
      setRoutes({});
    }
    let alive = true;
    const targets = [activeDay, activeDay + 1]
      .map((idx) => finalPlan.find((d) => d.index === idx))
      .filter((d): d is DayPlan => !!d && !fetchedDays.current.has(d.index));
    if (!targets.length) return;
    void (async () => {
      for (const day of targets) {
        if (!alive) return;
        const pts = day.stops.map((s) => [Number(s.poi.lng.toFixed(5)), Number(s.poi.lat.toFixed(5))] as [number, number]);
        if (pts.length < 2 || pts.length > 14) {
          fetchedDays.current.add(day.index);
          continue;
        }
        fetchedDays.current.add(day.index);
        // Roads for days with rides (airport, far stops), footpaths for walking days.
        const profile = day.stops.some((x) => x.legMode === "ride") ? "car" : "foot";
        await apiPost<{ route: { coordinates: Array<[number, number]> } | null }>("/api/route", { points: pts, profile })
          .then((r) => {
            if (alive && r.route) setRoutes((prev) => ({ ...prev, [day.index]: r.route!.coordinates }));
          })
          .catch(() => {
            fetchedDays.current.delete(day.index);
          });
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSig, activeDay]);

  /* ---------- flights ---------- */
  const flightsUrl =
    trip?.origin && d?.airport && trip.origin.code !== d.airport.code
      ? `/api/flights?${qs({ from: trip.origin.code, to: d.airport.code, depart: trip.startDate, return: trip.endDate, cur: trip.homeCurrency, pax: trip.travelers, india: d.countryCode === "IN" || trip.homeCurrency === "INR" ? 1 : 0 })}`
      : null;
  const flights = useApi<FlightsResult>(flightsUrl);

  // The plan is final once places are in, the stay search has settled (it re-centres every day on your hotel),
  // and every day has stops. Before that, a reel would show a half-built trip.
  const planReady =
    !!places.data &&
    places.data.sights.length > 0 &&
    !(hotelsRes.loading && !hotelsRes.data) &&
    finalPlan.length >= days &&
    finalPlan.every((day) => day.stops.some((st) => st.slot === "sight"));

  return {
    planReady,
    loadingPlaces: places.loading && (!places.data || places.data.sights.length === 0),
    placesError: places.error && !places.data ? places.error : null,
    offlineCopy: places.stale,
    sightsCount: sights.length,
    region,
    plan: finalPlan,
    baseStay,
    baseIsAuto: !chosen && !!baseStay,
    picks,
    routes,
    hotelsLoading: hotelsRes.loading && !hotelsRes.data,
    hotelsError: hotelsRes.error && !hotelsRes.data ? hotelsRes.error : null,
    stays,
    checkedAt,
    previousLow,
    rooms: trip ? roomsFor(trip.travelers) : 1,
    rateProgress: { checked, total: loadedExtra ? Math.min(32, preRanked.length) : initialTotal, checking },
    loadMoreRates,
    nights,
    days,
    flights,
  };
}
