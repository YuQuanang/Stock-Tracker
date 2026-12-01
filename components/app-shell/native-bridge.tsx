"use client";

import { App } from "@capacitor/app";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { GAIN_SCHEME_STORAGE_KEY } from "@/lib/theme";

interface KestrelWidgetPlugin {
  syncCredentials(options: {
    serverUrl: string;
    widgetToken: string;
    gainScheme: string;
  }): Promise<void>;
  syncGainScheme(options: { gainScheme: string }): Promise<void>;
  refreshWidgets(): Promise<void>;
  clearCredentials(): Promise<void>;
  consumePendingRoute(): Promise<{ path?: string | null }>;
}

const KestrelWidget = registerPlugin<KestrelWidgetPlugin>("KestrelWidget");

function readActiveGainScheme(): string {
  try {
    return window.localStorage.getItem(GAIN_SCHEME_STORAGE_KEY) || "green-up";
  } catch {
    return "green-up";
  }
}

/**
 * Wires splash screen dismissal, foreground sync, hardware/gesture Back
 * navigation, and Android Home Screen Widget credential/deep-link sync when
 * running inside the Capacitor APK (`MainActivity` configures dark system bars
 * and single-pass window insets natively).
 * Complete no-op in desktop and mobile web browsers.
 */
export function NativeBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const hasSyncedWidgetAuthRef = useRef(false);

  // Sync read-only widget token once signed into the app (and re-sync if user
  // signs out and signs back in).
  useEffect(() => {
    if (typeof window === "undefined" || !Capacitor.isNativePlatform()) {
      return;
    }

    if (!pathname || pathname === "/login") {
      hasSyncedWidgetAuthRef.current = false;
      return;
    }

    if (hasSyncedWidgetAuthRef.current) {
      return;
    }
    hasSyncedWidgetAuthRef.current = true;

    void (async () => {
      try {
        const res = await fetch("/api/auth/widget-token", {
          method: "POST",
          credentials: "same-origin",
        });
        if (!res.ok) {
          hasSyncedWidgetAuthRef.current = false;
          return;
        }
        const data = (await res.json()) as { token?: string };
        if (!data.token) {
          hasSyncedWidgetAuthRef.current = false;
          return;
        }
        await KestrelWidget.syncCredentials({
          serverUrl: window.location.origin,
          widgetToken: data.token,
          gainScheme: readActiveGainScheme(),
        });
      } catch {
        hasSyncedWidgetAuthRef.current = false;
      }
    })();
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined" || !Capacitor.isNativePlatform()) {
      return;
    }

    let backHandle: PluginListenerHandle | undefined;
    let stateHandle: PluginListenerHandle | undefined;
    let disposed = false;

    function navigateFromWidget(targetPath: string) {
      (
        window as Window & { __kestrelSuppressVisibilityRefreshUntil?: number }
      ).__kestrelSuppressVisibilityRefreshUntil = Date.now() + 5_000;
      router.push(targetPath);
    }

    async function checkPendingWidgetDeepLink(): Promise<boolean> {
      try {
        const result = await KestrelWidget.consumePendingRoute();
        if (result?.path && result.path.startsWith("/")) {
          navigateFromWidget(result.path);
          return true;
        }
      } catch {
        // Ignore if plugin unavailable
      }
      return false;
    }

    function handleThemeChange() {
      void KestrelWidget.syncGainScheme({
        gainScheme: readActiveGainScheme(),
      }).catch(() => undefined);
    }

    function handleWidgetRefresh() {
      void KestrelWidget.refreshWidgets().catch(() => undefined);
    }

    function handleWidgetLogout() {
      hasSyncedWidgetAuthRef.current = false;
      void KestrelWidget.clearCredentials().catch(() => undefined);
    }

    function handleDirectNavigate(event: Event) {
      const detail = (event as CustomEvent<{ path?: string }>).detail;
      if (detail?.path && detail.path.startsWith("/")) {
        void KestrelWidget.consumePendingRoute().catch(() => undefined);
        navigateFromWidget(detail.path);
      }
    }

    window.addEventListener("folio-theme-change", handleThemeChange);
    window.addEventListener("kestrel:widget-refresh", handleWidgetRefresh);
    window.addEventListener("kestrel:widget-logout", handleWidgetLogout);
    window.addEventListener("kestrel:navigate", handleDirectNavigate);

    async function setupNativeListeners() {
      try {
        await SplashScreen.hide();
      } catch {
        // Ignore if already hidden
      }

      await checkPendingWidgetDeepLink();

      const bHandle = await App.addListener("backButton", ({ canGoBack }) => {
        // 1. Close any open modal Sheet, CommandPalette, or MobileDrawer first.
        const overlayEvent = new Event("kestrel:back-request", {
          cancelable: true,
        });
        window.dispatchEvent(overlayEvent);
        if (overlayEvent.defaultPrevented) {
          return;
        }

        // 2. Navigate back within Kestrel history, or return to Dashboard, or minimize.
        const path = window.location.pathname;
        if (path === "/dashboard" || path === "/login") {
          void App.minimizeApp();
          return;
        }

        if (canGoBack && window.history.length > 1) {
          window.history.back();
        } else {
          router.push("/dashboard");
        }
      });

      const sHandle = await App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          void checkPendingWidgetDeepLink().then((didNavigate) => {
            if (!didNavigate) {
              window.dispatchEvent(new Event("kestrel:app-resume"));
            }
          });
        }
      });

      if (disposed) {
        await bHandle.remove();
        await sHandle.remove();
      } else {
        backHandle = bHandle;
        stateHandle = sHandle;
      }
    }

    void setupNativeListeners();

    return () => {
      disposed = true;
      window.removeEventListener("folio-theme-change", handleThemeChange);
      window.removeEventListener("kestrel:widget-refresh", handleWidgetRefresh);
      window.removeEventListener("kestrel:widget-logout", handleWidgetLogout);
      window.removeEventListener("kestrel:navigate", handleDirectNavigate);
      void backHandle?.remove();
      void stateHandle?.remove();
    };
  }, [router]);

  return null;
}
