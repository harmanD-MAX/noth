"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";
import { restoreBackup } from "./client";

const ERR = {
  bad_code: "That doesn’t look like a Noth recovery code (NOTH- followed by 20 letters/numbers).",
  not_found: "No backup found for that code. Check for typos.",
  offline: "Couldn’t reach Noth. Check your connection and try again.",
  corrupt: "The backup couldn’t be decrypted with this code.",
} as const;

/** Paste your recovery code → trips come back on this device, decrypted locally. */
export function RestoreForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // A code in the link's #fragment never reaches any server.
  useEffect(() => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h) setCode(h);
  }, []);

  const go = async () => {
    setBusy(true);
    setErr(null);
    const r = await restoreBackup(code);
    setBusy(false);
    if (!r.ok) return setErr(ERR[r.error]);
    router.push("/");
  };

  return (
    <div className="noth-home min-h-dvh">
      <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-4">
        <header className="flex h-14 items-center">
          <Wordmark />
        </header>
        <main className="grid flex-1 place-items-center pb-20">
          <div className="w-full rounded-[24px] border border-line bg-white p-6">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-ok-soft text-ok">
              <ShieldCheck size={22} />
            </span>
            <h1 className="noth-frost font-semibold tracking-[-0.045em] mt-3 text-[34px] leading-[1.02]">Restore your trips</h1>
            <p className="mt-1 text-[14px] text-ink-3">Enter the recovery code you saved. Your trips are decrypted on this device; Noth never sees them.</p>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.slice(0, 40))}
              placeholder="NOTH-XXXX-XXXX-XXXX-XXXX-XXXX"
              autoCapitalize="characters"
              spellCheck={false}
              className="num mt-4 h-12 w-full rounded-[12px] border border-line px-3 text-[16px] tracking-[0.04em] outline-none focus:border-primary"
            />
            {err && <p className="mt-2 text-[13px] text-bad">{err}</p>}
            <button onClick={go} disabled={busy || code.length < 20} className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary font-semibold text-on-primary disabled:bg-ink-4">
              {busy && <Loader2 size={16} className="animate-spin" />} Restore my trips
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
