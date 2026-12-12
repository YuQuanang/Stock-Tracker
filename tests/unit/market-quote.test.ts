import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildValuedHoldings } from "@/lib/holdings/valuation";
import {
  getCombinedMarketOverview,
  getMarketSessionStatus,
} from "@/lib/market-data/hours";
import { clearQuoteCache, fetchStockPrice } from "@/lib/market-data/quotes";

describe("Step (b): market hours and stock price fetching", () => {
  beforeEach(() => {
    clearQuoteCache();
  });

  it("identifies weekends and regular sessions across US and SGX timezones", () => {
    // Saturday 2026-11-07 14:00 SGT = Saturday 2026-11-07 01:00 EST (both on weekend)
    const saturdayBoth = new Date("2026-11-07T06:00:00.000Z");
    expect(getMarketSessionStatus("US", saturdayBoth)).toMatchObject({
      isOpen: false,
      reason: "weekend",
    });
    expect(getMarketSessionStatus("SG", saturdayBoth)).toMatchObject({
      isOpen: false,
      reason: "weekend",
    });

    // Saturday 12:30 SGT is still Friday 23:30 EST ("outside-hours" in NY)
    const fridayLateNy = new Date("2026-11-07T04:30:00.000Z");
    expect(getMarketSessionStatus("US", fridayLateNy)).toMatchObject({
      isOpen: false,
      reason: "outside-hours",
    });

    // Wednesday 2026-11-04 15:00 UTC = 10:00 AM EST (US open) & 23:00 SGT (SG closed)
    const wednesday = new Date("2026-11-04T15:00:00.000Z");
    expect(getMarketSessionStatus("US", wednesday).isOpen).toBe(true);
    expect(getMarketSessionStatus("SG", wednesday).isOpen).toBe(false);
  });

  it("labels weekend latest quotes as Last close with exact decimal formatting", async () => {
    // Friday 2026-11-06 16:00 EST = 1793998800
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: "AAPL",
                currency: "USD",
                exchangeName: "NMS",
                exchangeTimezoneName: "America/New_York",
                regularMarketPrice: 342.37,
                regularMarketTime: 1793998800,
                chartPreviousClose: 344.63,
              },
            },
          ],
        },
      }),
    });

    const quote = await fetchStockPrice("AAPL", {
      now: new Date("2026-11-07T04:30:00.000Z"),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(quote.price).toBe("342.37");
    expect(quote.currency).toBe("USD");
    expect(quote.priceStatus).toBe("last_close");
    expect(quote.freshnessLabel).toBe("Last close, 6 Nov");
  });

  it("fetches historical closing price on or before a backdated trade date", async () => {
    // Friday 2024-03-08 16:00 EST = 1709931600; user backdated to Sunday 2024-03-10
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: "AAPL",
                currency: "USD",
                exchangeName: "NMS",
                exchangeTimezoneName: "America/New_York",
              },
              timestamp: [1709845200, 1709931600],
              indicators: {
                quote: [{ close: [169.0, 170.73] }],
              },
            },
          ],
        },
      }),
    });

    const historical = await fetchStockPrice("AAPL", {
      date: "2024-03-10",
      now: new Date("2026-11-07T04:30:00.000Z"),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(historical.price).toBe("170.73");
    expect(historical.effectiveDate).toBe("2024-03-08");
    expect(historical.priceStatus).toBe("historical");
    expect(historical.freshnessLabel).toBe("Close on 8 Mar 2024");
  });

  it("detects US pre-market during closed regular hours while preserving previous day closing change", async () => {
    // Thursday 2026-12-10 22:15 SGT = 09:15 AM EST (US Pre-market!)
    const preMarketNow = new Date("2026-12-10T22:15:00+08:00");
    const overview = getCombinedMarketOverview(preMarketNow);

    expect(overview.us.isOpen).toBe(false);
    expect(overview.us.extendedSession).toBe("pre-market");
    expect(overview.us.isExtendedOpen).toBe(true);
    expect(overview.badgeLabel).toContain("US pre-market");
    expect(overview.recommendedPollMs).toEqual({
      visibleMs: 20_000,
      hiddenMs: 60_000,
    });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: "NVDA",
                currency: "USD",
                exchangeName: "NMS",
                exchangeTimezoneName: "America/New_York",
                regularMarketPrice: 132.82,
                regularMarketTime: 1796850001, // Wed 2026-12-09 16:00 EST
                previousClose: 129.86,
                hasPrePostMarketData: true,
                fulldayPrice: 131.66,
                currentTradingPeriod: {
                  pre: { start: 1796893200, end: 1796913000 },
                  regular: { start: 1796913000, end: 1796936400 },
                  post: { start: 1796936400, end: 1796950800 },
                },
              },
            },
          ],
        },
      }),
    });

    const quote = await fetchStockPrice("NVDA", {
      now: preMarketNow,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    // 1. Regular previous-day close is preserved intact
    expect(quote.price).toBe("132.82");
    expect(quote.previousClose).toBe("129.86");
    expect(quote.priceStatus).toBe("last_close");

    // 2. Pre-market quote & change vs regular close are attached distinctly
    expect(quote.extendedQuote).toMatchObject({
      session: "pre",
      label: "Pre-market",
      shortLabel: "Pre",
      price: "131.66",
      change: "-1.16",
      changePercent: "-0.8734",
    });

    // 3. Holdings valuation computes both previous-day close change AND pre-market impact
    const valued = buildValuedHoldings({
      buckets: [
        {
          portfolioId: "p-main",
          portfolioName: "Main Portfolio",
          instrumentId: "inst-nvda",
          symbol: "NVDA",
          name: "NVIDIA Corp.",
          exchangeCode: "NMS",
          currency: "USD",
          assetType: "stock",
          manualPrice: null,
          isDelisted: false,
          sharesHeld: "25",
          openCostBasis: "3000",
          openCostBasisInBase: "3900",
          totalCapitalInvested: "3000",
          realizedPnl: "0",
          realizedPnlInBase: "0",
          dividendsReceived: "0",
          dividendsReceivedInBase: "0",
          closedTradeCount: 0,
          winningTradeCount: 0,
          zeroCostBuyCount: 0,
          openLots: [],
          closedLotMatches: [],
        },
      ],
      portfolioFilterId: "p-main",
      quotes: {
        NVDA: {
          symbol: "NVDA",
          name: "NVIDIA Corp.",
          currency: "USD",
          exchangeCode: "NMS",
          assetType: "stock",
          price: quote.price,
          previousClose: quote.previousClose,
          dayChange: "2.96",
          dayChangePercent: "2.2794",
          status: quote.priceStatus,
          freshnessLabel: quote.freshnessLabel,
          asOf: quote.asOf,
          effectiveDate: quote.effectiveDate,
          source: quote.source,
          extendedQuote: quote.extendedQuote,
        },
      },
      usdToSgdRate: "1.30",
      baseCurrency: "SGD",
    });

    // Previous close change: 25 * +$2.96 = +US$74.00 (+S$96.20)
    expect(valued.rows[0].dayChangeAmount).toBe("74");
    expect(valued.rows[0].dayChangePercent).toBe("2.28");
    expect(valued.summary.totalDayChangeInBase).toBe("96.2");

    // Pre-market change: 25 * -$1.16 = -US$29.00 (-S$37.70)
    expect(valued.rows[0].extendedLabel).toBe("Pre-market");
    expect(valued.rows[0].extendedShortLabel).toBe("Pre");
    expect(valued.rows[0].extendedUnitPrice).toBe("131.66");
    expect(valued.rows[0].extendedChangeAmount).toBe("-29");
    expect(valued.rows[0].extendedChangePercent).toBe("-0.87");
    expect(valued.summary.extendedSessionLabel).toBe("Pre-market");
    expect(valued.summary.totalExtendedChangeInBase).toBe("-37.7");
  });

  it("retains settled after-hours prices overnight and on weekends when Yahoo resets fulldayPrice", async () => {
    // Saturday 2026-12-12 13:45 SGT = Saturday 00:45 EST (after Friday 20:00 EST post-market close)
    const weekendNow = new Date("2026-12-12T13:45:00+08:00");
    const postStart = 1797022800; // Fri 2026-12-11 16:00 EST (regular close boundary)
    const postEnd = 1797037200; // Fri 2026-12-11 20:00 EST

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: "NVDA",
                currency: "USD",
                exchangeName: "NMS",
                exchangeTimezoneName: "America/New_York",
                regularMarketPrice: 127.53,
                regularMarketTime: 1797022801,
                previousClose: 125.57,
                chartPreviousClose: 125.57,
                hasPrePostMarketData: true,
                // Yahoo resets fulldayPrice back to regularMarketPrice after 20:00 ET
                fulldayPrice: 127.53,
                currentTradingPeriod: {
                  pre: { start: 1796979600, end: 1796999400 },
                  regular: { start: 1796999400, end: postStart },
                  post: { start: postStart, end: postEnd },
                },
              },
              timestamp: [1796999100, postStart, 1797036900, 1797037199],
              indicators: {
                quote: [{ close: [125.379, 127.53, 128.1, 128.2887] }],
              },
            },
          ],
        },
      }),
    });

    const quote = await fetchStockPrice("NVDA", {
      now: weekendNow,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(quote.price).toBe("127.53");
    expect(quote.previousClose).toBe("125.57");
    expect(quote.priceStatus).toBe("last_close");
    expect(quote.extendedQuote).toMatchObject({
      session: "post",
      label: "After-hours",
      shortLabel: "After",
      price: "128.2887",
      change: "0.7587",
      changePercent: "0.5949",
      asOf: new Date(1797037199 * 1000).toISOString(),
    });
  });

  it("falls back to intraday pre-market bars during active pre-market if fulldayPrice lags", async () => {
    const preMarketNow = new Date("2026-12-10T22:15:00+08:00");
    const preStart = 1796893200;
    const preEnd = 1796913000;

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: "MSFT",
                currency: "USD",
                exchangeName: "NMS",
                exchangeTimezoneName: "America/New_York",
                regularMarketPrice: 439.91,
                regularMarketTime: 1796850001,
                previousClose: 441.6,
                hasPrePostMarketData: true,
                fulldayPrice: 439.91,
                currentTradingPeriod: {
                  pre: { start: preStart, end: preEnd },
                  regular: { start: preEnd, end: 1796936400 },
                  post: { start: 1796936400, end: 1796950800 },
                },
              },
              timestamp: [1796912400, preEnd],
              indicators: {
                quote: [{ close: [442.5, 439.91] }],
              },
            },
          ],
        },
      }),
    });

    const quote = await fetchStockPrice("MSFT", {
      now: preMarketNow,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(quote.extendedQuote).toMatchObject({
      session: "pre",
      label: "Pre-market",
      shortLabel: "Pre",
      price: "442.5",
      change: "2.59",
      changePercent: "0.5888",
    });
  });
});
