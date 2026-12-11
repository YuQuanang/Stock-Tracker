# Kestrel

A single-user, multi-currency (`SGD` / `USD`) stock and ETF portfolio tracker for US markets, SGX equities (`.SI`), UK UCITS ETFs (LSE `.L`), and crypto — built with Next.js 16, Drizzle ORM on Turso (libSQL / SQLite), `decimal.js`, and a native Capacitor 8 Android app + 4-wide Home Screen Portfolio Widget.

---

## Core Features

### 1. Multi-Currency FIFO Ledger & Holdings (`/holdings`, `/holdings/[symbol]`, `/transactions`)
- **Exact Decimal FIFO Accounting:** Evaluates open lots, closed trades, cost basis, brokerage fees, `Sell All` actions, and stock splits (`corporate_action`) chronologically per portfolio using `decimal.js` stored as exact decimal strings.
- **Multi-Market Coverage:** Supports US equities/ETFs, SGX stocks/REITs (`.SI`), UK UCITS ETFs on LSE (`.L`), and cryptocurrencies with automatic symbol resolution, market-hours awareness, and live US **Pre-market** / **After-hours** price and change tracking alongside the previous day's regular closing change.
- **Dual-Currency Valuation (`SGD` & `USD`):** Stores native trade prices alongside historical purchase-date `USD/SGD` exchange rates so every position, trade, and portfolio summary can be inspected in `SGD` or `USD`.
- **Direct Holding Adjustments & Portfolio Management:** Create, rename, or delete portfolios, choose a default portfolio, set manual price/delisted overrides, migrate retired SGX tickers, or adjust open share counts and average cost directly.
- **Instrument Detail View (`/holdings/[symbol]`):** Interactive historical price chart (`1D`–`MAX`) with trade markers, fundamentals (52-week range, market cap, P/E, dividend yield, beta, volume, sector/industry), and **Open Lots**, **Closed Trades**, **Dividends**, and **Transactions** tabs.

### 2. Automatic After-Tax Dividend Tracking
- **Historical & Live Sync:** Discovers dividend payouts (`events=div`) based on split-adjusted FIFO shares held prior to each `exDate`.
- **Withholding Tax Rules:** Applies **0% tax** on SGX (`.SI` / `SGD`) distributions and **30% withholding tax** on US (`USD`) distributions.
- **Return Attribution:** Net after-tax dividends flow into **Dividends Received**, **Total Return**, **Profit Summary**, and **XIRR** without duplicating manual dividend entries.

### 3. Benchmark Comparison & Risk Analytics (`/benchmarks`)
- **Total-Return Benchmarks (`SGD` / `USD`):** Compares portfolio performance against dividend-reinvested (`adj_close`) benchmarks (`VOO`, `ES3.SI`, `ONEQ`, `DIA`, plus custom tickers) aligned daily to `SGD` or `USD`.
- **Same-Cash-Flow Simulation & Period Returns:** Replays exact historical portfolio cash flows into each benchmark to compare ending value, dollar profit, and annualized `XIRR`, alongside Time-Weighted Returns (`TWR`) across `1D`, `1W`, `1M`, `3M`, `6M`, `YTD`, `1Y`, `3Y`, `5Y`, and `ALL`.
- **Risk & Attribution Metrics:** Computes realized P&L, unrealized P&L, net dividends, brokerage fees, timing spread (`XIRR − TWR`), annualized volatility, Sharpe ratio, CAPM beta, alpha, correlation, and max drawdown.

### 4. Dashboard, Watchlist & CSV Import / Export
- **Dashboard (`/dashboard`):** Portfolio valuation vs. net invested capital timeline, allocation breakdowns (**Instrument**, **Asset Class**, **Sector**, **Currency**, **Region**), daily/all-time movers, and data-quality diagnostics.
- **Watchlist & Paper Simulator (`/watchlist`):** Unified ticker search/add bar, batch quote polling, sparklines, 52-week range bars, price alerts, and historical "what-if" paper trade simulations against benchmarks.
- **Lossless CSV & JSON Backups (`/import-export`):** Byte-accurate My Stocks Portfolio (MSP) CSV import/export with duplicate handling (`skip`, `replace`, `append`), one-click import undo, and full JSON backups.

### 5. Instant SWR App Cache & Persistent Authentication
- **Stale-While-Revalidate (`SWR`) Client Cache:** Combines a Service Worker (`public/sw.js`) and client snapshot store (`lib/client/snapshot-cache.ts` backed by in-memory state, `localStorage`, and `IndexedDB`) so cold launches and bottom-bar tab switches render the last known portfolio state immediately (`0ms` zero-skeleton tab transitions) while revalidating live Turso data and quotes in the background. Any ledger/settings mutation invalidates stale caches immediately, and signing out wipes all local and Service Worker caches.
- **Persistent Sessions & Widget Tokens (`/login`):** Scrypt password verification (`APP_PASSWORD_HASH`), DB-backed login rate limiting, `400-day` `HttpOnly` session cookies with automatic `7-day` sliding renewal, and isolated read-only `widget:read` bearer tokens (`lib/auth/widget-token.ts`).

---

## Android App & Home Screen Widget (`android/`)

Kestrel includes a native Android wrapper (`app.kestrel.folio`, Capacitor 8) connected directly to your deployed Next.js + Turso backend:

- **Mobile-Native Shell:** Constant `48px` always-minimised top bar (Kestrel wordmark + live `US · SGX` market pill), thumb-reachable bottom tab bar, hardware back-gesture support, and native window-inset handling so software keyboards never shift or clip sheet/search layouts.
- **4-Wide Home Screen Portfolio Widget (`4×3` default, resizable):**
  - **Header:** Portfolio label with inline `Pre-market` / `After-hours` pill during closed regular hours (configured in **Settings → Home Screen Widget Portfolio**; tapping the label or session badges opens that exact portfolio on `/holdings`), larger `27sp` portfolio market value + `Total` `GainBadge` on the left (tapping the total value/change area toggles privacy masking to `••••••`), stacked `Close` (or `Day`) and `Pre-market` / `After-hours` pills on the right, last-synced timestamp, and a `36dp` manual refresh button (`↻`).
  - **Instant `< 16ms` Interactions:** Uses Android 12+ (`API 31+`) `RemoteViews.RemoteCollectionItems` and `FLAG_RECEIVER_FOREGROUND` broadcasts to update headers and rows atomically in a single frame, with pre-cached multi-portfolio snapshots (`snapshotsByPortfolio`) so switching the widget portfolio in Settings updates the home screen in `0ms` offline.
  - **Smart Sorting & Mode Toggle:** Tapping `TOTAL ⇄` / `DAILY ⇄` (and `PRE ⇄` / `AFTER ⇄` during US extended hours) cycles Column 4 between Total Unrealized P&L, Daily/Last-Close Change, and live Extended-Hours Change & Price. At default sort, holdings automatically order **highest → lowest** by the active column's dollar change normalized to base currency. Tapping `VALUE / COST` or `SH / PRICE` cycles `default → ↑ → ↓ → default`.
  - **Zero Idle Battery Drain:** Passive `AppWidgetProvider` sitting at `0%` CPU at rest, refreshed once per hour via OS-batched `WorkManager` (`requiresBatteryNotLow`) with `contentHash` short-circuiting when quotes are unchanged.

### Build Android APKs

1. **Local Emulator Debug APK** (defaults to `http://10.0.2.2:3000` when `CAPACITOR_SERVER_URL` is unset):
   ```bash
   CAPACITOR_SERVER_URL=http://10.0.2.2:3000 npm run android:apk
   ```
   Output: `dist/kestrel-debug.apk`

2. **Signed Production APK** (connected to your live Vercel URL in `.env.local`):
   ```bash
   # Ensure CAPACITOR_SERVER_URL=https://<your-deployment>.vercel.app in .env.local
   npm run android:apk:release
   ```
   Output: `dist/kestrel-release.apk`

---

## Tech Stack

- **Web & API:** Next.js 16 (App Router, React 19, TypeScript)
- **Database:** Drizzle ORM + **Turso (`@libsql/client` / SQLite)** in production; embedded `.data/kestrel.db` fallback for local dev
- **Mobile & Widget:** Capacitor 8 Android (`Java`, `AppWidgetProvider`, `RemoteCollectionItems`, `WorkManager`)
- **Financial Engine & Validation:** `decimal.js`, Zod
- **Charts & Styling:** TradingView Lightweight Charts, Tailwind CSS v4, Framer Motion
- **Testing:** Vitest (`25` test suites / `142` unit & integration tests)

---

## Quick Start

### 1. Install dependencies & configure `.env.local`

```bash
npm install
cp .env.example .env.local
npm run hash-password
openssl rand -base64 48
```

Populate `.env.local` (leave `TURSO_DATABASE_URL` empty to use local `.data/kestrel.db`, or set your hosted Turso URL and token).

### 2. Run database migrations & start the dev server

```bash
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Environment Variables

| Variable | Required | Description |
| :--- | :--- | :--- |
| `TURSO_DATABASE_URL` | Production | Turso libSQL URL (`libsql://<db>-<org>.turso.io`). Leave empty locally to use `.data/kestrel.db`. |
| `TURSO_AUTH_TOKEN` | Production | Turso auth token for remote `libsql://` / `https://` databases. |
| `APP_PASSWORD_HASH` | Yes* | Scrypt password hash generated via `npm run hash-password`. |
| `APP_PASSWORD` | Dev only* | Plain-text fallback password for local dev (ignored when `APP_PASSWORD_HASH` is set). |
| `SESSION_SECRET` | Production | Random signing secret (`>= 32` characters) for session and widget tokens. |
| `FINNHUB_API_KEY` | Optional | Optional Finnhub API key used as a fallback US quote provider. |
| `CAPACITOR_SERVER_URL` | Optional (APK) | Backend URL loaded by the Android APK & widget (e.g. `https://kestrel-tracker.vercel.app`). |

*\*Provide either `APP_PASSWORD_HASH` or `APP_PASSWORD`.*

---

## Deploying to Vercel

1. Create a Turso database and apply migrations with `npm run db:migrate`.
2. Configure `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `APP_PASSWORD_HASH`, `SESSION_SECRET`, and optional `FINNHUB_API_KEY` in **Vercel → Project Settings → Environment Variables**.
3. Deploy — `vercel.json` pins execution to Singapore (`sin1`) close to Turso (`ap-southeast-1`), and `next.config.ts` configures security headers and externalizes `@libsql/client`.

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production Next.js bundle |
| `npm run start` | Start the production Next.js server |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint across the repository |
| `npm test` | Run all Vitest unit and integration suites |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run db:generate` | Generate Drizzle SQLite migrations into `db/migrations-sqlite/` |
| `npm run db:migrate` | Apply SQLite/Turso migrations |
| `npm run hash-password` | Generate a scrypt `APP_PASSWORD_HASH` |
| `npm run android:sync` | Sync `CAPACITOR_SERVER_URL` and mobile shell into `android/` |
| `npm run android:apk` | Build debug Android APK (`dist/kestrel-debug.apk`) |
| `npm run android:apk:release` | Build signed release Android APK (`dist/kestrel-release.apk`) |

---

## Directory Layout

- `app/(app)/` — Authenticated routes (`dashboard`, `holdings`, `holdings/[symbol]`, `transactions`, `watchlist`, `benchmarks`, `import-export`, `settings`) with cache-aware `loading.tsx` boundaries
- `app/login/` & `app/api/` — Login gate and API endpoints (`analytics`, `auth`, `corporate-actions`, `holdings`, `import-export`, `instruments`, `market`, `portfolios`, `quotes`, `settings`, `transactions`, `watchlist`, `watchlists`, `widget`)
- `android/` — Capacitor 8 Android project and native Home Screen Widget (`app/src/main/java/app/kestrel/folio/widget/`)
- `components/` — Feature views, Lightweight Charts components, modal sheets, and responsive shell (`Sidebar`, `MobileTabBar`, `NativeBridge`)
- `db/` — Drizzle SQLite schema (`db/schema.ts`), Turso client (`db/client.ts`), and migrations (`db/migrations-sqlite/`)
- `hooks/` — Client hooks (`useQuotesPoll`, `useVisibilityRefresh`, `useVirtualKeyboard`, `usePriceFlash`)
- `lib/auth/` — Session cookies (`session.ts`), widget bearer tokens (`widget-token.ts`), scrypt hashing, and rate limiting
- `lib/client/` — Client SWR snapshot cache (`snapshot-cache.ts`) and native file-export helpers
- `lib/finance/` — Pure `decimal.js` engine (`fifo.ts`, `twr.ts`, `xirr.ts`, `timeline.ts`, `drawdown.ts`, `risk-metrics.ts`)
- `lib/market-data/` — Yahoo Finance, SGX, LSE, crypto, and Frankfurter FX providers, market-hours logic, and caches
- `lib/services/` — Server domain services (`analytics`, `csv-import-export`, `dividends`, `fx-sgd`, `holdings`, `ledger`, `settings`, `symbol-ledgers`, `watchlist`, `widget`)
- `public/sw.js` & `mobile-shell/` — Production Service Worker and Capacitor offline retry shell
- `scripts/` & `tests/` — Build/migration CLI scripts and Vitest suite *(Note: root `AGENTS.md` is auto-maintained by Next.js 16 `next dev`)*
