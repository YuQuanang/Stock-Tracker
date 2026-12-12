"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Bell,
  BellRing,
  Calculator,
  Check,
  ChevronRight,
  Eye,
  FolderCog,
  GripVertical,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type { Portfolio } from "@/db/schema";
import {
  TickerMigrationSheet,
  type TickerMigrationTarget,
} from "@/components/holdings/ticker-migration-sheet";
import { Sparkline } from "@/components/charts/sparkline";
import {
  TransactionSheet,
  type DefaultTransactionStock,
} from "@/components/transactions/transaction-sheet";
import { BlurSwap } from "@/components/ui/blur-swap";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { GainBadge } from "@/components/ui/gain-badge";
import { OriginSelect } from "@/components/ui/origin-popover";
import { PageHeader } from "@/components/ui/page-header";
import { SharedLink, stockTransitionId } from "@/components/ui/shared-link";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { SimulateAlertsSheet } from "@/components/watchlist/simulate-alerts-sheet";
import { WatchlistManageSheet } from "@/components/watchlist/watchlist-manage-sheet";
import { usePriceFlashRef } from "@/hooks/use-price-flash";
import { useQuotesPoll } from "@/hooks/use-quotes-poll";
import {
  formatCompactFreshness,
  formatMoney,
  formatPercent,
  formatQuantity,
} from "@/lib/format";
import type { ResolvedInstrumentQuote } from "@/lib/market-data/batch-quotes";
import type { ExchangeRateSnapshot } from "@/lib/market-data/fx";
import type { CombinedMarketOverview } from "@/lib/market-data/hours";
import type { SymbolSearchMatch } from "@/lib/market-data/search";
import { getSgxTickerTransition } from "@/lib/market-data/sgx-transitions";
import type { LedgerPositionSummary } from "@/lib/services/ledger";
import type { WatchlistPageSnapshot } from "@/lib/services/watchlist";
import {
  getCachedEnvelopeSync,
  invalidateClientCaches,
  readCachedSnapshotAsync,
  saveCachedSnapshot,
} from "@/lib/client/snapshot-cache";
import {
  isAbortError,
  searchStocksClient,
} from "@/lib/transactions/client-market-api";
import {
  formatExchangeCodeForDisplay,
  formatSymbolForDisplay,
} from "@/lib/transactions/form-logic";
import {
  computeWatchlistItemValuation,
  type SerializedWatchlistItem,
  type ValuedWatchlistItem,
} from "@/lib/watchlist/valuation";

type SortMode =
  | "custom"
  | "dayChange"
  | "extendedChange"
  | "paperReturn"
  | "symbol";

interface ConvertToBuyTarget {
  key: string;
  stock: DefaultTransactionStock;
  quantity?: string;
}

interface WatchlistViewProps {
  portfolios: Portfolio[];
  positions: LedgerPositionSummary[];
  items: SerializedWatchlistItem[];
  initialQuotes: Record<string, ResolvedInstrumentQuote>;
  initialFxUsdToSgd: ExchangeRateSnapshot | null;
  initialMarket: CombinedMarketOverview;
  baseCurrency: "SGD" | "USD";
  defaultBenchmark: string;
  hydrateLiveOnMount?: boolean;
  renderedAt?: string;
  isLoadingPreview?: boolean;
}

function parseSortableNumber(val: string | null): number | null {
  if (val === null) {
    return null;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function compareNullableDesc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function FlashPrice({
  value,
  children,
  className = "",
}: {
  value: number | null;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = usePriceFlashRef<HTMLDivElement>(value);
  return (
    <div ref={ref} className={`rounded-[6px] ${className}`}>
      {children}
    </div>
  );
}

function Range52WBar({ item }: { item: ValuedWatchlistItem }) {
  if (
    item.fiftyTwoWeekLow === null ||
    item.fiftyTwoWeekHigh === null ||
    item.range52wPercent === null
  ) {
    return <span className="text-[12px] text-ink-3">—</span>;
  }

  return (
    <div className="min-w-[120px] max-w-[156px] space-y-1.5">
      <div className="relative h-1.5 w-full rounded-full bg-line">
        <div
          className="h-full rounded-full bg-accent/35"
          style={{ width: `${item.range52wPercent}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent"
          style={{ left: `${item.range52wPercent}%` }}
        />
      </div>
      <div className="num flex items-center justify-between gap-2 text-[11px] font-medium text-ink-2">
        <span>{formatMoney(item.fiftyTwoWeekLow, item.currency)}</span>
        <span>{formatMoney(item.fiftyTwoWeekHigh, item.currency)}</span>
      </div>
    </div>
  );
}

function AlertPriceBadge({
  item,
  onOpenModal,
  emptyFallback = "dash",
}: {
  item: ValuedWatchlistItem;
  onOpenModal: () => void;
  emptyFallback?: "dash" | "none";
}) {
  const isTriggered =
    item.alertState === "triggered-above" ||
    item.alertState === "triggered-below";
  const displaySymbol = formatSymbolForDisplay(item.symbol);

  if (item.alertState === "none") {
    if (emptyFallback === "none") {
      return null;
    }
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenModal();
        }}
        title={`Set alert price for ${displaySymbol}`}
        aria-label={`Set alert price for ${displaySymbol}`}
        className="num inline-flex cursor-pointer items-center rounded-[6px] px-1.5 py-0.5 text-[13px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-accent"
      >
        —
      </button>
    );
  }

  const label =
    item.alertState === "triggered-above"
      ? `Hit ≥ ${formatMoney(item.alertAbove ?? "0", item.currency)}`
      : item.alertState === "triggered-below"
        ? `Hit ≤ ${formatMoney(item.alertBelow ?? "0", item.currency)}`
        : [
            item.alertAbove
              ? `≥ ${formatMoney(item.alertAbove, item.currency)}`
              : null,
            item.alertBelow
              ? `≤ ${formatMoney(item.alertBelow, item.currency)}`
              : null,
          ]
            .filter(Boolean)
            .join(" / ");

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenModal();
      }}
      className={`num inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium transition-opacity hover:opacity-85 ${
        isTriggered
          ? "bg-accent/15 text-accent"
          : "bg-surface-2 text-ink-2"
      }`}
    >
      {isTriggered ? (
        <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Bell className="h-3.5 w-3.5 shrink-0 text-ink-2" aria-hidden="true" />
      )}
      <span>{label}</span>
    </button>
  );
}

function PaperSimBadge({
  item,
  onOpenModal,
}: {
  item: ValuedWatchlistItem;
  onOpenModal: () => void;
}) {
  const hasPaper = Boolean(
    item.paperEntryDate && item.paperAmount && item.paperShares,
  );
  if (!hasPaper) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenModal();
      }}
      className="inline-flex cursor-pointer items-center gap-1 text-left text-[12px] leading-snug transition-opacity hover:opacity-80"
    >
      <span className="num text-ink-2">
        Sim {formatQuantity(item.paperShares ?? "0")} sh ·
      </span>
      {item.paperGainPercent !== null ? (
        <span
          className={`num font-semibold ${
            Number(item.paperGainPercent) >= 0 ? "text-gain" : "text-loss"
          }`}
        >
          {formatPercent(item.paperGainPercent)}
        </span>
      ) : (
        <span className="text-ink-2">Unavailable</span>
      )}
      {item.paperExcessReturnPercent !== null && item.paperBenchmark && (
        <span className="num text-ink-2">
          ({Number(item.paperExcessReturnPercent) >= 0 ? "+" : ""}
          {formatPercent(item.paperExcessReturnPercent, { signed: false })} vs{" "}
          {item.paperBenchmark.benchmarkName})
        </span>
      )}
    </button>
  );
}

export function WatchlistView({
  portfolios: initialPortfolios,
  positions: initialPositions,
  items: initialItems,
  initialQuotes,
  initialFxUsdToSgd,
  initialMarket,
  baseCurrency: initialBaseCurrency,
  defaultBenchmark: initialDefaultBenchmark,
  hydrateLiveOnMount = false,
  renderedAt,
  isLoadingPreview = false,
}: WatchlistViewProps) {
  const router = useRouter();
  const [portfolios, setPortfolios] = useState<Portfolio[]>(initialPortfolios);
  const [positions, setPositions] =
    useState<LedgerPositionSummary[]>(initialPositions);
  const [items, setItems] = useState<SerializedWatchlistItem[]>(initialItems);
  const [baseCurrency, setBaseCurrency] =
    useState<"SGD" | "USD">(initialBaseCurrency);
  const [defaultBenchmark, setDefaultBenchmark] = useState<string>(
    initialDefaultBenchmark,
  );
  const [isRevalidatingSnapshot, setIsRevalidatingSnapshot] = useState(false);
  const prevPropsRef = useRef({
    portfolios: initialPortfolios,
    positions: initialPositions,
    items: initialItems,
    baseCurrency: initialBaseCurrency,
    defaultBenchmark: initialDefaultBenchmark,
  });

  const watchlistPortfolios = useMemo(
    () => portfolios.filter((p) => p.type === "watchlist"),
    [portfolios],
  );
  const holdingsPortfolios = useMemo(
    () => portfolios.filter((p) => p.type === "holdings"),
    [portfolios],
  );

  const [selectedWatchlistId, setSelectedWatchlistId] = useState<string>(
    () => watchlistPortfolios[0]?.id ?? "",
  );
  const activeWatchlist =
    watchlistPortfolios.find((w) => w.id === selectedWatchlistId) ??
    watchlistPortfolios[0] ??
    null;
  const activeWatchlistId = activeWatchlist?.id ?? "";

  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sortMode, setSortMode] = useState<SortMode>("custom");
  const [optimisticOrderByList, setOptimisticOrderByList] = useState<
    Record<string, string[]>
  >({});
  const [draggedInstrumentId, setDraggedInstrumentId] = useState<string | null>(
    null,
  );
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [optimisticRemovedKeys, setOptimisticRemovedKeys] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const toast = useToast();

  const [isManageSheetOpen, setIsManageSheetOpen] = useState(false);
  const [simulatingItem, setSimulatingItem] =
    useState<ValuedWatchlistItem | null>(null);
  const [convertTarget, setConvertTarget] =
    useState<ConvertToBuyTarget | null>(null);

  const [retryingSymbol, setRetryingSymbol] = useState<string | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);
  const [migrationTarget, setMigrationTarget] =
    useState<TickerMigrationTarget | null>(null);

  // Unified Search + Add to Watchlist state
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isSearchingMarket, setIsSearchingMarket] = useState(false);
  const [marketMatches, setMarketMatches] = useState<SymbolSearchMatch[]>([]);
  const [addingSymbol, setAddingSymbol] = useState<string | null>(null);
  const [recentlyAddedSymbol, setRecentlyAddedSymbol] = useState<string | null>(
    null,
  );
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchCacheRef = useRef(new Map<string, SymbolSearchMatch[]>());

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setIsSearchFocused(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 1) {
      searchAbortRef.current?.abort();
      queueMicrotask(() => {
        setIsSearchingMarket(false);
        setMarketMatches([]);
      });
      return;
    }

    const cacheKey = trimmed.toUpperCase();
    const cached = searchCacheRef.current.get(cacheKey);
    if (cached) {
      queueMicrotask(() => {
        setIsSearchingMarket(false);
        setMarketMatches(cached);
      });
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setIsSearchingMarket(true);
      try {
        const results = await searchStocksClient(trimmed, {
          signal: controller.signal,
        });
        if (seq !== searchSeqRef.current) return;
        searchCacheRef.current.set(cacheKey, results);
        setMarketMatches(results);
      } catch (err) {
        if (isAbortError(err) || seq !== searchSeqRef.current) return;
        setMarketMatches([]);
      } finally {
        if (seq === searchSeqRef.current) {
          setIsSearchingMarket(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const trackedSymbols = useMemo(
    () => [
      ...new Set(
        items
          .filter(
            (item) =>
              !item.priceNotFound &&
              !initialQuotes[item.symbol]?.priceNotFound,
          )
          .map((item) => item.symbol),
      ),
    ],
    [items, initialQuotes],
  );

  const {
    quotes,
    fxUsdToSgd,
    market,
    isRefreshing,
    isRetrying,
    refreshNow,
    retrySymbols,
    mergeQuotes,
  } = useQuotesPoll({
    symbols: trackedSymbols,
    includeSparklines: true,
    enabled: !isLoadingPreview && trackedSymbols.length > 0,
    skipInitialFetch: hydrateLiveOnMount || isLoadingPreview,
    initialQuotes,
    initialFxUsdToSgd,
    initialMarket,
  });

  // Sync updated server props on router.refresh()
  useEffect(() => {
    if (isLoadingPreview) {
      return;
    }
    const prev = prevPropsRef.current;
    if (
      prev.portfolios !== initialPortfolios ||
      prev.positions !== initialPositions ||
      prev.items !== initialItems ||
      prev.baseCurrency !== initialBaseCurrency ||
      prev.defaultBenchmark !== initialDefaultBenchmark
    ) {
      prevPropsRef.current = {
        portfolios: initialPortfolios,
        positions: initialPositions,
        items: initialItems,
        baseCurrency: initialBaseCurrency,
        defaultBenchmark: initialDefaultBenchmark,
      };
      queueMicrotask(() => {
        setPortfolios(initialPortfolios);
        setPositions(initialPositions);
        setItems(initialItems);
        setBaseCurrency(initialBaseCurrency);
        setDefaultBenchmark(initialDefaultBenchmark);
        mergeQuotes(initialQuotes, initialFxUsdToSgd, initialMarket);
      });
    }
  }, [
    isLoadingPreview,
    initialPortfolios,
    initialPositions,
    initialItems,
    initialBaseCurrency,
    initialDefaultBenchmark,
    initialQuotes,
    initialFxUsdToSgd,
    initialMarket,
    mergeQuotes,
  ]);

  // Persist current watchlist snapshot to SWR cache
  useEffect(() => {
    if (isLoadingPreview) {
      return;
    }
    saveCachedSnapshot<WatchlistPageSnapshot>("watchlist", {
      portfolios,
      positions,
      items,
      initialQuotes: quotes,
      initialFxUsdToSgd: fxUsdToSgd,
      initialMarket: market,
      baseCurrency,
      defaultBenchmark,
    });
  }, [
    isLoadingPreview,
    portfolios,
    positions,
    items,
    quotes,
    fxUsdToSgd,
    market,
    baseCurrency,
    defaultBenchmark,
  ]);

  // Hydrate live quotes, 52W ranges, and paper simulations in the background
  useEffect(() => {
    if (isLoadingPreview) {
      return;
    }
    const renderedAtMs = renderedAt ? Date.parse(renderedAt) : 0;
    const isStaleHtml = renderedAtMs > 0 && Date.now() - renderedAtMs > 5_000;
    const isCacheDirty = Boolean(getCachedEnvelopeSync("watchlist")?.dirty);

    if (!hydrateLiveOnMount && !isStaleHtml && !isCacheDirty) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void readCachedSnapshotAsync<WatchlistPageSnapshot>("watchlist").then(
      (cachedEnv) => {
        if (
          !cancelled &&
          cachedEnv &&
          !cachedEnv.dirty &&
          renderedAtMs > 0 &&
          cachedEnv.savedAtMs > renderedAtMs + 1_000
        ) {
          setPortfolios(cachedEnv.data.portfolios);
          setPositions(cachedEnv.data.positions);
          setItems(cachedEnv.data.items);
          mergeQuotes(
            cachedEnv.data.initialQuotes,
            cachedEnv.data.initialFxUsdToSgd,
            cachedEnv.data.initialMarket,
          );
        }
      },
    );

    queueMicrotask(() => {
      if (!cancelled) {
        setIsRevalidatingSnapshot(true);
      }
    });

    void fetch("/api/watchlist/snapshot", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) =>
        res.ok ? (res.json() as Promise<WatchlistPageSnapshot>) : null,
      )
      .then((fresh) => {
        if (cancelled || !fresh) {
          return;
        }
        setPortfolios(fresh.portfolios);
        setPositions(fresh.positions);
        setItems(fresh.items);
        setBaseCurrency(fresh.baseCurrency);
        setDefaultBenchmark(fresh.defaultBenchmark);
        mergeQuotes(
          fresh.initialQuotes,
          fresh.initialFxUsdToSgd,
          fresh.initialMarket,
        );
        saveCachedSnapshot("watchlist", fresh);
      })
      .catch(() => {
        // Keep cached watchlist view if offline or aborted.
      })
      .finally(() => {
        if (!cancelled) {
          setIsRevalidatingSnapshot(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [hydrateLiveOnMount, isLoadingPreview, renderedAt, mergeQuotes]);

  const itemCountByPortfolio = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.portfolioId, (counts.get(item.portfolioId) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const activeItemsOrdered = useMemo(() => {
    if (!activeWatchlistId) {
      return [];
    }
    const removedSet = new Set(optimisticRemovedKeys);
    const listItems = items.filter(
      (i) =>
        i.portfolioId === activeWatchlistId &&
        !removedSet.has(`${i.portfolioId}::${i.instrumentId}`),
    );
    const customIds = optimisticOrderByList[activeWatchlistId];
    if (!customIds || customIds.length === 0) {
      return listItems;
    }

    const byId = new Map(listItems.map((item) => [item.instrumentId, item]));
    const ordered: SerializedWatchlistItem[] = [];
    for (const id of customIds) {
      const found = byId.get(id);
      if (found) {
        ordered.push(found);
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) {
      ordered.push(remaining);
    }
    return ordered;
  }, [items, activeWatchlistId, optimisticOrderByList, optimisticRemovedKeys]);

  const valuedActiveItems = useMemo(() => {
    const fxRate = fxUsdToSgd?.rate ?? null;
    return activeItemsOrdered.map((item) =>
      computeWatchlistItemValuation(
        item,
        quotes[item.symbol] ?? initialQuotes[item.symbol],
        fxRate,
        baseCurrency,
      ),
    );
  }, [activeItemsOrdered, quotes, initialQuotes, fxUsdToSgd?.rate, baseCurrency]);

  const triggeredAlerts = useMemo(
    () =>
      valuedActiveItems.filter(
        (i) =>
          i.alertState === "triggered-above" ||
          i.alertState === "triggered-below",
      ),
    [valuedActiveItems],
  );

  const displayedItems = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const filtered = q
      ? valuedActiveItems.filter(
          (i) =>
            i.symbol.toLowerCase().includes(q) ||
            formatSymbolForDisplay(i.symbol).toLowerCase().includes(q) ||
            (i.name ?? "").toLowerCase().includes(q),
        )
      : valuedActiveItems;

    if (sortMode === "custom") {
      return filtered;
    }

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sortMode) {
        case "dayChange":
          return compareNullableDesc(
            parseSortableNumber(a.dayChangePercent),
            parseSortableNumber(b.dayChangePercent),
          );
        case "extendedChange":
          return compareNullableDesc(
            parseSortableNumber(a.extendedChangePercent ?? null),
            parseSortableNumber(b.extendedChangePercent ?? null),
          );
        case "paperReturn":
          return compareNullableDesc(
            parseSortableNumber(a.paperGainPercent),
            parseSortableNumber(b.paperGainPercent),
          );
        case "symbol":
          return formatSymbolForDisplay(a.symbol).localeCompare(
            formatSymbolForDisplay(b.symbol),
          );
        default:
          return 0;
      }
    });
    return sorted;
  }, [valuedActiveItems, deferredSearchQuery, sortMode]);

  const { pricedDisplayedItems, unpricedDisplayedItems } = useMemo(
    () => ({
      pricedDisplayedItems: displayedItems.filter(
        (item) => item.unitPrice !== null,
      ),
      unpricedDisplayedItems: displayedItems.filter(
        (item) => item.unitPrice === null,
      ),
    }),
    [displayedItems],
  );

  const retryableNotFoundSymbols = useMemo(
    () => unpricedDisplayedItems.map((item) => item.symbol),
    [unpricedDisplayedItems],
  );

  const hideEmptyPricedWatchlist =
    pricedDisplayedItems.length === 0 && unpricedDisplayedItems.length > 0;

  async function handleRetryLookup(targetSymbols: string[]): Promise<void> {
    if (targetSymbols.length === 0) {
      return;
    }
    setRetryFeedback(null);
    setRetryingSymbol(
      targetSymbols.length === 1 ? targetSymbols[0] : "__all__",
    );
    try {
      const updated = await retrySymbols(targetSymbols);
      const recovered = targetSymbols.filter((sym) => {
        const p = updated?.[sym]?.price;
        return p !== null && p !== undefined;
      });
      if (recovered.length > 0) {
        setRetryFeedback(
          `Found live quote for ${recovered.map(formatSymbolForDisplay).join(", ")}.`,
        );
        router.refresh();
      } else {
        setRetryFeedback(
          `No live quote found for ${targetSymbols.map(formatSymbolForDisplay).join(", ")}.`,
        );
      }
    } finally {
      setRetryingSymbol(null);
    }
  }

  const canReorder =
    sortMode === "custom" &&
    searchQuery.trim() === "" &&
    pricedDisplayedItems.length > 1;

  async function persistNewOrder(nextOrderedIds: string[]) {
    if (!activeWatchlistId) {
      return;
    }
    setActionError(null);
    setOptimisticOrderByList((prev) => ({
      ...prev,
      [activeWatchlistId]: nextOrderedIds,
    }));

    try {
      const response = await fetch("/api/watchlists/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portfolioId: activeWatchlistId,
          orderedInstrumentIds: nextOrderedIds,
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        setActionError(data.error ?? "Unable to save watchlist order.");
        setOptimisticOrderByList((prev) => {
          const next = { ...prev };
          delete next[activeWatchlistId];
          return next;
        });
        return;
      }
      invalidateClientCaches({ keys: ["watchlist"], syncWidget: false });
      router.refresh();
    } catch {
      setActionError("Network error while reordering watchlist.");
      setOptimisticOrderByList((prev) => {
        const next = { ...prev };
        delete next[activeWatchlistId];
        return next;
      });
    }
  }

  function moveItemByOffset(instrumentId: string, offset: -1 | 1) {
    const ids = activeItemsOrdered.map((item) => item.instrumentId);
    const index = ids.indexOf(instrumentId);
    const targetIndex = index + offset;
    if (index < 0 || targetIndex < 0 || targetIndex >= ids.length) {
      return;
    }
    const nextIds = [...ids];
    const [moved] = nextIds.splice(index, 1);
    nextIds.splice(targetIndex, 0, moved);
    void persistNewOrder(nextIds);
  }

  function handleDropOnItem(targetInstrumentId: string) {
    if (!draggedInstrumentId || draggedInstrumentId === targetInstrumentId) {
      setDraggedInstrumentId(null);
      return;
    }
    const ids = activeItemsOrdered.map((item) => item.instrumentId);
    const fromIndex = ids.indexOf(draggedInstrumentId);
    const toIndex = ids.indexOf(targetInstrumentId);
    setDraggedInstrumentId(null);
    if (fromIndex < 0 || toIndex < 0) {
      return;
    }
    const nextIds = [...ids];
    const [moved] = nextIds.splice(fromIndex, 1);
    nextIds.splice(toIndex, 0, moved);
    void persistNewOrder(nextIds);
  }

  async function handleRemoveItem(item: ValuedWatchlistItem) {
    const key = `${item.portfolioId}::${item.instrumentId}`;
    const label = formatSymbolForDisplay(item.symbol);
    setRemovingKey(key);
    setOptimisticRemovedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    setActionError(null);
    try {
      const response = await fetch(
        `/api/watchlists/items/${item.portfolioId}/${item.instrumentId}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const message = data.error ?? `Unable to remove ${label}.`;
        setOptimisticRemovedKeys((prev) => prev.filter((k) => k !== key));
        setActionError(message);
        toast.error(message);
        setRemovingKey(null);
        return;
      }
      setRemovingKey(null);
      toast.success(`Removed ${label} from watchlist`);
      invalidateClientCaches({ keys: ["watchlist"], syncWidget: false });
      router.refresh();
    } catch {
      const message = `Network error while removing ${label}.`;
      setOptimisticRemovedKeys((prev) => prev.filter((k) => k !== key));
      setActionError(message);
      toast.error(message);
      setRemovingKey(null);
    }
  }

  function openConvertToBuy(item: ValuedWatchlistItem) {
    setConvertTarget({
      key: `${item.instrumentId}-${Date.now()}`,
      stock: {
        symbol: item.symbol,
        name: item.name,
        exchangeCode: item.exchangeCode,
        currency: item.currency,
      },
      quantity: item.paperShares ?? undefined,
    });
  }

  const watchedSymbolSet = useMemo(
    () => new Set(activeItemsOrdered.map((i) => i.symbol.toUpperCase())),
    [activeItemsOrdered],
  );

  const addableMarketMatches = useMemo(
    () =>
      marketMatches
        .filter((m) => !watchedSymbolSet.has(m.symbol.toUpperCase()))
        .slice(0, 6),
    [marketMatches, watchedSymbolSet],
  );

  async function handleQuickAddSymbol(match: {
    symbol: string;
    name?: string;
    exchangeCode?: string;
    currency?: "USD" | "SGD";
  }): Promise<void> {
    if (!activeWatchlistId || addingSymbol) {
      return;
    }
    setActionError(null);
    setAddingSymbol(match.symbol);
    try {
      const response = await fetch("/api/watchlists/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          portfolioId: activeWatchlistId,
          symbol: match.symbol,
          name: match.name || undefined,
          exchangeCode: match.exchangeCode || undefined,
          currency: match.currency || undefined,
        }),
      });
      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        setActionError(body?.error ?? `Could not add ${match.symbol}.`);
        return;
      }
      setRecentlyAddedSymbol(match.symbol);
      invalidateClientCaches({ keys: ["watchlist"], syncWidget: false });
      router.refresh();
      window.setTimeout(() => {
        setRecentlyAddedSymbol((prev) =>
          prev === match.symbol ? null : prev,
        );
      }, 1500);
    } catch {
      setActionError("Network error while adding symbol to watchlist.");
    } finally {
      setAddingSymbol(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Watchlist"
        subtitle={
          fxUsdToSgd
            ? `Stocks you follow, price alerts, and paper simulations · 1 USD = ${Number(fxUsdToSgd.rate).toFixed(4)} SGD`
            : "Stocks you follow, price alerts, and what-if paper simulations."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {trackedSymbols.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void refreshNow()}
                disabled={isRefreshing}
              >
                <RefreshCw
                  size={16}
                  strokeWidth={1.9}
                  aria-hidden="true"
                  className={
                    isRefreshing || isRevalidatingSnapshot
                      ? "animate-spin"
                      : undefined
                  }
                />
                <span>
                  {isRefreshing
                    ? "Refreshing…"
                    : isRevalidatingSnapshot
                      ? "Syncing…"
                      : "Refresh"}
                </span>
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsManageSheetOpen(true)}
            >
              <FolderCog size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>Manage Lists</span>
            </Button>
          </div>
        }
      />

      {watchlistPortfolios.length === 0 ? (
        <EmptyState
          icon={Eye}
          title="No watchlists yet"
          description="Create a watchlist to follow stocks you do not own yet, set target alerts, and simulate what would have happened if you bought them earlier."
          actions={
            <Button
              type="button"
              onClick={() => setIsManageSheetOpen(true)}
              className="h-10 px-4 text-[14px]"
            >
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
              Create watchlist
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Unified Apple-Grade Top Control Bar: Watchlist Switcher + Search/Add + Sort */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {watchlistPortfolios.map((list) => {
                const isSelected = list.id === activeWatchlistId;
                const count = itemCountByPortfolio.get(list.id) ?? 0;
                return (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => setSelectedWatchlistId(list.id)}
                    className={`inline-flex h-9.5 cursor-pointer items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium transition-colors ${
                      isSelected
                        ? "bg-accent text-accent-ink"
                        : "border border-line bg-surface text-ink-2 hover:text-ink"
                    }`}
                  >
                    <span>{list.name}</span>
                    <span
                      className={`num rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold ${
                        isSelected
                          ? "bg-accent-ink/15 text-accent-ink"
                          : "bg-surface-2 text-ink-2"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              {/* Unified Search & Add Ticker Input + Spotlight Dropdown */}
              <div
                ref={searchBoxRef}
                className="relative w-full sm:w-[290px] md:w-[340px]"
              >
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onFocus={() => {
                    setIsSearchFocused(true);
                    window.setTimeout(() => {
                      const box = searchBoxRef.current;
                      if (!box || window.innerWidth >= 768) {
                        return;
                      }
                      const rect = box.getBoundingClientRect();
                      const vvHeight =
                        window.visualViewport?.height ?? window.innerHeight;
                      // Only scroll if the search input sits right near the keyboard fold;
                      // when already near the top of the page, keep the page 100% still.
                      if (rect.bottom > vvHeight - 130) {
                        window.scrollTo({
                          top: Math.max(0, window.scrollY + rect.top - 64),
                          behavior: "smooth",
                        });
                      }
                    }, 220);
                  }}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsSearchFocused(true);
                  }}
                  placeholder="Search or add ticker (US, SGX, LSE, Crypto)…"
                  aria-label="Search or add symbol to watchlist"
                  className="field-input h-9.5 w-full bg-surface pl-9.5 pr-8 text-[16px] sm:text-[13.5px]"
                />
                {isSearchingMarket && (
                  <Loader2
                    size={15}
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-ink-3"
                    aria-hidden="true"
                  />
                )}

                {isSearchFocused && searchQuery.trim().length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-[min(240px,45dvh)] overflow-y-auto overscroll-contain rounded-[12px] border border-line-strong bg-surface-2 shadow-raised sm:max-h-[380px]">
                    {/* Section 1: Matching stocks already in this watchlist */}
                    {displayedItems.length > 0 && (
                      <div className="border-b border-line">
                        <p className="px-3.5 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">
                          In &ldquo;{activeWatchlist?.name}&rdquo; (
                          {displayedItems.length})
                        </p>
                        <ul className="divide-y divide-line/60">
                          {displayedItems.slice(0, 4).map((item) => (
                            <li key={item.instrumentId}>
                              <Link
                                href={`/holdings/${encodeURIComponent(item.symbol)}`}
                                onClick={() => setIsSearchFocused(false)}
                                className="flex items-center justify-between gap-2 px-3.5 py-2 text-[13px] transition-colors hover:bg-surface"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-semibold text-ink">
                                      {formatSymbolForDisplay(item.symbol)}
                                    </span>
                                    <span className="rounded-[6px] bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-medium text-accent">
                                      In watchlist
                                    </span>
                                  </div>
                                  <p className="truncate text-[12px] text-ink-2">
                                    {item.name ?? item.symbol}
                                  </p>
                                </div>
                                <span className="num shrink-0 font-medium text-ink">
                                  {item.unitPrice
                                    ? formatMoney(item.unitPrice, item.currency)
                                    : "—"}
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Section 2: Potential stocks to add to watchlist */}
                    <div>
                      <p className="px-3.5 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">
                        Add to &ldquo;{activeWatchlist?.name}&rdquo;
                      </p>
                      {isSearchingMarket && addableMarketMatches.length === 0 ? (
                        <div className="px-3.5 py-3 text-[12.5px]">
                          <ShimmerText>Searching markets…</ShimmerText>
                        </div>
                      ) : addableMarketMatches.length === 0 ? (
                        <p className="px-3.5 py-3 text-[12.5px] text-ink-3">
                          {displayedItems.length > 0
                            ? "Already in this watchlist."
                            : `No new tickers found for “${searchQuery.trim()}”.`}
                        </p>
                      ) : (
                        <ul className="divide-y divide-line/60">
                          {addableMarketMatches.map((match) => {
                            const isAdding = addingSymbol === match.symbol;
                            const isJustAdded =
                              recentlyAddedSymbol === match.symbol;
                            return (
                              <li key={match.symbol}>
                                <button
                                  type="button"
                                  disabled={isAdding}
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => void handleQuickAddSymbol(match)}
                                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-surface disabled:opacity-60"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-semibold text-ink">
                                        {formatSymbolForDisplay(match.symbol)}
                                      </span>
                                      <span className="rounded-[6px] bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-ink-3">
                                        {match.exchangeDisplay || match.currency}
                                      </span>
                                    </div>
                                    <p className="truncate text-[12px] text-ink-2">
                                      {match.name}
                                    </p>
                                  </div>
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-badge)] bg-accent/15 px-2.5 py-1 text-[12px] font-semibold text-accent">
                                    <BlurSwap
                                      swapKey={
                                        isAdding
                                          ? "adding"
                                          : isJustAdded
                                            ? "added"
                                            : "add"
                                      }
                                    >
                                      {isAdding ? (
                                        <ShimmerText>Adding…</ShimmerText>
                                      ) : isJustAdded ? (
                                        <>
                                          <Check size={13} />
                                          <span>Added</span>
                                        </>
                                      ) : (
                                        <>
                                          <Plus size={13} strokeWidth={2.2} />
                                          <span>Add</span>
                                        </>
                                      )}
                                    </BlurSwap>
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="sm:w-[215px]">
                <OriginSelect<SortMode>
                  ariaLabel="Sort watchlist"
                  value={sortMode}
                  align="end"
                  options={[
                    { value: "custom", label: "Sort: Custom order" },
                    { value: "dayChange", label: "Sort: Day change %" },
                    {
                      value: "extendedChange",
                      label: "Sort: Pre-market / Extended %",
                    },
                    { value: "paperReturn", label: "Sort: Paper return %" },
                    { value: "symbol", label: "Sort: Symbol A–Z" },
                  ]}
                  onChange={(nextSort) => setSortMode(nextSort)}
                  className="h-9.5 w-full bg-surface text-[13.5px]"
                />
              </div>
            </div>
          </div>

          {/* Active Triggered Alerts Banner */}
          {triggeredAlerts.length > 0 && (
            <Card className="flex flex-wrap items-start justify-between gap-3 border-accent/35 bg-surface-2 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-start gap-3">
                <BellRing
                  size={18}
                  className="mt-0.5 shrink-0 text-accent"
                  aria-hidden="true"
                />
                <div className="text-[13.5px] leading-relaxed">
                  <p className="font-medium text-ink">
                    {triggeredAlerts.length}{" "}
                    {triggeredAlerts.length === 1
                      ? "price alert triggered"
                      : "price alerts triggered"}
                  </p>
                  <p className="mt-0.5 text-ink-2">
                    Tap a symbol to review its alert threshold or convert to a
                    Buy order.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {triggeredAlerts.map((alertItem) => (
                  <button
                    key={alertItem.instrumentId}
                    type="button"
                    onClick={() => setSimulatingItem(alertItem)}
                    className="num cursor-pointer rounded-[10px] border border-accent/40 bg-surface px-3 py-1 text-[12.5px] font-medium text-ink transition-colors hover:border-accent"
                  >
                    <span className="font-mono font-semibold">
                      {formatSymbolForDisplay(alertItem.symbol)}
                    </span>{" "}
                    @{" "}
                    {formatMoney(
                      alertItem.unitPrice ?? "0",
                      alertItem.currency,
                    )}
                  </button>
                ))}
              </div>
            </Card>
          )}

          {actionError && (
            <div
              role="alert"
              className="rounded-[10px] bg-loss/10 px-4 py-2.5 text-[13px] text-loss"
            >
              {actionError}
            </div>
          )}

          {activeItemsOrdered.length === 0 ? (
            <EmptyState
              icon={Eye}
              title={`“${activeWatchlist?.name}” is empty`}
              description="Search for stocks, ETFs, or crypto to track live quotes, sparklines, and price alerts."
              actions={
                <Button
                  size="sm"
                  onClick={() => {
                    const input = searchBoxRef.current?.querySelector("input");
                    input?.focus();
                    setIsSearchFocused(true);
                  }}
                >
                  <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  <span>Add a ticker</span>
                </Button>
              }
            />
          ) : (
            <>
              {displayedItems.length === 0 ? (
                <Card className="px-4 py-10 text-center text-[14px] text-ink-2">
                  No watched symbols in &ldquo;{activeWatchlist?.name}&rdquo;
                  match &ldquo;{searchQuery}&rdquo; — select a match in the
                  search dropdown above to add it.
                </Card>
              ) : (
                <>
                  {!hideEmptyPricedWatchlist && (
                    <>
                      {/* Mobile Watchlist (< 768px) */}
                      <Card className="divide-y divide-line overflow-hidden md:hidden">
                        {pricedDisplayedItems.map((item, idx) => {
                      const rowKey = `${item.portfolioId}::${item.instrumentId}`;
                      const isRemoving = removingKey === rowKey;
                      const detailHref = `/holdings/${encodeURIComponent(item.symbol)}`;
                      const exchangeLabel = formatExchangeCodeForDisplay(
                        item.exchangeCode,
                      );

                      return (
                        <div key={rowKey} className="cv-card px-4 py-3.5">
                          <SharedLink
                            href={detailHref}
                            transitionKey={stockTransitionId(item.symbol)}
                            className="flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[15px] font-semibold text-ink">
                                  {formatSymbolForDisplay(item.symbol)}
                                </span>
                                {(exchangeLabel || item.currency) && (
                                  <span className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-ink-3">
                                    {exchangeLabel || item.currency}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[12.5px] text-ink-2">
                                {item.name ??
                                  formatSymbolForDisplay(item.symbol)}
                              </p>
                            </div>

                            <Sparkline
                              values={item.sparkline}
                              width={68}
                              height={26}
                            />

                            <div className="shrink-0 text-right">
                              {isRefreshing && !item.unitPrice ? (
                                <div className="space-y-1.5">
                                  <Skeleton className="ml-auto h-4 w-16" />
                                  <Skeleton className="ml-auto h-3.5 w-14" />
                                </div>
                              ) : (
                                <>
                                  <FlashPrice
                                    value={
                                      item.unitPrice
                                        ? Number(item.unitPrice)
                                        : null
                                    }
                                  >
                                    <p className="num text-[15px] font-semibold text-ink">
                                      {item.unitPrice
                                        ? formatMoney(
                                            item.unitPrice,
                                            item.currency,
                                          )
                                        : "Unavailable"}
                                    </p>
                                  </FlashPrice>
                                  <div className="mt-0.5 flex justify-end">
                                    {item.dayChange !== null &&
                                    item.dayChangePercent !== null ? (
                                      <GainBadge
                                        amount={item.dayChange}
                                        currency={item.currency}
                                        percent={item.dayChangePercent}
                                        size="sm"
                                        pill
                                      />
                                    ) : (
                                      <span
                                        title={item.freshnessLabel}
                                        className="font-mono text-[11.5px] text-ink-3"
                                      >
                                        {formatCompactFreshness(item.freshnessLabel)}
                                      </span>
                                    )}
                                  </div>
                                </>
                              )}
                            </div>
                          </SharedLink>

                          {item.extendedUnitPrice && item.extendedLabel && (
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-[var(--radius-control)] border border-extended/20 bg-extended/8 px-3 py-2 text-[13px]">
                              <span className="inline-flex items-center gap-1.5 font-medium text-extended">
                                <span
                                  className="h-1.5 w-1.5 rounded-full bg-extended"
                                  aria-hidden="true"
                                />
                                {item.extendedLabel}
                              </span>
                              <div className="inline-flex flex-wrap items-center justify-end gap-2">
                                <span className="num font-semibold text-ink">
                                  {formatMoney(
                                    item.extendedUnitPrice,
                                    item.currency,
                                  )}
                                </span>
                                <GainBadge
                                  amount={item.extendedChange ?? null}
                                  currency={item.currency}
                                  percent={item.extendedChangePercent ?? null}
                                  size="sm"
                                />
                              </div>
                            </div>
                          )}

                          {/* Meta details row: freshness & alert price */}
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-ink-2">
                            <span
                              title={item.freshnessLabel}
                              className="font-mono text-ink-3"
                            >
                              {formatCompactFreshness(item.freshnessLabel)}
                            </span>
                            <AlertPriceBadge
                              item={item}
                              onOpenModal={() => setSimulatingItem(item)}
                              emptyFallback="none"
                            />
                          </div>

                          {item.fiftyTwoWeekLow &&
                            item.fiftyTwoWeekHigh &&
                            item.range52wPercent !== null && (
                              <div className="mt-2.5">
                                <Range52WBar item={item} />
                              </div>
                            )}

                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                            <PaperSimBadge
                              item={item}
                              onOpenModal={() => setSimulatingItem(item)}
                            />

                            <div className="ml-auto flex items-center gap-1.5">
                              {canReorder && (
                                <>
                                  <button
                                    type="button"
                                    aria-label={`Move ${formatSymbolForDisplay(item.symbol)} up`}
                                    disabled={idx === 0}
                                    onClick={() =>
                                      moveItemByOffset(item.instrumentId, -1)
                                    }
                                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-30"
                                  >
                                    <ArrowUp
                                      className="h-4 w-4"
                                      aria-hidden="true"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Move ${formatSymbolForDisplay(item.symbol)} down`}
                                    disabled={
                                      idx === pricedDisplayedItems.length - 1
                                    }
                                    onClick={() =>
                                      moveItemByOffset(item.instrumentId, 1)
                                    }
                                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-30"
                                  >
                                    <ArrowDown
                                      className="h-4 w-4"
                                      aria-hidden="true"
                                    />
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                title="Simulate & price alerts"
                                aria-label={`Simulate and alerts for ${formatSymbolForDisplay(item.symbol)}`}
                                onClick={() => setSimulatingItem(item)}
                                className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-[8px] border border-line bg-surface-2 px-3 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink"
                              >
                                <Calculator
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Sim</span>
                              </button>

                              {holdingsPortfolios.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openConvertToBuy(item)}
                                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-[8px] bg-accent/12 px-3 text-[12px] font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
                                >
                                  <ArrowRightLeft
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  {item.paperShares ? "Convert" : "Buy"}
                                </button>
                              )}

                              <button
                                type="button"
                                aria-label={`Remove ${formatSymbolForDisplay(item.symbol)}`}
                                disabled={isRemoving}
                                onClick={() => void handleRemoveItem(item)}
                                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-loss/10 hover:text-loss disabled:opacity-40"
                              >
                                {isRemoving ? (
                                  <Loader2
                                    className="h-4 w-4 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Trash2
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </Card>

                  {/* Desktop Watchlist Table (>= 768px) */}
                  <Card className="hidden overflow-hidden md:block">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[14px]">
                        <thead>
                          <tr className="border-b border-line text-[12px] font-medium text-ink-2">
                            {canReorder && (
                              <th className="w-16 py-3 pl-3 pr-1" />
                            )}
                            <th className="px-4 py-3">Instrument</th>
                            <th className="px-2.5 py-3">Trend</th>
                            <th className="px-2.5 py-3 text-right">Price</th>
                            <th className="px-2.5 py-3 text-right">
                              <span>Day</span>
                              <span className="block">Change</span>
                            </th>
                            <th className="px-3 py-3">52W Range</th>
                            <th className="px-3 py-3 text-right">
                              Alert Price
                            </th>
                            <th className="py-3 pl-3 pr-4 text-right">
                              Actions
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {pricedDisplayedItems.map((item, idx) => {
                            const rowKey = `${item.portfolioId}::${item.instrumentId}`;
                            const isRemoving = removingKey === rowKey;
                            const detailHref = `/holdings/${encodeURIComponent(item.symbol)}`;
                            const exchangeLabel = formatExchangeCodeForDisplay(
                              item.exchangeCode,
                            );

                            return (
                              <tr
                                key={rowKey}
                                draggable={canReorder}
                                onClick={() => router.push(detailHref)}
                                onDragStart={() =>
                                  setDraggedInstrumentId(item.instrumentId)
                                }
                                onDragOver={(e) => {
                                  if (canReorder) {
                                    e.preventDefault();
                                  }
                                }}
                                onDrop={() =>
                                  handleDropOnItem(item.instrumentId)
                                }
                                onDragEnd={() => setDraggedInstrumentId(null)}
                                className={`cursor-pointer transition-colors hover:bg-surface-2 ${
                                  draggedInstrumentId === item.instrumentId
                                    ? "opacity-50"
                                    : ""
                                }`}
                              >
                                {canReorder && (
                                  <td
                                    className="py-3.5 pl-3 pr-1 align-middle"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="flex items-center gap-0.5">
                                      <span
                                        className="cursor-grab p-0.5 text-ink-3"
                                        title="Drag to reorder"
                                      >
                                        <GripVertical
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      </span>
                                      <button
                                        type="button"
                                        aria-label={`Move ${formatSymbolForDisplay(item.symbol)} up`}
                                        disabled={idx === 0}
                                        onClick={() =>
                                          moveItemByOffset(
                                            item.instrumentId,
                                            -1,
                                          )
                                        }
                                        className="cursor-pointer rounded p-0.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-25"
                                      >
                                        <ArrowUp
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Move ${formatSymbolForDisplay(item.symbol)} down`}
                                        disabled={
                                          idx ===
                                          pricedDisplayedItems.length - 1
                                        }
                                        onClick={() =>
                                          moveItemByOffset(
                                            item.instrumentId,
                                            1,
                                          )
                                        }
                                        className="cursor-pointer rounded p-0.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-25"
                                      >
                                        <ArrowDown
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </div>
                                  </td>
                                )}

                                <td className="px-4 py-3.5 align-middle">
                                  <div className="flex items-center gap-1.5">
                                    <Link
                                      href={detailHref}
                                      onClick={(e) => e.stopPropagation()}
                                      className="font-mono text-[14px] font-semibold text-ink hover:text-accent"
                                    >
                                      <span>{formatSymbolForDisplay(item.symbol)}</span>
                                    </Link>
                                    {(exchangeLabel || item.currency) && (
                                      <span className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-ink-3">
                                        {exchangeLabel || item.currency}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 max-w-[205px] truncate text-[12px] text-ink-2">
                                    {item.name ??
                                      quotes[item.symbol]?.name ??
                                      "—"}
                                  </p>
                                </td>

                                <td className="px-2.5 py-3 align-middle">
                                  <Sparkline
                                    values={item.sparkline}
                                    width={72}
                                    height={26}
                                  />
                                </td>

                                <td className="num whitespace-nowrap px-2.5 py-3 text-right align-middle">
                                  {isRefreshing && !item.unitPrice ? (
                                    <div className="space-y-1">
                                      <Skeleton className="ml-auto h-4 w-16" />
                                      <Skeleton className="ml-auto h-3 w-12" />
                                    </div>
                                  ) : item.unitPrice ? (
                                    <FlashPrice value={Number(item.unitPrice)}>
                                      <div className="font-medium text-ink">
                                        {formatMoney(
                                          item.unitPrice,
                                          item.currency,
                                        )}
                                      </div>
                                      <div
                                        title={item.freshnessLabel}
                                        className="font-mono text-[11.5px] text-ink-3"
                                      >
                                        {formatCompactFreshness(item.freshnessLabel)}
                                      </div>
                                      {item.extendedUnitPrice &&
                                        item.extendedShortLabel && (
                                          <div
                                            title={`${item.extendedLabel ?? item.extendedShortLabel}: ${formatMoney(item.extendedUnitPrice, item.currency)}`}
                                            className="num mt-1 text-[12px] text-ink-2"
                                          >
                                            <span className="font-medium text-amber-400">
                                              {item.extendedShortLabel}
                                            </span>{" "}
                                            {formatMoney(
                                              item.extendedUnitPrice,
                                              item.currency,
                                            )}
                                          </div>
                                        )}
                                    </FlashPrice>
                                  ) : (
                                    <span
                                      title={item.freshnessLabel}
                                      className="inline-flex rounded-[6px] bg-surface-2 px-2 py-0.5 text-[12px] text-ink-2"
                                    >
                                      {formatCompactFreshness(item.freshnessLabel)}
                                    </span>
                                  )}
                                </td>

                                <td className="whitespace-nowrap px-2.5 py-3 text-right align-middle">
                                  {item.dayChange !== null &&
                                  item.dayChangePercent !== null ? (
                                    <div>
                                      <GainBadge
                                        amount={item.dayChange}
                                        currency={item.currency}
                                        percent={item.dayChangePercent}
                                        size="sm"
                                        layout="stacked"
                                      />
                                      {item.extendedShortLabel &&
                                        item.extendedChangePercent !== null &&
                                        item.extendedChangePercent !==
                                          undefined && (
                                          <div
                                            title={`${item.extendedLabel ?? item.extendedShortLabel} change vs regular close`}
                                            className="mt-1.5 flex items-start justify-end gap-1.5 border-t border-line/70 pt-1.5"
                                          >
                                            <span className="mt-0.5 rounded-[5px] bg-amber-400/12 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-400">
                                              {item.extendedShortLabel}
                                            </span>
                                            <GainBadge
                                              amount={item.extendedChange ?? null}
                                              currency={item.currency}
                                              percent={item.extendedChangePercent}
                                              size="xs"
                                              layout="stacked"
                                            />
                                          </div>
                                        )}
                                    </div>
                                  ) : (
                                    <span className="text-ink-3">—</span>
                                  )}
                                </td>

                                <td className="px-3 py-3.5 align-middle">
                                  <Range52WBar item={item} />
                                </td>

                                <td
                                  className="whitespace-nowrap px-3 py-3.5 text-right align-middle"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <AlertPriceBadge
                                    item={item}
                                    onOpenModal={() => setSimulatingItem(item)}
                                    emptyFallback="dash"
                                  />
                                </td>

                                <td
                                  className="whitespace-nowrap py-3.5 pl-3 pr-4 text-right align-middle"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      title="Simulate & price alerts"
                                      aria-label={`Simulate and alerts for ${formatSymbolForDisplay(item.symbol)}`}
                                      onClick={() => setSimulatingItem(item)}
                                      className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-line bg-surface-2 px-2.5 py-1 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink"
                                    >
                                      <Calculator
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>Sim</span>
                                      {item.paperShares &&
                                        item.paperGainPercent !== null && (
                                          <span
                                            className={`num font-semibold ${
                                              Number(item.paperGainPercent) >= 0
                                                ? "text-gain"
                                                : "text-loss"
                                            }`}
                                          >
                                            {formatPercent(
                                              item.paperGainPercent,
                                            )}
                                          </span>
                                        )}
                                    </button>

                                    {holdingsPortfolios.length > 0 && (
                                      <button
                                        type="button"
                                        title={
                                          item.paperShares
                                            ? "Convert paper position to Buy"
                                            : "Record a Buy transaction"
                                        }
                                        onClick={() => openConvertToBuy(item)}
                                        className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] bg-accent/12 px-2.5 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
                                      >
                                        <ArrowRightLeft
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                        <span>
                                          {item.paperShares ? "Convert" : "Buy"}
                                        </span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      aria-label={`Remove ${formatSymbolForDisplay(item.symbol)}`}
                                      disabled={isRemoving}
                                      onClick={() =>
                                        void handleRemoveItem(item)
                                      }
                                      className="cursor-pointer rounded-[8px] p-1.5 text-ink-2 transition-colors hover:bg-loss/10 hover:text-loss disabled:opacity-40"
                                    >
                                      {isRemoving ? (
                                        <Loader2
                                          className="h-3.5 w-3.5 animate-spin"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Trash2
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </button>

                                    <Link
                                      href={detailHref}
                                      aria-label={`Open ${formatSymbolForDisplay(item.symbol)} detail`}
                                      className="rounded-[8px] p-1 text-ink-2 transition-colors hover:text-ink"
                                    >
                                      <ChevronRight
                                        size={16}
                                        aria-hidden="true"
                                      />
                                    </Link>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                    </>
                  )}

                  {/* Dedicated Prices Not Found Section */}
                  {unpricedDisplayedItems.length > 0 && (
                    <Card className="overflow-hidden">
                      <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h2 className="text-[18px] font-semibold tracking-tight text-ink">
                              Prices Not Found
                            </h2>
                            <span className="num rounded-[8px] border border-line bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-ink-2">
                              {unpricedDisplayedItems.length}
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] text-ink-2">
                            Excluded from background quote polling. Retry lookup
                            or remove symbols that cannot be priced.
                          </p>
                          {retryFeedback && (
                            <p className="mt-1 text-[12.5px] font-medium text-accent">
                              {retryFeedback}
                            </p>
                          )}
                        </div>

                        {retryableNotFoundSymbols.length > 0 && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            disabled={isRetrying}
                            onClick={() =>
                              void handleRetryLookup(retryableNotFoundSymbols)
                            }
                            className="shrink-0 self-start sm:self-center"
                          >
                            <span>
                              {isRetrying && retryingSymbol === "__all__"
                                ? "Retrying…"
                                : "Retry Lookup"}
                            </span>
                          </Button>
                        )}
                      </div>

                      <div className="divide-y divide-line">
                        {unpricedDisplayedItems.map((item) => {
                          const key = `${item.portfolioId}::${item.instrumentId}`;
                          const isRemoving = removingKey === key;
                          const isCrypto = item.assetType === "crypto";
                          const isNotFound = Boolean(
                            quotes[item.symbol]?.priceNotFound ??
                              item.isPriceNotFound,
                          );
                          const isRowRetrying =
                            isRetrying &&
                            (retryingSymbol === item.symbol ||
                              retryingSymbol === "__all__");
                          const transition = getSgxTickerTransition(
                            item.symbol,
                          );
                          const reasonLabel = isCrypto
                            ? "Crypto price disabled"
                            : transition
                              ? `Renamed to ${transition.newSymbol}`
                              : isNotFound
                                ? "Not found on providers"
                                : "Quote unavailable";
                          const exchangeLabel = formatExchangeCodeForDisplay(
                            item.exchangeCode,
                          );
                          const alertTarget =
                            item.alertBelow ?? item.alertAbove;

                          return (
                            <div
                              key={key}
                              className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link
                                    href={`/holdings/${encodeURIComponent(item.symbol)}`}
                                    className="font-mono text-[14.5px] font-semibold text-ink hover:text-accent"
                                  >
                                    {formatSymbolForDisplay(item.symbol)}
                                  </Link>
                                  {exchangeLabel && (
                                    <span className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-ink-3">
                                      {exchangeLabel}
                                    </span>
                                  )}
                                  <span
                                    title={item.priceNotFoundReason ?? undefined}
                                    className={`rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium ${
                                      isCrypto
                                        ? "bg-surface-2 text-ink-2"
                                        : "bg-accent/12 text-accent"
                                    }`}
                                  >
                                    {reasonLabel}
                                  </span>
                                </div>

                                <p className="mt-0.5 truncate text-[13px] text-ink-2">
                                  {item.name ?? "Unnamed instrument"}
                                  {alertTarget
                                    ? ` · Alert ${formatMoney(alertTarget, item.currency)}`
                                    : ""}
                                </p>
                                {transition && (
                                  <p className="mt-0.5 text-[12px] text-ink-3">
                                    {transition.reason}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                                {transition && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="xs"
                                    onClick={() =>
                                      setMigrationTarget({
                                        instrumentId: item.instrumentId,
                                        transition,
                                        defaultApplyConsolidation: false,
                                      })
                                    }
                                  >
                                    <ArrowRightLeft
                                      size={14}
                                      strokeWidth={1.9}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      Update to {transition.newSymbol}
                                    </span>
                                  </Button>
                                )}

                                {!isCrypto && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="xs"
                                    disabled={isRetrying}
                                    onClick={() =>
                                      void handleRetryLookup([item.symbol])
                                    }
                                  >
                                    <span>
                                      {isRowRetrying ? "Retrying…" : "Retry"}
                                    </span>
                                  </Button>
                                )}

                                <Link
                                  href={`/holdings/${encodeURIComponent(item.symbol)}`}
                                  className="inline-flex h-8 items-center justify-center rounded-[10px] bg-accent/12 px-3 text-[12.5px] font-medium text-accent transition-colors hover:bg-accent/18"
                                >
                                  Details
                                </Link>

                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="xs"
                                  disabled={isRemoving}
                                  onClick={() => void handleRemoveItem(item)}
                                  className="text-loss hover:text-loss"
                                >
                                  <span>
                                    {isRemoving ? "Removing…" : "Remove"}
                                  </span>
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Sheets */}
      <SimulateAlertsSheet
        item={simulatingItem}
        defaultBenchmark={defaultBenchmark}
        onClose={() => setSimulatingItem(null)}
        onSaved={() => router.refresh()}
      />

      <WatchlistManageSheet
        isOpen={isManageSheetOpen}
        activeWatchlist={activeWatchlist}
        totalWatchlists={watchlistPortfolios.length}
        onClose={() => setIsManageSheetOpen(false)}
        onCreated={(newId) => {
          setSelectedWatchlistId(newId);
          router.refresh();
        }}
        onUpdated={() => router.refresh()}
        onDeleted={(deletedId) => {
          if (selectedWatchlistId === deletedId) {
            const fallback = watchlistPortfolios.find(
              (w) => w.id !== deletedId,
            );
            setSelectedWatchlistId(fallback?.id ?? "");
          }
          router.refresh();
        }}
      />

      {convertTarget && (
        <TransactionSheet
          key={convertTarget.key}
          isOpen={true}
          onClose={() => setConvertTarget(null)}
          onSaved={() => {
            setConvertTarget(null);
            router.refresh();
          }}
          portfolios={portfolios}
          positions={positions}
          defaultStock={convertTarget.stock}
          defaultQuantity={convertTarget.quantity}
        />
      )}

      <TickerMigrationSheet
        key={
          migrationTarget
            ? `wl-migrate-${migrationTarget.instrumentId}-${migrationTarget.transition.newSymbol}`
            : "wl-migrate-closed"
        }
        target={migrationTarget}
        onClose={() => setMigrationTarget(null)}
        onMigrated={(targetSymbol) => {
          setMigrationTarget(null);
          setRetryFeedback(
            `Updated ticker to ${targetSymbol}. Fetching live SGX quote…`,
          );
          router.refresh();
        }}
      />
    </>
  );
}
