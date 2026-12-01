"use client";

import { MotionConfig } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { NativeBridge } from "@/components/app-shell/native-bridge";
import {
  markClientAppHydrated,
  primeSnapshotCache,
} from "@/lib/client/snapshot-cache";

/**
 * App-wide client providers.
 *
 * `reducedMotion="user"` makes Framer Motion honour the operating system's
 * "reduce motion" setting by turning transform/layout animations into plain
 * fades, as required for accessibility.
 *
 * Warms the client SWR snapshot cache (`IndexedDB` -> in-memory Map) on mount,
 * and registers `/sw.js` in production (non-localhost) while actively clearing
 * SW caches on localhost so `npm run dev` never serves stale chunks.
 */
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

    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Ignore registration failures in restricted or private contexts.
    });
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <NativeBridge />
      {children}
    </MotionConfig>
  );
}
