# Kestrel

A single-user, multi-currency (`SGD` / `USD`) stock and ETF portfolio tracker for US markets, SGX equities (`.SI`), UK UCITS ETFs on LSE (`.L`), and crypto. Built with Next.js 16, Drizzle ORM on Turso (libSQL / SQLite), `decimal.js`, and a native Capacitor 8 Android app with a 4-wide home screen portfolio widget.

## Features

### Ledger, Holdings & Stock Detail (`/holdings`, `/holdings/[symbol]`, `/transactions`)
- Chronological FIFO lot accounting using `decimal.js` (stored as exact decimal strings) across buys, sells, `Sell All` exits, brokerage fees, and stock splits (`corporate_action`).
- Dual-currency valuation (`SGD` and `USD`) backed by trade-date `USD/SGD` FX rates, so every lot, trade, and portfolio summary converts accurately between currencies.
- US extended-hours tracking showing live **Pre-market** and **After-hours** prices and changes alongside the previous regular-session close.
- Portfolio management (create, rename, delete, default portfolio), manual price/delisted overrides, SGX ticker migrations, and direct open-share / average-cost adjustments.
- Instrument detail pages with interactive `1D` to `MAX` price charts, trade markers, fundamentals (52-week range, market cap, P/E, dividend yield, beta, volume, sector), and tabbed Open Lots, Closed Trades, Dividends, and Transactions views.

### Automatic After-Tax Dividends
- Discovers historical and live payouts (`events=div`) against split-adjusted FIFO share counts held before each `exDate`.
- Applies `0%` withholding tax on SGX (`.SI` / `SGD`) distributions and `30%` withholding tax on US (`USD`) distributions.
- Rolls net after-tax dividends into Dividends Received, Total Return, Profit Summary, and XIRR without duplicating manual dividend rows.

### Benchmarks & Risk Analytics (`/benchmarks`)
- Compares portfolio performance against total-return (`adj_close`) benchmarks (`VOO`, `ES3.SI`, `ONEQ`, `DIA`, plus custom tickers) aligned daily to `SGD` or `USD`.
- Replays exact portfolio cash flows into each benchmark to compare ending value, dollar profit, and annualized `XIRR`, alongside Time-Weighted Returns (`TWR`) from `1D` through `ALL`.
- Calculates realized/unrealized P&L, net dividends, brokerage fees, timing effect (`XIRR - TWR`), annualized volatility, Sharpe ratio, CAPM beta, alpha, correlation, and underwater drawdowns.

### Dashboard, Watchlist & Import/Export (`/dashboard`, `/watchlist`, `/import-export`)
- Dashboard with portfolio value vs. net cash invested timelines, allocation breakdowns (Instrument, Asset Class, Sector, Currency, Region), daily/all-time movers, and data-quality checks.
- Watchlist with unified ticker search, batch quote polling, sparklines, 52-week range bars, price alerts, and historical paper-trade simulation against benchmarks.
- Lossless My Stocks Portfolio (MSP) CSV round-trip import and export with duplicate handling (`skip`, `replace`, `append`), one-click import undo, and full JSON backups.

### Caching, Performance & Auth
- Service Worker (`public/sw.js`) paired with an SWR client snapshot cache (`lib/client/snapshot-cache.ts` over memory, `localStorage`, and `IndexedDB`) so cold starts and tab switches render immediately while revalidating live data in the background. Mutations invalidate affected caches, and signing out clears all local and Service Worker caches.
- Performance tuning across web and mobile: lazy-loaded TradingView `lightweight-charts` chunks (`lib/charts/load-lightweight-charts.ts`), off-main-thread idle cache writes (`requestIdleCallback`), shallow-equality quote polling (`hooks/use-quotes-poll.ts`), deferred search filtering (`useDeferredValue`), `content-visibility: auto` on mobile list cards, and GPU-composited animations.
- Single-user scrypt password login (`/login`) with DB-backed rate limiting, `400-day` `HttpOnly` session cookies (`7-day` sliding renewal), and isolated read-only `widget:read` bearer tokens (`lib/auth/widget-token.ts`).

## Android App & Home Screen Widget (`android/`)

Kestrel ships a native Capacitor 8 Android shell (`app.kestrel.folio`) backed by your deployed Next.js + Turso instance:

- **Mobile Shell:** Fixed `48px` minimised top bar (Kestrel logo + `US · SGX` market status pill), bottom tab bar with spring active indicator, hardware back-gesture handling, native keyboard inset handling, and clean WebView scrolling (no overscroll glow or scrollbar clutter).
- **4-Wide Home Screen Portfolio Widget (`4×3` default, resizable):**
  - **Header:** Displays the configured portfolio name (chosen in **Settings → Home Screen Widget Portfolio**) with an inline `Pre-market` or `After-hours` pill outside regular US hours, a large `26sp` portfolio value with `Total` P&L underneath, a side-by-side `Last Close | After-hours` (or `Pre-market`) metric card that collapses to a single `Today` tile during regular hours, a compact sync timestamp, a small privacy hide button to mask total value and total P&L to `••••••`, and a `36dp` refresh button. Tapping the portfolio name, total value, or session card opens that portfolio directly in `/holdings`.
  - **Instant Updates & Passive Battery Profile:** Uses Android 12+ (`API 31+`) `RemoteViews.RemoteCollectionItems` and foreground broadcasts for single-frame updates, pre-cached multi-portfolio snapshots (`snapshotsByPortfolio`) for instant offline switching from Settings, and hourly OS-batched `WorkManager` refreshes (`requiresBatteryNotLow`) with `contentHash` short-circuiting so the widget sits at `0%` CPU while idle.
  - **Interactive Columns:** Tap `TOTAL ⇄` / `DAILY ⇄` (plus `PRE ⇄` / `AFTER ⇄` during US extended hours) to switch Column 4; default sort orders holdings highest to lowest by the active column's dollar change in base currency. Tap `VALUE / COST` or `SH / PRICE` to cycle `default → asc → desc`.

### Building APKs

1. **Signed Production APK** (uses `CAPACITOR_SERVER_URL` from `.env.local`):

   ```bash
   # Ensure CAPACITOR_SERVER_URL=https://<your-deployment>.vercel.app in .env.local
   npm run android:apk:release
   ```
   Output: `dist/kestrel-release.apk`

2. **Local Emulator Debug APK** (defaults to `http://10.0.2.2:3000` when `CAPACITOR_SERVER_URL` is unset):
   ```bash
   CAPACITOR_SERVER_URL=http://10.0.2.2:3000 npm run android:apk
   ```
   Output: `dist/kestrel-debug.apk`

## Tech Stack

- **Web & API:** Next.js 16 (App Router, React 19, TypeScript)
- **Database:** Drizzle ORM + Turso (`@libsql/client` / SQLite), with local `.data/kestrel.db` fallback in development
- **Mobile & Widget:** Capacitor 8 Android (`Java`, `AppWidgetProvider`, `RemoteCollectionItems`, `WorkManager`)
- **Finance & Validation:** `decimal.js`, Zod
- **Charts & UI:** TradingView Lightweight Charts, Tailwind CSS v4, Framer Motion
- **Testing:** Vitest (`25` suites, `142` unit and integration tests)

## Quick Start

1. Install dependencies and configure `.env.local`:
   ```bash
   npm install
   cp .env.example .env.local
   npm run hash-password
   openssl rand -base64 48
   ```
   Leave `TURSO_DATABASE_URL` empty to use local `.data/kestrel.db`, or supply your hosted Turso URL and token.

2. Apply database migrations and start the dev server:
   ```bash
   npm run db:migrate
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Environment Variables

| Variable | Required | Description |
| :--- | :--- | :--- |
| `TURSO_DATABASE_URL` | Production | Turso libSQL URL (`libsql://<db>-<org>.turso.io`). Leave empty locally to use `.data/kestrel.db`. |
| `TURSO_AUTH_TOKEN` | Production | Turso auth token for remote `libsql://` / `https://` databases. |
| `APP_PASSWORD_HASH` | Yes* | Scrypt password hash generated with `npm run hash-password`. |
| `APP_PASSWORD` | Dev only* | Plain-text fallback password for local dev (ignored when `APP_PASSWORD_HASH` is set). |
| `SESSION_SECRET` | Production | Random signing secret (`>= 32` chars) for session cookies and widget tokens. |
| `FINNHUB_API_KEY` | Optional | Fallback Finnhub API key for US stock quotes. |
| `CAPACITOR_SERVER_URL` | Optional (APK) | Backend URL loaded by the Android APK and widget (e.g. `https://kestrel-tracker.vercel.app`). |

_\*Provide either `APP_PASSWORD_HASH` or `APP_PASSWORD`._

## Deploying to Vercel

1. Create a Turso database and run `npm run db:migrate`.
2. Add `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `APP_PASSWORD_HASH`, `SESSION_SECRET`, and optional `FINNHUB_API_KEY` under **Vercel → Project Settings → Environment Variables**.
3. Deploy. `vercel.json` pins execution to Singapore (`sin1`) near Turso (`ap-southeast-1`), and `next.config.ts` sets security headers and externalizes `@libsql/client`.

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production Next.js bundle |
| `npm run start` | Start the production Next.js server |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint across the repository |
| `npm test` | Run all Vitest unit and integration tests |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run db:generate` | Generate Drizzle SQLite migrations into `db/migrations-sqlite/` |
| `npm run db:migrate` | Apply SQLite/Turso migrations |
| `npm run hash-password` | Generate a scrypt `APP_PASSWORD_HASH` |
| `npm run android:sync` | Sync `CAPACITOR_SERVER_URL` and mobile shell assets into `android/` |
| `npm run android:apk` | Build debug Android APK (`dist/kestrel-debug.apk`) |
| `npm run android:apk:release` | Build signed release Android APK (`dist/kestrel-release.apk`) |

## Project Structure

- `app/(app)/`: Authenticated routes (`dashboard`, `holdings`, `holdings/[symbol]`, `transactions`, `watchlist`, `benchmarks`, `import-export`, `settings`) with cache-aware `loading.tsx` boundaries
- `app/login/` & `app/api/`: Login page and API routes (`analytics`, `auth`, `corporate-actions`, `holdings`, `import-export`, `instruments`, `market`, `portfolios`, `quotes`, `settings`, `transactions`, `watchlist`, `watchlists`, `widget`)
- `proxy.ts`: Next.js 16 authentication, CSRF origin check, and security/cache-header proxy
- `android/`: Capacitor 8 Android wrapper and native Home Screen Widget (`app/src/main/java/app/kestrel/folio/`)
- `components/`: Feature views, Lightweight Charts components, modal sheets, and responsive shell (`Sidebar`, `MobileTabBar`, `NativeBridge`)
- `db/`: Drizzle SQLite schema (`db/schema.ts`), Turso client (`db/client.ts`), and migrations (`db/migrations-sqlite/`)
- `hooks/`: Client hooks (`useQuotesPoll`, `useVisibilityRefresh`, `useVirtualKeyboard`, `usePriceFlash`)
- `lib/`: Core logic split by domain (`auth`, `benchmarks`, `charts`, `client`, `csv`, `finance`, `holdings`, `market-data`, `services`, `transactions`, `watchlist`)
- `public/sw.js` & `mobile-shell/`: Service Worker and Capacitor offline retry shell
- `scripts/` & `tests/`: Build/CLI utilities and Vitest test suite
