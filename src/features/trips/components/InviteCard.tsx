"use client";

import { useEffect, useState } from "react";
import { Check, Crown, Link2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { ensureDeviceId } from "@/features/session/client";
import { useAuth } from "@/features/auth/AuthContext";
import { getNick, setNick, shareLink } from "@/features/social/client";
import type { Trip } from "../schema";

interface Member {
  nick: string | null;
  role: "owner" | "crew";
  originCode?: string | null;
  you: boolean;
}

const COLORS = ["#ff5a1f", "#ff3d6e", "#22a06b", "#f5a623", "#0ea5e9", "#8b5cf6", "#ef4444"];

/** Crew: everyone on the trip by name (live), plus the signed invite link for the organiser. */
export function InviteCard({ trip, isCrew = false }: { trip: Trip; isCrew?: boolean }) {
  const { user } = useAuth();
  const [state, setState] = useState<"idle" | "loading" | "copied" | "error">("idle");
  const [link, setLink] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [nick, setNickState] = useState("");
  const [needNick, setNeedNick] = useState(false);

  useEffect(() => {
    const n = user?.name ?? getNick();
    setNickState(n ?? "");
    setNeedNick(!n);
    let alive = true;
    const load = () =>
      ensureDeviceId()
        .then(() => fetch(`/api/crew/${trip.id}`, { cache: "no-store", credentials: "same-origin" }))
        .then((r) => (r.ok ? (r.json() as Promise<{ members: Member[] }>) : null))
        .then((r) => alive && r && setMembers(r.members))
        .catch(() => {});
    void load();
    // New friends show up while you watch.
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [trip.id, user?.name]);

  async function invite() {
    setState("loading");
    try {
      await ensureDeviceId();
      const n = (user?.name ?? nick).trim().slice(0, 30);
      if (n) {
        setNick(n);
        setNeedNick(false);
      }
      const res = await fetch("/api/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tid: trip.id,
          dst: trip.destination.name,
          cc: trip.destination.countryCode,
          sd: trip.startDate,
          ed: trip.endDate,
          n: trip.travelers,
          nick: n || undefined,
          originCode: trip.origin?.code ?? undefined,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { path } = (await res.json()) as { path: string };
      const url = `${location.origin}${path}`;
      setLink(url);
      await shareLink(url, `Join my ${trip.destination.name} trip`, `🧳 Join my ${trip.destination.name} trip on Noth:`);
      setState("copied");
      setTimeout(() => setState("idle"), 2200);
      // Owner row now exists: refresh the list.
      fetch(`/api/crew/${trip.id}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((r: { members: Member[] } | null) => r && setMembers(r.members))
        .catch(() => {});
    } catch {
      setState("error");
    }
  }

  const list = members ?? [];
  const joined = list.length || 1;
  const empty = Math.max(0, trip.travelers - joined);

  return (
    <div className="noth-spot rounded-[16px] border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <div className="text-[15px] font-semibold">Crew</div>
        <div className="text-[13px] text-ink-3">
          <span className="num">{joined}</span> of <span className="num">{trip.travelers}</span> joined
        </div>
      </div>

      <ul className="mt-3 grid gap-2">
        {(list.length ? list : [{ nick: getNick(), role: "owner" as const, you: true }]).map((m, i) => {
          const name = m.nick ?? (m.role === "owner" ? "Organiser" : `Friend ${i}`);
          return (
            <li key={i} className="flex items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[14px] font-semibold text-white" style={{ background: COLORS[i % COLORS.length] }}>
                {name.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                {name}
                {m.you && <span className="font-normal text-ink-3"> (you)</span>}
                {m.originCode && (
                  <span className="num ml-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-normal text-ink-3">✈️ {m.originCode}</span>
                )}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  m.role === "owner" ? "bg-[#fff4d6] text-[#a86b00]" : "bg-primary-soft text-primary",
                )}
              >
                {m.role === "owner" ? (
                  <>
                    <Crown size={11} /> Organiser
                  </>
                ) : (
                  "Crew"
                )}
              </span>
            </li>
          );
        })}
        {Array.from({ length: Math.min(empty, 4) }).map((_, i) => (
          <li key={`e${i}`} className="flex items-center gap-3 text-[13px] text-ink-4">
            <span className="h-9 w-9 rounded-full border-2 border-dashed border-line-strong" />
            Waiting for a friend…
          </li>
        ))}
        {empty > 4 && <li className="pl-12 text-[12px] text-ink-4">+{empty - 4} more spots</li>}
      </ul>

      {!isCrew && (
        <>
          {needNick && (
            <input
              value={nick}
              onChange={(e) => setNickState(e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 20))}
              placeholder="Your name (shown to the crew)"
              className="mt-3 h-11 w-full rounded-[10px] border border-line bg-white px-3 text-[15px] outline-none focus:border-primary"
            />
          )}
          <Button variant="secondary" block className="mt-3" onClick={invite} disabled={state === "loading"}>
            {state === "copied" ? <Check size={16} className="text-ok" /> : <Link2 size={16} />}
            {state === "copied" ? "Invite link ready" : state === "loading" ? "Signing link…" : "Invite friends to the crew"}
          </Button>
          {link && (
            <p className="num mt-2 truncate text-[11px] text-ink-4" title={link}>
              {link}
            </p>
          )}
          {state === "error" && <p className="mt-2 text-[13px] text-bad">Couldn’t create a link. Are you online?</p>}
        </>
      )}
      {isCrew && <p className="mt-3 text-[12px] text-ink-4">Only people on this trip can see these names.</p>}
    </div>
  );
}
