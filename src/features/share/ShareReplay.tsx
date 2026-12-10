"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Download, Link2, IdCard, Loader2, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { H, W, passportImage, playReplay, type ReplayHandle, type ReplayInput } from "./replay";

type Phase = "making" | "ready" | "error";

async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<"shared" | "downloaded"> {
  const file = new File([blob], filename, { type: blob.type });
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text: "Planned on noth ✈️" });
      return "shared";
    } catch {
      /* cancelled: fall through to download */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "downloaded";
}

/**
 * "Main Character" share sheet: a live 9:16 replay of the trip that you can record as a video for TikTok /
 * Reels / Stories, or save as a static Trip Passport image.
 */
export function ShareReplay({ open, onClose, input }: { open: boolean; onClose: () => void; input: ReplayInput }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<ReplayHandle | null>(null);
  const [phase, setPhase] = useState<Phase>("making");
  const [progress, setProgress] = useState(0);
  const [video, setVideo] = useState<Blob | null>(null);
  const [run, setRun] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  // the uploaded copy of this video, so sharing twice doesn't upload twice
  const [link, setLink] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const slug = input.trip.destination.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  // Every play is recorded, so Download / Share are ready the moment it ends — no separate "record" step.
  useEffect(() => {
    if (!open || !canvas.current || !host.current) return;
    setProgress(0);
    setVideo(null);
    setLink(null);
    setPhase("making");
    const h = playReplay(input, canvas.current, host.current, true, setProgress);
    handle.current = h;
    void h.done
      .then((blob) => {
        if (blob && blob.size > 0) {
          setVideo(blob);
          setPhase("ready");
        } else setPhase("error");
      })
      .catch(() => setPhase("error"));
    return () => h.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, run]);

  const copyLink = async () => {
    if (!video || linking) return;
    let url = link;
    if (!url) {
      setLinking(true);
      const r = await fetch(`/api/reels?title=${encodeURIComponent(input.trip.destination.name)}`, { method: "POST", headers: { "content-type": video.type }, body: video }).catch(() => null);
      const d = r?.ok ? ((await r.json()) as { id: string }) : null;
      setLinking(false);
      if (!d) return flash(r?.status === 429 ? "Too many uploads, try again in a few minutes" : "Couldn’t upload the video");
      url = `${location.origin}/reel/${d.id}`;
      setLink(url);
    }
    const ok = await navigator.clipboard?.writeText(url).then(() => true, () => false);
    flash(ok ? "Link copied" : url);
  };

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2200);
  };


  const ext = video?.type.includes("mp4") ? "mp4" : "webm";

  // Portal to <body>: a transformed parent panel would otherwise pull this "fixed" layer off-centre.
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          {/* off-screen map the replay renders from */}
          {/* (wrapped: MapLibre sets position:relative on its container, which would put it back in the layout) */}
          <div aria-hidden className="pointer-events-none fixed top-0 -left-[9999px]">
            <div ref={host} />
          </div>

          <motion.div
            initial={{ y: 30, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full w-full flex-col items-center gap-4 md:grid md:grid-cols-[1fr_auto_1fr] md:items-end md:gap-8"
          >
            <div className="hidden md:block" />
            {/* 9:16 stage, always dead-centre */}
            <div
              className="relative overflow-hidden rounded-[28px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10"
              style={{ height: "min(70dvh, 720px, calc(92vw * 16 / 9))", aspectRatio: "9 / 16" }}
            >
              <canvas ref={canvas} width={W} height={H} className="h-full w-full bg-[#0b0b12]" />
              {phase === "making" && (
                <div className="absolute inset-x-4 top-4 flex items-center gap-2 rounded-full bg-black/55 px-3 py-2 text-[12px] font-medium text-white backdrop-blur">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff4f6a]" /> Making your video
                  <span className="relative ml-1 h-1 flex-1 overflow-hidden rounded-full bg-white/20">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </span>
                </div>
              )}
            </div>

            {/* actions */}
            <div className="w-full max-w-[340px] text-white md:justify-self-start">
              <div className="hidden md:block">
                <div className="font-mono text-[11px] tracking-[0.2em] text-white/50 uppercase">Main character mode</div>
                <h2 className="mt-2 text-[28px] leading-tight font-semibold tracking-[-0.03em]">
                  Your trip, <span className="font-serif font-normal italic">as a reel.</span>
                </h2>
                <p className="mt-2 text-[14px] text-white/60">A 9:16 replay of your route, ready for TikTok, Reels and Stories.</p>
              </div>
              <div className="mt-5 grid gap-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    disabled={!video}
                    onClick={() => {
                      if (!video) return;
                      const url = URL.createObjectURL(video);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `noth-${slug}.${ext}`;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 60_000);
                      flash("Download started: check your browser’s downloads");
                    }}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#ffffff] text-[15px] font-semibold text-black transition hover:bg-[#f0f0f0] disabled:opacity-60"
                  >
                    {video ? <Download size={17} /> : <Loader2 size={17} className="animate-spin" />}
                    {video ? "Download" : `${Math.round(progress * 100)}%`}
                  </button>
                  <button
                    disabled={!video}
                    onClick={copyLink}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white/10 text-[15px] font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/15 disabled:opacity-50"
                  >
                    {linking ? <Loader2 size={17} className="animate-spin" /> : link ? <Check size={17} /> : <Link2 size={17} />}
                    {linking ? "Uploading…" : link ? "Copy link" : "Share link"}
                  </button>
                </div>
                {phase === "making" && <p className="-mt-1 text-[12px] text-white/50">Your video is ready to save when the replay ends.</p>}
                <button
                  onClick={async () => {
                    const png = await passportImage(input);
                    if (png) flash((await shareOrDownload(png, `noth-${slug}-passport.png`, input.trip.destination.name)) === "shared" ? "Shared!" : "Download started: check your browser’s downloads");
                  }}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white/10 text-[15px] font-medium text-white ring-1 ring-white/15 hover:bg-white/15"
                >
                  <IdCard size={17} /> Trip Passport image
                </button>
                <div className="flex gap-2.5">
                  <button
                    onClick={() => setRun((r) => r + 1)}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white/10 text-[14px] font-medium text-white ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-40"
                  >
                    <RotateCcw size={15} /> Replay
                  </button>
                  <button onClick={onClose} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white/10 text-[14px] font-medium text-white ring-1 ring-white/15 hover:bg-white/15">
                    <X size={15} /> Close
                  </button>
                </div>
                {phase === "error" && <p className="text-[13px] text-[#fb7185]">This browser couldn’t record video. Try the Passport image, or Chrome/Safari.</p>}
                {ext === "webm" && phase === "ready" && <p className="text-[12px] text-white/50">Saved as WebM (your browser can’t make MP4). Instagram prefers MP4: try Chrome 126+ or Safari.</p>}
              </div>
            </div>
          </motion.div>

          <AnimatePresence>
            {toast && (
              <motion.div
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 20, opacity: 0 }}
                className="fixed bottom-8 left-1/2 -translate-x-1/2 rounded-full bg-[#ffffff] px-4 py-2.5 text-[14px] font-medium text-black"
              >
                {toast}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
