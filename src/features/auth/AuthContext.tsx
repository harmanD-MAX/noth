"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, LogOut, Pencil, Plane, ShieldCheck, UserCheck, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { setNick } from "@/features/social/client";

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  googleName: string | null;
  avatar: string | null;
  needsName: boolean;
}

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  configured: boolean;
  refresh: () => Promise<AuthUser | null>;
  requireSignIn: (nextPath?: string) => void;
  openNamePrompt: () => void;
  logout: () => Promise<void>;
}

const AuthCtx = createContext<AuthState>({
  user: null,
  loading: true,
  configured: false,
  refresh: async () => null,
  requireSignIn: () => {},
  openNamePrompt: () => {},
  logout: async () => {},
});

export function useAuth() {
  return useContext(AuthCtx);
}

function GoogleMark({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" aria-hidden>
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.46 1.15-4.22 1.15-3.24 0-5.98-2.19-6.96-5.13H1.03v3.14C3.05 21.15 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.04 14.01c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.19H1.03C.37 7.51 0 8.99 0 10.67s.37 3.16 1.03 4.48l4.01-1.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.85 1.03 7.01l4.01 3.14C6.02 6.94 8.76 4.75 12 4.75Z"
      />
    </svg>
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [loginNext, setLoginNext] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [authBanner, setAuthBanner] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) return null;
      const d = (await r.json()) as { configured: boolean; user: AuthUser | null };
      setConfigured(d.configured);
      setUser(d.user);
      if (d.user?.name) setNick(d.user.name);
      if (d.user?.needsName) {
        setNameInput((d.user.googleName ?? "").replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 30));
        setEditingName(true);
      }
      return d.user;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const params = new URLSearchParams(window.location.search);
    const err = params.get("auth_error");
    if (err) {
      const msg =
        err === "not_configured"
          ? "Google sign-in needs GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env.local."
          : err === "cancelled"
            ? "Google sign-in was cancelled."
            : err === "db_unavailable"
              ? "Database is offline — start Postgres before signing in."
              : "Google sign-in couldn’t be completed. Try again.";
      setAuthBanner(msg);
      params.delete("auth_error");
      const qs = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    }
  }, [refresh]);

  const requireSignIn = useCallback((nextPath?: string) => {
    const target = nextPath ?? `${window.location.pathname}${window.location.search}`;
    setLoginNext(target.startsWith("/") ? target : "/");
  }, []);

  const openNamePrompt = useCallback(() => {
    if (!user) return;
    setNameInput((user.name ?? user.googleName ?? "").replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 30));
    setNameErr(null);
    setEditingName(true);
  }, [user]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    setUser(null);
  }, []);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) {
      setNameErr("Please enter a name.");
      return;
    }
    setSavingName(true);
    setNameErr(null);
    try {
      const r = await fetch("/api/auth/name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ name: clean }),
      });
      const data = (await r.json().catch(() => null)) as { user?: AuthUser; error?: string } | null;
      if (!r.ok || !data?.user) {
        setNameErr(data?.error ?? "Couldn’t save your name. Try again.");
        return;
      }
      setUser(data.user);
      if (data.user.name) setNick(data.user.name);
      setEditingName(false);
    } catch {
      setNameErr("Network error — try again.");
    } finally {
      setSavingName(false);
    }
  }

  const mustName = Boolean(user?.needsName);

  return (
    <AuthCtx.Provider value={{ user, loading, configured, refresh, requireSignIn, openNamePrompt, logout }}>
      {children}

      {/* Toast banner for OAuth status or errors */}
      {authBanner && (
        <div className="fixed bottom-4 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-ink px-4 py-2.5 text-[13px] text-on-ink shadow-xl">
          <span>{authBanner}</span>
          <button onClick={() => setAuthBanner(null)} aria-label="Dismiss" className="text-white/70 hover:text-white">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Sign-in box */}
      {loginNext !== null && !user && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-md [animation:noth-fade_200ms_ease-out_both]"
          onClick={() => setLoginNext(null)}
        >
          <div
            className="relative w-full max-w-[400px] rounded-[28px] border border-line bg-surface p-7 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.35)] [animation:noth-rise_380ms_cubic-bezier(.2,.9,.3,1.05)_both]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="noth-login-title"
          >
            <button
              onClick={() => setLoginNext(null)}
              aria-label="Close"
              className="absolute top-4 right-4 grid h-9 w-9 place-items-center rounded-full text-ink-3 transition hover:bg-surface-2 hover:text-ink"
            >
              <X size={18} />
            </button>

            <span className="grid h-12 w-12 place-items-center rounded-[16px] bg-ember-soft text-ember">
              <Plane size={22} className="-rotate-12" />
            </span>
            <h2 id="noth-login-title" className="mt-5 text-[26px] leading-[1.1] font-semibold tracking-[-0.035em] text-ink">
              Save your trip
            </h2>
            <p className="mt-2 text-[15px] leading-[1.5] text-ink-3">Sign in once and your plans follow you to every device.</p>

            {configured ? (
              <a
                href={`/api/auth/google?next=${encodeURIComponent(loginNext)}`}
                className="mt-6 flex h-[52px] w-full items-center justify-center gap-3 rounded-full border border-line-strong bg-surface text-[15px] font-medium text-ink transition hover:border-ink hover:bg-surface-2 active:scale-[0.99]"
              >
                <GoogleMark size={18} />
                <span>Continue with Google</span>
              </a>
            ) : (
              <div className="mt-6 rounded-[14px] border border-warn/30 bg-warn-soft p-3.5 text-[13px] text-ink">
                Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to <code>.env.local</code>, then restart the server.
              </div>
            )}

            <ul className="mt-6 grid gap-2.5 border-t border-line pt-5 text-[13px] text-ink-2">
              {["Your name shows when you share trips", "Friends join and vote with just a name", "Trips sync across all your devices"].map((t) => (
                <li key={t} className="flex items-center gap-2.5">
                  <Check size={15} strokeWidth={2.5} className="shrink-0 text-ok" />
                  {t}
                </li>
              ))}
            </ul>

            <p className="mt-5 flex items-center gap-1.5 text-[12px] text-ink-4">
              <ShieldCheck size={13} /> We only keep your email and name. Never posted.
            </p>
          </div>
        </div>
      )}

      {/* Styled "What should we call you?" modal after Google authentication */}
      {editingName && user && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-md [animation:noth-fade_200ms_ease-out_both]"
          onClick={() => !mustName && setEditingName(false)}
        >
          <form
            onSubmit={saveName}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] overflow-hidden rounded-[28px] border border-line bg-surface shadow-[0_30px_80px_-20px_rgba(0,0,0,0.35)] [animation:noth-rise_380ms_cubic-bezier(.2,.9,.3,1.05)_both]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="noth-name-title"
          >
            <div className="relative px-7 pt-7">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[12px] text-ink-3">
                <UserCheck size={13} /> {user.email}
              </span>
              {!mustName && (
                <button
                  type="button"
                  onClick={() => setEditingName(false)}
                  aria-label="Close"
                  className="absolute top-4 right-4 grid h-9 w-9 place-items-center rounded-full text-ink-3 transition hover:bg-surface-2 hover:text-ink"
                >
                  <X size={18} />
                </button>
              )}
              <h2 id="noth-name-title" className="mt-4 text-[26px] leading-[1.1] font-semibold tracking-[-0.035em] text-ink">
                What should we call you?
              </h2>
              <p className="mt-2 text-[15px] text-ink-3">Shown when you share trips and on your crew list.</p>
            </div>

            <div className="p-7 pt-5">
              <label className="block text-[13px] font-medium text-ink-2">
                Display name
                <input
                  autoFocus
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 30))}
                  placeholder="e.g. Harman"
                  className="mt-2 h-12 w-full rounded-[14px] border border-line-strong bg-surface px-4 text-[16px] text-ink outline-none transition focus:border-ink"
                />
              </label>
              {nameErr && <p className="mt-2 text-[13px] text-bad">{nameErr}</p>}
              <Button type="submit" size="lg" block disabled={savingName || !nameInput.trim()} className="mt-4 rounded-full">
                {savingName ? "Saving…" : mustName ? "Save & continue" : "Update name"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </AuthCtx.Provider>
  );
}

/** Navbar right-corner login / account pill. */
export function NavAuthButton({ compact = false }: { compact?: boolean }) {
  const { user, loading, requireSignIn, openNamePrompt, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  if (loading) return <div className={cn("rounded-full bg-surface-2/80", compact ? "h-9 w-20" : "h-10 w-24")} aria-hidden />;

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => requireSignIn()}
        className={cn(
          "inline-flex items-center gap-2 rounded-full bg-ink font-medium text-on-ink transition hover:opacity-85 active:scale-[0.98]",
          compact ? "h-9 pr-3.5 pl-1.5 text-[13px]" : "h-10 pr-4 pl-2 text-[14px]",
        )}
      >
        <span className="grid h-6 w-6 place-items-center rounded-full bg-white shadow-xs">
          <GoogleMark size={13} />
        </span>
        <span>Sign in</span>
      </button>
    );
  }

  const label = user.name ?? user.googleName ?? user.email.split("@")[0] ?? "Account";
  const initial = label.slice(0, 1).toUpperCase();

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-2 rounded-full border border-line bg-surface-2/90 pr-2.5 pl-1.5 font-medium text-ink transition hover:border-primary/50 hover:bg-surface",
          compact ? "h-9 text-[13px] max-sm:pr-1.5" : "h-10 text-[14px]",
        )}
      >
        <span className="relative shrink-0">
          {user.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.avatar} alt="" referrerPolicy="no-referrer" className="h-6 w-6 rounded-full object-cover" />
          ) : (
            <span className="grid h-6 w-6 place-items-center rounded-full bg-primary text-[12px] font-semibold text-on-primary">{initial}</span>
          )}
          <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-ok" aria-hidden />
        </span>
        {/* On phones the compact pill is just the avatar, so the planning progress bar has room. */}
        <span className={cn("max-w-[110px] truncate", compact && "max-sm:hidden")}>{label}</span>
        <ChevronDown size={14} className={cn("text-ink-3", compact && "max-sm:hidden")} />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-[20px] border border-line bg-surface p-1.5 shadow-[var(--shadow-float)]">
          <div className="border-b border-line px-3 py-2.5">
            <div className="truncate text-[14px] font-semibold text-ink">{label}</div>
            <div className="truncate text-[12px] text-ink-3">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              openNamePrompt();
            }}
            className="mt-1 flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13px] font-medium text-ink-2 transition hover:bg-surface-2 hover:text-ink"
          >
            <Pencil size={14} /> Change display name
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void logout();
            }}
            className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13px] font-medium text-bad transition hover:bg-bad-soft/60"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
