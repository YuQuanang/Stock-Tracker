"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGroup, motion } from "framer-motion";
import {
  Briefcase,
  ChartLine,
  Eye,
  LayoutDashboard,
  Menu,
  type LucideIcon,
} from "lucide-react";
import { useVirtualKeyboardOpen } from "@/hooks/use-virtual-keyboard";
import { springSnappy } from "@/lib/motion";

interface PrimaryTabItem {
  href: string;
  label: string;
  Icon: LucideIcon;
}

const PRIMARY_MOBILE_TABS: PrimaryTabItem[] = [
  { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/holdings", label: "Holdings", Icon: Briefcase },
  { href: "/watchlist", label: "Watchlist", Icon: Eye },
  { href: "/benchmarks", label: "Benchmarks", Icon: ChartLine },
];

const SECONDARY_MENU_PREFIXES = ["/transactions", "/import-export", "/settings"];

interface MobileTabBarProps {
  isMenuOpen: boolean;
  onOpenMenu: () => void;
}

/**
 * Thumb-reachable bottom navigation bar for viewports below `md` (< 768px).
 * Exposes the 4 primary portfolio views directly and opens `MobileDrawer` for
 * Transactions, Import/Export, Settings, and Sign Out.
 */
export function MobileTabBar({ isMenuOpen, onOpenMenu }: MobileTabBarProps) {
  const pathname = usePathname();
  const isKeyboardOpen = useVirtualKeyboardOpen();
  const isSecondaryRouteActive = SECONDARY_MENU_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const isMenuHighlighted = isMenuOpen || isSecondaryRouteActive;

  return (
    <nav
      aria-label="Primary mobile navigation"
      aria-hidden={isKeyboardOpen || undefined}
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] transition-transform duration-150 ease-out md:hidden ${
        isKeyboardOpen ? "pointer-events-none translate-y-full" : "translate-y-0"
      }`}
    >
      <LayoutGroup id="mobile-tab-bar">
        <ul className="grid h-14 grid-cols-5 items-stretch px-1">
          {PRIMARY_MOBILE_TABS.map(({ href, label, Icon }) => {
            const isActive =
              !isMenuOpen &&
              (pathname === href || pathname.startsWith(`${href}/`));

            return (
              <li key={href} className="flex">
                <Link
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] transition-[color,transform] duration-100 ease-out active:scale-[0.94] ${
                    isActive
                      ? "font-semibold text-accent"
                      : "font-medium text-ink-2 active:text-ink"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="mobile-tab-indicator"
                      transition={springSnappy}
                      aria-hidden="true"
                      className="absolute top-0 h-0.5 w-6 rounded-full bg-accent"
                    />
                  )}
                  <Icon
                    size={19}
                    strokeWidth={isActive ? 2 : 1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </Link>
              </li>
            );
          })}

          <li className="flex">
            <button
              type="button"
              onClick={onOpenMenu}
              aria-label="Open full navigation menu"
              aria-expanded={isMenuOpen}
              aria-controls="mobile-navigation"
              className={`relative flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] transition-[color,transform] duration-100 ease-out active:scale-[0.94] ${
                isMenuHighlighted
                  ? "font-semibold text-accent"
                  : "font-medium text-ink-2 active:text-ink"
              }`}
            >
              {isMenuHighlighted && (
                <motion.span
                  layoutId="mobile-tab-indicator"
                  transition={springSnappy}
                  aria-hidden="true"
                  className="absolute top-0 h-0.5 w-6 rounded-full bg-accent"
                />
              )}
              <Menu
                size={19}
                strokeWidth={isMenuHighlighted ? 2 : 1.75}
                aria-hidden="true"
              />
              <span className="truncate">Menu</span>
            </button>
          </li>
        </ul>
      </LayoutGroup>
    </nav>
  );
}
