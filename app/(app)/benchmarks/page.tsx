import type { Metadata } from "next";
import { connection } from "next/server";
import { BenchmarksView } from "@/components/benchmarks/benchmarks-view";
import { PageHeader } from "@/components/ui/page-header";
import { computePortfolioAnalytics } from "@/lib/services/analytics";

export const metadata: Metadata = { title: "Benchmarks" };

export default async function BenchmarksPage() {
  await connection();
  // Render from DB-cached bars/quotes so the page appears immediately; the view
  // then refreshes live market data in the browser after first paint.
  const initialSnapshot = await computePortfolioAnalytics({
    includeBenchmarks: true,
    includeFundamentals: false,
    cacheOnly: true,
  });
  const renderedAt = new Date().toISOString();

  return (
    <>
      <PageHeader
        title="Benchmarks"
        subtitle="Currency-aligned Time-Weighted Return, same-cash-flow simulations, and CAPM risk metrics."
      />
      <BenchmarksView
        initialSnapshot={initialSnapshot}
        hydrateLiveOnMount={!initialSnapshot.accountHasNoTransactions}
        renderedAt={renderedAt}
      />
    </>
  );
}
