"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Users } from "lucide-react";
import { useOrigin } from "@/features/search/useOrigin";
import type { Trip } from "@/features/trips/schema";
import { db } from "@/lib/db/dexie";
import { addPending, getNick, postJson, saveCrewTrip, setNick } from "./client";
import { ensureDeviceId } from "@/features/session/client";

/** "Join the crew": a nickname (optional), then the organiser's plan lands in your trips as crew. */
export function JoinCrew({ token, tripId }: { token: string; tripId: string }) {
  const router = useRouter();
  const { origin } = useOrigin();
  const [nick, setNickState] = useState("");
  const [state, setState] = useState<"idle" | "joining" | "waiting" | "gone" | "error">("idle");

  useEffect(() => setNickState(getNick() ?? ""), []);

  async function join() {
    setState("joining");
    // Your own invite link: just open your trip.
    const mine = await db().trips.get(tripId).catch(() => undefined);
    if (mine && mine.role !== "crew") return router.push(`/trip/${tripId}?tab=crew`);
    const n = nick.trim().slice(0, 20);
    if (n) setNick(n);
    try {
      const r = await postJson<{ tripId: string; isOwner: boolean; trip: Trip | null }>("/api/crew/join", {
        token,
        nick: n || null,
        originCode: origin?.code ?? null,
      });
      if (r.isOwner) {
        // Your own trip, but not on this device any more: restore it from the published copy if there is one.
        if (r.trip) {
          await db().trips.put({ ...r.trip, role: "owner", ownerDeviceId: (await ensureDeviceId()).padEnd(8, "_") });
          return router.push(`/trip/${tripId}?tab=crew`);
        }
        return setState("gone");
      }
      if (r.trip) {
        const home = origin ? { code: origin.code, name: origin.name, city: origin.city, lat: origin.lat, lng: origin.lng } : null;
        await saveCrewTrip(r.trip, home);
        // Lift-off from your own airport, like the organiser's.
        return router.push(`/trip/${r.tripId}?new=1&tab=crew`);
      }
      addPending(r.tripId);
      setState("waiting");
    } catch {
      setState("error");
    }
  }

  if (state === "gone") {
    return (
      <div className="mt-6 rounded-[14px] bg-surface-2 p-4 text-[14px] text-ink-2">
        This is your own invite, but the trip was deleted on this device, so there’s nothing to open. Plan it again and send a fresh link.
        <button onClick={() => router.push("/")} className="mt-3 block h-11 w-full rounded-[12px] bg-primary font-medium text-on-primary">
          Plan a trip
        </button>
      </div>
    );
  }

  if (state === "waiting") {
    return (
      <div className="mt-6 rounded-[14px] bg-ok-soft p-4 text-[14px] text-ink">
        🎉 You’re on the crew! The plan shows up in <b>Your trips</b> as soon as the organiser opens it in Noth.
        <button onClick={() => router.push("/")} className="mt-3 block h-11 w-full rounded-[12px] bg-primary font-medium text-on-primary">
          Go to my trips
        </button>
      </div>
    );
  }

  return (
    <div className="mt-6 text-left">
      <label className="text-[13px] font-medium text-ink-3">
        Your name for the crew
        <input
          value={nick}
          onChange={(e) => setNickState(e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 20))}
          placeholder="e.g. Sam"
          className="mt-1 h-12 w-full rounded-[12px] border border-line bg-white px-3 text-[16px] text-ink outline-none focus:border-primary"
        />
      </label>
      <button
        onClick={join}
        disabled={state === "joining"}
        className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary font-semibold text-on-primary hover:bg-primary-hover"
      >
        {state === "joining" ? <Loader2 size={18} className="animate-spin" /> : <Users size={18} />} Join the crew
      </button>
      <p className="mt-2 text-center text-[12px] text-ink-4">No sign-up. Only your name is shown to the crew.</p>
      {state === "error" && <p className="mt-2 text-center text-[13px] text-bad">Couldn’t join — check your connection and try again.</p>}
    </div>
  );
}
