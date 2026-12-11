import { describe, expect, it } from "vitest";
import type { Portfolio } from "@/db/schema";
import type { SerializedFifoBucket } from "@/lib/holdings/valuation";
import type { ResolvedInstrumentQuote } from "@/lib/market-data/batch-quotes";
import { buildWidgetPortfolioPayload } from "@/lib/services/widget";

describe("Widget Portfolio Valuation & Formatting Service", () => {
  const portfolios: Portfolio[] = [
    {
      id: "p-main",
      name: "Main Portfolio",
      type: "holdings",
      defaultCurrency: "USD",
      sortOrder: 0,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      createdByImportId: null,
    },
    {
      id: "p-sg",
      name: "SG Stocks",
      type: "holdings",
      defaultCurrency: "SGD",
      sortOrder: 1,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      createdByImportId: null,
    },
    {
      id: "w-1",
      name: "Tech Watchlist",
      type: "watchlist",
      defaultCurrency: "USD",
      sortOrder: 2,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      createdByImportId: null,
    },
  ];

  const buckets: SerializedFifoBucket[] = [
    {
      portfolioId: "p-main",
      portfolioName: "Main Portfolio",
      instrumentId: "inst-aapl",
      symbol: "AAPL",
      name: "Apple Inc.",
      exchangeCode: "NMS",
      currency: "USD",
      assetType: "stock",
      manualPrice: null,
      isDelisted: false,
      sharesHeld: "10",
      openCostBasis: "2000",
      openCostBasisInBase: "2600",
      totalCapitalInvested: "2000",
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
    {
      portfolioId: "p-sg",
      portfolioName: "SG Stocks",
      instrumentId: "inst-d05",
      symbol: "D05.SI",
      name: "DBS Group",
      exchangeCode: "SES",
      currency: "SGD",
      assetType: "stock",
      manualPrice: null,
      isDelisted: false,
      sharesHeld: "100",
      openCostBasis: "3500",
      openCostBasisInBase: "3500",
      totalCapitalInvested: "3500",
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
  ];

  const quotesBySymbol: Record<string, ResolvedInstrumentQuote> = {
    AAPL: {
      symbol: "AAPL",
      name: "Apple Inc.",
      currency: "USD",
      exchangeCode: "NMS",
      assetType: "stock",
      effectiveDate: "2026-11-30",
      price: "250",
      previousClose: "245",
      dayChange: "5",
      dayChangePercent: "2.04",
      asOf: "2026-12-01T05:00:00.000Z",
      source: "yahoo",
      status: "last_close",
      freshnessLabel: "Last close, 30 Nov",
      sparklineCloses: [],
    },
    "D05.SI": {
      symbol: "D05.SI",
      name: "DBS Group",
      currency: "SGD",
      exchangeCode: "SES",
      assetType: "stock",
      effectiveDate: "2026-12-01",
      price: "44",
      previousClose: "44.5",
      dayChange: "-0.5",
      dayChangePercent: "-1.12",
      asOf: "2026-12-01T05:00:00.000Z",
      source: "sgx",
      status: "live",
      freshnessLabel: "Live SGX",
      sparklineCloses: [],
    },
  };

  it("filters to the selected portfolio, excludes watchlists from options, and computes exact Total & Daily metrics", () => {
    const fixedNow = new Date("2026-12-01T05:30:00.000Z"); // 13:30 SGT
    const payload = buildWidgetPortfolioPayload({
      requestedPortfolioId: "p-main",
      portfolios,
      defaultPortfolioId: "p-main",
      holdingsSort: "value:desc",
      buckets,
      quotesBySymbol,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: fixedNow,
    });

    // Excludes watchlist "w-1"
    expect(payload.portfolios).toEqual([
      { id: "all", name: "All Portfolios" },
      { id: "p-main", name: "Main Portfolio" },
      { id: "p-sg", name: "SG Stocks" },
    ]);
    expect(payload.selectedPortfolio).toEqual({
      id: "p-main",
      name: "Main Portfolio",
    });

    // 10 AAPL * US$250 * 1.30 = S$3,250.00; cost basis = S$2,600 -> +S$650.00 (+25.00%)
    expect(payload.summary.totalValueFormatted).toBe("$3,250.00");
    expect(payload.summary.totalChangeAbsFormatted).toBe("+$650.00");
    expect(payload.summary.totalChangePctFormatted).toBe("+25.00%");
    expect(payload.summary.totalChangeDirection).toBe("up");
    // Day change: 10 * +US$5 * 1.30 = +S$65.00 (+2.04%)
    expect(payload.summary.dayChangeAbsFormatted).toBe("+$65.00");
    expect(payload.summary.dayChangePctFormatted).toBe("+2.04%");
    expect(payload.summary.dayChangeDirection).toBe("up");
    expect(payload.summary.updatedTimeLabel).toBe("13:30");

    expect(payload.holdings).toHaveLength(1);
    expect(payload.holdings[0]).toMatchObject({
      symbol: "AAPL",
      name: "Apple Inc.",
      valueSort: 3250,
      sharesSort: 10,
      valueFormatted: "US$2,500.00",
      costFormatted: "US$2,000.00",
      sharesFormatted: "10",
      priceFormatted: "US$250.00",
      totalPctFormatted: "+25.00%",
      totalAbsFormatted: "+US$500.00",
      totalDirection: "up",
      dailyPctFormatted: "+2.04%",
      dailyAbsFormatted: "+US$50.00",
      dailyDirection: "up",
    });
  });

  it("produces an identical contentHash when numbers do not change across timestamps", () => {
    const t1 = buildWidgetPortfolioPayload({
      requestedPortfolioId: "all",
      portfolios,
      defaultPortfolioId: "p-main",
      buckets,
      quotesBySymbol,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T05:30:00.000Z"),
    });
    const t2 = buildWidgetPortfolioPayload({
      requestedPortfolioId: "all",
      portfolios,
      defaultPortfolioId: "p-main",
      buckets,
      quotesBySymbol,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T06:30:00.000Z"),
    });

    expect(t1.holdings).toHaveLength(2);
    expect(t1.contentHash).toBe(t2.contentHash);
  });

  it("orders holdings by Total P&L amount descending by default and exposes SGD sort amounts", () => {
    const payload = buildWidgetPortfolioPayload({
      requestedPortfolioId: "all",
      portfolios,
      defaultPortfolioId: "all",
      buckets,
      quotesBySymbol,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T05:30:00.000Z"),
    });

    // DBS: 100 * 44 = 4,400 vs cost 3,500 -> +900 SGD; AAPL: 3,250 vs 2,600 -> +650 SGD
    expect(payload.holdings.map((h) => h.symbol)).toEqual(["D05.SI", "AAPL"]);
    expect(payload.holdings[0].totalAbsSort).toBeCloseTo(900, 6);
    expect(payload.holdings[1].totalAbsSort).toBeCloseTo(650, 6);
    // Daily amounts in SGD: AAPL +65, DBS -50
    expect(payload.holdings[1].dailyAbsSort).toBeCloseTo(65, 6);
    expect(payload.holdings[0].dailyAbsSort).toBeCloseTo(-50, 6);

    const totals = payload.holdings.map((h) => h.totalAbsSort ?? Number.NEGATIVE_INFINITY);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
  });

  it("pre-computes a scoped snapshot for All Portfolios and every holdings portfolio", () => {
    const payload = buildWidgetPortfolioPayload({
      requestedPortfolioId: "p-main",
      portfolios,
      defaultPortfolioId: "p-main",
      buckets,
      quotesBySymbol,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T05:30:00.000Z"),
    });

    expect(Object.keys(payload.snapshotsByPortfolio).sort()).toEqual([
      "all",
      "p-main",
      "p-sg",
    ]);
    expect(payload.snapshotsByPortfolio["all"].holdings).toHaveLength(2);
    expect(payload.snapshotsByPortfolio["p-main"].holdings.map((h) => h.symbol)).toEqual([
      "AAPL",
    ]);
    expect(payload.snapshotsByPortfolio["p-sg"].holdings.map((h) => h.symbol)).toEqual([
      "D05.SI",
    ]);
    expect(payload.snapshotsByPortfolio["p-main"].summary.totalValueFormatted).toBe(
      payload.summary.totalValueFormatted,
    );
    expect(payload.snapshotsByPortfolio["p-sg"].selectedPortfolio).toEqual({
      id: "p-sg",
      name: "SG Stocks",
    });
    expect(payload.contentHash).toBe(
      payload.snapshotsByPortfolio["p-main"].contentHash,
    );
  });

  it("keeps USD Total P&L sort strictly aligned with displayed USD gain even when purchase-date FX differed", () => {
    const mixedFxBuckets: SerializedFifoBucket[] = [
      {
        ...buckets[0],
        instrumentId: "inst-vtv",
        symbol: "VTV",
        name: "Vanguard Value ETF",
        sharesHeld: "6",
        openCostBasis: "1308",
        // Bought at low USD/SGD (1.25) -> S$1,635
        openCostBasisInBase: "1635",
      },
      {
        ...buckets[0],
        instrumentId: "inst-jepi",
        symbol: "JEPI",
        name: "JPMorgan Equity Premium Income",
        sharesHeld: "33",
        openCostBasis: "1818.35",
        // Bought at high USD/SGD (1.36) -> S$2,472.96
        openCostBasisInBase: "2472.96",
      },
    ];

    const mixedQuotes: Record<string, ResolvedInstrumentQuote> = {
      VTV: {
        ...quotesBySymbol.AAPL,
        symbol: "VTV",
        price: "223.30", // MV = US$1,339.80 -> +US$31.80
        previousClose: "222.30",
        dayChange: "1.00",
        dayChangePercent: "0.45",
      },
      JEPI: {
        ...quotesBySymbol.AAPL,
        symbol: "JEPI",
        price: "56.81", // MV = US$1,874.73 -> +US$56.38
        previousClose: "56.70",
        dayChange: "0.11",
        dayChangePercent: "0.19",
      },
    };

    const payload = buildWidgetPortfolioPayload({
      requestedPortfolioId: "p-main",
      portfolios,
      defaultPortfolioId: "p-main",
      buckets: mixedFxBuckets,
      quotesBySymbol: mixedQuotes,
      fxUsdToSgd: "1.2916",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T05:30:00.000Z"),
    });

    // JEPI (+US$56.38) must sort ahead of VTV (+US$31.80) at default Total sort
    expect(payload.holdings.map((h) => h.symbol)).toEqual(["JEPI", "VTV"]);
    expect(payload.holdings[0].totalAbsFormatted).toBe("+US$56.38");
    expect(payload.holdings[1].totalAbsFormatted).toBe("+US$31.80");
  });

  it("serializes pre-market summary & per-holding fields while preserving last-close day change", () => {
    const preMarketQuotes: Record<string, ResolvedInstrumentQuote> = {
      AAPL: {
        ...quotesBySymbol.AAPL,
        extendedQuote: {
          session: "pre",
          label: "Pre-market",
          shortLabel: "Pre",
          price: "256",
          change: "6",
          changePercent: "2.40",
          asOf: "2026-12-01T12:00:00.000Z",
        },
      },
      "D05.SI": quotesBySymbol["D05.SI"],
    };

    const payload = buildWidgetPortfolioPayload({
      requestedPortfolioId: "all",
      portfolios,
      defaultPortfolioId: "all",
      buckets,
      quotesBySymbol: preMarketQuotes,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T12:05:00.000Z"),
    });

    // Regular previous close day change stays intact
    expect(payload.summary.dayChangeAbsFormatted).toBe("+$15.00");
    // Pre-market summary: 10 * +US$6 * 1.30 = +S$78.00 over S$7,650.00 total = +1.02%
    expect(payload.summary.extendedSessionLabel).toBe("Pre-market");
    expect(payload.summary.extendedShortLabel).toBe("Pre");
    expect(payload.summary.extendedChangeAbsFormatted).toBe("+$78.00");
    expect(payload.summary.extendedChangePctFormatted).toBe("+1.02%");
    expect(payload.summary.extendedChangeDirection).toBe("up");
    expect(payload.summary.extendedTotalValueFormatted).toBe("$7,728.00");
    // Regular total unrealized P&L: S$1,550.00 + S$78.00 pre-market = +S$1,628.00 (+26.69% on S$6,100 cost basis)
    expect(payload.summary.extendedTotalChangeAbsFormatted).toBe("+$1,628.00");
    expect(payload.summary.extendedTotalChangePctFormatted).toBe("+26.69%");
    expect(payload.summary.extendedTotalChangeDirection).toBe("up");

    const aapl = payload.holdings.find((h) => h.symbol === "AAPL");
    const dbs = payload.holdings.find((h) => h.symbol === "D05.SI");
    expect(aapl).toMatchObject({
      extendedShortLabel: "Pre",
      extendedPriceFormatted: "US$256.00",
      extendedPctFormatted: "+2.40%",
      extendedAbsFormatted: "+US$60.00",
      extendedDirection: "up",
    });
    expect(aapl?.extendedAbsSort).toBeCloseTo(78, 6);
    expect(dbs?.extendedPriceFormatted).toBeNull();
    expect(dbs?.extendedAbsSort).toBeNull();

    // Content hash changes when pre-market price moves
    const tickedQuotes: Record<string, ResolvedInstrumentQuote> = {
      ...preMarketQuotes,
      AAPL: {
        ...preMarketQuotes.AAPL,
        extendedQuote: {
          ...preMarketQuotes.AAPL.extendedQuote!,
          price: "258",
          change: "8",
          changePercent: "3.20",
        },
      },
    };
    const ticked = buildWidgetPortfolioPayload({
      requestedPortfolioId: "all",
      portfolios,
      defaultPortfolioId: "all",
      buckets,
      quotesBySymbol: tickedQuotes,
      fxUsdToSgd: "1.30",
      baseCurrency: "SGD",
      now: new Date("2026-12-01T12:06:00.000Z"),
    });
    expect(ticked.contentHash).not.toBe(payload.contentHash);
  });
});
