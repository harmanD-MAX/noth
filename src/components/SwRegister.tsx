"use client";

import { useEffect } from "react";
import { pruneCache } from "@/lib/db/dexie";

/** Registers the offline-shell service worker in production and trims stale IndexedDB cache on boot. */
export function SwRegister() {
  useEffect(() => {
    void pruneCache();
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
