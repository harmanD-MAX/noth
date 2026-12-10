"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { addDays, todayISO } from "@/lib/format";
import { useAuth } from "@/features/auth/AuthContext";
import { Place, type Airport, type Profile } from "@/features/data/types";
import { decodePlace, encodePlace } from "@/features/search/PlaceSearch";
import { useOrigin } from "@/features/search/useOrigin";
import { ensureDeviceId } from "@/features/session/client";
import { createTrip } from "@/features/trips/repo";
import { currencyForCountry, defaultCurrency } from "@/features/trips/prefs";
import type { Destination, HomeCurrency, HomePoint, TripDraft, TripMode, TripPrefs } from "@/features/trips/schema";
import { WhereStep } from "./steps/WhereStep";
import { WhenStep } from "./steps/WhenStep";
import { WhoStep } from "./steps/WhoStep";
import { VibeStep } from "./steps/VibeStep";
import { Boarding } from "@/features/landing/Boarding";
import { PlanHeader } from "./PlanHeader";
import { flightMakesSense, useFlightRoute } from "@/features/trips/travel";

// Solo/Group is asked right after Where: solo trips go on to dates + style here; group trips hand off to
// the group planner (the crew marks free days there), so they never see a date picker they don't need.
const STEPS = ["Where", "Who", "When", "Vibe"] as const;

function placeToDestination(p: Place): Destination {
  return {
    id: p.id,
    name: p.name,
    region: p.region && p.region !== p.name ? p.region : undefined,
    country: p.country,
    countryCode: p.countryCode,
    lat: p.lat,
    lng: p.lng,
    bbox: p.bbox,
  };
}

const PENDING_TRIP_KEY = "noth.pendingTrip";

/** Coming from "No idea where?": dates, drive-or-fly and where you start from. */
export interface TripPrefill {
  sd?: string;
  ed?: string;
  reach?: string;
  home?: string; // "lat,lng"
  hn?: string; // home name
  ap?: string; // nearest airport to home: code|name|city|lat|lng
}

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function CreateTripFlow({ encodedPlace, prefill = {} }: { encodedPlace?: string; prefill?: TripPrefill }) {
  const router = useRouter();
  const { user, requireSignIn, openNamePrompt } = useAuth();
  const resumed = useRef(false);
  const [destination, setDestination] = useState<Destination | null>(() => {
    const parsed = Place.safeParse(encodedPlace ? decodePlace(encodedPlace) : null);
    return parsed.success ? placeToDestination(parsed.data) : null;
  });
  const [placeKind, setPlaceKind] = useState<string>(() => {
    const parsed = Place.safeParse(encodedPlace ? decodePlace(encodedPlace) : null);
    return parsed.success ? parsed.data.kind : "city";
  });
  const [enriching, setEnriching] = useState(false);
  const [start, setStart] = useState(() => (isDay(prefill.sd) && prefill.sd! >= todayISO() ? prefill.sd! : addDays(todayISO(), 21)));
  const [end, setEnd] = useState(() => (isDay(prefill.sd) && isDay(prefill.ed) && prefill.ed! >= prefill.sd! ? prefill.ed! : addDays(todayISO(), 25)));
  // Road trip: drive from where you are (e.g. Gurdaspur → Dalhousie) instead of flying.
  const [home] = useState<HomePoint | undefined>(() => {
    const [lat, lng] = (prefill.home ?? "").split(",").map(Number);
    return prefill.hn && Number.isFinite(lat) && Number.isFinite(lng) ? { name: prefill.hn.slice(0, 80), lat: lat!, lng: lng! } : undefined;
  });
  const [travel, setTravel] = useState<"fly" | "drive">(() => (prefill.reach === "drive" && home ? "drive" : "fly"));
  const [mode, setMode] = useState<TripMode>("solo");
  const [travelers, setTravelers] = useState(1);
  const [prefs, setPrefs] = useState<TripPrefs>({ pace: 3, budget: 2, vibe: 50 });
  const [currency, setCurrency] = useState<HomeCurrency>("USD");
  const { origin: homeAirport, setOrigin: setHomeAirport } = useOrigin();
  // From "No idea where?": fly from the airport nearest to where you are *for this trip only*. It must never
  // replace your saved home airport (planning from Srinagar once shouldn't make the app think you live there).
  const [tripAirport, setTripAirport] = useState<Airport | null>(() => {
    const [code, name, city, lat, lng] = (prefill.ap ?? "").split("|");
    return code && /^[A-Z]{3}$/.test(code) && name && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
      ? { code, name, city: city || name, countryCode: "XX", lat: Number(lat), lng: Number(lng) }
      : null;
  });
  const origin = tripAirport ?? homeAirport;
  const setOrigin = (a: Airport) => (tripAirport ? setTripAirport(a) : setHomeAirport(a));
  // Prices in the money of where you fly from (a Canadian home airport → CAD), unless you pick another.
  const [currencyTouched, setCurrencyTouched] = useState(false);
  useEffect(() => {
    const c = currencyForCountry(origin?.countryCode);
    if (c && !currencyTouched) setCurrency(c);
  }, [origin?.countryCode, currencyTouched]);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCurrency(defaultCurrency());
    void ensureDeviceId();
  }, []);

  // Enrich the picked place with a real photo, blurb and nearest airport.
  const destKey = destination ? `${destination.id}` : null;
  useEffect(() => {
    if (!destination || destination.photo !== undefined || destination.extract !== undefined) return;
    const ctrl = new AbortController();
    setEnriching(true);
    const q = new URLSearchParams({
      name: destination.name,
      country: destination.country,
      lat: String(destination.lat),
      lng: String(destination.lng),
      ...(destination.region ? { region: destination.region } : {}),
    });
    const id = destination.id;
    const apply = (patch: Partial<Destination>) => setDestination((cur) => (cur && cur.id === id ? { ...cur, ...patch } : cur));
    // Photo first (fast), airport in parallel (can take longer) — the card fills in as each arrives.
    const profileReq = fetch(`/api/destination?${q}&part=profile`, { signal: ctrl.signal, cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { profile: Profile | null } | null) =>
        apply({ photo: d?.profile?.photo?.url, photoCredit: d?.profile?.photo?.credit, extract: d?.profile?.extract ?? "", wikidata: d?.profile?.wikidata }),
      )
      .catch(() => {});
    const airportReq = fetch(`/api/destination?${q}&part=airport`, { signal: ctrl.signal, cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { airport: Airport | null } | null) =>
        d?.airport && apply({ airport: { code: d.airport.code, name: d.airport.name, city: d.airport.city, lat: d.airport.lat, lng: d.airport.lng } }),
      )
      .catch(() => {});
    void profileReq.finally(() => setEnriching(false));
    void airportReq;
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destKey]);

  // Flying is only offered when the destination has its own airport worth flying to from yours.
  const connected = useFlightRoute(origin?.code, destination?.airport?.code);
  const canFly = flightMakesSense(origin, destination?.airport, connected);
  useEffect(() => {
    if (home && !canFly && travel === "fly") setTravel("drive");
  }, [home, canFly, travel]);

  const canNext = [!!destination, true, end >= start, true][step];
  const isLast = step === STEPS.length - 1;
  const isGroupHandoff = step === 1 && mode === "group";
  const shownSteps = mode === "group" ? STEPS.slice(0, 2) : STEPS;

  function goGroup() {
    if (!destination) return;
    const place = {
      id: destination.id,
      name: destination.name,
      kind: placeKind || "city",
      region: destination.region,
      country: destination.country,
      countryCode: destination.countryCode,
      lat: destination.lat,
      lng: destination.lng,
      bbox: destination.bbox,
    };
    const q = new URLSearchParams({ p: encodePlace(place), n: String(Math.max(2, travelers)) });
    router.push(`/squad/new?${q}`);
  }

  const go = (delta: number) => {
    setDir(delta);
    setStep((s) => Math.min(STEPS.length - 1, Math.max(0, s + delta)));
    window.scrollTo({ top: 0 });
  };

  async function saveDraftAndBuild(draft: TripDraft) {
    setSaving(true);
    setError(null);
    try {
      const did = await ensureDeviceId();
      // Let the boarding animation play through at least once before we take off.
      const [trip] = await Promise.all([createTrip(draft, did), new Promise((r) => setTimeout(r, 2600))]);
      try {
        sessionStorage.removeItem(PENDING_TRIP_KEY);
      } catch {}
      router.replace(`/trip/${trip.id}?new=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the trip");
      setSaving(false);
    }
  }

  // Resume pending creation automatically once Google auth + "What should we call you?" finish.
  useEffect(() => {
    if (resumed.current || !user || user.needsName) return;
    const isResume = new URLSearchParams(window.location.search).get("resume") === "1";
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(PENDING_TRIP_KEY);
    } catch {}
    if (!raw || !isResume) return;
    resumed.current = true;
    try {
      const draft = JSON.parse(raw) as TripDraft;
      setDestination(draft.destination);
      setStep(STEPS.length - 1);
      void saveDraftAndBuild(draft);
    } catch {
      resumed.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function submit() {
    if (!destination) return;
    const draft: TripDraft = {
      destination,
      origin: origin ? { code: origin.code, name: origin.name, city: origin.city, lat: origin.lat, lng: origin.lng } : undefined,
      travel,
      home: travel === "drive" ? home : undefined,
      startDate: start,
      endDate: end,
      mode,
      travelers: mode === "solo" ? 1 : travelers,
      homeCurrency: currency,
      prefs,
    };
    if (!user) {
      try {
        sessionStorage.setItem(PENDING_TRIP_KEY, JSON.stringify(draft));
      } catch {}
      requireSignIn("/new?resume=1");
      return;
    }
    if (user.needsName) {
      try {
        sessionStorage.setItem(PENDING_TRIP_KEY, JSON.stringify(draft));
        window.history.replaceState({}, "", "/new?resume=1");
      } catch {}
      openNamePrompt();
      return;
    }
    await saveDraftAndBuild(draft);
  }

  const ctaLabel = isGroupHandoff
    ? "Plan it with the crew"
    : isLast
      ? `Build my ${destination?.name ?? ""} trip`
      : step === 0 && destination
        ? `Plan ${destination.name}`
        : "Continue";

  return (
    <div className="noth-home noth-fit relative min-h-dvh">
    <AnimatePresence>{saving && <Boarding name={destination?.name ?? "your trip"} from={travel === "drive" ? home?.name : origin?.code} to={travel === "drive" ? destination?.name : destination?.airport?.code} drive={travel === "drive"} />}</AnimatePresence>
    <div className="relative flex h-dvh flex-col">
      <PlanHeader
        steps={shownSteps}
        step={step}
        onBack={() => go(-1)}
        onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      />

      <main
        className={cn(
          "no-scrollbar relative mx-auto flex min-h-0 w-full max-w-[560px] flex-1 flex-col overflow-x-clip overflow-y-auto px-4 pt-4 pb-28",
          step === 2 && "lg:max-w-[1000px]",
        )}
      >
        <AnimatePresence mode="wait" custom={dir} initial={false}>
          <motion.div
            key={step}
            custom={dir}
            className="noth-stagger my-auto w-full"
            initial={{ opacity: 0, x: dir * 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -40 }}
            transition={{ duration: 0.42, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {step === 0 && (
              <WhereStep
                destination={destination}
                loading={enriching}
                onPick={(p) => {
                  setPlaceKind(p.kind);
                  setDestination(placeToDestination(p));
                }}
                onClear={() => setDestination(null)}
              />
            )}
            {step === 1 && (
              <WhoStep
                mode={mode}
                travelers={travelers}
                onChange={(m, n) => {
                  setMode(m);
                  setTravelers(m === "solo" ? 1 : Math.max(2, n));
                }}
                origin={origin}
                onOrigin={setOrigin}
                home={home}
                travel={travel}
                onTravel={setTravel}
                canFly={canFly}
                destName={destination?.name}
              />
            )}
            {step === 2 && (
              <WhenStep
                seasonFor={destination ? { lat: destination.lat, lng: destination.lng, cc: destination.countryCode, qid: destination.wikidata, name: destination.name } : null}
                start={start}
                end={end}
                onChange={(s, e) => {
                  setStart(s);
                  setEnd(e);
                }}
              />
            )}
            {step === 3 && <VibeStep prefs={prefs} currency={currency} onPrefs={setPrefs} onCurrency={(c) => {
                  setCurrencyTouched(true);
                  setCurrency(c);
                }} />}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="pb-safe fixed inset-x-0 bottom-0 z-20 px-4 pt-3 pb-4">
        <div className="mx-auto max-w-[528px]">
          {error && <p className="mb-2 text-[13px] text-bad">{error}</p>}
          <div className="noth-glass-strong rounded-[20px] p-2">
            <Button
              size="lg"
              block
              disabled={!canNext || saving}
              onClick={() => (isGroupHandoff ? goGroup() : isLast ? submit() : go(1))}
              className={cn("group overflow-hidden rounded-[14px]", saving && "opacity-70")}
            >
              {saving ? "Building…" : ctaLabel}
              {!saving && <ArrowRight size={17} className="transition-transform duration-300 group-hover:translate-x-1" />}
            </Button>
          </div>
        </div>
      </footer>
    </div>
    </div>
  );
}
