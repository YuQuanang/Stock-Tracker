"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const MIN_REFRESH_INTERVAL_MS = 5_000;

/**
 * Revalidates server-rendered RSC snapshots when the browser tab or Android
 * WebView returns to the foreground so simultaneous Web + APK sessions stay in
 * lockstep without manual reloads.
 */
export function useVisibilityRefresh(): void {
  const router = useRouter();
  const lastRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    lastRefreshAtRef.current = Date.now();

    function maybeRefresh(): void {
      if (document.visibilityState === "hidden") {
        return;
      }
      const suppressUntil = (
        window as Window & { __kestrelSuppressVisibilityRefreshUntil?: number }
      ).__kestrelSuppressVisibilityRefreshUntil;
      if (typeof suppressUntil === "number" && Date.now() < suppressUntil) {
        return;
      }
      const now = Date.now();
      if (now - lastRefreshAtRef.current < MIN_REFRESH_INTERVAL_MS) {
        return;
      }
      lastRefreshAtRef.current = now;
      router.refresh();
    }

    document.addEventListener("visibilitychange", maybeRefresh);
    window.addEventListener("focus", maybeRefresh);
    window.addEventListener("kestrel:app-resume", maybeRefresh);

    return () => {
      document.removeEventListener("visibilitychange", maybeRefresh);
      window.removeEventListener("focus", maybeRefresh);
      window.removeEventListener("kestrel:app-resume", maybeRefresh);
    };
  }, [router]);
}
