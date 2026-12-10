"use client";

import { useSyncExternalStore } from "react";
import {
  type CombinedMarketOverview,
  type ExtendedMarketSessionStatus,
  getCombinedMarketOverview,
} from "@/lib/market-data/hours";

interface MarketStatusBadgeProps {
  /** Compact stacked `US` / `SGX` badges for the collapsed desktop sidebar. */
  compact?: boolean;
  /**
   * `"sidebar"` stacks US & SGX vertically;
   * `"inline"` places full schedule cards side-by-side on mobile;
   * `"minimized"` renders a slim single-row status pill while scrolling down.
   */
  layout?: "sidebar" | "inline" | "minimized";
}

let cachedSnapshotMinute = -1;
let cachedOverview: CombinedMarketOverview | null = null;

function subscribeMinuteTick(onStoreChange: () => void): () => void {
  const intervalId = setInterval(onStoreChange, 60_000);
  return () => clearInterval(intervalId);
}

function getClientMarketSnapshot(): CombinedMarketOverview {
  const now = new Date();
  const currentMinute = Math.floor(now.getTime() / 60_000);
  if (cachedOverview === null || cachedSnapshotMinute !== currentMinute) {
    cachedSnapshotMinute = currentMinute;
    cachedOverview = getCombinedMarketOverview(now);
  }
  return cachedOverview;
}

function getServerMarketSnapshot(): CombinedMarketOverview | null {
  return null;
}

function formatScheduleLine(
  session: ExtendedMarketSessionStatus | null,
): string {
  if (!session) {
    return "Checking schedule…";
  }
  if (session.isOpen) {
    return session.closesAtSgtLabel
      ? `Closes ${session.closesAtSgtLabel}`
      : "Regular session";
  }
  return session.nextOpenSgtLabel
    ? `Opens ${session.nextOpenSgtLabel}`
    : "Market closed";
}

type VenueDotState = "open" | "extended" | "closed";

function resolveVenueDisplay(session: ExtendedMarketSessionStatus | null): {
  dotState: VenueDotState;
  shortStatus: string;
  fullStatus: string;
  textClass: string;
} {
  if (!session) {
    return {
      dotState: "closed",
      shortStatus: "…",
      fullStatus: "…",
      textClass: "font-medium text-ink-3",
    };
  }
  if (session.isOpen) {
    return {
      dotState: "open",
      shortStatus: "Open",
      fullStatus: "Open",
      textClass: "font-medium text-accent",
    };
  }
  if (session.extendedSession === "pre-market") {
    return {
      dotState: "extended",
      shortStatus: "Pre",
      fullStatus: "Pre-market",
      textClass: "font-medium text-amber-400",
    };
  }
  if (session.extendedSession === "after-hours") {
    return {
      dotState: "extended",
      shortStatus: "After",
      fullStatus: "After-hours",
      textClass: "font-medium text-amber-400",
    };
  }
  return {
    dotState: "closed",
    shortStatus: "Closed",
    fullStatus: "Closed",
    textClass: "font-medium text-ink-3",
  };
}

function StatusDot({ state }: { state: VenueDotState }) {
  const dotColor =
    state === "open"
      ? "bg-accent"
      : state === "extended"
        ? "bg-amber-400"
        : "bg-ink-3";
  return (
    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
      <span className={`relative inline-flex h-2 w-2 rounded-full ${dotColor}`} />
    </span>
  );
}

/**
 * Dual live exchange-session indicators for **US (`NYSE`/`NASDAQ`)** and
 * **Singapore (`SGX`)** regular trading hours in `Asia/Singapore` (`UTC+8`).
 *
 * Designed with zero text truncation so the market, open/closed status, day of
 * week, and exact time in SGT are always 100% readable on desktop and mobile.
 */
export function MarketStatusBadge({
  compact = false,
  layout = "sidebar",
}: MarketStatusBadgeProps) {
  const overview = useSyncExternalStore(
    subscribeMinuteTick,
    getClientMarketSnapshot,
    getServerMarketSnapshot,
  );

  const venues = [
    {
      code: "US",
      fullLabel: "US (NYSE / NASDAQ)",
      session: overview?.us ?? null,
    },
    {
      code: "SGX",
      fullLabel: "Singapore (SGX)",
      session: overview?.sg ?? null,
    },
  ] as const;

  if (compact) {
    return (
      <div
        role="status"
        aria-label={overview?.detailLabel ?? "US and SGX market hours"}
        className="flex flex-col items-center gap-1.5"
      >
        {venues.map(({ code, fullLabel, session }) => {
          const display = resolveVenueDisplay(session);
          const schedule = formatScheduleLine(session);
          return (
            <div
              key={code}
              title={`${fullLabel}: ${display.fullStatus} · ${schedule}`}
              className="flex w-12 items-center justify-center gap-1.5 rounded-[8px] border border-line bg-surface-2 px-1.5 py-1 text-[11px] font-semibold text-ink-2"
            >
              <StatusDot state={display.dotState} />
              <span>{code}</span>
            </div>
          );
        })}
      </div>
    );
  }

  if (layout === "minimized") {
    return (
      <div
        role="status"
        aria-label={overview?.detailLabel ?? "US and SGX market status"}
        className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface-2 px-2.5 py-1.5 text-[12px] leading-none"
      >
        {venues.map(({ code, session }, idx) => {
          const display = resolveVenueDisplay(session);
          return (
            <span key={code} className="inline-flex items-center gap-1.5">
              {idx > 0 && (
                <span aria-hidden="true" className="text-ink-3">
                  ·
                </span>
              )}
              <StatusDot state={display.dotState} />
              <span className="font-semibold text-ink">{code}</span>
              <span className={display.textClass}>{display.shortStatus}</span>
            </span>
          );
        })}
      </div>
    );
  }

  if (layout === "inline") {
    return (
      <div
        role="status"
        aria-label={overview?.detailLabel ?? "US and SGX market hours"}
        className="grid w-full grid-cols-2 gap-2.5"
      >
        {venues.map(({ code, fullLabel, session }) => {
          const display = resolveVenueDisplay(session);
          const schedule = formatScheduleLine(session);
          return (
            <div
              key={code}
              title={fullLabel}
              className="rounded-[10px] border border-line bg-surface-2 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-1.5 text-[12.5px] leading-4">
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <StatusDot state={display.dotState} />
                  <span>{code}</span>
                </span>
                <span className={display.textClass}>{display.fullStatus}</span>
              </div>
              <p className="font-mono mt-1 text-[11.5px] leading-4 text-ink-2">
                {schedule}
              </p>
            </div>
          );
        })}
      </div>
    );
  }

  // Default `"sidebar"` layout: US & SGX stacked cleanly
  return (
    <div
      role="status"
      aria-label={overview?.detailLabel ?? "US and SGX market hours"}
      className="divide-y divide-line rounded-[12px] border border-line bg-surface-2"
    >
      {venues.map(({ code, fullLabel, session }) => {
        const display = resolveVenueDisplay(session);
        const schedule = formatScheduleLine(session);
        return (
          <div key={code} title={fullLabel} className="px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 text-[12.5px] leading-4">
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <StatusDot state={display.dotState} />
                <span>{code} Market</span>
              </span>
              <span className={display.textClass}>{display.fullStatus}</span>
            </div>
            <p className="font-mono mt-1 text-[11.5px] leading-4 text-ink-2">
              {schedule}
            </p>
          </div>
        );
      })}
    </div>
  );
}
