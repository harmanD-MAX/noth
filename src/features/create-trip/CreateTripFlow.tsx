"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { addDays, todayISO } from "@/lib/format";
import { NavAuthButton, useAuth } from "@/features/auth/AuthContext";
import { ThemeToggle } from "@/features/theme/ThemeProvider";
import { Place, type Airport, type Profile } from "@/features/data/types";
import { decodePlace, encodePlace } from "@/features/search/PlaceSearch";
import { useOrigin } from "@/features/search/useOrigin";
import { ensureDeviceId } from "@/features/session/client";
import { createTrip } from "@/features/trips/repo";
import { currencyForCountry, defaultCurrency } from "@/features/trips/prefs";
import type { Destination, HomeCurrency, TripDraft, TripMode, TripPrefs } from "@/features/trips/schema";
import { WhereStep } from "./steps/WhereStep";
import { WhenStep } from "./steps/WhenStep";
import { WhoStep } from "./steps/WhoStep";
import { VibeStep } from "./steps/VibeStep";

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

export function CreateTripFlow({ encodedPlace }: { encodedPlace?: string }) {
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
  const [start, setStart] = useState(() => addDays(todayISO(), 21));
  const [end, setEnd] = useState(() => addDays(todayISO(), 25));
  const [mode, setMode] = useState<TripMode>("solo");
  const [travelers, setTravelers] = useState(1);
  const [prefs, setPrefs] = useState<TripPrefs>({ pace: 3, budget: 2, vibe: 50 });
  const [currency, setCurrency] = useState<HomeCurrency>("USD");
  const { origin, setOrigin } = useOrigin();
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
      const trip = await createTrip(draft, did);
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
    <div className="noth-home min-h-dvh">
    <div className="mx-auto flex min-h-dvh max-w-[560px] flex-col">
      <header className="sticky top-0 z-10 px-4 pt-3 pb-3">
        <div className="flex items-center justify-between">
          {step > 0 ? (
            <IconBtn label="Back" onClick={() => go(-1)}>
              <ArrowLeft size={18} />
            </IconBtn>
          ) : (
            <IconBtn label="Close" onClick={() => router.push("/")}>
              <X size={18} />
            </IconBtn>
          )}
          <span className="text-[13px] font-medium text-ink-3">
            <span className="num">{step + 1}</span> of <span className="num">{shownSteps.length}</span> · {STEPS[step]}
          </span>
          <div className="flex items-center gap-1.5">
            <ThemeToggle compact />
            <NavAuthButton compact />
          </div>
        </div>
        <div className={cn("mt-3 grid gap-1.5", shownSteps.length === 2 ? "grid-cols-2" : "grid-cols-4")} aria-hidden>
          {shownSteps.map((s, i) => (
            <div key={s} className="h-[3px] overflow-hidden rounded-full bg-line">
              <motion.div
                className="h-full bg-primary"
                initial={false}
                animate={{ width: i <= step ? "100%" : "0%" }}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
              />
            </div>
          ))}
        </div>
      </header>

      <main className="relative flex-1 overflow-x-clip px-4 pt-4 pb-44">
        <AnimatePresence mode="wait" custom={dir} initial={false}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -24 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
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
              />
            )}
            {step === 2 && (
              <WhenStep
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

      <footer className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/90 px-4 pt-3 pb-4 backdrop-blur">
        <div className="mx-auto max-w-[528px]">
          {error && <p className="mb-2 text-[13px] text-bad">{error}</p>}
          <Button size="lg" block disabled={!canNext || saving} onClick={() => (isGroupHandoff ? goGroup() : isLast ? submit() : go(1))} className={cn(saving && "opacity-70")}>
            {saving ? "Building…" : ctaLabel}
            {!saving && <ArrowRight size={17} />}
          </Button>
        </div>
      </footer>
    </div>
    </div>
  );
}

function IconBtn({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink transition-colors hover:border-line-strong active:scale-95"
    >
      {children}
    </button>
  );
}
