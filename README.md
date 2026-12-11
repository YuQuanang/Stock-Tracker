# Kestrel

A single-user, multi-currency (`SGD` / `USD`) stock and ETF portfolio tracker for US, SGX (`.SI`), UK UCITS (`.L`), and crypto holdings, built with Next.js 16, Turso (SQLite), and a Capacitor 8 Android app with a home screen widget.

## Features

- **Multi-Currency FIFO Ledger:** Tracks buys, sells, fees, splits, and dual-currency (`SGD` / `USD`) valuations using trade-date FX rates, with live US pre-market and after-hours pricing alongside last close.
- **Automatic After-Tax Dividends:** Syncs historical and live payouts (`0%` SGX, `30%` US withholding tax) into total return and XIRR.
- **Benchmarks & Risk Analytics:** Compares portfolio returns against dividend-reinvested benchmarks (`VOO`, `ES3.SI`, `ONEQ`, `DIA`, custom tickers) via same-cash-flow simulations, TWR, XIRR, drawdown, Sharpe, and beta/alpha.
- **Dashboard, Watchlist & Backups:** Includes allocation breakdowns, movers, stock detail charts, a watchlist with alerts and paper-trade simulations, lossless MSP CSV import/export with undo, and JSON backups.
- **Fast Caching & Auth:** Uses a Service Worker + SWR client cache for instant tab switches and cold starts, backed by single-user scrypt password auth with persistent sessions.
- **Android App & Home Screen Widget:** Native Capacitor wrapper with a passive 4-wide widget showing total value, side-by-side `Last Close | After-hours` (or `Today`) changes, a privacy hide button, sortable holdings, and hourly background sync.

## Tech Stack

- **Web:** Next.js 16 (App Router, React 19, TypeScript), Tailwind CSS v4, Framer Motion, TradingView Lightweight Charts
- **Data & Math:** Drizzle ORM, Turso (`@libsql/client` / SQLite, `.data/kestrel.db` locally), `decimal.js`, Zod
- **Mobile:** Capacitor 8 Android (Java `AppWidgetProvider`, `WorkManager`)
- **Tests:** Vitest (`25` suites / `142` tests)

## Quick Start

```bash
npm install
cp .env.example .env.local
npm run hash-password
openssl rand -base64 48
npm run db:migrate
npm run dev
```

Leave `TURSO_DATABASE_URL` empty locally to use `.data/kestrel.db`. Open [http://localhost:3000](http://localhost:3000).

## Environment Variables

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `TURSO_DATABASE_URL` | Production | Turso libSQL URL (empty locally for SQLite) |
| `TURSO_AUTH_TOKEN` | Production | Turso auth token |
| `APP_PASSWORD_HASH` | Yes* | Scrypt hash from `npm run hash-password` |
| `APP_PASSWORD` | Dev only* | Plain-text fallback for local dev |
| `SESSION_SECRET` | Production | Signing secret (`>= 32` chars) for sessions and widget tokens |
| `FINNHUB_API_KEY` | Optional | Fallback US quote provider key |
| `CAPACITOR_SERVER_URL` | Optional | Backend URL embedded in Android APKs |

*\*Set either `APP_PASSWORD_HASH` or `APP_PASSWORD`.*

## Android APK & Deployment

- **Vercel:** Run `npm run db:migrate`, add the production environment variables in Vercel Project Settings, and deploy (`vercel.json` targets `sin1`).
- **Signed Release APK** (uses `CAPACITOR_SERVER_URL` from `.env.local`):
  ```bash
  npm run android:apk:release   # -> dist/kestrel-release.apk
  ```
- **Local Debug APK** (defaults to `http://10.0.2.2:3000`):
  ```bash
  npm run android:apk           # -> dist/kestrel-debug.apk
  ```

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` / `build` / `start` | Run or build the Next.js app |
| `npm run typecheck` / `lint` / `test` | Run TypeScript, ESLint, and Vitest checks |
| `npm run db:generate` / `db:migrate` | Generate or apply Drizzle SQLite migrations |
| `npm run hash-password` | Generate `APP_PASSWORD_HASH` |
| `npm run android:sync` | Sync Capacitor config and offline shell into `android/` |
| `npm run android:apk` / `android:apk:release` | Build debug or signed release Android APK |
