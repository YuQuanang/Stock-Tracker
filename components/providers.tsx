"use client";

import { MotionConfig } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { NativeBridge } from "@/components/app-shell/native-bridge";
import { ToastProvider } from "@/components/ui/toast";
import {
  markClientAppHydrated,
  primeSnapshotCache,
} from "@/lib/client/snapshot-cache";

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    markClientAppHydrated();
    void primeSnapshotCache();

    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "::1" ||
      window.location.hostname === "10.0.2.2";

    /* Unregister service workers on localhost so dev never serves stale chunks. */
    if (process.env.NODE_ENV !== "production" || isLocalhost) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) =>
          Promise.all(regs.map((registration) => registration.unregister())),
        )
        .catch(() => {});

      if ("caches" in window) {
        caches
          .keys()
          .then((keys) =>
            Promise.all(
              keys
                .filter(
                  (key) =>
                    key.startsWith("folio-static-") ||
                    key.startsWith("kestrel-static-") ||
                    key.startsWith("kestrel-pages-"),
                )
                .map((key) => caches.delete(key)),
            ),
          )
          .catch(() => {});
      }
      return;
    }

    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <NativeBridge />
        {children}
      </ToastProvider>
    </MotionConfig>
  );
}
