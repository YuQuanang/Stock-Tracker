"use client";

import { App } from "@capacitor/app";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Wires native Android system bars, splash screen dismissal, foreground sync,
 * and hardware/gesture Back navigation when running inside the Capacitor APK.
 * Complete no-op in desktop and mobile web browsers.
 */
export function NativeBridge() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined" || !Capacitor.isNativePlatform()) {
      return;
    }

    let backHandle: PluginListenerHandle | undefined;
    let stateHandle: PluginListenerHandle | undefined;
    let disposed = false;

    async function setupNativeListeners() {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: "#0E1117" });
        await StatusBar.setStyle({ style: Style.Dark });
      } catch {
        // Ignore if StatusBar plugin is unavailable on current platform
      }

      try {
        await SplashScreen.hide();
      } catch {
        // Ignore if already hidden
      }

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
          window.dispatchEvent(new Event("kestrel:app-resume"));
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
      void backHandle?.remove();
      void stateHandle?.remove();
    };
  }, [router]);

  return null;
}
