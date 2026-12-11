let lightweightChartsPromise: Promise<typeof import("lightweight-charts")> | null =
  null;

/**
 * Lazily loads TradingView Lightweight Charts on the client and caches the
 * resolved module promise across all charts on the page. Keeps the heavy
 * canvas engine out of the initial route bundle without delaying SSR markup
 * or causing skeleton flashes on chart headers and comparison tables.
 */
export function loadLightweightCharts(): Promise<
  typeof import("lightweight-charts")
> {
  if (!lightweightChartsPromise) {
    lightweightChartsPromise = import("lightweight-charts");
  }
  return lightweightChartsPromise;
}
