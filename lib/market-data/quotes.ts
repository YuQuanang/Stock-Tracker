/**
 * Server-side stock price fetcher (latest quote + historical date lookup).
 *
 * Primary source: Yahoo Finance `/v8/finance/chart/{symbol}`.
 * Fallback 1 (US quote): Finnhub `/api/v1/quote` when `FINNHUB_API_KEY` is set.
 * Fallback 1 (SGX quote): TradingView Singapore Scanner (`scanner.tradingview.com`).
 * Fallback 2 (historical/EOD): Stooq daily CSV `/q/d/l/`.
 *
 * Every returned price uses exact decimal strings (never floating-point math)
 * and carries explicit freshness metadata (`priceStatus`, `asOf`, `freshnessLabel`).
 */
import { getEnv } from "@/lib/env";
import { toDecimal, toDecimalString } from "@/lib/finance/decimal";
import { TtlCache } from "@/lib/market-data/cache";
import {
  BROWSER_USER_AGENT,
  fetchProviderJson,
  MarketDataError,
} from "@/lib/market-data/errors";
import {
  fetchExchangeRateToSgd,
  getCachedUsdToSgdSnapshot,
} from "@/lib/market-data/fx";
import {
  formatShortMarketDate,
  getMarketSessionStatus,
  getSingaporeDateString,
  inferMarketRegion,
} from "@/lib/market-data/hours";
import {
  globalProviderChain,
  ProviderChain,
  type ProviderStep,
} from "@/lib/market-data/provider-chain";
import {
  formatTransitionReason,
  getSgxTickerTransition,
} from "@/lib/market-data/sgx-transitions";
import {
  fetchDailyBarsViaTradingView,
  fetchLatestViaTradingViewSgx,
} from "@/lib/market-data/tradingview";

export type PriceMarketStatus =
  | "live"
  | "delayed"
  | "last_close"
  | "historical";

export type ExtendedMarketSession = "pre" | "post";

export interface ExtendedHoursQuote {
  session: ExtendedMarketSession;
  /** Human-readable extended session label (`"Pre-market"` or `"After-hours"`). */
  label: string;
  /** Compact prefix (`"Pre"` or `"After"`). */
  shortLabel: string;
  /** Exact decimal string for the extended-hours trade price. */
  price: string;
  /** Exact decimal change vs regular session close (`price - regularClose`). */
  change: string;
  /** Exact decimal percentage change vs regular session close (`change / regularClose * 100`). */
  changePercent: string;
  /** ISO-8601 UTC timestamp when the extended-hours quote was fetched. */
  asOf: string;
}

export interface StockPriceQuote {
  symbol: string;
  price: string;
  previousClose: string | null;
  currency: "USD" | "SGD";
  exchangeCode: string;
  /** ISO-8601 UTC timestamp of when the market price was recorded. */
  asOf: string;
  /** Effective market date (`YYYY-MM-DD`) of the quote or historical close. */
  effectiveDate: string;
  priceStatus: PriceMarketStatus;
  /** Human-readable badge such as `"Last close, 6 Nov"` or `"Delayed ~15 min"`. */
  freshnessLabel: string;
  source: string;
  /** Optional US pre-market or after-hours quote during closed regular hours. */
  extendedQuote?: ExtendedHoursQuote | null;
}

const LATEST_QUOTE_OPEN_TTL_MS = 30 * 1000; // 30 seconds while session open
const LATEST_QUOTE_CLOSED_TTL_MS = 5 * 60 * 1000; // 5 minutes when session closed
const HISTORICAL_QUOTE_TTL_MS = 60 * 60 * 1000; // 1 hour
const NOT_FOUND_QUOTE_TTL_MS = 15 * 60 * 1000; // 15 minutes cooldown for unlisted tickers
const STOOQ_TIMEOUT_MS = 5000;
const quoteCache = new TtlCache<StockPriceQuote>(400, "quotes");
const notFoundQuoteCache = new TtlCache<string>(200, "quotes-not-found");

export function getCachedStockPrice(rawSymbol: string): StockPriceQuote | undefined {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!symbol) return undefined;
  return quoteCache.get(`${symbol}|latest`);
}

interface YahooChartResponse {
  chart?: {
    result?: {
      meta?: {
        symbol?: string;
        currency?: string;
        exchangeName?: string;
        regularMarketPrice?: number;
        regularMarketTime?: number;
        hasPrePostMarketData?: boolean;
        fulldayPrice?: number;
        fulldayChange?: number;
        fulldayChangePercent?: number;
        currentTradingPeriod?: {
          pre?: { start?: number; end?: number };
          regular?: { start?: number; end?: number };
          post?: { start?: number; end?: number };
        };
        chartPreviousClose?: number;
        previousClose?: number;
        exchangeTimezoneName?: string;
      };
      timestamp?: number[];
      indicators?: {
        quote?: {
          close?: (number | null)[];
        }[];
      };
    }[];
    error?: {
      code?: string;
      description?: string;
    } | null;
  };
}

interface FinnhubQuoteResponse {
  c?: number; // current price
  pc?: number; // previous close
  t?: number; // unix timestamp
}

export { formatShortMarketDate } from "@/lib/market-data/hours";

function toIsoDateInTimezone(unixSeconds: number, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date(unixSeconds * 1000));
}

async function resolveCryptoSgdFxScale(
  now: Date,
  fetchImpl?: typeof fetch,
  date?: string,
): Promise<number> {
  const cached = getCachedUsdToSgdSnapshot();
  if (cached && !date) {
    const num = Number(cached.rate);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
  }
  try {
    const snap = await fetchExchangeRateToSgd({
      from: "USD",
      date,
      now,
      fetchImpl,
    });
    const num = Number(snap.rate);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
  } catch {
    // Fall back to cached or standard USD/SGD rate if FX endpoint is offline
  }
  return 1.35;
}

async function fetchLatestViaYahoo(
  symbol: string,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<StockPriceQuote> {
  const sgdCryptoMatch = /^([A-Z0-9]{2,10})-SGD$/i.exec(symbol.trim());
  const yahooSymbol = sgdCryptoMatch
    ? `${sgdCryptoMatch[1].toUpperCase()}-USD`
    : symbol;
  const sgdCryptoScale = sgdCryptoMatch
    ? await resolveCryptoSgdFxScale(now, fetchImpl)
    : 1;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol,
  )}?interval=5m&range=1d&includePrePost=true`;

  const payload = await fetchProviderJson<YahooChartResponse>({
    provider: "Yahoo Finance",
    url,
    fetchImpl,
  });

  const result = payload.chart?.result?.[0];
  const meta = result?.meta;
  if (
    !meta ||
    typeof meta.regularMarketPrice !== "number" ||
    !Number.isFinite(meta.regularMarketPrice)
  ) {
    throw new MarketDataError(
      "not_found",
      "Yahoo Finance",
      `No price available for "${symbol}".`,
    );
  }

  const isLse =
    (meta.symbol ?? symbol).toUpperCase().endsWith(".L") ||
    (meta.exchangeName ?? "").toUpperCase() === "LSE" ||
    (meta.exchangeName ?? "").toUpperCase() === "IOB";
  const isPence = meta.currency === "GBp" || meta.currency === "GBX";
  const priceScale = (isPence ? 0.01 : 1) * sgdCryptoScale;
  const rawCurrency = (meta.currency ?? "").toUpperCase();
  if (
    rawCurrency !== "USD" &&
    rawCurrency !== "SGD" &&
    !(isLse && (rawCurrency === "GBP" || rawCurrency === "GBX"))
  ) {
    throw new MarketDataError(
      "upstream",
      "Yahoo Finance",
      `Unsupported quote currency "${rawCurrency || "unknown"}" for ${symbol}.`,
    );
  }
  const normalizedCurrency: "USD" | "SGD" =
    sgdCryptoMatch || rawCurrency === "SGD" ? "SGD" : "USD";

  const region = inferMarketRegion(meta.symbol ?? symbol, meta.exchangeName);
  const session = getMarketSessionStatus(region, now);
  const exchangeTimeZone =
    meta.exchangeTimezoneName ??
    (region === "SG" ? "Asia/Singapore" : "America/New_York");

  const marketUnixSeconds =
    typeof meta.regularMarketTime === "number" && meta.regularMarketTime > 0
      ? meta.regularMarketTime
      : Math.floor(now.getTime() / 1000);

  const asOfDate = new Date(marketUnixSeconds * 1000);
  const effectiveDate = toIsoDateInTimezone(
    marketUnixSeconds,
    exchangeTimeZone,
  );
  const referenceYear = Number(getSingaporeDateString(now).slice(0, 4));

  let priceStatus: PriceMarketStatus;
  let freshnessLabel: string;

  if (!session.isOpen) {
    priceStatus = "last_close";
    freshnessLabel = `Last close, ${formatShortMarketDate(effectiveDate, referenceYear)}`;
  } else if (region === "SG") {
    // Free SGX feeds are ~15 minutes delayed during trading hours.
    priceStatus = "delayed";
    freshnessLabel = "Delayed ~15 min";
  } else {
    const ageSeconds = Math.max(
      0,
      Math.floor(now.getTime() / 1000) - marketUnixSeconds,
    );
    if (ageSeconds <= 120) {
      priceStatus = "live";
      freshnessLabel = "Live";
    } else {
      priceStatus = "delayed";
      freshnessLabel = "Delayed ~15 min";
    }
  }

  // Prefer Yahoo's explicit `meta.previousClose` (official prior regular close on
  // `range=1d`), falling back to prior-day bar closes before `chartPreviousClose`.
  const barTimestamps = result?.timestamp ?? [];
  const barCloses = result?.indicators?.quote?.[0]?.close ?? [];
  let previousClose: string | null =
    typeof meta.previousClose === "number" &&
    Number.isFinite(meta.previousClose) &&
    meta.previousClose > 0
      ? toDecimalString(toDecimal(meta.previousClose * priceScale), 6)
      : null;

  if (previousClose === null) {
    for (
      let idx = Math.min(barTimestamps.length, barCloses.length) - 1;
      idx >= 0;
      idx -= 1
    ) {
      const barClose = barCloses[idx];
      const barTimestamp = barTimestamps[idx];
      if (
        typeof barClose !== "number" ||
        !Number.isFinite(barClose) ||
        barClose <= 0 ||
        typeof barTimestamp !== "number"
      ) {
        continue;
      }
      const barDate = toIsoDateInTimezone(barTimestamp, exchangeTimeZone);
      if (barDate < effectiveDate) {
        previousClose = toDecimalString(
          toDecimal(barClose * priceScale).toDecimalPlaces(4),
          4,
        );
        break;
      }
    }
  }

  if (
    previousClose === null &&
    typeof meta.chartPreviousClose === "number" &&
    Number.isFinite(meta.chartPreviousClose) &&
    meta.chartPreviousClose > 0
  ) {
    previousClose = toDecimalString(
      toDecimal(meta.chartPreviousClose * priceScale),
      6,
    );
  }

  const regularPriceDec = toDecimal(meta.regularMarketPrice * priceScale);
  let extendedQuote: ExtendedHoursQuote | null = null;

  if (!session.isOpen && meta.hasPrePostMarketData === true) {
    const nowUnix = Math.floor(now.getTime() / 1000);
    const prePeriod = meta.currentTradingPeriod?.pre;
    const postPeriod = meta.currentTradingPeriod?.post;
    const inYahooPre =
      typeof prePeriod?.start === "number" &&
      typeof prePeriod?.end === "number" &&
      nowUnix >= prePeriod.start &&
      nowUnix < prePeriod.end;
    const inYahooPost =
      typeof postPeriod?.start === "number" &&
      typeof postPeriod?.end === "number" &&
      nowUnix >= postPeriod.start &&
      nowUnix < postPeriod.end;

    const hasFullday =
      typeof meta.fulldayPrice === "number" &&
      Number.isFinite(meta.fulldayPrice) &&
      meta.fulldayPrice > 0;
    const hasDistinctFullday =
      hasFullday &&
      Math.abs((meta.fulldayPrice as number) - meta.regularMarketPrice) >= 1e-6;

    // Exclude regular-session boundary timestamps (`pre.end` = 09:30 open, `post.start` = 16:00 close).
    let lastPreBar: { timestamp: number; close: number } | null = null;
    let lastPostBar: { timestamp: number; close: number } | null = null;
    for (
      let idx = Math.min(barTimestamps.length, barCloses.length) - 1;
      idx >= 0;
      idx -= 1
    ) {
      const barTimestamp = barTimestamps[idx];
      const barClose = barCloses[idx];
      if (
        typeof barTimestamp !== "number" ||
        typeof barClose !== "number" ||
        !Number.isFinite(barClose) ||
        barClose <= 0
      ) {
        continue;
      }
      if (
        !lastPostBar &&
        typeof postPeriod?.start === "number" &&
        typeof postPeriod?.end === "number" &&
        barTimestamp > postPeriod.start &&
        barTimestamp <= postPeriod.end
      ) {
        lastPostBar = { timestamp: barTimestamp, close: barClose };
      }
      if (
        !lastPreBar &&
        typeof prePeriod?.start === "number" &&
        typeof prePeriod?.end === "number" &&
        barTimestamp >= prePeriod.start &&
        barTimestamp < prePeriod.end
      ) {
        lastPreBar = { timestamp: barTimestamp, close: barClose };
      }
      if (lastPreBar && lastPostBar) {
        break;
      }
    }

    let extSession: ExtendedMarketSession | null = null;
    let extPriceNum: number | null = null;
    let extAsOfIso = now.toISOString();

    if (inYahooPre || session.extendedSession === "pre-market") {
      extSession = "pre";
      if (hasDistinctFullday) {
        extPriceNum = meta.fulldayPrice as number;
      } else if (lastPreBar !== null) {
        extPriceNum = lastPreBar.close;
        extAsOfIso = new Date(lastPreBar.timestamp * 1000).toISOString();
      } else if (hasFullday) {
        extPriceNum = meta.fulldayPrice as number;
      }
    } else if (inYahooPost || session.extendedSession === "after-hours") {
      extSession = "post";
      if (hasDistinctFullday) {
        extPriceNum = meta.fulldayPrice as number;
      } else if (lastPostBar !== null) {
        extPriceNum = lastPostBar.close;
        extAsOfIso = new Date(lastPostBar.timestamp * 1000).toISOString();
      } else if (hasFullday) {
        extPriceNum = meta.fulldayPrice as number;
      }
    } else if (hasDistinctFullday) {
      extSession = "post";
      extPriceNum = meta.fulldayPrice as number;
    } else if (
      lastPostBar !== null &&
      Math.abs(lastPostBar.close - meta.regularMarketPrice) >= 1e-6
    ) {
      // Yahoo resets `fulldayPrice` back to `regularMarketPrice` after 20:00 ET;
      // retain the final settled post-market bar overnight and over weekends.
      extSession = "post";
      extPriceNum = lastPostBar.close;
      extAsOfIso = new Date(lastPostBar.timestamp * 1000).toISOString();
    }

    if (extSession !== null && extPriceNum !== null) {
      const extPriceDec = toDecimal(extPriceNum * priceScale);
      const extDiffDec = extPriceDec.minus(regularPriceDec);
      const extPctDec = regularPriceDec.gt(0)
        ? extDiffDec.div(regularPriceDec).mul(100)
        : toDecimal(0);
      extendedQuote = {
        session: extSession,
        label: extSession === "pre" ? "Pre-market" : "After-hours",
        shortLabel: extSession === "pre" ? "Pre" : "After",
        price: toDecimalString(extPriceDec, 6),
        change: toDecimalString(extDiffDec, 6),
        changePercent: toDecimalString(extPctDec, 4),
        asOf: extAsOfIso,
      };
    }
  }

  return {
    symbol: sgdCryptoMatch ? symbol.trim().toUpperCase() : (meta.symbol ?? symbol),
    price: toDecimalString(regularPriceDec, 6),
    previousClose,
    currency: normalizedCurrency,
    exchangeCode: isLse
      ? "LSE"
      : sgdCryptoMatch
        ? "CCC"
        : region === "SG"
          ? "SES"
          : (meta.exchangeName ?? "NMS").toUpperCase(),
    asOf: asOfDate.toISOString(),
    effectiveDate,
    priceStatus,
    freshnessLabel,
    source: "yahoo",
    extendedQuote,
  };
}

async function fetchLatestViaFinnhub(
  symbol: string,
  apiKey: string,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<StockPriceQuote> {
  const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(
    symbol,
  )}`;
  const payload = await fetchProviderJson<FinnhubQuoteResponse>({
    provider: "Finnhub",
    url,
    headers: { "X-Finnhub-Token": apiKey },
    fetchImpl,
  });

  if (typeof payload.c !== "number" || payload.c <= 0) {
    throw new MarketDataError(
      "not_found",
      "Finnhub",
      `No quote returned for "${symbol}".`,
    );
  }

  const session = getMarketSessionStatus("US", now);
  const marketUnixSeconds =
    typeof payload.t === "number" && payload.t > 0
      ? payload.t
      : Math.floor(now.getTime() / 1000);
  const effectiveDate = toIsoDateInTimezone(
    marketUnixSeconds,
    "America/New_York",
  );
  const referenceYear = Number(getSingaporeDateString(now).slice(0, 4));

  const priceStatus: PriceMarketStatus = session.isOpen ? "live" : "last_close";
  const freshnessLabel = session.isOpen
    ? "Live"
    : `Last close, ${formatShortMarketDate(effectiveDate, referenceYear)}`;

  return {
    symbol,
    price: toDecimalString(toDecimal(payload.c), 6),
    previousClose:
      typeof payload.pc === "number" && payload.pc > 0
        ? toDecimalString(toDecimal(payload.pc), 6)
        : null,
    currency: "USD",
    exchangeCode: "NMS",
    asOf: new Date(marketUnixSeconds * 1000).toISOString(),
    effectiveDate,
    priceStatus,
    freshnessLabel,
    source: "finnhub",
  };
}

async function fetchHistoricalViaYahoo(
  symbol: string,
  targetDate: string,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<StockPriceQuote> {
  const [yearStr, monthStr, dayStr] = targetDate.split("-");
  const targetEndUtc = Date.UTC(
    Number(yearStr),
    Number(monthStr) - 1,
    Number(dayStr),
    23,
    59,
    59,
  );
  // Look back 10 calendar days before `targetDate` so weekends/holidays snap
  // cleanly to the most recent trading session on or before `targetDate`.
  const period2 = Math.floor(targetEndUtc / 1000) + 86400;
  const period1 = period2 - 12 * 86400;

  const sgdCryptoMatch = /^([A-Z0-9]{2,10})-SGD$/i.exec(symbol.trim());
  const yahooSymbol = sgdCryptoMatch
    ? `${sgdCryptoMatch[1].toUpperCase()}-USD`
    : symbol;
  const sgdCryptoScale = sgdCryptoMatch
    ? await resolveCryptoSgdFxScale(now, fetchImpl, targetDate)
    : 1;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol,
  )}?interval=1d&period1=${period1}&period2=${period2}`;

  const payload = await fetchProviderJson<YahooChartResponse>({
    provider: "Yahoo Finance",
    url,
    fetchImpl,
  });

  const result = payload.chart?.result?.[0];
  const meta = result?.meta;
  const timestamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];

  if (!meta || timestamps.length === 0 || closes.length === 0) {
    throw new MarketDataError(
      "not_found",
      "Yahoo Finance",
      `No historical price found for ${symbol} on or before ${targetDate}.`,
    );
  }

  const isLse =
    (meta.symbol ?? symbol).toUpperCase().endsWith(".L") ||
    (meta.exchangeName ?? "").toUpperCase() === "LSE" ||
    (meta.exchangeName ?? "").toUpperCase() === "IOB";
  const isPence = meta.currency === "GBp" || meta.currency === "GBX";
  const priceScale = (isPence ? 0.01 : 1) * sgdCryptoScale;
  const rawCurrency = (meta.currency ?? "").toUpperCase();
  if (
    rawCurrency !== "USD" &&
    rawCurrency !== "SGD" &&
    !(isLse && (rawCurrency === "GBP" || rawCurrency === "GBX"))
  ) {
    throw new MarketDataError(
      "upstream",
      "Yahoo Finance",
      `Unsupported currency "${rawCurrency}" for ${symbol}.`,
    );
  }
  const normalizedCurrency: "USD" | "SGD" =
    sgdCryptoMatch || rawCurrency === "SGD" ? "SGD" : "USD";

  const region = inferMarketRegion(meta.symbol ?? symbol, meta.exchangeName);
  const exchangeTimeZone =
    meta.exchangeTimezoneName ??
    (region === "SG" ? "Asia/Singapore" : "America/New_York");

  // Walk backwards from the newest bar to pick the latest session <= targetDate.
  let chosenClose: number | null = null;
  let chosenTimestamp = 0;
  let chosenDate = "";

  for (let idx = timestamps.length - 1; idx >= 0; idx -= 1) {
    const barClose = closes[idx];
    const barTimestamp = timestamps[idx];
    if (
      barClose === null ||
      barClose === undefined ||
      !Number.isFinite(barClose)
    ) {
      continue;
    }
    const barDate = toIsoDateInTimezone(barTimestamp, exchangeTimeZone);
    if (barDate <= targetDate) {
      chosenClose = barClose;
      chosenTimestamp = barTimestamp;
      chosenDate = barDate;
      break;
    }
  }

  if (chosenClose === null) {
    throw new MarketDataError(
      "not_found",
      "Yahoo Finance",
      `No trading session found for ${symbol} on or before ${targetDate}.`,
    );
  }

  // Yahoo encodes historical daily bars as 32-bit floats (e.g. 50.389999389);
  // rounding to 4 decimal places restores clean exchange tick prices like 50.39
  // while preserving sub-cent SGX ticks like 0.919 or 5.246.
  const cleanedClose = toDecimal(chosenClose * priceScale).toDecimalPlaces(4);
  const referenceYear = Number(getSingaporeDateString(now).slice(0, 4));
  return {
    symbol: sgdCryptoMatch ? symbol.trim().toUpperCase() : (meta.symbol ?? symbol),
    price: toDecimalString(cleanedClose, 4),
    previousClose: null,
    currency: normalizedCurrency,
    exchangeCode: isLse
      ? "LSE"
      : sgdCryptoMatch
        ? "CCC"
        : region === "SG"
          ? "SES"
          : (meta.exchangeName ?? "NMS").toUpperCase(),
    asOf: new Date(chosenTimestamp * 1000).toISOString(),
    effectiveDate: chosenDate,
    priceStatus: "historical",
    freshnessLabel: `Close on ${formatShortMarketDate(chosenDate, referenceYear)}`,
    source: "yahoo",
  };
}

export function toStooqSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  if (upper === "^GSPC") {
    return "^spx";
  }
  if (upper === "^IXIC") {
    return "^ndq";
  }
  if (upper === "^DJI") {
    return "^dji";
  }
  if (upper === "^STI") {
    return "^sti";
  }
  if (upper.startsWith("^")) {
    return upper.toLowerCase();
  }
  if (upper.endsWith(".SI")) {
    return `${upper.slice(0, -3).toLowerCase()}.sg`;
  }
  return `${upper.toLowerCase()}.us`;
}

/** Fallback end-of-day CSV fetch from Stooq (`/q/d/l/`). */
async function fetchViaStooqCsv(
  symbol: string,
  targetDate: string | null,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<StockPriceQuote> {
  const upper = symbol.toUpperCase();
  const isSgx = upper.endsWith(".SI") || upper === "^STI";
  const stooqTicker = toStooqSymbol(symbol);

  const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqTicker)}&i=d`;
  const fetchFn = fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), STOOQ_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchFn(url, {
      headers: { "User-Agent": BROWSER_USER_AGENT },
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    throw new MarketDataError(
      "network",
      "Stooq",
      isAbort
        ? "Fallback price provider timed out."
        : "Could not reach fallback price provider.",
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    throw new MarketDataError(
      "upstream",
      "Stooq",
      `Fallback provider returned ${response.status}.`,
    );
  }

  const text = await response.text();
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("Date,"));

  if (lines.length === 0 || text.includes("No data")) {
    throw new MarketDataError(
      "not_found",
      "Stooq",
      `No end-of-day data available for ${symbol}.`,
    );
  }

  // CSV columns: Date,Open,High,Low,Close,Volume sorted ascending by Date.
  const cutoff = targetDate ?? "9999-12-31";
  let matchedDate = "";
  let matchedClose = "";

  for (let idx = lines.length - 1; idx >= 0; idx -= 1) {
    const cols = lines[idx].split(",");
    if (cols.length >= 5 && cols[0] <= cutoff && cols[4]) {
      matchedDate = cols[0];
      matchedClose = cols[4];
      break;
    }
  }

  if (!matchedDate || !matchedClose) {
    throw new MarketDataError(
      "not_found",
      "Stooq",
      `No price found for ${symbol} on or before ${cutoff}.`,
    );
  }

  const referenceYear = Number(getSingaporeDateString(now).slice(0, 4));
  const isHistorical = targetDate !== null;

  return {
    symbol: upper,
    price: toDecimalString(toDecimal(matchedClose), 6),
    previousClose: null,
    currency: isSgx ? "SGD" : "USD",
    exchangeCode: isSgx ? "SES" : "NMS",
    asOf: `${matchedDate}T16:00:00.000Z`,
    effectiveDate: matchedDate,
    priceStatus: isHistorical ? "historical" : "last_close",
    freshnessLabel: isHistorical
      ? `Close on ${formatShortMarketDate(matchedDate, referenceYear)}`
      : `Last close, ${formatShortMarketDate(matchedDate, referenceYear)}`,
    source: "stooq",
  };
}

export interface FetchStockPriceOptions {
  /** Optional trade date (`YYYY-MM-DD`). Past dates fetch historical closes. */
  date?: string | null;
  now?: Date;
  fetchImpl?: typeof fetch;
  skipCache?: boolean;
  /** Optional circuit-breaker chain (defaults to `globalProviderChain`). */
  chain?: ProviderChain;
}

/**
 * Fetches either the latest price or a backdated historical closing price for
 * `symbol`. Never fabricates a price — throws `MarketDataError` on failure.
 */
async function fetchHistoricalViaTradingView(
  symbol: string,
  targetDate: string,
  now: Date,
): Promise<StockPriceQuote> {
  const [y, m, d] = targetDate.split("-").map(Number);
  const startDate = new Date(Date.UTC(y, m - 1, d) - 10 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const { currency, bars } = await fetchDailyBarsViaTradingView({
    symbol,
    startDate,
    endDate: targetDate,
  });

  const latestBar = bars[bars.length - 1];
  if (!latestBar) {
    throw new MarketDataError(
      "not_found",
      "TradingView",
      `No trading session found on TradingView for ${symbol} on or before ${targetDate}.`,
    );
  }

  const cleanedClose = toDecimal(latestBar.close).toDecimalPlaces(4);
  const referenceYear = Number(getSingaporeDateString(now).slice(0, 4));
  const region = inferMarketRegion(symbol);
  return {
    symbol: symbol.trim().toUpperCase(),
    price: toDecimalString(cleanedClose, 4),
    previousClose: null,
    currency,
    exchangeCode: region === "SG" ? "SES" : "NMS",
    asOf: `${latestBar.date}T00:00:00.000Z`,
    effectiveDate: latestBar.date,
    priceStatus: "historical",
    freshnessLabel: `Close on ${formatShortMarketDate(latestBar.date, referenceYear)}`,
    source: "tradingview",
  };
}

export async function fetchStockPrice(
  rawSymbol: string,
  options: FetchStockPriceOptions = {},
): Promise<StockPriceQuote> {
  const symbol = rawSymbol.trim();
  if (!symbol) {
    throw new MarketDataError("not_found", "Yahoo Finance", "Symbol is empty.");
  }

  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const todaySgt = getSingaporeDateString(now);
  const requestedDate = options.date?.trim() || null;
  const isBackdated = requestedDate !== null && requestedDate < todaySgt;

  const cacheKey = `${symbol.toUpperCase()}|${isBackdated ? requestedDate : "latest"}`;
  const session = isBackdated
    ? null
    : getMarketSessionStatus(inferMarketRegion(symbol), now);
  const ttl = isBackdated
    ? HISTORICAL_QUOTE_TTL_MS
    : session?.isOpen || session?.isExtendedOpen
      ? LATEST_QUOTE_OPEN_TTL_MS
      : LATEST_QUOTE_CLOSED_TTL_MS;
  const activeChain =
    options.chain ??
    (options.fetchImpl ? new ProviderChain() : globalProviderChain);

  const execute = async (): Promise<StockPriceQuote> => {
    if (isBackdated && requestedDate !== null) {
      const historicalSteps: ProviderStep<StockPriceQuote>[] = [
        {
          provider: "yahoo",
          execute: () =>
            fetchHistoricalViaYahoo(
              symbol,
              requestedDate,
              now,
              options.fetchImpl,
            ),
        },
      ];
      if (!options.fetchImpl) {
        historicalSteps.push({
          provider: "tradingview",
          execute: () =>
            fetchHistoricalViaTradingView(symbol, requestedDate, now),
        });
      }
      historicalSteps.push({
        provider: "stooq",
        execute: () =>
          fetchViaStooqCsv(symbol, requestedDate, now, options.fetchImpl),
      });
      const resolved = await activeChain.execute(historicalSteps, nowMs);
      return resolved.value;
    }

    // Latest price path: Yahoo -> Finnhub (US stocks/ETFs) / TradingView (SGX) -> Stooq EOD
    const region = inferMarketRegion(symbol);
    let finnhubKey: string | undefined;
    try {
      finnhubKey = getEnv().FINNHUB_API_KEY;
    } catch {
      finnhubKey = process.env.FINNHUB_API_KEY;
    }

    const latestSteps: ProviderStep<StockPriceQuote>[] = [
      {
        provider: "yahoo",
        execute: () => fetchLatestViaYahoo(symbol, now, options.fetchImpl),
      },
    ];

    if (region === "SG") {
      latestSteps.push({
        provider: "tradingview",
        execute: () =>
          fetchLatestViaTradingViewSgx(symbol, now, options.fetchImpl),
      });
    } else if (region === "US" && !symbol.startsWith("^") && finnhubKey) {
      const apiKey = finnhubKey;
      latestSteps.push({
        provider: "finnhub",
        execute: () =>
          fetchLatestViaFinnhub(symbol, apiKey, now, options.fetchImpl),
      });
    }

    latestSteps.push({
      provider: "stooq",
      execute: () => fetchViaStooqCsv(symbol, null, now, options.fetchImpl),
    });

    const resolved = await activeChain.execute(latestSteps, nowMs);
    return resolved.value;
  };

  if (!options.skipCache && !options.fetchImpl) {
    const negReason = notFoundQuoteCache.get(cacheKey, nowMs);
    if (negReason) {
      throw new MarketDataError("not_found", "Cache", negReason);
    }
  }

  const runFetch = async (): Promise<StockPriceQuote> => {
    try {
      return await execute();
    } catch (error) {
      if (error instanceof MarketDataError && error.kind === "not_found") {
        const transition = getSgxTickerTransition(symbol);
        const enrichedError = transition
          ? new MarketDataError(
              "not_found",
              error.provider,
              formatTransitionReason(transition),
            )
          : error;

        if (!options.skipCache && !options.fetchImpl) {
          notFoundQuoteCache.set(
            cacheKey,
            enrichedError.message,
            NOT_FOUND_QUOTE_TTL_MS,
            nowMs,
          );
        }
        throw enrichedError;
      }
      throw error;
    }
  };

  return options.skipCache
    ? runFetch()
    : quoteCache.getOrFetch(cacheKey, ttl, runFetch);
}

export function clearQuoteCacheForSymbol(rawSymbol: string): void {
  const prefix = `${rawSymbol.trim().toUpperCase()}|`;
  if (prefix === "|") {
    return;
  }
  quoteCache.deleteByPrefix(prefix);
  notFoundQuoteCache.deleteByPrefix(prefix);
}

export function clearQuoteCache(): void {
  quoteCache.clear();
  notFoundQuoteCache.clear();
  globalProviderChain.reset();
}
