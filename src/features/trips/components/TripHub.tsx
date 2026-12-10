"use client";

import { wm } from "@/lib/img";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, BedDouble, Check, Clapperboard, CloudOff, Copy, Eye, Map as MapIcon, Plane, Share2, Trash2, Users } from "lucide-react";
import { BottomSheet, type Snap } from "@/components/ui/BottomSheet";
import { ConfirmSheet } from "@/components/ui/ConfirmSheet";
import { Pill } from "@/components/ui/Pill";
import { cn } from "@/lib/cn";
import { countdown, fmtRange } from "@/lib/format";
import { TripMap } from "@/features/map/TripMap";
import { useAuth } from "@/features/auth/AuthContext";
import { ThemeToggle, useTheme } from "@/features/theme/ThemeProvider";
import { useFx } from "@/features/money/useFx";
import type { RankedStay } from "@/features/planner/engine";
import { useTrip } from "../hooks";
import { createTrip, deleteTrip, updateTrip as saveTrip } from "../repo";
import type { Trip } from "../schema";
import { ensureDeviceId } from "@/features/session/client";
import { resolveHomeAirport } from "@/features/search/useOrigin";
import { postJson, promoter, saveCrewTrip, shareLink, trackRef } from "@/features/social/client";
import { useTripData } from "../useTripData";
import { DialsCard } from "./DialsCard";
import { FlightsPanel } from "./FlightsPanel";
import { InviteCard } from "./InviteCard";
import { PlanPanel } from "./PlanPanel";
import { StaysPanel } from "./StaysPanel";
import { TakeoffPanel } from "./LoadingFlight";
import { ShareReplay } from "@/features/share/ShareReplay";

type Tab = "plan" | "stays" | "flights" | "crew";

export function TripHub({ id, shared }: { id: string; shared?: { trip: Trip; ref: string; creatorName?: string | null } }) {
  const { user, requireSignIn } = useAuth();
  const { theme } = useTheme();
  const localTrip = useTrip(id);
  const isCrew = !shared && localTrip?.role === "crew";
  // Shared link viewers and crew members can't edit the plan (crew keep their own home airport + flight).
  const readOnly = !!shared || isCrew;
  const trip = shared ? shared.trip : localTrip;
  // View-only: every edit path is a no-op (the UI hides them too).
  const updateTrip: typeof saveTrip = shared
    ? async () => shared.trip
    : isCrew
      ? async (tid, patch) => {
          const { origin, bookings } = patch;
          const own = Object.fromEntries(Object.entries({ origin, bookings }).filter(([, v]) => v !== undefined));
          return saveTrip(tid, own);
        }
      : saveTrip;
  const router = useRouter();
  const params = useSearchParams();
  const [activeDay, setActiveDay] = useState<number>(0);
  const data = useTripData(trip, activeDay);
  const fx = useFx(trip?.homeCurrency ?? "USD");

  const [tab, setTab] = useState<Tab>(() => (params.get("tab") === "crew" ? "crew" : "plan"));
  const [snap, setSnap] = useState<Snap>("half");
  const [inset, setInset] = useState(0);
  const [play, setPlay] = useState<{ key: string; from: { lat: number; lng: number }; to: { lat: number; lng: number }; mode: "walk" | "ride" } | null>(null);
  const [playIdx, setPlayIdx] = useState<number | null>(null);
  const [playingNow, setPlayingNow] = useState(false);
  const [focusPoi, setFocusPoi] = useState<string | null>(null);
  const [selectedStay, setSelectedStay] = useState<string | undefined>();
  const [liftoff] = useState(() => params.get("new") === "1");
  const [landed, setLanded] = useState(!liftoff);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  // Point at the Reel button the first time this trip's plan is ready (then never again for this trip).
  const hintKey = `noth.reelHint.${trip?.id ?? ""}`;
  const [reelHint, setReelHint] = useState(false);
  useEffect(() => {
    if (!landed || !data.planReady || !trip) return;
    try {
      if (localStorage.getItem(hintKey)) return;
    } catch {}
    setReelHint(true);
    const t = setTimeout(() => dismissReelHint(), 9000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landed, data.planReady, hintKey]);
  const dismissReelHint = () => {
    setReelHint(false);
    try {
      localStorage.setItem(hintKey, "1");
    } catch {}
  };

  useEffect(() => {
    if (liftoff) router.replace(`/trip/${id}`, { scroll: false });
  }, [liftoff, router, id]);

  // One-time repair: fill missing airport coords or destination photo/extract if saved mid-enrichment.
  const repairedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!trip || readOnly || repairedFor.current === trip.id) return;
    repairedFor.current = trip.id;
    const d0 = trip.destination;
    const needAirport = !d0.airport || d0.airport.lat === undefined || d0.airport.lng === undefined;
    const needProfile = d0.photo === undefined && d0.extract === undefined;
    if (!needAirport && !needProfile) return;
    const part = needAirport && needProfile ? "all" : needAirport ? "airport" : "profile";
    const q = new URLSearchParams({ name: d0.name, country: d0.country, lat: String(d0.lat), lng: String(d0.lng), part, ...(d0.region ? { region: d0.region } : {}) });
    fetch(`/api/destination?${q}`, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((res: {
        profile?: { photo?: { url: string; credit?: string }; extract?: string; wikidata?: string } | null;
        airport?: { code: string; name: string; city: string; lat: number; lng: number } | null;
      } | null) => {
        if (!res) return;
        const patch: Partial<typeof d0> = {};
        const a = res.airport;
        const cur = d0.airport;
        if (a && (!cur || cur.code !== a.code || cur.lat === undefined || Math.abs((cur.lat ?? 0) - a.lat) + Math.abs((cur.lng ?? 0) - a.lng) > 0.02)) {
          patch.airport = { code: a.code, name: a.name, city: a.city, lat: a.lat, lng: a.lng };
        }
        if (needProfile && res.profile) {
          patch.photo = res.profile.photo?.url ?? d0.photo;
          patch.photoCredit = res.profile.photo?.credit ?? d0.photoCredit;
          patch.extract = res.profile.extract ?? d0.extract;
          patch.wikidata = res.profile.wikidata ?? d0.wikidata;
        }
        if (Object.keys(patch).length) void updateTrip(trip.id, { destination: { ...d0, ...patch } });
      })
      .catch(() => {});
  }, [trip, readOnly]);

  /* ---------- share view-only ---------- */
  const [sharing, setSharing] = useState(false);
  const pushShare = useCallback(async (t: Trip) => {
    const r = await postJson<{ path: string }>("/api/share", { trip: t });
    return `${location.origin}${r.path}`;
  }, []);
  const onShare = async () => {
    if (!trip || readOnly) return;
    setSharing(true);
    try {
      const url = await pushShare(trip);
      if (!trip.sharedAt) void saveTrip(trip.id, { sharedAt: Date.now() });
      const res = await shareLink(url, `${trip.destination.name} trip`, `🗺️ My ${trip.destination.name} trip on Noth — day plans, stays & routes:`);
      flash(res === "copied" ? "View-only link copied — friends can look, not touch" : res === "shared" ? "Shared!" : "Couldn’t share");
    } catch (e) {
      flash((e as { status?: number }).status === 503 ? "Sharing needs the database (docker compose up -d)" : "Couldn’t create the link");
    } finally {
      setSharing(false);
    }
  };
  // Group organiser: pin the base hotel (even an auto pick) into the trip so every crew copy uses it.
  const baseNow = data.baseStay?.hotel;
  useEffect(() => {
    if (!localTrip || readOnly || localTrip.mode !== "group" || !baseNow) return;
    if (localTrip.stayId === baseNow.id && localTrip.base?.id === baseNow.id) return;
    void saveTrip(localTrip.id, {
      stayId: baseNow.id,
      base: { id: baseNow.id, name: baseNow.name, lat: baseNow.lat, lng: baseNow.lng, photo: baseNow.photo },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localTrip?.id, localTrip?.stayId, localTrip?.base?.id, baseNow?.id, readOnly]);
  // Crew copy without a start airport (older joins): use this device's home airport.
  useEffect(() => {
    if (!isCrew || !localTrip || localTrip.origin) return;
    void resolveHomeAirport().then(
      (a) => a && saveTrip(localTrip.id, { origin: { code: a.code, name: a.name, city: a.city, lat: a.lat, lng: a.lng } }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCrew, localTrip?.id, localTrip?.origin?.code]);
  // Crew: pull the organiser's latest plan each time you open the trip (only if changed).
  useEffect(() => {
    if (!isCrew || !localTrip) return;
    fetch(`/api/share/${localTrip.id}?since=${localTrip.updatedAt}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { trip?: Trip; unchanged?: boolean } | null) => r?.trip && saveCrewTrip(r.trip))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCrew, localTrip?.id]);
  // Organiser of a group trip: publish the plan so the crew's copies can sync (once; edits then re-sync).
  useEffect(() => {
    if (!localTrip || readOnly || localTrip.mode !== "group" || localTrip.sharedAt) return;
    pushShare(localTrip)
      .then(() => saveTrip(localTrip.id, { sharedAt: Date.now() }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localTrip?.id, localTrip?.mode, localTrip?.sharedAt, readOnly]);
  // Keep the shared copy in step with your edits.
  const syncKey = trip && !readOnly && trip.sharedAt ? `${trip.id}:${trip.updatedAt}` : null;
  useEffect(() => {
    if (!syncKey || !trip) return;
    const t = setTimeout(() => void pushShare(trip).catch(() => {}), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);
  // Friends arriving on a shared link count toward the sharer's promoter level.
  useEffect(() => {
    if (shared) trackRef(params.get("ref") ?? shared.ref, "visit");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const copyTrip = async () => {
    if (!trip) return;
    if (!user) {
      requireSignIn();
      return;
    }
    const did = await ensureDeviceId();
    const mine = await createTrip(
      {
        destination: trip.destination,
        origin: undefined,
        startDate: trip.startDate,
        endDate: trip.endDate,
        mode: trip.mode,
        travelers: trip.travelers,
        homeCurrency: trip.homeCurrency,
        prefs: trip.prefs,
      },
      did,
    );
    trackRef(params.get("ref") ?? shared?.ref, "plan");
    void promoter(true);
    router.push(`/trip/${mine.id}?new=1`);
  };

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((m: string) => {
    setToast(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  const priceLabel = useCallback((s: RankedStay) => (s.best ? fx.money(s.best.perNightUsd, { compact: true }) : null), [fx]);

  // Lift-off starts at YOUR departure airport: the trip's origin, else the home airport we find for you.
  const [homeAirport, setHomeAirport] = useState<{ lat: number; lng: number; code?: string } | null>(null);
  const tripOrigin = trip?.origin;
  const isDrive = trip?.travel === "drive" && !!trip.home;
  const needHome = liftoff && !!trip && !isDrive && (tripOrigin?.lat === undefined || tripOrigin?.lng === undefined);
  useEffect(() => {
    if (!needHome) return;
    let alive = true;
    let found = false;
    void resolveHomeAirport().then((a) => {
      if (!alive) return;
      if (a) {
        found = true;
        setHomeAirport({ lat: a.lat, lng: a.lng, code: a.code });
      } else setLanded(true); // no airport at all: just show the trip
    });
    const giveUp = setTimeout(() => alive && !found && setLanded(true), 8000);
    return () => {
      alive = false;
      clearTimeout(giveUp);
    };
  }, [needHome]);
  const liftoffFrom = useMemo(() => {
    if (!liftoff || !trip) return null;
    // Road trip: start from where you actually are (e.g. Gurdaspur), not an airport.
    if (trip.travel === "drive" && trip.home) return { lat: trip.home.lat, lng: trip.home.lng, code: undefined, name: trip.home.name };
    const o = trip.origin;
    if (o?.lat !== undefined && o.lng !== undefined) return { lat: o.lat, lng: o.lng, code: o.code };
    return homeAirport;
  }, [liftoff, trip, homeAirport]);

  if (trip === undefined) return <div className="min-h-dvh bg-canvas" />;
  if (trip === null) {
    return (
      <div className="mx-auto grid min-h-dvh max-w-[560px] place-items-center px-4 text-center">
        <div>
          <p className="text-[17px] font-semibold">Trip not on this device</p>
          <p className="mt-1 text-ink-3">Sign in with Google to sync trips across devices, or open the original share link.</p>
          <Link href="/" className="mt-4 inline-block font-medium underline underline-offset-4">
            Back to trips
          </Link>
        </div>
      </div>
    );
  }

  const cd = countdown(trip.startDate, trip.endDate);
  const d = trip.destination;

  const onDelete = () => setConfirmDelete(true);

  const tabs: Array<{ id: Tab; label: string; icon: typeof MapIcon }> = [
    { id: "plan", label: "Plan", icon: MapIcon },
    { id: "stays", label: "Stays", icon: BedDouble },
    { id: "flights", label: "Travel", icon: Plane },
    ...(trip.mode === "group" && !shared ? [{ id: "crew" as const, label: "Crew", icon: Users }] : []),
  ];

  const header = (
    <div>
      <div className="flex items-center gap-3">
        <div className="noth-img h-12 w-12 shrink-0 overflow-hidden rounded-[12px] border border-line">
          {d.photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={wm(d.photo, 120)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="noth-frost font-semibold tracking-[-0.045em] truncate text-[24px] leading-tight">{d.name}</h1>
          <div className="num flex items-center gap-1.5 truncate text-[12px] text-ink-3">
            {fmtRange(trip.startDate, trip.endDate)} · {data.days}d · {trip.mode === "solo" ? "solo" : `${trip.travelers} pax`}
          </div>
        </div>
        <Pill tone={cd.tone === "live" ? "ok" : cd.tone === "past" ? "neutral" : "ember"}>
          <span className="num">{cd.label}</span>
        </Pill>
      </div>
      <div className="mt-3 flex gap-1 rounded-[12px] bg-surface-2 p-1" role="tablist">
        {tabs.map(({ id: t, label, icon: Icon }) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              if (snap === "peek") setSnap("half");
            }}
            className={cn(
              "relative inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[9px] text-[13px] font-medium transition-colors",
              tab === t ? "text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            {tab === t && (
              <motion.span
                layoutId="tab-bg"
                className="absolute inset-0 rounded-[9px] bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            )}
            <Icon size={15} className="relative" />
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>
      <div className="h-3" />
    </div>
  );

  return (
    <div className="relative h-dvh overflow-hidden bg-canvas">
      <div className="absolute inset-0 md:left-[440px]">
        <TripMap
          key={theme}
          center={d}
          plan={data.plan}
          routes={data.routes}
          activeDay={activeDay}
          mode={tab === "stays" ? "stays" : tab === "flights" ? "flights" : "plan"}
          stays={data.stays}
          selectedStayId={selectedStay}
          baseStayId={data.baseStay?.hotel.id}
          arrivalAt={isDrive ? null : d.airport?.lat !== undefined && d.airport.lng !== undefined ? { lat: d.airport.lat, lng: d.airport.lng } : null}
          liftoffDrive={isDrive}
          startName={isDrive ? trip.home?.name : undefined}
          arrivalCode={d.airport?.code}
          priceLabel={priceLabel}
          focusPoiId={focusPoi}
          onPoi={(pid) => {
            setTab("plan");
            setFocusPoi(pid);
            const day = data.plan.find((x) => x.stops.some((s) => s.poi.id === pid));
            if (day) setActiveDay(day.index);
          }}
          onStay={(sid) => {
            setTab("stays");
            setSelectedStay(sid);
            if (snap === "peek") setSnap("half");
          }}
          liftoff={liftoffFrom}
          play={play}
          onPlayDone={() => setPlayingNow(false)}
          onLiftoffDone={() => {
            setLanded(true);
            flash(`Welcome to ${d.name} — your days are mapped`);
          }}
          bottomInset={inset}
        />
      </div>

      {/* Floating top controls */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between p-3 md:left-[440px]">
        <Link
          href="/"
          aria-label="All trips"
          className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-surface shadow-[var(--shadow-float)] md:fixed md:top-3 md:left-3"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex items-center gap-2">
          <div className="pointer-events-auto">
            <ThemeToggle compact />
          </div>
          {/* Main Character mode: appears only once the whole plan is built (a reel of a half-built trip looks broken) */}
          <AnimatePresence>
            {landed && data.planReady && (
              <motion.span
                key="reel"
                initial={{ opacity: 0, scale: 0.6, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ type: "spring", stiffness: 420, damping: 22 }}
                className="pointer-events-auto relative"
              >
                {reelHint && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-[#ee2a7b]/40" />}
                <button
                  onClick={() => {
                    dismissReelHint();
                    setReelOpen(true);
                  }}
                  aria-label="Make a reel of this trip"
                  className={cn(
                    "relative inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold shadow-[var(--shadow-float)] transition hover:-translate-y-0.5",
                    reelHint ? "bg-gradient-to-tr from-[#f9ce34] via-[#ee2a7b] to-[#6228d7] text-white" : "bg-surface text-ink",
                  )}
                >
                  <Clapperboard size={15} /> Reel
                </button>
                <AnimatePresence>
                  {reelHint && (
                    <motion.button
                      onClick={dismissReelHint}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      transition={{ delay: 0.35 }}
                      className="absolute top-[calc(100%+10px)] right-0 flex w-[220px] flex-col items-end text-right"
                    >
                      <motion.svg
                        width="34"
                        height="40"
                        viewBox="0 0 34 40"
                        fill="none"
                        className="mr-6 text-[#ee2a7b]"
                        animate={{ y: [0, -6, 0] }}
                        transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
                      >
                        <path d="M6 38 C 8 22, 16 12, 27 5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                        <path d="M17 4 L 28 4 L 25 15" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                      </motion.svg>
                      <span className="mt-1 rounded-[14px] bg-ink px-3 py-2 text-[13px] leading-snug font-medium text-on-ink shadow-[var(--shadow-float)]">
                        Your trip’s all planned ✨ Turn it into a reel for your story
                      </span>
                    </motion.button>
                  )}
                </AnimatePresence>
              </motion.span>
            )}
          </AnimatePresence>
          {data.offlineCopy && (
            <span className="pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[12px] text-ink-3 shadow-[var(--shadow-float)]">
              <CloudOff size={13} /> Offline copy
            </span>
          )}
          {shared ? (
            <span className="pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[13px] font-medium text-ink-2 shadow-[var(--shadow-float)]">
              <Eye size={15} /> View only
            </span>
          ) : isCrew ? (
            <>
              <span className="pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[13px] font-semibold text-primary shadow-[var(--shadow-float)]">
                <Users size={15} /> Crew
              </span>
              <button
                onClick={onDelete}
                aria-label="Leave trip"
                className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-surface text-ink-3 shadow-[var(--shadow-float)] hover:text-bad"
              >
                <Trash2 size={17} />
              </button>
            </>
          ) : (
            <>
              <button
                onClick={onShare}
                disabled={sharing}
                aria-label="Share view-only link"
                className="pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-on-primary shadow-[var(--shadow-float)] hover:bg-primary-hover"
              >
                <Share2 size={15} /> {sharing ? "Linking…" : "Share"}
              </button>
              <button
                onClick={onDelete}
                aria-label="Delete trip"
                className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-surface text-ink-3 shadow-[var(--shadow-float)] hover:text-bad"
              >
                <Trash2 size={17} />
              </button>
            </>
          )}
        </div>
      </div>

      <AnimatePresence>{liftoff && !landed && <TakeoffPanel name={d.name} from={isDrive ? trip.home?.name : liftoffFrom?.code} to={isDrive ? d.name : d.airport?.code} drive={isDrive} />}</AnimatePresence>

      <motion.div initial={liftoff ? { opacity: 0 } : false} animate={{ opacity: landed ? 1 : 0 }} transition={{ duration: 0.35 }}>
        <BottomSheet header={header} snap={snap} onSnap={setSnap} onInset={setInset}>
          {tab === "plan" && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
              {isCrew ? (
                <div className="rounded-[16px] border border-primary/30 bg-primary-soft p-3.5">
                  <div className="text-[14px] font-semibold text-ink">🧢 You’re crew on this trip</div>
                  <p className="mt-0.5 text-[13px] text-ink-2">
                    The organiser shapes the plan and it updates here automatically. Your home airport and flight are yours to set in Travel.
                  </p>
                </div>
              ) : readOnly ? (
                <div className="rounded-[16px] border border-primary/30 bg-primary-soft p-3.5">
                  <div className="text-[14px] font-semibold text-ink">
                    👀 {shared?.creatorName ? `${shared.creatorName} shared this trip with you` : "A friend shared this trip with you"}
                  </div>
                  <p className="mt-0.5 text-[13px] text-ink-2">It’s view-only. Want to tweak it? Sign in with Google to save your own copy.</p>
                  <button
                    onClick={copyTrip}
                    className="mt-2.5 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] bg-primary text-[14px] font-semibold text-on-primary hover:bg-primary-hover"
                  >
                    <Copy size={15} /> Plan my own copy
                  </button>
                </div>
              ) : (
                <DialsCard trip={trip} />
              )}
              <PlanPanel
                trip={trip}
                plan={data.plan}
                activeDay={activeDay}
                onDay={(x) => {
                  setActiveDay(x);
                  setFocusPoi(null);
                  setPlay(null);
                  setPlayIdx(null);
                }}
                onPlay={(day, i) => {
                  const a = day.stops[i]!.poi;
                  const b = day.stops[i + 1]!;
                  setPlay({ key: `${day.index}:${i}:${Date.now()}`, from: a, to: b.poi, mode: b.legMode });
                  setPlayIdx(i);
                  setPlayingNow(true);
                  setFocusPoi(null);
                  if (snap !== "peek") setSnap("peek");
                }}
                onEdit={
                  readOnly
                    ? undefined
                    : (edits, hide) => {
                        void updateTrip(trip.id, { edits, ...(hide.length ? { hidden: [...new Set([...trip.hidden, ...hide])] } : {}) });
                        flash("Day updated");
                      }
                }
                playingIndex={playIdx}
                playingNow={playingNow}
                focusPoiId={focusPoi}
                onFocus={(pid) => setFocusPoi(pid)}
                onSkip={
                  readOnly
                    ? undefined
                    : (pid) => {
                        void updateTrip(trip.id, { hidden: [...new Set([...trip.hidden, pid])] });
                        flash("Skipped — plan updated");
                      }
                }
                loading={data.loadingPlaces}
                error={data.placesError}
                sightsCount={data.sightsCount}
                baseStay={data.baseStay}
                baseIsAuto={data.baseIsAuto}
                onOpenStays={() => {
                  setTab("stays");
                  if (data.baseStay) setSelectedStay(data.baseStay.hotel.id);
                }}
              />
              {trip.hidden.length > 0 && !readOnly && (
                <button
                  onClick={() => void updateTrip(trip.id, { hidden: [] })}
                  className="justify-self-center text-[13px] font-medium text-ink-3 underline underline-offset-4"
                >
                  Bring back {trip.hidden.length} skipped place{trip.hidden.length > 1 ? "s" : ""}
                </button>
              )}
            </div>
          )}
          {tab === "stays" && (
            <StaysPanel
              trip={trip}
              stays={data.stays}
              nights={data.nights}
              loading={data.hotelsLoading}
              error={data.hotelsError}
              progress={data.rateProgress}
              money={fx.money}
              selectedId={selectedStay}
              onSelect={setSelectedStay}
              picks={data.picks}
              baseId={data.baseStay?.hotel.id}
              checkedAt={data.checkedAt}
              previousLow={data.previousLow}
              rooms={data.rooms}
              onMakeBase={(sid) => {
                void updateTrip(trip.id, { stayId: sid });
                setTab("plan");
                flash("Base set — every day now starts and ends here");
              }}
              onBudget={(v) => {
                // New budget → re-pick the hotel, unless you've booked one.
                const booked = (trip.bookings ?? []).some((b) => b.kind === "stay");
                void updateTrip(trip.id, { prefs: { ...trip.prefs, budget: v }, ...(booked ? {} : { stayId: undefined, base: undefined }) });
              }}
              onBooked={(b) => {
                const rest = (trip.bookings ?? []).filter((x) => !(x.kind === "stay"));
                // A booked hotel becomes the base: days start and end there.
                void updateTrip(trip.id, { bookings: [...rest, b], stayId: b.ref });
                flash(`Booked ${b.name} 🎉 — it's now your base`);
              }}
              onUnbook={(ref) => void updateTrip(trip.id, { bookings: (trip.bookings ?? []).filter((x) => !(x.kind === "stay" && x.ref === ref)) })}
              onLoadMore={data.loadMoreRates}
              readOnly={readOnly}
            />
          )}
          {tab === "flights" && (
            <FlightsPanel
              trip={trip}
              data={data.flights.data}
              loading={data.flights.loading}
              plan={data.plan}
              region={data.region}
              money={fx.money}
              onBooked={(b) => {
                const rest = (trip.bookings ?? []).filter((x) => !(x.kind === "flight" && x.ref === b.ref));
                void updateTrip(trip.id, { bookings: [...rest, b] });
                flash("Flight marked as booked ✈️");
              }}
              onUnbook={(ref) => void updateTrip(trip.id, { bookings: (trip.bookings ?? []).filter((x) => !(x.kind === "flight" && x.ref === ref)) })}
              readOnly={!!shared}
            />
          )}
          {tab === "crew" && <InviteCard trip={trip} isCrew={isCrew} />}
        </BottomSheet>
      </motion.div>

      <ShareReplay open={reelOpen} onClose={() => setReelOpen(false)} input={{ trip, plan: data.plan, routes: data.routes }} />

      <ConfirmSheet
        open={confirmDelete}
        title={isCrew ? `Leave the ${d.name} trip?` : `Delete ${d.name}?`}
        body={
          isCrew
            ? "You’ll leave the crew and the trip disappears from your trips. You can rejoin with the invite link."
            : "This removes the trip and its saved plan from this device. It can’t be undone."
        }
        confirmLabel={isCrew ? "Leave trip" : "Delete trip"}
        danger
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          if (isCrew || trip.mode === "group") void postJson("/api/crew/leave", { tripId: trip.id }).catch(() => {});
          if (!isCrew && user) void fetch(`/api/trips/${trip.id}`, { method: "DELETE", credentials: "same-origin" }).catch(() => {});
          void deleteTrip(trip.id).then(() => router.replace("/"));
        }}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4 md:left-[440px]"
            role="status"
          >
            <div className="flex items-center gap-2 rounded-full bg-ink py-2.5 pr-4 pl-3 text-[14px] text-on-ink shadow-[var(--shadow-float)]">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-ok text-white">
                <Check size={13} strokeWidth={3} />
              </span>
              {toast}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
