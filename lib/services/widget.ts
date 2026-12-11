/**
 * Lightweight Server-Side Portfolio Widget Snapshot Service (`lib/services/widget.ts`).
 *
 * Reuses Kestrel's exact `loadPortfolioFifoSnapshot` + `buildValuedHoldings`
 * `Decimal.js` valuation pipeline while skipping sparklines, dividend crawls,
 * and historical FX backfills.
 *
 * Pre-computes `snapshotsByPortfolio` across `"all"` and every holdings
 * portfolio in a single pass so switching portfolios on the Android Home Screen
 * Widget updates totals, badges, and sorted rows in 0ms offline.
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
  totalAbsSort: number | null;
  dailyAbsSort: number | null;
  extendedAbsSort: number | null;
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
  extendedShortLabel: string | null;
  extendedPriceFormatted: string | null;
  extendedPctFormatted: string | null;
  extendedAbsFormatted: string | null;
  extendedDirection: ChangeDirection | null;
}

export interface WidgetSummaryBlock {
  baseCurrency: string;
  totalValueFormatted: string;
  dayChangeAbsFormatted: string;
  dayChangePctFormatted: string;
  dayChangeDirection: ChangeDirection;
  totalChangeAbsFormatted: string;
  totalChangePctFormatted: string;
  totalChangeDirection: ChangeDirection;
  extendedSessionLabel: string | null;
  extendedShortLabel: string | null;
  extendedChangeAbsFormatted: string | null;
  extendedChangePctFormatted: string | null;
  extendedChangeDirection: ChangeDirection | null;
  extendedTotalValueFormatted: string | null;
  extendedTotalChangeAbsFormatted: string | null;
  extendedTotalChangePctFormatted: string | null;
  extendedTotalChangeDirection: ChangeDirection | null;
  openCount: number;
  updatedAtIso: string;
  updatedTimeLabel: string;
}

export interface WidgetScopedSnapshot {
  contentHash: string;
  selectedPortfolio: WidgetPortfolioOption;
  summary: WidgetSummaryBlock;
  holdings: WidgetHoldingItem[];
}

export interface WidgetPortfolioPayload extends WidgetScopedSnapshot {
  portfolios: WidgetPortfolioOption[];
  snapshotsByPortfolio: Record<string, WidgetScopedSnapshot>;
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

function parseFiniteOrNull(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  const numeric = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * Converts a row's displayed native P&L amount (`USD` or `SGD`) into
 * `baseCurrency` at the current `USD -> SGD` exchange rate so default widget
 * sorting (`highest -> lowest` Total or Daily amount) is always monotonic with
 * the exact dollar amounts displayed in Column 4 while normalizing `US$` vs `S$`.
 */
function convertDisplayedAmountToBase(
  nativeAmountRaw: string | number | null | undefined,
  rowCurrency: string,
  baseCurrency: string,
  fxUsdToSgdRaw: string | null,
): number | null {
  const nativeAmount = parseFiniteOrNull(nativeAmountRaw);
  if (nativeAmount === null) {
    return null;
  }
  if (rowCurrency === baseCurrency) {
    return nativeAmount;
  }
  const fx = parseFiniteOrNull(fxUsdToSgdRaw);
  if (fx === null || fx <= 0) {
    return nativeAmount;
  }
  if (rowCurrency === "USD" && baseCurrency === "SGD") {
    return nativeAmount * fx;
  }
  if (rowCurrency === "SGD" && baseCurrency === "USD") {
    return nativeAmount / fx;
  }
  return nativeAmount;
}

/**
 * Default widget ordering: highest -> lowest Total Unrealized P&L amount
 * converted at current FX into `baseCurrency` (`SGD`), keeping any unpriced
 * open positions anchored at the bottom.
 */
function sortOpenRowsByDefaultTotalAmountDesc(
  rows: ValuedHoldingRow[],
  baseCurrency: string,
  fxUsdToSgd: string | null,
): ValuedHoldingRow[] {
  const openRows = rows.filter((row) => row.isOpenPosition);

  const sorted = [...openRows].sort((a, b) => {
    const left = convertDisplayedAmountToBase(
      a.unrealizedPnl,
      a.currency,
      baseCurrency,
      fxUsdToSgd,
    );
    const right = convertDisplayedAmountToBase(
      b.unrealizedPnl,
      b.currency,
      baseCurrency,
      fxUsdToSgd,
    );
    if (left === null && right === null) {
      return a.symbol.localeCompare(b.symbol);
    }
    if (left === null) return 1;
    if (right === null) return -1;
    if (right !== left) {
      return right - left; // descending: highest positive gain -> largest loss
    }
    return a.symbol.localeCompare(b.symbol);
  });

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

function buildScopedSnapshot(params: {
  option: WidgetPortfolioOption;
  buckets: readonly SerializedFifoBucket[];
  quotesBySymbol: Record<string, ResolvedInstrumentQuote>;
  fxUsdToSgd: string | null;
  baseCurrency: string;
  nowIso: string;
  updatedTimeLabel: string;
}): WidgetScopedSnapshot {
  const { rows, summary } = buildValuedHoldings({
    buckets: params.buckets,
    portfolioFilterId: params.option.id,
    quotes: params.quotesBySymbol,
    usdToSgdRate: params.fxUsdToSgd,
    baseCurrency: params.baseCurrency,
  });

  const sortedOpenRows = sortOpenRowsByDefaultTotalAmountDesc(
    rows,
    params.baseCurrency,
    params.fxUsdToSgd,
  );

  const holdings: WidgetHoldingItem[] = sortedOpenRows.map((row) => {
    const valueSort = parseFiniteOrNull(row.marketValueInBase ?? row.marketValue);
    const sharesSort = parseFiniteOrNull(row.sharesHeld) ?? 0;
    const totalAbsSort = convertDisplayedAmountToBase(
      row.unrealizedPnl,
      row.currency,
      params.baseCurrency,
      params.fxUsdToSgd,
    );
    const dailyAbsSort = convertDisplayedAmountToBase(
      row.dayChangeAmount,
      row.currency,
      params.baseCurrency,
      params.fxUsdToSgd,
    );
    const hasExtended =
      row.extendedUnitPrice !== null && row.extendedChangeAmount !== null;
    const extendedAbsSort = hasExtended
      ? convertDisplayedAmountToBase(
          row.extendedChangeAmount,
          row.currency,
          params.baseCurrency,
          params.fxUsdToSgd,
        )
      : null;

    return {
      symbol: row.symbol,
      name: row.name ?? row.symbol,
      currency: row.currency,
      valueSort,
      sharesSort,
      totalAbsSort,
      dailyAbsSort,
      extendedAbsSort,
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
      extendedShortLabel: hasExtended ? (row.extendedShortLabel ?? null) : null,
      extendedPriceFormatted:
        hasExtended && row.extendedUnitPrice !== null && row.extendedUnitPrice !== undefined
          ? formatMoney(row.extendedUnitPrice, row.currency)
          : null,
      extendedPctFormatted:
        hasExtended && row.extendedChangePercent !== null && row.extendedChangePercent !== undefined
          ? formatPercent(row.extendedChangePercent, { signed: true })
          : null,
      extendedAbsFormatted:
        hasExtended && row.extendedChangeAmount !== null && row.extendedChangeAmount !== undefined
          ? formatMoney(row.extendedChangeAmount, row.currency, {
              signed: true,
            })
          : null,
      extendedDirection: hasExtended
        ? resolveDirection(row.extendedChangeAmount)
        : null,
    };
  });

  const hasSummaryExtended =
    summary.extendedSessionLabel !== null &&
    summary.extendedSessionLabel !== undefined &&
    summary.totalExtendedChangeInBase !== null &&
    summary.totalExtendedChangeInBase !== undefined;

  const summaryBlock: WidgetSummaryBlock = {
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
    extendedSessionLabel: hasSummaryExtended
      ? (summary.extendedSessionLabel ?? null)
      : null,
    extendedShortLabel: hasSummaryExtended
      ? summary.extendedSessionLabel === "After-hours"
        ? "After"
        : "Pre"
      : null,
    extendedChangeAbsFormatted:
      hasSummaryExtended && summary.totalExtendedChangeInBase !== null
        ? formatMoney(summary.totalExtendedChangeInBase, summary.baseCurrency, {
            signed: true,
          })
        : null,
    extendedChangePctFormatted:
      hasSummaryExtended && summary.totalExtendedChangePercent !== null
        ? formatPercent(summary.totalExtendedChangePercent, { signed: true })
        : null,
    extendedChangeDirection: hasSummaryExtended
      ? resolveDirection(summary.totalExtendedChangeInBase)
      : null,
    extendedTotalValueFormatted:
      hasSummaryExtended && summary.totalExtendedMarketValueInBase !== null
        ? formatMoney(
            summary.totalExtendedMarketValueInBase,
            summary.baseCurrency,
          )
        : null,
    extendedTotalChangeAbsFormatted:
      hasSummaryExtended &&
      summary.totalExtendedUnrealizedPnlInBase !== null &&
      summary.totalExtendedUnrealizedPnlInBase !== undefined
        ? formatMoney(
            summary.totalExtendedUnrealizedPnlInBase,
            summary.baseCurrency,
            { signed: true },
          )
        : null,
    extendedTotalChangePctFormatted:
      hasSummaryExtended &&
      summary.totalExtendedUnrealizedPnlPercent !== null &&
      summary.totalExtendedUnrealizedPnlPercent !== undefined
        ? formatPercent(summary.totalExtendedUnrealizedPnlPercent, {
            signed: true,
          })
        : null,
    extendedTotalChangeDirection:
      hasSummaryExtended &&
      summary.totalExtendedUnrealizedPnlInBase !== null &&
      summary.totalExtendedUnrealizedPnlInBase !== undefined
        ? resolveDirection(summary.totalExtendedUnrealizedPnlInBase)
        : null,
    openCount: summary.openCount,
    updatedAtIso: params.nowIso,
    updatedTimeLabel: params.updatedTimeLabel,
  };

  const hashInput = JSON.stringify({
    selectedPortfolio: params.option,
    baseCurrency: summaryBlock.baseCurrency,
    totalValueFormatted: summaryBlock.totalValueFormatted,
    dayChangeAbsFormatted: summaryBlock.dayChangeAbsFormatted,
    dayChangePctFormatted: summaryBlock.dayChangePctFormatted,
    totalChangeAbsFormatted: summaryBlock.totalChangeAbsFormatted,
    totalChangePctFormatted: summaryBlock.totalChangePctFormatted,
    extendedSessionLabel: summaryBlock.extendedSessionLabel,
    extendedChangeAbsFormatted: summaryBlock.extendedChangeAbsFormatted,
    extendedChangePctFormatted: summaryBlock.extendedChangePctFormatted,
    extendedTotalValueFormatted: summaryBlock.extendedTotalValueFormatted,
    extendedTotalChangeAbsFormatted: summaryBlock.extendedTotalChangeAbsFormatted,
    extendedTotalChangePctFormatted: summaryBlock.extendedTotalChangePctFormatted,
    holdings,
  });
  const contentHash = createHash("sha256")
    .update(hashInput)
    .digest("hex")
    .slice(0, 16);

  return {
    contentHash,
    selectedPortfolio: params.option,
    summary: summaryBlock,
    holdings,
  };
}

/**
 * Pure builder from pre-loaded portfolios, FIFO buckets, quotes, and FX rate so
 * unit tests can verify exact formatting, default amount sorting, and
 * multi-portfolio bundle parity deterministically.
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
  const nowIso = now.toISOString();
  const updatedTimeLabel = formatSgtTimeLabel(now);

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

  const snapshotsByPortfolio: Record<string, WidgetScopedSnapshot> = {};
  for (const opt of portfolioOptions) {
    snapshotsByPortfolio[opt.id] = buildScopedSnapshot({
      option: opt,
      buckets: params.buckets,
      quotesBySymbol: params.quotesBySymbol,
      fxUsdToSgd: params.fxUsdToSgd,
      baseCurrency: params.baseCurrency,
      nowIso,
      updatedTimeLabel,
    });
  }

  const activeScoped =
    snapshotsByPortfolio[matchedOption.id] ??
    buildScopedSnapshot({
      option: matchedOption,
      buckets: params.buckets,
      quotesBySymbol: params.quotesBySymbol,
      fxUsdToSgd: params.fxUsdToSgd,
      baseCurrency: params.baseCurrency,
      nowIso,
      updatedTimeLabel,
    });

  return {
    contentHash: activeScoped.contentHash,
    portfolios: portfolioOptions,
    selectedPortfolio: activeScoped.selectedPortfolio,
    summary: activeScoped.summary,
    holdings: activeScoped.holdings,
    snapshotsByPortfolio,
  };
}

/**
 * Loads live/cached quotes across all open symbols once and builds the complete
 * multi-portfolio widget bundle without sparkline arrays or dividend side-effects.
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

  const openSymbols = [
    ...new Set(
      buckets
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
