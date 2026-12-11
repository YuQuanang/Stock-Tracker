"use client";

/**
 * Smart Short-Polling Hook for Live & Near-Live Market Quotes (`hooks/use-quotes-poll.ts`).
 *
 * Designed for Vercel's free Hobby plan (short stateless HTTP GETs instead of
 * long-lived SSE connections) and respectful of exchange trading hours:
 *  - Fetches once immediately whenever the tracked `symbols` set changes.
 *  - When **all markets are closed** (weekends such as Saturday 2026-11-07,
 *    public holidays, or outside SGX + US regular sessions): schedules **zero**
 *    background polling timers.
 *  - When **any market is open**: polls every 12s while the tab is visible and
 *    slows to 45s while hidden in a background tab.
 *  - Automatically refreshes when returning to a tab (`visibilitychange`) or
 *    reconnecting (`online`) if the snapshot is stale.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ResolvedInstrumentQuote } from "@/lib/market-data/batch-quotes";
import type { ExchangeRateSnapshot } from "@/lib/market-data/fx";
import {
  type CombinedMarketOverview,
  getCombinedMarketOverview,
} from "@/lib/market-data/hours";

export interface QuotesBatchApiResponse {
  quotes: Record<string, ResolvedInstrumentQuote>;
  fxUsdToSgd: ExchangeRateSnapshot | null;
  market: CombinedMarketOverview;
  fetchedAt: string;
}

export interface UseQuotesPollOptions {
  symbols: readonly string[];
  includeSparklines?: boolean;
  enabled?: boolean;
  skipInitialFetch?: boolean;
  initialQuotes?: Record<string, ResolvedInstrumentQuote>;
  initialFxUsdToSgd?: ExchangeRateSnapshot | null;
  initialMarket?: CombinedMarketOverview;
}

export interface UseQuotesPollResult {
  quotes: Record<string, ResolvedInstrumentQuote>;
  fxUsdToSgd: ExchangeRateSnapshot | null;
  market: CombinedMarketOverview;
  isLoading: boolean;
  isRefreshing: boolean;
  isRetrying: boolean;
  error: string | null;
  lastUpdatedAt: string | null;
  refreshNow: () => Promise<void>;
  retrySymbols: (
    targetSymbols: readonly string[],
  ) => Promise<Record<string, ResolvedInstrumentQuote> | null>;
  mergeQuotes: (
    nextQuotes: Record<string, ResolvedInstrumentQuote>,
    nextFx?: ExchangeRateSnapshot | null,
    nextMarket?: CombinedMarketOverview,
  ) => void;
}

const CLOSED_FOCUS_REFRESH_AGE_MS = 5 * 60 * 1000; // 5 minutes

function isQuoteEquivalent(
  a: ResolvedInstrumentQuote | undefined,
  b: ResolvedInstrumentQuote | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.price === b.price &&
    a.previousClose === b.previousClose &&
    a.dayChange === b.dayChange &&
    a.dayChangePercent === b.dayChangePercent &&
    a.status === b.status &&
    a.freshnessLabel === b.freshnessLabel &&
    a.priceNotFound === b.priceNotFound &&
    (a.sparklineCloses?.length ?? 0) === (b.sparklineCloses?.length ?? 0) &&
    a.extendedQuote?.session === b.extendedQuote?.session &&
    a.extendedQuote?.price === b.extendedQuote?.price &&
    a.extendedQuote?.change === b.extendedQuote?.change &&
    a.extendedQuote?.changePercent === b.extendedQuote?.changePercent
  );
}

function mergeQuotesIfChanged(
  prev: Record<string, ResolvedInstrumentQuote>,
  incoming: Record<string, ResolvedInstrumentQuote>,
): Record<string, ResolvedInstrumentQuote> {
  const keys = Object.keys(incoming);
  if (keys.length === 0) {
    return prev;
  }
  let changed = false;
  for (const key of keys) {
    if (!isQuoteEquivalent(prev[key], incoming[key])) {
      changed = true;
      break;
    }
  }
  return changed ? { ...prev, ...incoming } : prev;
}

function isFxEquivalent(
  a: ExchangeRateSnapshot | null,
  b: ExchangeRateSnapshot | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.rate === b.rate && a.effectiveDate === b.effectiveDate;
}

function isMarketEquivalent(
  a: CombinedMarketOverview,
  b: CombinedMarketOverview,
): boolean {
  return (
    a.anyMarketOpen === b.anyMarketOpen &&
    a.anyExtendedOpen === b.anyExtendedOpen &&
    a.badgeLabel === b.badgeLabel &&
    a.recommendedPollMs.visibleMs === b.recommendedPollMs.visibleMs &&
    a.recommendedPollMs.hiddenMs === b.recommendedPollMs.hiddenMs
  );
}

export function useQuotesPoll(
  options: UseQuotesPollOptions,
): UseQuotesPollResult {
  const enabled = options.enabled ?? true;
  const includeSparklines = options.includeSparklines ?? false;
  const skipInitialFetch = options.skipInitialFetch ?? false;

  // Canonicalize symbol list so array identity changes never re-trigger fetches.
  const symbolsKey = useMemo(() => {
    const cleaned = [
      ...new Set(options.symbols.map((s) => s.trim()).filter(Boolean)),
    ];
    return cleaned.join(",");
  }, [options.symbols]);

  const [quotes, setQuotes] = useState<Record<string, ResolvedInstrumentQuote>>(
    () => options.initialQuotes ?? {},
  );
  const [fxUsdToSgd, setFxUsdToSgd] = useState<ExchangeRateSnapshot | null>(
    () => options.initialFxUsdToSgd ?? null,
  );
  const [market, setMarket] = useState<CombinedMarketOverview>(
    () => options.initialMarket ?? getCombinedMarketOverview(),
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () =>
      enabled &&
      symbolsKey.length > 0 &&
      Object.keys(options.initialQuotes ?? {}).length === 0,
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isRetrying, setIsRetrying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const quotesRef = useRef<Record<string, ResolvedInstrumentQuote>>(quotes);
  useEffect(() => {
    quotesRef.current = quotes;
  }, [quotes]);

  const lastFetchedMsRef = useRef<number>(0);
  const requestSeqRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(
    Object.keys(options.initialQuotes ?? {}).length > 0,
  );

  const fetchBatch = useCallback(async (): Promise<void> => {
    if (!enabled) {
      return;
    }
    if (!symbolsKey) {
      setMarket(getCombinedMarketOverview());
      setIsLoading(false);
      return;
    }

    const pollableSymbols = symbolsKey
      .split(",")
      .filter((sym) => !quotesRef.current[sym]?.priceNotFound);
    if (pollableSymbols.length === 0) {
      setMarket(getCombinedMarketOverview());
      setIsLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    if (!hasLoadedOnceRef.current) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const searchParams = new URLSearchParams({
        symbols: pollableSymbols.join(","),
      });
      if (includeSparklines) {
        searchParams.set("sparklines", "1");
      }

      const response = await fetch(`/api/quotes?${searchParams.toString()}`, {
        method: "GET",
        signal: controller.signal,
        cache: "no-store",
      });

      if (seq !== requestSeqRef.current) {
        return;
      }

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setError(body?.error ?? "Could not refresh market quotes.");
        return;
      }

      const payload = (await response.json()) as QuotesBatchApiResponse;
      if (seq !== requestSeqRef.current) {
        return;
      }

      hasLoadedOnceRef.current = true;
      lastFetchedMsRef.current = Date.now();
      setQuotes((prev) => mergeQuotesIfChanged(prev, payload.quotes));
      if (payload.fxUsdToSgd) {
        const nextFx = payload.fxUsdToSgd;
        setFxUsdToSgd((prev) => (isFxEquivalent(prev, nextFx) ? prev : nextFx));
      }
      setMarket((prev) =>
        isMarketEquivalent(prev, payload.market) ? prev : payload.market,
      );
      setLastUpdatedAt(payload.fetchedAt);
      setError(null);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (seq === requestSeqRef.current) {
        setError("Network error while refreshing market prices.");
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [enabled, symbolsKey, includeSparklines]);

  // 1. Initial fetch whenever enabled or tracked symbol set changes
  useEffect(() => {
    if (skipInitialFetch) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        void fetchBatch();
      }
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [fetchBatch, skipInitialFetch]);

  // 2. Adaptive short-polling loop (runs while any regular or US extended session is open)
  const shouldShortPoll =
    market.anyMarketOpen || market.recommendedPollMs.visibleMs !== null;
  useEffect(() => {
    if (!enabled || !symbolsKey || !shouldShortPoll) {
      return;
    }

    let timerId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    function getIntervalMs(): number | null {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return market.recommendedPollMs.hiddenMs ?? 45_000;
      }
      return market.recommendedPollMs.visibleMs ?? 12_000;
    }

    function scheduleNext(): void {
      if (cancelled) {
        return;
      }
      const delay = getIntervalMs();
      if (delay === null) {
        return;
      }
      timerId = setTimeout(async () => {
        if (cancelled) {
          return;
        }
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          await fetchBatch();
        }
        scheduleNext();
      }, delay);
    }

    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [
    enabled,
    symbolsKey,
    shouldShortPoll,
    market.recommendedPollMs.visibleMs,
    market.recommendedPollMs.hiddenMs,
    fetchBatch,
  ]);

  // 3. Refresh on tab focus or network reconnect when data has aged
  useEffect(() => {
    if (!enabled || !symbolsKey) {
      return;
    }

    function handleResumeCheck(): void {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const freshMarket = getCombinedMarketOverview();
      setMarket(freshMarket);

      const ageMs = Date.now() - lastFetchedMsRef.current;
      const thresholdMs =
        freshMarket.recommendedPollMs.visibleMs ?? CLOSED_FOCUS_REFRESH_AGE_MS;

      if (ageMs >= thresholdMs) {
        void fetchBatch();
      }
    }

    document.addEventListener("visibilitychange", handleResumeCheck);
    window.addEventListener("online", handleResumeCheck);
    return () => {
      document.removeEventListener("visibilitychange", handleResumeCheck);
      window.removeEventListener("online", handleResumeCheck);
    };
  }, [enabled, symbolsKey, fetchBatch]);

  const retrySymbols = useCallback(
    async (
      targetSymbols: readonly string[],
    ): Promise<Record<string, ResolvedInstrumentQuote> | null> => {
      const cleaned = [
        ...new Set(targetSymbols.map((s) => s.trim()).filter(Boolean)),
      ];
      if (cleaned.length === 0) {
        return null;
      }
      setIsRetrying(true);
      try {
        const searchParams = new URLSearchParams({
          symbols: cleaned.join(","),
          retryNotFound: "1",
        });
        if (includeSparklines) {
          searchParams.set("sparklines", "1");
        }
        const response = await fetch(`/api/quotes?${searchParams.toString()}`, {
          method: "GET",
          cache: "no-store",
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          setError(body?.error ?? "Could not retry market quote lookup.");
          return null;
        }
        const payload = (await response.json()) as QuotesBatchApiResponse;
        setQuotes((prev) => ({ ...prev, ...payload.quotes }));
        if (payload.fxUsdToSgd) {
          setFxUsdToSgd(payload.fxUsdToSgd);
        }
        setMarket(payload.market);
        setLastUpdatedAt(payload.fetchedAt);
        setError(null);
        return payload.quotes;
      } catch {
        setError("Network error while retrying market quote lookup.");
        return null;
      } finally {
        setIsRetrying(false);
      }
    },
    [includeSparklines],
  );

  const mergeQuotes = useCallback(
    (
      nextQuotes: Record<string, ResolvedInstrumentQuote>,
      nextFx?: ExchangeRateSnapshot | null,
      nextMarket?: CombinedMarketOverview,
    ) => {
      if (Object.keys(nextQuotes).length > 0) {
        hasLoadedOnceRef.current = true;
        setQuotes((prev) => mergeQuotesIfChanged(prev, nextQuotes));
      }
      if (nextFx) {
        setFxUsdToSgd((prev) => (isFxEquivalent(prev, nextFx) ? prev : nextFx));
      }
      if (nextMarket) {
        setMarket((prev) =>
          isMarketEquivalent(prev, nextMarket) ? prev : nextMarket,
        );
      }
    },
    [],
  );

  return {
    quotes,
    fxUsdToSgd,
    market,
    isLoading,
    isRefreshing,
    isRetrying,
    error,
    lastUpdatedAt,
    refreshNow: fetchBatch,
    retrySymbols,
    mergeQuotes,
  };
}
