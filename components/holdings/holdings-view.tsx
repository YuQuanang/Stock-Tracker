"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";
import type { Portfolio } from "@/db/schema";
import { Sparkline } from "@/components/charts/sparkline";
import {
  EditHoldingSheet,
  type EditHoldingTarget,
} from "@/components/holdings/edit-holding-sheet";
import {
  TickerMigrationSheet,
  type TickerMigrationTarget,
} from "@/components/holdings/ticker-migration-sheet";
import { PortfolioManageSheet } from "@/components/portfolios/portfolio-manage-sheet";
import { TransactionSheet } from "@/components/transactions/transaction-sheet";
import { motion } from "framer-motion";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { BlurSwap } from "@/components/ui/blur-swap";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { GainBadge } from "@/components/ui/gain-badge";
import { OriginSelect } from "@/components/ui/origin-popover";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SharedLink, stockTransitionId } from "@/components/ui/shared-link";
import { Sheet } from "@/components/ui/sheet";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { useToast } from "@/components/ui/toast";
import { EASE_OUT, STAGGER_SECONDS } from "@/lib/motion";
import { usePriceFlashRef } from "@/hooks/use-price-flash";
import { useQuotesPoll } from "@/hooks/use-quotes-poll";
import {
  formatCompactFreshness,
  formatMoney,
  formatPercent,
  formatQuantity,
} from "@/lib/format";
import {
  buildValuedHoldings,
  type SerializedFifoBucket,
  type ValuedHoldingRow,
} from "@/lib/holdings/valuation";
import { safeDivide, toDecimal, toNullableDecimalString, ZERO } from "@/lib/finance";
import type { ResolvedInstrumentQuote } from "@/lib/market-data/batch-quotes";
import type { ExchangeRateSnapshot } from "@/lib/market-data/fx";
import type { CombinedMarketOverview } from "@/lib/market-data/hours";
import { getSgxTickerTransition } from "@/lib/market-data/sgx-transitions";
import type { LedgerPositionSummary } from "@/lib/services/ledger";
import type { HoldingsPageSnapshot } from "@/lib/services/holdings";
import {
  getCachedEnvelopeSync,
  invalidateClientCaches,
  readCachedSnapshotAsync,
  saveCachedSnapshot,
} from "@/lib/client/snapshot-cache";
import { formatExchangeCodeForDisplay } from "@/lib/transactions/form-logic";

type PositionTab = "open" | "closed";
type SortField =
  | "default"
  | "symbol"
  | "shares"
  | "price"
  | "value"
  | "dayChange"
  | "extendedChange"
  | "unrealized"
  | "totalReturn"
  | "weight";
type SortDirection = "asc" | "desc";

const HOLDINGS_SORT_STORAGE_KEY = "kestrel:holdings-sort";
const VALID_HOLDINGS_SORT_FIELDS = new Set<SortField>([
  "default",
  "symbol",
  "shares",
  "price",
  "value",
  "dayChange",
  "extendedChange",
  "unrealized",
  "totalReturn",
  "weight",
]);

function parseHoldingsSortToken(
  raw: string | undefined | null,
): { field: SortField; direction: SortDirection } | null {
  if (!raw) {
    return null;
  }
  const [field, direction] = raw.split(":");
  if (
    field &&
    VALID_HOLDINGS_SORT_FIELDS.has(field as SortField) &&
    (direction === "asc" || direction === "desc")
  ) {
    return { field: field as SortField, direction };
  }
  return null;
}

function persistHoldingsSort(field: SortField, direction: SortDirection): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(
        HOLDINGS_SORT_STORAGE_KEY,
        JSON.stringify({ field, direction }),
      );
    }
  } catch {
    // Ignore storage quota or private-mode localStorage errors
  }
  if (typeof fetch === "function") {
    void fetch("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ holdingsSort: `${field}:${direction}` }),
    }).catch(() => {
      // Best-effort server sync; localStorage already holds local fallback.
    });
  }
}

interface HoldingsViewProps {
  portfolios: Portfolio[];
  defaultPortfolioId?: string;
  initialPortfolioId?: string;
  initialHoldingsSort?: string;
  buckets: SerializedFifoBucket[];
  initialQuotes: Record<string, ResolvedInstrumentQuote>;
  initialFxUsdToSgd: ExchangeRateSnapshot | null;
  initialMarket: CombinedMarketOverview;
  baseCurrency: string;
  renderedAt?: string;
  isLoadingPreview?: boolean;
}

interface OverrideTarget {
  instrumentId: string;
  symbol: string;
  currency: string;
  manualPrice: string | null;
  isDelisted: boolean;
}

function FlashText({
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

export function HoldingsView({
  portfolios: initialPortfolios,
  defaultPortfolioId = "all",
  initialPortfolioId,
  initialHoldingsSort,
  buckets: initialBuckets,
  initialQuotes,
  initialFxUsdToSgd,
  initialMarket,
  baseCurrency: initialBaseCurrency,
  renderedAt,
  isLoadingPreview = false,
}: HoldingsViewProps) {
  const router = useRouter();
  const [portfolios, setPortfolios] = useState<Portfolio[]>(initialPortfolios);
  const [buckets, setBuckets] =
    useState<SerializedFifoBucket[]>(initialBuckets);
  const [baseCurrency, setBaseCurrency] = useState<string>(initialBaseCurrency);
  const [isRevalidatingSnapshot, setIsRevalidatingSnapshot] = useState(false);
  const prevPropsRef = useRef({
    portfolios: initialPortfolios,
    buckets: initialBuckets,
    baseCurrency: initialBaseCurrency,
  });

  const holdingsPortfolios = useMemo(
    () => portfolios.filter((p) => p.type === "holdings"),
    [portfolios],
  );

  const parsedServerSort = parseHoldingsSortToken(initialHoldingsSort);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>(
    initialPortfolioId ?? defaultPortfolioId,
  );
  const [activeDefaultPortfolioId, setActiveDefaultPortfolioId] =
    useState<string>(defaultPortfolioId);

  // Keep selected portfolio in sync with `?portfolio=<id>` deep-links from the widget
  useEffect(() => {
    if (!initialPortfolioId) {
      return;
    }
    const isValid =
      initialPortfolioId === "all" ||
      holdingsPortfolios.some((p) => p.id === initialPortfolioId);
    if (isValid) {
      queueMicrotask(() => {
        setSelectedPortfolioId(initialPortfolioId);
      });
    }
  }, [initialPortfolioId, holdingsPortfolios]);

  useEffect(() => {
    function handleDirectWidgetPortfolioNav(event: Event) {
      const path = (event as CustomEvent<{ path?: string }>).detail?.path;
      if (!path || !path.startsWith("/holdings")) {
        return;
      }
      try {
        const url = new URL(path, window.location.origin);
        const targetPortfolio = url.searchParams.get("portfolio")?.trim();
        if (
          targetPortfolio &&
          (targetPortfolio === "all" ||
            holdingsPortfolios.some((p) => p.id === targetPortfolio))
        ) {
          setSelectedPortfolioId(targetPortfolio);
        }
      } catch {
        // Ignore malformed URLs
      }
    }

    window.addEventListener("kestrel:navigate", handleDirectWidgetPortfolioNav);
    return () => {
      window.removeEventListener(
        "kestrel:navigate",
        handleDirectWidgetPortfolioNav,
      );
    };
  }, [holdingsPortfolios]);
  const [activeTab, setActiveTab] = useState<PositionTab>("open");
  const [sortField, setSortField] = useState<SortField>(
    parsedServerSort?.field ?? "default",
  );
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    parsedServerSort?.direction ?? "desc",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [currencyFilter, setCurrencyFilter] = useState<"all" | "SGD" | "USD" | "other">("all");
  const toast = useToast();
  const [editHoldingTarget, setEditHoldingTarget] =
    useState<EditHoldingTarget | null>(null);

  useEffect(() => {
    const serverSort = parseHoldingsSortToken(initialHoldingsSort);
    if (serverSort && (serverSort.field !== "default" || serverSort.direction !== "desc")) {
      queueMicrotask(() => {
        setSortField(serverSort.field);
        setSortDirection(serverSort.direction);
      });
      return;
    }
    try {
      const raw = window.localStorage?.getItem(HOLDINGS_SORT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        field?: unknown;
        direction?: unknown;
      } | null;
      if (
        parsed &&
        typeof parsed.field === "string" &&
        VALID_HOLDINGS_SORT_FIELDS.has(parsed.field as SortField) &&
        (parsed.direction === "asc" || parsed.direction === "desc")
      ) {
        const nextField = parsed.field as SortField;
        const nextDirection = parsed.direction as SortDirection;
        queueMicrotask(() => {
          setSortField(nextField);
          setSortDirection(nextDirection);
        });
      }
    } catch {
      // Ignore malformed or blocked localStorage entries
    }
  }, [initialHoldingsSort]);
  const [isTxSheetOpen, setIsTxSheetOpen] = useState(false);
  const [isPortfolioSheetOpen, setIsPortfolioSheetOpen] = useState(false);

  const [retryingSymbol, setRetryingSymbol] = useState<string | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);

  const [overrideTarget, setOverrideTarget] = useState<OverrideTarget | null>(
    null,
  );
  const [migrationTarget, setMigrationTarget] =
    useState<TickerMigrationTarget | null>(null);
  const [manualPriceInput, setManualPriceInput] = useState("");
  const [isDelistedInput, setIsDelistedInput] = useState(false);
  const [isSavingOverride, setIsSavingOverride] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const trackedSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const b of buckets) {
      if (
        Number(b.sharesHeld) > 0 &&
        !b.isDelisted &&
        !b.priceNotFound &&
        !initialQuotes[b.symbol]?.priceNotFound
      ) {
        set.add(b.symbol);
      }
    }
    return [...set];
  }, [buckets, initialQuotes]);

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
    skipInitialFetch: isLoadingPreview,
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
      prev.buckets !== initialBuckets ||
      prev.baseCurrency !== initialBaseCurrency
    ) {
      prevPropsRef.current = {
        portfolios: initialPortfolios,
        buckets: initialBuckets,
        baseCurrency: initialBaseCurrency,
      };
      queueMicrotask(() => {
        setPortfolios(initialPortfolios);
        setBuckets(initialBuckets);
        setBaseCurrency(initialBaseCurrency);
        mergeQuotes(initialQuotes, initialFxUsdToSgd, initialMarket);
      });
    }
  }, [
    isLoadingPreview,
    initialPortfolios,
    initialBuckets,
    initialBaseCurrency,
    initialQuotes,
    initialFxUsdToSgd,
    initialMarket,
    mergeQuotes,
  ]);

  // Persist current holdings snapshot to SWR cache whenever state or live quotes update
  useEffect(() => {
    if (isLoadingPreview) {
      return;
    }
    saveCachedSnapshot<HoldingsPageSnapshot>("holdings", {
      portfolios,
      defaultPortfolioId: activeDefaultPortfolioId,
      holdingsSort: `${sortField}:${sortDirection}`,
      buckets,
      initialQuotes: quotes,
      initialFxUsdToSgd: fxUsdToSgd,
      initialMarket: market,
      baseCurrency,
    });
  }, [
    isLoadingPreview,
    portfolios,
    activeDefaultPortfolioId,
    sortField,
    sortDirection,
    buckets,
    quotes,
    fxUsdToSgd,
    market,
    baseCurrency,
  ]);

  // If cold-launched from Service Worker HTML cache (or marked dirty), upgrade
  // from newer local cache immediately and revalidate fresh Turso ledger + quotes.
  useEffect(() => {
    if (isLoadingPreview) {
      return;
    }
    const renderedAtMs = renderedAt ? Date.parse(renderedAt) : 0;
    const isStaleHtml = renderedAtMs > 0 && Date.now() - renderedAtMs > 5_000;
    const isCacheDirty = Boolean(getCachedEnvelopeSync("holdings")?.dirty);

    if (!isStaleHtml && !isCacheDirty) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void readCachedSnapshotAsync<HoldingsPageSnapshot>("holdings").then(
      (cachedEnv) => {
        if (
          !cancelled &&
          cachedEnv &&
          !cachedEnv.dirty &&
          renderedAtMs > 0 &&
          cachedEnv.savedAtMs > renderedAtMs + 1_000
        ) {
          setPortfolios(cachedEnv.data.portfolios);
          setBuckets(cachedEnv.data.buckets);
          setBaseCurrency(cachedEnv.data.baseCurrency);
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

    void fetch("/api/holdings/snapshot", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) =>
        res.ok ? (res.json() as Promise<HoldingsPageSnapshot>) : null,
      )
      .then((fresh) => {
        if (cancelled || !fresh) {
          return;
        }
        setPortfolios(fresh.portfolios);
        setBuckets(fresh.buckets);
        setBaseCurrency(fresh.baseCurrency);
        mergeQuotes(
          fresh.initialQuotes,
          fresh.initialFxUsdToSgd,
          fresh.initialMarket,
        );
        saveCachedSnapshot("holdings", fresh);
      })
      .catch(() => {
        // Keep cached holdings view if offline or aborted.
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
  }, [isLoadingPreview, renderedAt, mergeQuotes]);

  const bucketBySymbol = useMemo(() => {
    const map = new Map<string, SerializedFifoBucket>();
    for (const b of buckets) {
      if (selectedPortfolioId !== "all" && b.portfolioId !== selectedPortfolioId) {
        continue;
      }
      if (!map.has(b.symbol)) {
        map.set(b.symbol, b);
      }
    }
    return map;
  }, [buckets, selectedPortfolioId]);

  const { rows: allValuedRows, summary } = useMemo(
    () =>
      buildValuedHoldings({
        buckets,
        portfolioFilterId: selectedPortfolioId,
        quotes,
        usdToSgdRate: fxUsdToSgd?.rate ?? null,
        baseCurrency,
      }),
    [buckets, selectedPortfolioId, quotes, fxUsdToSgd?.rate, baseCurrency],
  );

  // Map buckets to LedgerPositionSummary so Sell All previews work in TransactionSheet
  const sheetPositions = useMemo<LedgerPositionSummary[]>(
    () =>
      buckets.map((b) => ({
        portfolioId: b.portfolioId,
        portfolioName: b.portfolioName,
        instrumentId: b.instrumentId,
        symbol: b.symbol,
        instrumentName: b.name,
        currency: b.currency,
        sharesHeld: b.sharesHeld,
        averageCostPerShare: null,
        openCostBasis: b.openCostBasis,
        realizedPnl: b.realizedPnl,
        dividendsReceived: b.dividendsReceived,
        closedTradeCount: b.closedTradeCount,
        zeroCostBuyCount: b.zeroCostBuyCount,
      })),
    [buckets],
  );

  const currencyCounts = useMemo(() => {
    let sgd = 0;
    let usd = 0;
    let other = 0;
    for (const row of allValuedRows) {
      if (activeTab === "open" && !row.isOpenPosition) continue;
      if (activeTab === "closed" && !row.isClosedPosition) continue;
      if (row.currency === "SGD") sgd += 1;
      else if (row.currency === "USD") usd += 1;
      else other += 1;
    }
    return { all: sgd + usd + other, sgd, usd, other };
  }, [allValuedRows, activeTab]);

  const visibleRows = useMemo(() => {
    const needle = deferredSearchQuery.trim().toLowerCase();
    const filtered = allValuedRows.filter((row) => {
      if (activeTab === "open" && !row.isOpenPosition) {
        return false;
      }
      if (activeTab === "closed" && !row.isClosedPosition) {
        return false;
      }
      if (currencyFilter === "SGD" && row.currency !== "SGD") {
        return false;
      }
      if (currencyFilter === "USD" && row.currency !== "USD") {
        return false;
      }
      if (
        currencyFilter === "other" &&
        (row.currency === "SGD" || row.currency === "USD")
      ) {
        return false;
      }
      if (needle !== "") {
        const hay =
          `${row.symbol} ${row.name ?? ""} ${row.portfolioNames.join(" ")}`.toLowerCase();
        if (!hay.includes(needle)) {
          return false;
        }
      }
      return true;
    });

    function numVal(raw: string | number | null | undefined): number {
      if (raw === null || raw === undefined) {
        return Number.NEGATIVE_INFINITY;
      }
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
    }

    function compareNums(
      leftRaw: string | number | null | undefined,
      rightRaw: string | number | null | undefined,
      dir: SortDirection,
    ): number {
      const left = numVal(leftRaw);
      const right = numVal(rightRaw);
      if (left === right) return 0;
      if (left === Number.NEGATIVE_INFINITY) return 1;
      if (right === Number.NEGATIVE_INFINITY) return -1;
      return dir === "asc" ? left - right : right - left;
    }

    return [...filtered].sort((a, b) => {
      if (sortField === "symbol") {
        const cmp = a.symbol.localeCompare(b.symbol);
        return sortDirection === "asc" ? cmp : -cmp;
      }
      if (sortField === "shares") {
        return activeTab === "open"
          ? compareNums(a.sharesHeld, b.sharesHeld, sortDirection)
          : compareNums(a.closedTradeCount, b.closedTradeCount, sortDirection);
      }
      if (sortField === "price") {
        return compareNums(a.unitPrice, b.unitPrice, sortDirection);
      }
      if (sortField === "value") {
        return activeTab === "open"
          ? compareNums(
              a.marketValueInBase ?? a.marketValue,
              b.marketValueInBase ?? b.marketValue,
              sortDirection,
            )
          : compareNums(
              a.dividendsReceivedInBase ?? a.dividendsReceived,
              b.dividendsReceivedInBase ?? b.dividendsReceived,
              sortDirection,
            );
      }
      if (sortField === "dayChange") {
        return compareNums(
          a.dayChangeInBase ?? a.dayChangeAmount,
          b.dayChangeInBase ?? b.dayChangeAmount,
          sortDirection,
        );
      }
      if (sortField === "extendedChange") {
        return compareNums(
          a.extendedChangeInBase ??
            a.extendedChangeAmount ??
            a.extendedChangePercent,
          b.extendedChangeInBase ??
            b.extendedChangeAmount ??
            b.extendedChangePercent,
          sortDirection,
        );
      }
      if (sortField === "unrealized") {
        return activeTab === "open"
          ? compareNums(
              a.unrealizedPnlInBase ?? a.unrealizedPnl,
              b.unrealizedPnlInBase ?? b.unrealizedPnl,
              sortDirection,
            )
          : compareNums(
              a.realizedPnlInBase ?? a.realizedPnl,
              b.realizedPnlInBase ?? b.realizedPnl,
              sortDirection,
            );
      }
      if (sortField === "totalReturn") {
        return compareNums(
          a.totalReturnInBase ?? a.totalReturn,
          b.totalReturnInBase ?? b.totalReturn,
          sortDirection,
        );
      }
      if (sortField === "weight") {
        return compareNums(a.weightPercent, b.weightPercent, sortDirection);
      }
      // Default (`"default"`): open positions by SGD market value desc, closed by realized P&L desc
      if (activeTab === "closed") {
        return compareNums(
          a.realizedPnlInBase ?? a.realizedPnl,
          b.realizedPnlInBase ?? b.realizedPnl,
          "desc",
        );
      }
      return compareNums(
        a.marketValueInBase ?? a.marketValue,
        b.marketValueInBase ?? b.marketValue,
        "desc",
      );
    });
  }, [allValuedRows, activeTab, currencyFilter, deferredSearchQuery, sortField, sortDirection]);

  function applySortPreference(field: SortField, direction: SortDirection) {
    setSortField(field);
    setSortDirection(direction);
    persistHoldingsSort(field, direction);
  }

  function handleHeaderSort(field: Exclude<SortField, "default">) {
    const primaryDir: SortDirection = field === "symbol" ? "asc" : "desc";
    const secondaryDir: SortDirection = field === "symbol" ? "desc" : "asc";
    if (sortField !== field) {
      applySortPreference(field, primaryDir);
    } else if (sortDirection === primaryDir) {
      applySortPreference(field, secondaryDir);
    } else {
      applySortPreference("default", "desc");
    }
  }

  function renderSortIcon(field: Exclude<SortField, "default">) {
    if (sortField !== field) {
      return (
        <ArrowUpDown
          size={12}
          strokeWidth={1.9}
          aria-hidden="true"
          className="shrink-0 text-ink-3 opacity-55 transition-opacity group-hover:opacity-100"
        />
      );
    }
    return sortDirection === "asc" ? (
      <ArrowUp
        size={12}
        strokeWidth={2.2}
        aria-hidden="true"
        className="shrink-0 text-accent"
      />
    ) : (
      <ArrowDown
        size={12}
        strokeWidth={2.2}
        aria-hidden="true"
        className="shrink-0 text-accent"
      />
    );
  }

  const { pricedVisibleRows, notFoundOpenRows } = useMemo(() => {
    if (activeTab !== "open") {
      return {
        pricedVisibleRows: visibleRows,
        notFoundOpenRows: [] as typeof visibleRows,
      };
    }
    return {
      pricedVisibleRows: visibleRows.filter((row) => row.unitPrice !== null),
      notFoundOpenRows: visibleRows.filter((row) => row.unitPrice === null),
    };
  }, [visibleRows, activeTab]);

  const retryableNotFoundSymbols = useMemo(
    () =>
      notFoundOpenRows
        .filter((row) => {
          const bucket = bucketBySymbol.get(row.symbol);
          return !bucket?.isDelisted;
        })
        .map((row) => row.symbol),
    [notFoundOpenRows, bucketBySymbol],
  );

  const hideEmptyPricedLists =
    activeTab === "open" &&
    pricedVisibleRows.length === 0 &&
    notFoundOpenRows.length > 0;

  function openEditHoldingSheet(row: ValuedHoldingRow): void {
    const symbolBuckets = buckets.filter((b) => b.symbol === row.symbol);
    const positionsByPortfolio = symbolBuckets.map((b) => {
      const sharesDec = toDecimal(b.sharesHeld);
      const costDec = toDecimal(b.openCostBasis);
      const avgCost = sharesDec.gt(ZERO)
        ? toNullableDecimalString(safeDivide(costDec, sharesDec), 6)
        : null;
      const effectiveFx =
        baseCurrency === "SGD" &&
        b.currency.toUpperCase() !== "SGD" &&
        b.openCostBasisInBase &&
        costDec.gt(ZERO)
          ? toNullableDecimalString(
              safeDivide(toDecimal(b.openCostBasisInBase), costDec),
              6,
            )
          : null;

      return {
        portfolioId: b.portfolioId,
        portfolioName: b.portfolioName,
        sharesHeld: b.sharesHeld,
        averageCostPerShare: avgCost,
        openCostBasis: b.openCostBasis,
        effectiveFxRateToSgd: effectiveFx,
      };
    });

    const preferredPortfolioId =
      selectedPortfolioId !== "all" &&
      holdingsPortfolios.some((p) => p.id === selectedPortfolioId)
        ? selectedPortfolioId
        : (positionsByPortfolio.find((p) => Number(p.sharesHeld) > 0)
            ?.portfolioId ??
          holdingsPortfolios[0]?.id ??
          "");

    setEditHoldingTarget({
      symbol: row.symbol,
      name: row.name,
      exchangeCode: row.exchangeCode,
      currency: row.currency,
      initialPortfolioId: preferredPortfolioId,
      positionsByPortfolio,
    });
  }

  function openOverrideSheet(symbol: string): void {
    const bucket = bucketBySymbol.get(symbol);
    if (!bucket) {
      return;
    }
    setOverrideTarget({
      instrumentId: bucket.instrumentId,
      symbol: bucket.symbol,
      currency: bucket.currency,
      manualPrice: bucket.manualPrice,
      isDelisted: bucket.isDelisted,
    });
    setManualPriceInput(bucket.manualPrice ?? "");
    setIsDelistedInput(bucket.isDelisted);
    setOverrideError(null);
  }

  async function saveOverride(payload: {
    manualPrice: string | null;
    isDelisted: boolean;
  }): Promise<void> {
    if (!overrideTarget) {
      return;
    }
    setIsSavingOverride(true);
    setOverrideError(null);
    try {
      const response = await fetch(
        `/api/instruments/${encodeURIComponent(overrideTarget.instrumentId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(err?.error ?? `Save failed (${response.status})`);
      }
      const savedSymbol = overrideTarget.symbol;
      setOverrideTarget(null);
      invalidateClientCaches();
      toast.success(`Saved price override for ${savedSymbol}`);
      router.refresh();
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to save price override.";
      setOverrideError(msg);
      toast.error(msg);
    } finally {
      setIsSavingOverride(false);
    }
  }

  async function handleOverrideSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const trimmed = manualPriceInput.trim();
    if (trimmed !== "") {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setOverrideError("Enter a valid non-negative price (or leave blank).");
        return;
      }
    }
    await saveOverride({
      manualPrice: trimmed === "" ? null : trimmed,
      isDelisted: isDelistedInput,
    });
  }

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
        setRetryFeedback(`Found live quote for ${recovered.join(", ")}.`);
        router.refresh();
      } else {
        setRetryFeedback(
          `No live quote found for ${targetSymbols.join(", ")}.`,
        );
      }
    } finally {
      setRetryingSymbol(null);
    }
  }

  const tabOptions = useMemo(
    () => [
      { value: "open" as PositionTab, label: `Open (${summary.openCount})` },
      {
        value: "closed" as PositionTab,
        label: `Closed (${summary.closedCount})`,
      },
    ],
    [summary.openCount, summary.closedCount],
  );

  const realizedPlusDividendsBase = useMemo(() => {
    const realized = Number(summary.totalRealizedPnlInBase);
    const divs = Number(summary.totalDividendsInBase);
    return (
      (Number.isFinite(realized) ? realized : 0) +
      (Number.isFinite(divs) ? divs : 0)
    ).toFixed(2);
  }, [summary.totalRealizedPnlInBase, summary.totalDividendsInBase]);

  if (buckets.length === 0) {
    return (
      <>
        <EmptyState
          icon={Briefcase}
          title="No holdings yet"
          description="Import your Microsoft Start CSV or record your first Buy transaction to see live valuations, sparklines, and FIFO lot breakdowns."
          actions={
            <>
              {holdingsPortfolios.length > 0 && (
                <Button onClick={() => setIsTxSheetOpen(true)}>
                  <Plus size={18} strokeWidth={2} aria-hidden="true" />
                  <span>New Transaction</span>
                </Button>
              )}
              {holdingsPortfolios.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => setIsPortfolioSheetOpen(true)}
                >
                  <Pencil size={16} strokeWidth={1.9} aria-hidden="true" />
                  <span>Portfolios</span>
                </Button>
              )}
              <ButtonLink
                href="/import-export"
                variant={holdingsPortfolios.length > 0 ? "secondary" : "primary"}
              >
                Import CSV
              </ButtonLink>
            </>
          }
        />

        <PortfolioManageSheet
          isOpen={isPortfolioSheetOpen}
          portfolios={holdingsPortfolios}
          initialSelectedPortfolioId={selectedPortfolioId}
          defaultPortfolioId={activeDefaultPortfolioId}
          onClose={() => setIsPortfolioSheetOpen(false)}
          onChanged={() => router.refresh()}
          onCreated={(id) => setSelectedPortfolioId(id)}
          onDeleted={(deleted) => {
            if (selectedPortfolioId === deleted.id) {
              setSelectedPortfolioId("all");
            }
            if (activeDefaultPortfolioId === deleted.id) {
              setActiveDefaultPortfolioId("all");
            }
          }}
          onDefaultChanged={(nextDefaultId) => {
            setActiveDefaultPortfolioId(nextDefaultId);
            setSelectedPortfolioId(nextDefaultId);
          }}
        />

        <TransactionSheet
          key={isTxSheetOpen ? "holdings-empty-open" : "holdings-empty-closed"}
          isOpen={isTxSheetOpen}
          onClose={() => setIsTxSheetOpen(false)}
          onSaved={() => router.refresh()}
          portfolios={portfolios}
          positions={sheetPositions}
        />
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[195px] flex-1 sm:flex-none">
            <OriginSelect
              ariaLabel="Select portfolio"
              value={selectedPortfolioId}
              options={[
                {
                  value: "all",
                  label: `All portfolios (${holdingsPortfolios.length})`,
                },
                ...holdingsPortfolios.map((item) => ({
                  value: item.id,
                  label: item.name,
                })),
              ]}
              onChange={(nextId) => setSelectedPortfolioId(nextId)}
              className="h-10 w-full bg-surface text-[14px]"
            />
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => setIsPortfolioSheetOpen(true)}
            aria-label="Manage portfolios"
          >
            <Pencil size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>Portfolios</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refreshNow()}
            disabled={isRefreshing}
          >
            <RefreshCw
              size={15}
              strokeWidth={1.9}
              aria-hidden="true"
              className={
                isRefreshing || isRevalidatingSnapshot
                  ? "animate-spin"
                  : undefined
              }
            />
            <BlurSwap
              swapKey={
                isRefreshing
                  ? "refreshing"
                  : isRevalidatingSnapshot
                    ? "syncing"
                    : "idle"
              }
            >
              {isRefreshing ? (
                <ShimmerText>Refreshing…</ShimmerText>
              ) : isRevalidatingSnapshot ? (
                <ShimmerText>Syncing…</ShimmerText>
              ) : (
                <span>Refresh</span>
              )}
            </BlurSwap>
          </Button>
        </div>

        <Button
          size="sm"
          onClick={() => setIsTxSheetOpen(true)}
          className="w-full sm:w-auto"
        >
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          <span>New Transaction</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0, ease: EASE_OUT }}
          className="flex"
        >
        <Card className="w-full p-4 sm:p-5">
          <p className="text-[12px] font-medium text-ink-2">
            Open Market Value ({summary.baseCurrency})
          </p>
          <FlashText value={Number(summary.totalMarketValueInBase)}>
            <p className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              <AnimatedNumber
                value={formatMoney(
                  summary.totalMarketValueInBase,
                  summary.baseCurrency,
                )}
                numericValue={Number(summary.totalMarketValueInBase)}
              />
            </p>
          </FlashText>
          <p className="num mt-1.5 text-[12px] text-ink-2">
            Cost basis{" "}
            {formatMoney(summary.totalCostBasisInBase, summary.baseCurrency)}
          </p>
        </Card>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: STAGGER_SECONDS, ease: EASE_OUT }}
          className="flex"
        >
        <Card className="w-full p-4 sm:p-5">
          <p className="text-[12px] font-medium text-ink-2">
            {market.anyMarketOpen ? "Day Change" : "Last Close Change"} (
            {summary.baseCurrency})
          </p>
          <div className="mt-2">
            <GainBadge
              amount={summary.totalDayChangeInBase}
              currency={summary.baseCurrency}
              percent={summary.totalDayChangePercent}
            />
          </div>
          {summary.extendedSessionLabel &&
          summary.totalExtendedChangeInBase !== null &&
          summary.totalExtendedChangeInBase !== undefined ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-extended/25 bg-extended/10 px-2 py-0.5 text-[12px] font-medium text-extended">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-extended"
                  aria-hidden="true"
                />
                {summary.extendedSessionLabel}
              </span>
              <GainBadge
                amount={summary.totalExtendedChangeInBase}
                currency={summary.baseCurrency}
                percent={summary.totalExtendedChangePercent ?? null}
                size="sm"
              />
            </div>
          ) : (
            <p className="num mt-2 text-[12px] text-ink-2">
              {fxUsdToSgd
                ? `1 USD = ${fxUsdToSgd.rate} SGD`
                : "USD/SGD rate unavailable"}
            </p>
          )}
        </Card>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: STAGGER_SECONDS * 2, ease: EASE_OUT }}
          className="flex"
        >
        <Card className="w-full p-4 sm:p-5">
          <p className="text-[12px] font-medium text-ink-2">
            Unrealized P&L ({summary.baseCurrency})
          </p>
          <div className="mt-2">
            <GainBadge
              amount={summary.totalUnrealizedPnlInBase}
              currency={summary.baseCurrency}
              percent={summary.totalUnrealizedPnlPercent}
            />
          </div>
          <p className="mt-2 text-[12px] text-ink-2">
            Includes FX return vs purchase date
          </p>
        </Card>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: STAGGER_SECONDS * 3, ease: EASE_OUT }}
          className="flex"
        >
        <Card className="w-full p-4 sm:p-5">
          <p className="text-[12px] font-medium text-ink-2">
            Realized + Dividends ({summary.baseCurrency})
          </p>
          <div className="mt-2">
            <GainBadge
              amount={realizedPlusDividendsBase}
              currency={summary.baseCurrency}
            />
          </div>
          <p className="num mt-2 text-[12px] text-ink-2">
            Dividends{" "}
            {formatMoney(summary.totalDividendsInBase, summary.baseCurrency)}
          </p>
        </Card>
        </motion.div>
      </div>

      {/* Compact Jump Banner for Unpriced Open Positions -> #not-found */}
      {summary.unpricedOpenSymbols.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-line bg-surface px-4 py-3 text-[13px]">
          <div className="flex min-w-0 items-center gap-2 text-ink-2">
            <TriangleAlert
              size={16}
              className="shrink-0 text-accent"
              aria-hidden="true"
            />
            <span className="truncate">
              <strong className="font-semibold text-ink">
                {summary.unpricedOpenSymbols.length}
              </strong>{" "}
              open position
              {summary.unpricedOpenSymbols.length === 1 ? "" : "s"} without
              live prices excluded from market-value totals.
            </span>
          </div>
          <a
            href="#not-found"
            onClick={(event) => {
              if (activeTab !== "open") {
                event.preventDefault();
                setActiveTab("open");
                requestAnimationFrame(() => {
                  document
                    .getElementById("not-found")
                    ?.scrollIntoView({ behavior: "smooth" });
                });
              }
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-[10px] border border-line bg-surface-2 px-3 py-1.5 text-[12.5px] font-medium text-accent transition-colors hover:border-line-strong hover:bg-surface-2/80"
          >
            <span>View not found</span>
            <ChevronRight size={14} aria-hidden="true" />
          </a>
        </div>
      )}

      <div className="space-y-2.5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SegmentedControl
          ariaLabel="Position status"
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
          layoutId="holdings-open-closed"
        />

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <div className="flex-1 sm:w-[205px] sm:flex-none">
              <OriginSelect<SortField>
                ariaLabel="Sort holdings"
                value={sortField}
                align="end"
                options={[
                  {
                    value: "default",
                    label:
                      activeTab === "open"
                        ? "Sort: Default (Value)"
                        : "Sort: Default (Realized)",
                  },
                  {
                    value: "value",
                    label:
                      activeTab === "open"
                        ? "Sort: Market value"
                        : "Sort: Dividends",
                  },
                  {
                    value: "unrealized",
                    label:
                      activeTab === "open"
                        ? "Sort: Unrealized P&L"
                        : "Sort: Realized P&L",
                  },
                  { value: "totalReturn", label: "Sort: Total return" },
                  { value: "dayChange", label: "Sort: Day change" },
                  ...(summary.extendedSessionLabel
                    ? [
                        {
                          value: "extendedChange" as const,
                          label: `Sort: ${summary.extendedSessionLabel}`,
                        },
                      ]
                    : []),
                  { value: "price", label: "Sort: Price" },
                  {
                    value: "shares",
                    label:
                      activeTab === "open"
                        ? "Sort: Shares"
                        : "Sort: Closed trades",
                  },
                  ...(activeTab === "open"
                    ? [{ value: "weight" as const, label: "Sort: Weight" }]
                    : []),
                  { value: "symbol", label: "Sort: Symbol" },
                ]}
                onChange={(nextField) =>
                  applySortPreference(
                    nextField,
                    nextField === "symbol" ? "asc" : "desc",
                  )
                }
                className="h-9.5 w-full bg-surface text-[13.5px]"
              />
            </div>

            {sortField !== "default" && (
              <button
                type="button"
                onClick={() =>
                  applySortPreference(
                    sortField,
                    sortDirection === "asc" ? "desc" : "asc",
                  )
                }
                aria-label={
                  sortDirection === "asc"
                    ? "Sorted ascending, tap to sort descending"
                    : "Sorted descending, tap to sort ascending"
                }
                title={
                  sortDirection === "asc" ? "Ascending" : "Descending"
                }
                className="flex h-9.5 w-9.5 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-surface text-accent transition-colors hover:bg-surface-2"
              >
                {sortDirection === "asc" ? (
                  <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <ArrowDown size={16} strokeWidth={2} aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-[220px]">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search ticker or name…"
              aria-label="Search holdings"
              className="field-input h-9.5 bg-surface pl-9.5 pr-3 text-[16px] sm:text-[14px]"
            />
          </div>
        </div>
      </div>

      {currencyCounts.all > 0 &&
        (currencyCounts.sgd > 0 || currencyCounts.usd > 0 || currencyCounts.other > 0) && (
          <FilterChips
            ariaLabel="Filter holdings by currency"
            value={currencyFilter}
            onChange={setCurrencyFilter}
            options={[
              { value: "all", label: "All currencies", count: currencyCounts.all },
              ...(currencyCounts.sgd > 0
                ? [{ value: "SGD" as const, label: "SGD", count: currencyCounts.sgd }]
                : []),
              ...(currencyCounts.usd > 0
                ? [{ value: "USD" as const, label: "USD", count: currencyCounts.usd }]
                : []),
              ...(currencyCounts.other > 0
                ? [
                    {
                      value: "other" as const,
                      label: "Other",
                      count: currencyCounts.other,
                    },
                  ]
                : []),
            ]}
          />
        )}
      </div>

      {!hideEmptyPricedLists && (
        <Card className="divide-y divide-line overflow-hidden md:hidden">
          {pricedVisibleRows.length === 0 ? (
            <div className="space-y-3 px-4 py-10 text-center">
              <p className="text-[14px] text-ink-2">
                No {activeTab} positions match the current filter.
              </p>
              {(searchQuery !== "" || currencyFilter !== "all") && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setCurrencyFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            pricedVisibleRows.map((row) => {
            const detailHref = `/holdings/${encodeURIComponent(row.symbol)}`;
            return (
              <div
                key={row.key}
                className="cv-card px-4 py-3.5 transition-colors hover:bg-surface-2"
              >
                <SharedLink
                  href={detailHref}
                  transitionKey={stockTransitionId(row.symbol)}
                  className="block"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[15px] font-semibold text-ink">
                          {row.symbol}
                        </span>
                        {row.weightPercent && activeTab === "open" && (
                          <span className="num rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
                            {formatPercent(row.weightPercent, {
                              fractionDigits: 1,
                            })}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[12.5px] text-ink-2">
                        {row.name ?? row.portfolioNames.join(", ")}
                      </p>
                    </div>

                    <div className="shrink-0 pl-1">
                      <Sparkline
                        values={row.sparklineCloses}
                        width={54}
                        height={24}
                      />
                    </div>

                    <div className="shrink-0 text-right">
                      <FlashText
                        value={row.marketValue ? Number(row.marketValue) : null}
                      >
                        <p className="num text-[15px] font-semibold text-ink">
                          {activeTab === "open"
                            ? row.marketValue
                              ? formatMoney(row.marketValue, row.currency)
                              : "Price unavailable"
                            : formatMoney(row.realizedPnl, row.currency, {
                                signed: true,
                              })}
                        </p>
                      </FlashText>
                      <div className="mt-0.5 flex justify-end">
                        {activeTab === "open" ? (
                          <GainBadge
                            amount={row.unrealizedPnl}
                            currency={row.currency}
                            percent={row.unrealizedPnlPercent}
                            size="sm"
                          />
                        ) : (
                          <GainBadge
                            amount={row.totalReturn}
                            currency={row.currency}
                            percent={row.totalReturnPercent}
                            size="sm"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </SharedLink>

                {activeTab === "open" &&
                  (row.dayChangeAmount !== null ||
                    row.extendedChangeAmount !== null) && (
                    <div className="mt-2.5 space-y-2 rounded-[var(--radius-control)] border border-line/70 bg-surface-2/65 px-3 py-2 text-[12.5px]">
                      {row.dayChangeAmount !== null && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-ink-2">
                            {market.anyMarketOpen ? "Today" : "Last close"}
                          </span>
                          <GainBadge
                            amount={row.dayChangeAmount}
                            currency={row.currency}
                            percent={row.dayChangePercent}
                            size="sm"
                          />
                        </div>
                      )}
                      {row.extendedShortLabel &&
                        row.extendedChangeAmount !== null &&
                        row.extendedChangeAmount !== undefined && (
                          <div
                            className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ${
                              row.dayChangeAmount !== null
                                ? "border-t border-line/60 pt-2"
                                : ""
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-extended"
                                aria-hidden="true"
                              />
                              <span className="font-medium text-extended">
                                {row.extendedLabel ?? row.extendedShortLabel}
                              </span>
                              {row.extendedUnitPrice && (
                                <span className="num text-ink-2">
                                  · {formatMoney(row.extendedUnitPrice, row.currency)}
                                </span>
                              )}
                            </span>
                            <GainBadge
                              amount={row.extendedChangeAmount}
                              currency={row.currency}
                              percent={row.extendedChangePercent ?? null}
                              size="sm"
                            />
                          </div>
                        )}
                    </div>
                  )}

                <div className="num mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-2">
                  <span>
                    {activeTab === "open"
                      ? `${formatQuantity(row.sharesHeld)} sh · Avg ${formatMoney(row.averageCostPerShare, row.currency)}`
                      : `${row.closedTradeCount} closed trade${row.closedTradeCount === 1 ? "" : "s"} · Div ${formatMoney(row.dividendsReceived, row.currency)}`}
                  </span>
                  <div className="flex items-center gap-2">
                    <span>
                      {row.unitPrice ? (
                        <>
                          {formatMoney(row.unitPrice, row.currency)}{" "}
                          <span
                            title={row.freshnessLabel}
                            className="font-mono text-[11.5px] text-ink-3"
                          >
                            · {formatCompactFreshness(row.freshnessLabel)}
                          </span>
                        </>
                      ) : (
                        <span
                          title={row.freshnessLabel}
                          className="text-ink-3"
                        >
                          {formatCompactFreshness(row.freshnessLabel)}
                        </span>
                      )}
                    </span>
                    {activeTab === "open" && holdingsPortfolios.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openEditHoldingSheet(row)}
                        aria-label={`Edit ${row.symbol} holding`}
                        className="inline-flex items-center gap-1 rounded-[8px] border border-line bg-surface px-2 py-1 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
                      >
                        <Pencil size={11.5} strokeWidth={2} aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </Card>
      )}

      {/* Desktop Financial Holdings Table (>= 768px) */}
      {!hideEmptyPricedLists && (
        <Card className="hidden overflow-hidden md:block">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px] xl:text-[13.5px]">
              <thead>
                <tr className="border-b border-line text-[11.5px] font-medium leading-tight text-ink-2">
                  <th
                    className="py-2.5 pl-4 pr-2"
                    aria-sort={
                      sortField === "symbol"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("symbol")}
                      className="group inline-flex cursor-pointer items-center gap-1 text-left transition-colors hover:text-ink"
                    >
                      <span>Instrument</span>
                      {renderSortIcon("symbol")}
                    </button>
                  </th>
                  <th className="px-2 py-2.5">Trend</th>
                  <th
                    className="px-2 py-2.5 text-right"
                    aria-sort={
                      sortField === "shares"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("shares")}
                      className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                    >
                      <span>
                        {activeTab === "open" ? (
                          <>
                            <span>Shares</span>
                            <span className="block font-normal text-ink-3">
                              Avg Cost
                            </span>
                          </>
                        ) : (
                          <>
                            <span>Closed</span>
                            <span className="block font-normal text-ink-3">
                              Trades
                            </span>
                          </>
                        )}
                      </span>
                      {renderSortIcon("shares")}
                    </button>
                  </th>
                  <th
                    className="px-2 py-2.5 text-right"
                    aria-sort={
                      sortField === "price"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("price")}
                      className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                    >
                      <span>Price</span>
                      {renderSortIcon("price")}
                    </button>
                  </th>
                  <th
                    className="px-2 py-2.5 text-right"
                    aria-sort={
                      sortField === "value"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("value")}
                      className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                    >
                      <span>
                        {activeTab === "open" ? (
                          <>
                            <span>Market</span>
                            <span className="block">Value</span>
                          </>
                        ) : (
                          "Dividends"
                        )}
                      </span>
                      {renderSortIcon("value")}
                    </button>
                  </th>
                  <th
                    className="px-2 py-2.5 text-right"
                    aria-sort={
                      sortField === "dayChange"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("dayChange")}
                      className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                    >
                      <span>
                        <span>Day</span>
                        <span className="block">Change</span>
                      </span>
                      {renderSortIcon("dayChange")}
                    </button>
                  </th>
                  <th
                    className="px-2 py-2.5 text-right"
                    aria-sort={
                      sortField === "unrealized"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("unrealized")}
                      className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                    >
                      <span>
                        {activeTab === "open" ? (
                          <>
                            <span>Unrealized</span>
                            <span className="block">P&amp;L</span>
                          </>
                        ) : (
                          <>
                            <span>Realized</span>
                            <span className="block">P&amp;L</span>
                          </>
                        )}
                      </span>
                      {renderSortIcon("unrealized")}
                    </button>
                  </th>
                  <th
                    className="px-2 py-2.5 text-right"
                    aria-sort={
                      sortField === "totalReturn"
                        ? sortDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleHeaderSort("totalReturn")}
                      className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                    >
                      <span>
                        <span>Total</span>
                        <span className="block">Return</span>
                      </span>
                      {renderSortIcon("totalReturn")}
                    </button>
                  </th>
                  {activeTab === "open" && (
                    <th
                      className="px-2 py-2.5 text-right"
                      aria-sort={
                        sortField === "weight"
                          ? sortDirection === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <button
                        type="button"
                        onClick={() => handleHeaderSort("weight")}
                        className="group ml-auto inline-flex cursor-pointer items-center justify-end gap-1 text-right transition-colors hover:text-ink"
                      >
                        <span>Weight</span>
                        {renderSortIcon("weight")}
                      </button>
                    </th>
                  )}
                  <th className="w-14 py-2.5 pl-1 pr-3" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {pricedVisibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeTab === "open" ? 10 : 9}
                      className="px-4 py-12 text-center text-ink-2"
                    >
                      <p>No {activeTab} positions match the current filter.</p>
                      {(searchQuery !== "" || currencyFilter !== "all") && (
                        <div className="mt-3">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setSearchQuery("");
                              setCurrencyFilter("all");
                            }}
                          >
                            Clear filters
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  pricedVisibleRows.map((row) => {
                  const detailHref = `/holdings/${encodeURIComponent(row.symbol)}`;
                  const exchangeLabel = formatExchangeCodeForDisplay(
                    row.exchangeCode,
                  );

                  return (
                    <tr
                      key={row.key}
                      onMouseEnter={() => router.prefetch(detailHref)}
                      onPointerDown={() => router.prefetch(detailHref)}
                      onClick={() => router.push(detailHref)}
                      className="cursor-pointer transition-colors hover:bg-surface-2"
                    >
                      <td className="py-3 pl-4 pr-2">
                        <div className="flex items-center gap-1.5">
                          <SharedLink
                            href={detailHref}
                            transitionKey={stockTransitionId(row.symbol)}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-[13.5px] font-semibold text-ink hover:text-accent"
                          >
                            <span>{row.symbol}</span>
                          </SharedLink>
                          {exchangeLabel && (
                            <span className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-3">
                              {exchangeLabel}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 max-w-[140px] truncate text-[11.5px] text-ink-2 lg:max-w-[165px] xl:max-w-[195px]">
                          {row.name ?? "—"}
                          {selectedPortfolioId === "all" &&
                          row.portfolioNames.length > 0
                            ? ` · ${row.portfolioNames.join(", ")}`
                            : ""}
                        </div>
                      </td>

                      <td className="px-2 py-3">
                        <Sparkline
                          values={row.sparklineCloses}
                          width={58}
                          height={24}
                        />
                      </td>

                      <td className="num whitespace-nowrap px-2 py-3 text-right">
                        {activeTab === "open" ? (
                          <>
                            <div className="font-medium text-ink">
                              {formatQuantity(row.sharesHeld)} sh
                            </div>
                            <div className="text-[11.5px] text-ink-2">
                              Avg{" "}
                              {formatMoney(
                                row.averageCostPerShare,
                                row.currency,
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-medium text-ink">
                              {row.closedTradeCount} trade
                              {row.closedTradeCount === 1 ? "" : "s"}
                            </div>
                            <div className="text-[11.5px] text-ink-2">
                              Won {row.winningTradeCount}/{row.closedTradeCount}
                            </div>
                          </>
                        )}
                      </td>

                      <td className="num whitespace-nowrap px-2 py-3 text-right">
                        {row.unitPrice ? (
                          <FlashText value={Number(row.unitPrice)}>
                            <div className="font-medium text-ink">
                              {formatMoney(row.unitPrice, row.currency)}
                            </div>
                            <div
                              title={row.freshnessLabel}
                              className="font-mono text-[11.5px] text-ink-3"
                            >
                              {formatCompactFreshness(row.freshnessLabel)}
                            </div>
                            {row.extendedUnitPrice && row.extendedShortLabel && (
                              <div
                                title={`${row.extendedLabel ?? row.extendedShortLabel}: ${formatMoney(row.extendedUnitPrice, row.currency)}`}
                                className="num mt-1 text-[12px] text-ink-2"
                              >
                                <span className="font-medium text-amber-400">
                                  {row.extendedShortLabel}
                                </span>{" "}
                                {formatMoney(row.extendedUnitPrice, row.currency)}
                              </div>
                            )}
                          </FlashText>
                        ) : (
                          <span
                            title={row.freshnessLabel}
                            className="inline-flex rounded-[6px] bg-surface-2 px-2 py-0.5 text-[11.5px] text-ink-2"
                          >
                            {formatCompactFreshness(row.freshnessLabel)}
                          </span>
                        )}
                      </td>

                      <td className="num whitespace-nowrap px-2 py-3 text-right">
                        {activeTab === "open" ? (
                          row.marketValue ? (
                            <>
                              <div className="font-semibold text-ink">
                                {formatMoney(row.marketValue, row.currency)}
                              </div>
                              {row.currency !== baseCurrency &&
                                row.marketValueInBase && (
                                  <div className="text-[11.5px] text-ink-2">
                                    {formatMoney(
                                      row.marketValueInBase,
                                      baseCurrency,
                                    )}
                                  </div>
                                )}
                            </>
                          ) : (
                            <span className="text-ink-3">—</span>
                          )
                        ) : (
                          <div className="font-medium text-ink">
                            {formatMoney(row.dividendsReceived, row.currency)}
                          </div>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-2 py-3 text-right">
                        <GainBadge
                          amount={
                            activeTab === "open"
                              ? row.dayChangeAmount
                              : row.dayChangePerShare
                          }
                          currency={row.currency}
                          percent={row.dayChangePercent}
                          size="sm"
                          layout="stacked"
                        />
                        {row.extendedShortLabel &&
                          row.extendedChangePercent !== null &&
                          row.extendedChangePercent !== undefined && (
                            <div
                              title={`${row.extendedLabel ?? row.extendedShortLabel} change vs regular close`}
                              className="mt-1.5 flex items-start justify-end gap-1.5 border-t border-line/70 pt-1.5"
                            >
                              <span className="mt-0.5 rounded-[5px] bg-amber-400/12 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-400">
                                {row.extendedShortLabel}
                              </span>
                              <GainBadge
                                amount={
                                  activeTab === "open"
                                    ? (row.extendedChangeAmount ?? null)
                                    : (row.extendedChangePerShare ?? null)
                                }
                                currency={row.currency}
                                percent={row.extendedChangePercent}
                                size="xs"
                                layout="stacked"
                              />
                            </div>
                          )}
                      </td>

                      <td className="whitespace-nowrap px-2 py-3 text-right">
                        {activeTab === "open" ? (
                          <div>
                            <GainBadge
                              amount={row.unrealizedPnl}
                              currency={row.currency}
                              percent={row.unrealizedPnlPercent}
                              size="sm"
                              layout="stacked"
                            />
                            {row.currency !== baseCurrency &&
                              row.unrealizedPnlInBase && (
                                <div
                                  title={`${baseCurrency} equivalent`}
                                  className="num mt-0.5 text-[11px] leading-tight text-ink-2"
                                >
                                  {formatMoney(
                                    row.unrealizedPnlInBase,
                                    baseCurrency,
                                    { signed: true },
                                  )}
                                </div>
                              )}
                          </div>
                        ) : (
                          <div>
                            <GainBadge
                              amount={row.realizedPnl}
                              currency={row.currency}
                              size="sm"
                              layout="stacked"
                            />
                            {row.currency !== baseCurrency &&
                              row.realizedPnlInBase && (
                                <div
                                  title={`${baseCurrency} equivalent`}
                                  className="num mt-0.5 text-[11px] leading-tight text-ink-2"
                                >
                                  {formatMoney(
                                    row.realizedPnlInBase,
                                    baseCurrency,
                                    { signed: true },
                                  )}
                                </div>
                              )}
                          </div>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-2 py-3 text-right">
                        <GainBadge
                          amount={row.totalReturn}
                          currency={row.currency}
                          percent={row.totalReturnPercent}
                          size="sm"
                          layout="stacked"
                        />
                      </td>

                      {activeTab === "open" && (
                        <td className="num whitespace-nowrap px-2 py-3 text-right text-[12.5px] text-ink-2">
                          {row.weightPercent
                            ? formatPercent(row.weightPercent, {
                                fractionDigits: 1,
                              })
                            : "—"}
                        </td>
                      )}

                      <td className="py-3 pl-1 pr-3 text-right text-ink-2">
                        <div className="inline-flex items-center justify-end gap-1">
                          {activeTab === "open" &&
                            holdingsPortfolios.length > 0 && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openEditHoldingSheet(row);
                                }}
                                aria-label={`Edit ${row.symbol} holding`}
                                title="Edit holding"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-surface hover:text-ink"
                              >
                                <Pencil
                                  size={13.5}
                                  strokeWidth={1.9}
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          <ChevronRight size={15} aria-hidden="true" />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
      )}

      {/* Dedicated Prices Not Found Section */}
      {activeTab === "open" && notFoundOpenRows.length > 0 && (
        <div id="not-found" className="scroll-mt-24">
          <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[18px] font-semibold tracking-tight text-ink">
                  Prices Not Found
                </h2>
                <span className="num rounded-[8px] border border-line bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-ink-2">
                  {notFoundOpenRows.length}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-ink-2">
                Excluded from market-value totals and background quote polling.
                Set a manual price or retry provider lookup anytime.
              </p>
              {retryFeedback && (
                <p className="mt-1 text-[12.5px] font-medium text-accent">
                  {retryFeedback}
                </p>
              )}
            </div>

            {retryableNotFoundSymbols.length > 0 && (
              <Button
                variant="secondary"
                size="xs"
                disabled={isRetrying}
                onClick={() =>
                  void handleRetryLookup(retryableNotFoundSymbols)
                }
                className="shrink-0 self-start sm:self-center"
              >
                <RefreshCw
                  size={14}
                  strokeWidth={1.9}
                  aria-hidden="true"
                  className={
                    isRetrying && retryingSymbol === "__all__"
                      ? "animate-spin"
                      : undefined
                  }
                />
                <span>
                  {isRetrying && retryingSymbol === "__all__"
                    ? "Retrying…"
                    : "Retry Lookup"}
                </span>
              </Button>
            )}
          </div>

          <div className="divide-y divide-line">
            {notFoundOpenRows.map((row) => {
              const detailHref = `/holdings/${encodeURIComponent(row.symbol)}`;
              const bucket = bucketBySymbol.get(row.symbol);
              const quote = quotes[row.symbol];
              const isCrypto = row.assetType === "crypto";
              const isDelisted = Boolean(bucket?.isDelisted);
              const isNotFound = Boolean(
                quote?.priceNotFound ?? row.priceNotFound ?? bucket?.priceNotFound,
              );
              const isCanRetry = !isCrypto && !isDelisted;
              const transition = !isDelisted
                ? getSgxTickerTransition(row.symbol)
                : null;
              const hasPreTransitionOpenLot =
                transition !== null &&
                buckets.some(
                  (b) =>
                    b.symbol === row.symbol &&
                    b.openLots.some(
                      (lot) => lot.localDate <= transition.effectiveDate,
                    ),
                );
              const reasonLabel = isCrypto
                ? "Crypto price disabled"
                : isDelisted
                  ? "Delisted"
                  : transition
                    ? `Renamed to ${transition.newSymbol}`
                    : isNotFound
                      ? "Not found on providers"
                      : "Quote unavailable";
              const reasonDetail =
                !isCrypto && !isDelisted
                  ? (quote?.unavailableReason ?? bucket?.priceNotFoundReason)
                  : null;
              const exchangeLabel = formatExchangeCodeForDisplay(
                row.exchangeCode,
              );
              const isRowRetrying =
                isRetrying &&
                (retryingSymbol === row.symbol || retryingSymbol === "__all__");

              return (
                <div
                  key={row.key}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={detailHref}
                        className="font-mono text-[14.5px] font-semibold text-ink hover:text-accent"
                      >
                        {row.symbol}
                      </Link>
                      {exchangeLabel && (
                        <span className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-ink-3">
                          {exchangeLabel}
                        </span>
                      )}
                      <span
                        title={reasonDetail ?? undefined}
                        className={`rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium ${
                          isCrypto || isDelisted
                            ? "bg-surface-2 text-ink-2"
                            : "bg-accent/12 text-accent"
                        }`}
                      >
                        {reasonLabel}
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-[13px] text-ink-2">
                      {row.name ?? "Unnamed instrument"}
                      {selectedPortfolioId === "all" &&
                      row.portfolioNames.length > 0
                        ? ` · ${row.portfolioNames.join(", ")}`
                        : ""}
                    </p>

                    {transition && (
                      <p className="mt-0.5 text-[12px] text-ink-3">
                        {transition.reason}
                      </p>
                    )}

                    <p className="num mt-1 text-[12px] text-ink-2">
                      {formatQuantity(row.sharesHeld)} sh · Avg{" "}
                      {formatMoney(row.averageCostPerShare, row.currency)}{" "}
                      · Cost basis{" "}
                      {formatMoney(row.costBasis, row.currency)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                    {transition && bucket && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          setMigrationTarget({
                            instrumentId: bucket.instrumentId,
                            transition,
                            defaultApplyConsolidation: hasPreTransitionOpenLot,
                          })
                        }
                      >
                        <ArrowRightLeft
                          size={14}
                          strokeWidth={1.9}
                          aria-hidden="true"
                        />
                        <span>Update to {transition.newSymbol}</span>
                      </Button>
                    )}

                    {isCanRetry && (
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={isRetrying}
                        onClick={() => void handleRetryLookup([row.symbol])}
                      >
                        <RefreshCw
                          size={14}
                          strokeWidth={1.9}
                          aria-hidden="true"
                          className={
                            isRowRetrying ? "animate-spin" : undefined
                          }
                        />
                        <span>{isRowRetrying ? "Retrying…" : "Retry"}</span>
                      </Button>
                    )}

                    {holdingsPortfolios.length > 0 && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => openEditHoldingSheet(row)}
                      >
                        <Pencil
                          size={13}
                          strokeWidth={1.9}
                          aria-hidden="true"
                        />
                        <span>Edit</span>
                      </Button>
                    )}

                    {bucket && (
                      <Button
                        variant="tinted"
                        size="xs"
                        onClick={() => openOverrideSheet(row.symbol)}
                      >
                        <SlidersHorizontal
                          size={14}
                          strokeWidth={1.9}
                          aria-hidden="true"
                        />
                        <span>Set Price</span>
                      </Button>
                    )}

                    <Link
                      href={detailHref}
                      aria-label={`Open ${row.symbol} details`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
          </Card>
        </div>
      )}

      {/* Inline Price Override Sheet */}
      <Sheet
        isOpen={overrideTarget !== null}
        onClose={() => setOverrideTarget(null)}
        title={
          overrideTarget
            ? `Price override · ${overrideTarget.symbol}`
            : "Price override"
        }
        description="Override live market quotes for unlisted, suspended, crypto, or delisted positions."
      >
        {overrideTarget && (
          <form onSubmit={handleOverrideSubmit} className="space-y-4">
            <div className="flex items-start gap-3 rounded-[var(--radius-inner)] border border-line bg-field-bg p-3.5">
              <AnimatedCheckbox
                id="holdings-override-delisted"
                checked={isDelistedInput}
                onChange={setIsDelistedInput}
                ariaLabel="Mark as delisted or worthless"
                className="mt-0.5"
              />
              <label
                htmlFor="holdings-override-delisted"
                className="cursor-pointer text-[13.5px]"
              >
                <span className="font-medium text-ink">
                  Mark as delisted or worthless
                </span>
                <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">
                  Values the position at{" "}
                  {formatMoney(0, overrideTarget.currency)} unless a custom
                  liquidation/recovery price is entered below.
                </p>
              </label>
            </div>

            <div>
              <label
                htmlFor="holdings-override-manual-price"
                className="mb-1.5 block text-[13px] font-medium text-ink-2"
              >
                Manual unit price ({overrideTarget.currency})
              </label>
              <input
                id="holdings-override-manual-price"
                type="text"
                inputMode="decimal"
                value={manualPriceInput}
                onChange={(e) => setManualPriceInput(e.target.value)}
                placeholder="Leave blank to use live quote (or 0 if worthless)"
                className="field-input num"
              />
            </div>

            {overrideError && (
              <p className="rounded-[10px] bg-loss/10 px-3 py-2 text-[13px] text-loss">
                {overrideError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between">
              {overrideTarget.manualPrice !== null ||
              overrideTarget.isDelisted ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isSavingOverride}
                  onClick={() =>
                    void saveOverride({ manualPrice: null, isDelisted: false })
                  }
                >
                  Reset to live quote
                </Button>
              ) : (
                <span />
              )}

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setOverrideTarget(null)}
                  disabled={isSavingOverride}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSavingOverride}>
                  {isSavingOverride ? "Saving…" : "Save override"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Sheet>

      <PortfolioManageSheet
        isOpen={isPortfolioSheetOpen}
        portfolios={holdingsPortfolios}
        initialSelectedPortfolioId={selectedPortfolioId}
        defaultPortfolioId={activeDefaultPortfolioId}
        onClose={() => setIsPortfolioSheetOpen(false)}
        onChanged={() => router.refresh()}
        onCreated={(id) => setSelectedPortfolioId(id)}
        onDeleted={(deleted) => {
          if (selectedPortfolioId === deleted.id) {
            setSelectedPortfolioId("all");
          }
          if (activeDefaultPortfolioId === deleted.id) {
            setActiveDefaultPortfolioId("all");
          }
        }}
        onDefaultChanged={(nextDefaultId) => {
          setActiveDefaultPortfolioId(nextDefaultId);
          setSelectedPortfolioId(nextDefaultId);
        }}
      />

      <EditHoldingSheet
        isOpen={editHoldingTarget !== null}
        target={editHoldingTarget}
        portfolios={holdingsPortfolios}
        currentUsdToSgdRate={fxUsdToSgd?.rate ?? null}
        onClose={() => setEditHoldingTarget(null)}
        onSaved={() => router.refresh()}
      />

      <TransactionSheet
        key={isTxSheetOpen ? "holdings-new-open" : "holdings-new-closed"}
        isOpen={isTxSheetOpen}
        onClose={() => setIsTxSheetOpen(false)}
        onSaved={() => router.refresh()}
        portfolios={portfolios}
        positions={sheetPositions}
        defaultPortfolioId={
          selectedPortfolioId !== "all" ? selectedPortfolioId : undefined
        }
      />

      <TickerMigrationSheet
        key={
          migrationTarget
            ? `migrate-${migrationTarget.instrumentId}-${migrationTarget.transition.newSymbol}`
            : "migrate-closed"
        }
        target={migrationTarget}
        onClose={() => setMigrationTarget(null)}
        onMigrated={(targetSymbol) => {
          setMigrationTarget(null);
          setRetryFeedback(
            `Updated ticker to ${targetSymbol}. Refreshing live SGX quote…`,
          );
          router.refresh();
        }}
      />
    </div>
  );
}

