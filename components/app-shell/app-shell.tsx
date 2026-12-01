"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Menu, Search } from "lucide-react";
import { CommandPalette } from "@/components/app-shell/command-palette";
import { Footer } from "@/components/app-shell/footer";
import { MarketStatusBadge } from "@/components/app-shell/market-status-badge";
import { Sidebar } from "@/components/app-shell/sidebar";
import { MobileDrawer } from "@/components/app-shell/mobile-drawer";
import { MobileTabBar } from "@/components/app-shell/mobile-tab-bar";
import { BrandLogo } from "@/components/ui/brand-logo";
import { useVisibilityRefresh } from "@/hooks/use-visibility-refresh";
import { APP_NAME } from "@/lib/brand";
import { fadeQuick } from "@/lib/motion";

/**
 * Layout frame for every signed-in page: sidebar on desktop, tab bar + drawer
 * on mobile, a global Command/Ctrl+K shortcut, skip-to-content navigation, and footer.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  useVisibilityRefresh();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const isShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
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
        {/* Mobile top bar (< 768px): Wordmark, Search, and US + SGX Market Hours */}
        <header className="sticky top-0 z-30 space-y-2 border-b border-line bg-surface px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsDrawerOpen(true)}
                aria-label="Open menu"
                aria-expanded={isDrawerOpen}
                aria-controls="mobile-navigation"
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface-2 text-ink-2 transition-colors hover:text-ink"
              >
                <Menu size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <Link
                href="/dashboard"
                className="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-ink"
              >
                <BrandLogo size={24} />
                <span>{APP_NAME}</span>
              </Link>
            </div>
            <button
              type="button"
              onClick={() => setIsPaletteOpen(true)}
              aria-label="Search and jump to"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface-2 text-ink-2 transition-colors hover:text-ink"
            >
              <Search size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <MarketStatusBadge layout="inline" />
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-5 outline-none sm:px-6 md:px-8 md:pb-12 md:pt-8"
        >
          <motion.div
            key={pathname}
            initial={{ opacity: 0.85, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            transition={fadeQuick}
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

