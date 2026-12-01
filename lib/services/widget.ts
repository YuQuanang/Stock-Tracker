/**
 * Lightweight Server-Side Portfolio Widget Snapshot Service (`lib/services/widget.ts`).
 *
 * Reuses Kestrel's exact `loadPortfolioFifoSnapshot` + `buildValuedHoldings`
 * `Decimal.js` valuation pipeline while skipping sparklines, dividend crawls,
 * and historical FX backfills so hourly mobile widget refreshes return a
 * compact ~2 KB payload with minimal server and battery work.
 */
import { createHash } from "node:crypto";
import { type Database, getDb } from "@/db/client";
import type { Portfolio } from "@/db/schema";
import { toDecimal, toDecimalString } from "@/lib/finance";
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
import {
  type ExchangeRateSnapshot,
  fetchExchangeRateToSgd,
  getCombinedMarketOverview,
  type ResolvedInstrumentQuote,
  resolveQuotesForSymbols,
} from "@/lib/market-data";
import { loadPortfolioFifoSnapshot } from "@/lib/services/holdings";
import { listPortfolios, resolveDefaultPortfolioId } from "@/lib/services/ledger";

export type ChangeDirection = "up" | "down" | "flat";

export interface WidgetPortfolioOption {
  id: string;
  name: string;
}

export interface WidgetHoldingItem {
  symbol: string;
  name: string;
  currency: string;
  valueSort: number | null;
  sharesSort: number;
  valueFormatted: string;
  costFormatted: string;
  sharesFormatted: string;
  priceFormatted: string;
  totalPctFormatted: string;
  totalAbsFormatted: string;
  totalDirection: ChangeDirection;
  dailyPctFormatted: string;
  dailyAbsFormatted: string;
  dailyDirection: ChangeDirection;
}

export interface WidgetPortfolioPayload {
  contentHash: string;
  portfolios: WidgetPortfolioOption[];
  selectedPortfolio: WidgetPortfolioOption;
  summary: {
    baseCurrency: string;
    totalValueFormatted: string;
    dayChangeAbsFormatted: string;
    dayChangePctFormatted: string;
    dayChangeDirection: ChangeDirection;
    totalChangeAbsFormatted: string;
    totalChangePctFormatted: string;
    totalChangeDirection: ChangeDirection;
    openCount: number;
    updatedAtIso: string;
    updatedTimeLabel: string;
  };
  holdings: WidgetHoldingItem[];
}

type SortField =
  | "default"
  | "symbol"
  | "shares"
  | "price"
  | "value"
  | "dayChange"
  | "unrealized"
  | "totalReturn"
  | "weight";
type SortDirection = "asc" | "desc";

const VALID_SORT_FIELDS = new Set<SortField>([
  "default",
  "symbol",
  "shares",
  "price",
  "value",
  "dayChange",
  "unrealized",
  "totalReturn",
  "weight",
]);

function parseSortToken(raw: string | null | undefined): {
  field: SortField;
  direction: SortDirection;
} {
  if (!raw) {
    return { field: "default", direction: "desc" };
  }
  const [field, direction] = raw.split(":");
  if (
    field &&
    VALID_SORT_FIELDS.has(field as SortField) &&
    (direction === "asc" || direction === "desc")
  ) {
    return { field: field as SortField, direction };
  }
  return { field: "default", direction: "desc" };
}

function resolveDirection(raw: string | number | null | undefined): ChangeDirection {
  if (raw === null || raw === undefined || raw === "") {
    return "flat";
  }
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numeric) || numeric === 0) {
    return "flat";
  }
  return numeric > 0 ? "up" : "down";
}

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

function sortOpenRows(
  rows: ValuedHoldingRow[],
  holdingsSort: string | undefined,
): ValuedHoldingRow[] {
  const { field, direction } = parseSortToken(holdingsSort);
  const openRows = rows.filter((row) => row.isOpenPosition);

  const sorted = [...openRows].sort((a, b) => {
    if (field === "symbol") {
      const cmp = a.symbol.localeCompare(b.symbol);
      return direction === "asc" ? cmp : -cmp;
    }
    if (field === "shares") {
      return compareNums(a.sharesHeld, b.sharesHeld, direction);
    }
    if (field === "price") {
      return compareNums(a.unitPrice, b.unitPrice, direction);
    }
    if (field === "value") {
      return compareNums(
        a.marketValueInBase ?? a.marketValue,
        b.marketValueInBase ?? b.marketValue,
        direction,
      );
    }
    if (field === "dayChange") {
      return compareNums(
        a.dayChangeInBase ?? a.dayChangeAmount,
        b.dayChangeInBase ?? b.dayChangeAmount,
        direction,
      );
    }
    if (field === "unrealized") {
      return compareNums(
        a.unrealizedPnlInBase ?? a.unrealizedPnl,
        b.unrealizedPnlInBase ?? b.unrealizedPnl,
        direction,
      );
    }
    if (field === "totalReturn") {
      return compareNums(
        a.totalReturnInBase ?? a.totalReturn,
        b.totalReturnInBase ?? b.totalReturn,
        direction,
      );
    }
    if (field === "weight") {
      return compareNums(a.weightPercent, b.weightPercent, direction);
    }
    return compareNums(
      a.marketValueInBase ?? a.marketValue,
      b.marketValueInBase ?? b.marketValue,
      "desc",
    );
  });

  // Match HoldingsView: priced open positions first, unpriced open positions below
  const priced = sorted.filter((row) => row.unitPrice !== null);
  const unpriced = sorted.filter((row) => row.unitPrice === null);
  return [...priced, ...unpriced];
}

function formatSgtTimeLabel(date: Date): string {
  return new Intl.DateTimeFormat("en-SG", {
    timeZone: "Asia/Singapore",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Pure builder from pre-loaded portfolios, FIFO buckets, quotes, and FX rate so
 * unit tests can verify exact formatting and math parity deterministically.
 */
export function buildWidgetPortfolioPayload(params: {
  requestedPortfolioId?: string | null;
  portfolios: Portfolio[];
  defaultPortfolioId: string;
  holdingsSort?: string;
  buckets: SerializedFifoBucket[];
  quotesBySymbol: Record<string, ResolvedInstrumentQuote>;
  fxUsdToSgd: string | null;
  baseCurrency: string;
  now?: Date;
}): WidgetPortfolioPayload {
  const now = params.now ?? new Date();
  const holdingsPortfolios = params.portfolios.filter(
    (item) => item.type === "holdings",
  );

  const portfolioOptions: WidgetPortfolioOption[] = [
    { id: "all", name: "All Portfolios" },
    ...holdingsPortfolios.map((item) => ({ id: item.id, name: item.name })),
  ];

  const candidateId = params.requestedPortfolioId?.trim() || params.defaultPortfolioId;
  const matchedOption =
    portfolioOptions.find((opt) => opt.id === candidateId) ??
    portfolioOptions.find((opt) => opt.id === params.defaultPortfolioId) ??
    portfolioOptions[0] ?? { id: "all", name: "All Portfolios" };

  const { rows, summary } = buildValuedHoldings({
    buckets: params.buckets,
    portfolioFilterId: matchedOption.id,
    quotes: params.quotesBySymbol,
    usdToSgdRate: params.fxUsdToSgd,
    baseCurrency: params.baseCurrency,
  });

  const sortedOpenRows = sortOpenRows(rows, params.holdingsSort);

  const holdings: WidgetHoldingItem[] = sortedOpenRows.map((row) => {
    const rawValBase = row.marketValueInBase ?? row.marketValue;
    const parsedVal = rawValBase !== null ? Number(rawValBase) : Number.NaN;
    const parsedShares = Number(row.sharesHeld);

    return {
      symbol: row.symbol,
      name: row.name ?? row.symbol,
      currency: row.currency,
      valueSort: Number.isFinite(parsedVal) ? parsedVal : null,
      sharesSort: Number.isFinite(parsedShares) ? parsedShares : 0,
      valueFormatted:
        row.marketValue !== null ? formatMoney(row.marketValue, row.currency) : "—",
      costFormatted: formatMoney(row.costBasis, row.currency),
      sharesFormatted: formatQuantity(row.sharesHeld),
      priceFormatted:
        row.unitPrice !== null
          ? formatMoney(row.unitPrice, row.currency)
          : formatCompactFreshness(row.freshnessLabel),
      totalPctFormatted: formatPercent(row.unrealizedPnlPercent, { signed: true }),
      totalAbsFormatted: formatMoney(row.unrealizedPnl, row.currency, {
        signed: true,
      }),
      totalDirection: resolveDirection(row.unrealizedPnl),
      dailyPctFormatted: formatPercent(row.dayChangePercent, { signed: true }),
      dailyAbsFormatted: formatMoney(row.dayChangeAmount, row.currency, {
        signed: true,
      }),
      dailyDirection: resolveDirection(row.dayChangeAmount),
    };
  });

  const summaryBlock = {
    baseCurrency: summary.baseCurrency,
    totalValueFormatted: formatMoney(
      summary.totalMarketValueInBase,
      summary.baseCurrency,
    ),
    dayChangeAbsFormatted: formatMoney(
      summary.totalDayChangeInBase,
      summary.baseCurrency,
      { signed: true },
    ),
    dayChangePctFormatted: formatPercent(summary.totalDayChangePercent, {
      signed: true,
    }),
    dayChangeDirection: resolveDirection(summary.totalDayChangeInBase),
    totalChangeAbsFormatted: formatMoney(
      summary.totalUnrealizedPnlInBase,
      summary.baseCurrency,
      { signed: true },
    ),
    totalChangePctFormatted: formatPercent(summary.totalUnrealizedPnlPercent, {
      signed: true,
    }),
    totalChangeDirection: resolveDirection(summary.totalUnrealizedPnlInBase),
    openCount: summary.openCount,
    updatedAtIso: now.toISOString(),
    updatedTimeLabel: formatSgtTimeLabel(now),
  };

  const hashInput = JSON.stringify({
    selectedPortfolio: matchedOption,
    portfolios: portfolioOptions,
    baseCurrency: summaryBlock.baseCurrency,
    totalValueFormatted: summaryBlock.totalValueFormatted,
    dayChangeAbsFormatted: summaryBlock.dayChangeAbsFormatted,
    dayChangePctFormatted: summaryBlock.dayChangePctFormatted,
    totalChangeAbsFormatted: summaryBlock.totalChangeAbsFormatted,
    totalChangePctFormatted: summaryBlock.totalChangePctFormatted,
    holdings,
  });
  const contentHash = createHash("sha256")
    .update(hashInput)
    .digest("hex")
    .slice(0, 16);

  return {
    contentHash,
    portfolios: portfolioOptions,
    selectedPortfolio: matchedOption,
    summary: summaryBlock,
    holdings,
  };
}

/**
 * Loads live/cached quotes ONLY for open symbols in the requested portfolio
 * without sparkline arrays or dividend/backfill side-effects.
 */
export async function getWidgetPortfolioSnapshot(options: {
  portfolioId?: string | null;
  db?: Database;
  cacheOnly?: boolean;
  now?: Date;
} = {}): Promise<WidgetPortfolioPayload> {
  const database = options.db ?? (await getDb());
  const now = options.now ?? new Date();
  const cacheOnly = options.cacheOnly ?? false;

  const [portfolios, fifoSnapshot] = await Promise.all([
    listPortfolios(database),
    loadPortfolioFifoSnapshot({ db: database }),
  ]);

  const { buckets, baseCurrency, latestCachedUsdSgd, appSettings } = fifoSnapshot;
  const defaultPortfolioId = resolveDefaultPortfolioId(
    appSettings.defaultPortfolioId,
    portfolios,
  );

  const holdingsPortfolios = portfolios.filter((p) => p.type === "holdings");
  const candidateId = options.portfolioId?.trim() || defaultPortfolioId;
  const effectivePortfolioId =
    candidateId === "all" || holdingsPortfolios.some((p) => p.id === candidateId)
      ? candidateId
      : defaultPortfolioId;

  const targetBuckets =
    effectivePortfolioId === "all"
      ? buckets
      : buckets.filter((b) => b.portfolioId === effectivePortfolioId);

  const openSymbols = [
    ...new Set(
      targetBuckets
        .filter((b) => Number(b.sharesHeld) > 0)
        .map((b) => b.symbol),
    ),
  ];

  const market = getCombinedMarketOverview(now);
  const cachedFxSnapshot: ExchangeRateSnapshot | null = latestCachedUsdSgd
    ? {
        from: "USD",
        to: "SGD",
        rate: toDecimalString(toDecimal(latestCachedUsdSgd), 6),
        effectiveDate: market.sgtDate,
        asOf: now.toISOString(),
        source: "frankfurter",
        label: "Cached FX rate",
        isHistorical: false,
      }
    : null;

  const [quotesBySymbol, liveFx] = await Promise.all([
    openSymbols.length > 0
      ? resolveQuotesForSymbols({
          symbols: openSymbols,
          db: database,
          now,
          includeSparklines: false,
          cacheOnly,
        })
      : Promise.resolve({} as Record<string, ResolvedInstrumentQuote>),
    cacheOnly && cachedFxSnapshot
      ? Promise.resolve(cachedFxSnapshot)
      : fetchExchangeRateToSgd({ from: "USD", now }).catch(
          (): ExchangeRateSnapshot | null => cachedFxSnapshot,
        ),
  ]);

  return buildWidgetPortfolioPayload({
    requestedPortfolioId: effectivePortfolioId,
    portfolios,
    defaultPortfolioId,
    holdingsSort: appSettings.holdingsSort,
    buckets,
    quotesBySymbol,
    fxUsdToSgd: liveFx?.rate ?? latestCachedUsdSgd,
    baseCurrency,
    now,
  });
}
