import type { Metadata } from "next";
import { connection } from "next/server";
import { HoldingsView } from "@/components/holdings/holdings-view";
import { PageHeader } from "@/components/ui/page-header";
import { getHoldingsPageSnapshot } from "@/lib/services/holdings";

export const metadata: Metadata = { title: "Holdings" };

export default async function HoldingsPage({
  searchParams,
}: {
  searchParams: Promise<{ portfolio?: string }>;
}) {
  await connection();
  const [snapshot, resolvedParams] = await Promise.all([
    getHoldingsPageSnapshot({ cacheOnly: true }),
    searchParams,
  ]);
  const renderedAt = new Date().toISOString();
  const requestedPortfolio = resolvedParams.portfolio?.trim();
  const initialSelectedPortfolioId =
    requestedPortfolio &&
    (requestedPortfolio === "all" ||
      snapshot.portfolios.some(
        (p) => p.type === "holdings" && p.id === requestedPortfolio,
      ))
      ? requestedPortfolio
      : snapshot.defaultPortfolioId;

  return (
    <>
      <PageHeader
        title="Holdings"
        subtitle="Open and closed FIFO positions in native currency and SGD."
      />
      <HoldingsView
        portfolios={snapshot.portfolios}
        defaultPortfolioId={snapshot.defaultPortfolioId}
        initialPortfolioId={initialSelectedPortfolioId}
        initialHoldingsSort={snapshot.holdingsSort}
        buckets={snapshot.buckets}
        initialQuotes={snapshot.initialQuotes}
        initialFxUsdToSgd={snapshot.initialFxUsdToSgd}
        initialMarket={snapshot.initialMarket}
        baseCurrency={snapshot.baseCurrency}
        renderedAt={renderedAt}
      />
    </>
  );
}
