"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { CommandPalette } from "@/components/app-shell/command-palette";
import { Footer } from "@/components/app-shell/footer";
import { MarketStatusBadge } from "@/components/app-shell/market-status-badge";
import { Sidebar } from "@/components/app-shell/sidebar";
import { MobileDrawer } from "@/components/app-shell/mobile-drawer";
import { MobileTabBar } from "@/components/app-shell/mobile-tab-bar";
import { BrandLogo } from "@/components/ui/brand-logo";
import { useVisibilityRefresh } from "@/hooks/use-visibility-refresh";
import { APP_NAME } from "@/lib/brand";
import { pageTransition } from "@/lib/motion";

/**
 * Layout frame for every signed-in page:
 * - Desktop (`>= 768px`): left Sidebar + Command/Ctrl+K palette.
 * - Mobile / APK (`< 768px`): constant 48px always-minimised top bar
 *   (Wordmark + compact US/SGX status pill) and thumb-reachable bottom tab bar.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  useVisibilityRefresh();

  // Warm primary bottom-bar routes during idle time after initial paint so
  // tab transitions never wait on cold JS chunk or route discovery.
  useEffect(() => {
    const primaryRoutes = [
      "/dashboard",
      "/holdings",
      "/watchlist",
      "/benchmarks",
      "/settings",
    ];
    const timer = window.setTimeout(() => {
      for (const route of primaryRoutes) {
        if (route !== window.location.pathname) {
          router.prefetch(route);
        }
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [router]);

  // Snap cleanly to the top of the page on route navigation so top content is
  // always completely visible below the 48px mobile top bar.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const isShortcut =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (isShortcut) {
        event.preventDefault();
        setIsPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!isPaletteOpen && !isDrawerOpen) {
      return;
    }
    function handleBackRequest(event: Event): void {
      if (event.defaultPrevented) {
        return;
      }
      if (isPaletteOpen) {
        event.preventDefault();
        setIsPaletteOpen(false);
      } else if (isDrawerOpen) {
        event.preventDefault();
        setIsDrawerOpen(false);
      }
    }
    window.addEventListener("kestrel:back-request", handleBackRequest);
    return () =>
      window.removeEventListener("kestrel:back-request", handleBackRequest);
  }, [isPaletteOpen, isDrawerOpen]);

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-[10px] focus:bg-accent focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-accent-ink focus:shadow-raised"
      >
        Skip to main content
      </a>

      <Sidebar onOpenCommandPalette={() => setIsPaletteOpen(true)} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Slim always-minimised mobile top bar (48px + safe-area top) */}
        <header className="fixed inset-x-0 top-0 z-30 border-b border-line bg-surface px-4 pt-[env(safe-area-inset-top)] md:hidden">
          <div className="flex h-12 items-center justify-between gap-2">
            <Link
              href="/dashboard"
              className="flex shrink-0 items-center gap-2 text-[16px] font-semibold tracking-tight text-ink"
            >
              <BrandLogo size={24} />
              <span>{APP_NAME}</span>
            </Link>

            <MarketStatusBadge layout="minimized" />
          </div>
        </header>

        {/* Exact 48px (+ safe-area) spacer matching the fixed mobile header */}
        <div
          aria-hidden="true"
          className="h-[calc(3rem+env(safe-area-inset-top))] w-full shrink-0 md:hidden"
        />

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-4 outline-none sm:px-6 md:px-8 md:pb-12 md:pt-8"
        >
          <motion.div
            key={pathname}
            initial={{ opacity: 0.92, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={pageTransition}
            style={{ willChange: "transform, opacity" }}
          >
            {children}
          </motion.div>
          <Footer />
        </main>
      </div>

      <MobileTabBar
        isMenuOpen={isDrawerOpen}
        onOpenMenu={() => setIsDrawerOpen((open) => !open)}
      />
      <MobileDrawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)} />
      <CommandPalette isOpen={isPaletteOpen} onClose={() => setIsPaletteOpen(false)} />
    </div>
  );
}
