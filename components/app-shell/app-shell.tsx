"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion } from "framer-motion";
import { Search } from "lucide-react";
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

const DEFAULT_MOBILE_HEADER_HEIGHT_PX = 111;
const SCROLL_DIRECTION_THRESHOLD_PX = 10;
const COLLAPSE_MIN_SCROLL_Y_PX = 44;
const EXPAND_NEAR_TOP_PX = 20;

/**
 * Layout frame for every signed-in page: sidebar on desktop, bottom tab bar +
 * drawer + auto-minimising market header on mobile, Command/Ctrl+K palette,
 * skip-to-content navigation, and footer.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMarketBarCollapsed, setIsMarketBarCollapsed] = useState(false);
  const [expandedHeaderHeight, setExpandedHeaderHeight] = useState<number>(
    DEFAULT_MOBILE_HEADER_HEIGHT_PX,
  );

  const headerRef = useRef<HTMLElement>(null);
  const isCollapsedRef = useRef(false);

  useVisibilityRefresh();

  // Keep ref synced so ResizeObserver knows whether header is currently expanded.
  useEffect(() => {
    isCollapsedRef.current = isMarketBarCollapsed;
  }, [isMarketBarCollapsed]);

  // Reset scroll to true top and expand market bar on every route navigation so
  // the top of the page is never tucked behind the fixed mobile header.
  useLayoutEffect(() => {
    isCollapsedRef.current = false;
    queueMicrotask(() => {
      setIsMarketBarCollapsed(false);
    });
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  // Track exact expanded mobile header height (accounts for device font scale / safe-area)
  // while keeping the layout spacer constant during scroll collapse to prevent scroll jitter.
  useEffect(() => {
    const node = headerRef.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return;
    }

    const updateHeight = () => {
      if (isCollapsedRef.current) {
        return;
      }
      const measured = Math.ceil(node.getBoundingClientRect().height);
      if (measured > 0) {
        setExpandedHeaderHeight((prev) =>
          Math.abs(prev - measured) >= 1 ? measured : prev,
        );
        document.documentElement.style.setProperty(
          "--mobile-header-offset",
          `${measured + 8}px`,
        );
      }
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Collapse the market-hours row when scrolling down; auto-expand when scrolling up.
  useEffect(() => {
    let lastScrollY = Math.max(0, window.scrollY);
    let rafId: number | null = null;

    function evaluateScroll(): void {
      rafId = null;
      if (document.body.style.overflow === "hidden") {
        return;
      }

      const currentY = Math.max(0, window.scrollY);
      if (currentY <= EXPAND_NEAR_TOP_PX) {
        lastScrollY = currentY;
        setIsMarketBarCollapsed(false);
        return;
      }

      const delta = currentY - lastScrollY;
      if (
        delta >= SCROLL_DIRECTION_THRESHOLD_PX &&
        currentY > COLLAPSE_MIN_SCROLL_Y_PX
      ) {
        lastScrollY = currentY;
        setIsMarketBarCollapsed(true);
      } else if (delta <= -SCROLL_DIRECTION_THRESHOLD_PX) {
        lastScrollY = currentY;
        setIsMarketBarCollapsed(false);
      }
    }

    function onScroll(): void {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(evaluateScroll);
      }
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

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
        {/* Fixed mobile top bar (< 768px): Wordmark + Search, plus collapsible US/SGX Market Hours */}
        <header
          ref={headerRef}
          className="fixed inset-x-0 top-0 z-30 border-b border-line bg-surface px-4 pt-[env(safe-area-inset-top)] md:hidden"
        >
          <div className="flex h-[52px] items-center justify-between gap-2">
            <Link
              href="/dashboard"
              className="flex shrink-0 items-center gap-2 text-[16px] font-semibold tracking-tight text-ink"
            >
              <BrandLogo size={24} />
              <span>{APP_NAME}</span>
            </Link>

            <div className="flex min-w-0 items-center gap-2">
              {isMarketBarCollapsed && (
                <button
                  type="button"
                  onClick={() => setIsMarketBarCollapsed(false)}
                  aria-label="Expand market opening hours"
                  className="cursor-pointer transition-opacity duration-150"
                >
                  <MarketStatusBadge layout="minimized" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsPaletteOpen(true)}
                aria-label="Search and jump to"
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface-2 text-ink-2 transition-colors hover:text-ink"
              >
                <Search size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            aria-hidden={isMarketBarCollapsed}
            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
              isMarketBarCollapsed
                ? "pointer-events-none grid-rows-[0fr] opacity-0"
                : "grid-rows-[1fr] opacity-100"
            }`}
          >
            <div className="overflow-hidden">
              <div className="pb-2.5">
                <MarketStatusBadge layout="inline" />
              </div>
            </div>
          </div>
        </header>

        {/* Constant-height mobile spacer matching expanded fixed header so top content is never hidden */}
        <div
          aria-hidden="true"
          style={{ height: `${expandedHeaderHeight}px` }}
          className="w-full shrink-0 md:hidden"
        />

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
