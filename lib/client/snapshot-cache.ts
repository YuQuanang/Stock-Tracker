"use client";

import { useEffect, useState } from "react";

/**
 * Client-side Stale-While-Revalidate (SWR) snapshot store for Kestrel.
 *
 * Architecture:
 * 1. Synchronous in-memory `Map` for `0ms` zero-skeleton tab switches.
 * 2. Bounded `localStorage` mirror (`<= 180 KB` per view) so cold-start reads
 *    resolve synchronously on Frame 1 before async IndexedDB opens.
 * 3. `IndexedDB` (`kestrel-swr-v1`) durable store supporting arbitrarily large
 *    multi-year analytics timelines without storage quota failures.
 * 4. Instant invalidation on any ledger/portfolio/watchlist/settings mutation
 *    (purging Service Worker HTML cache + marking snapshots dirty + notifying
 *    the native Android Home Screen Widget when holdings/settings change).
 */

export type SnapshotCacheKey =
  | "dashboard"
  | "holdings"
  | "watchlist"
  | "benchmarks";

export interface CachedSnapshotEnvelope<T> {
  key: SnapshotCacheKey;
  data: T;
  savedAtMs: number;
  dirty: boolean;
}

const IDB_NAME = "kestrel-swr-v1";
const IDB_VERSION = 1;
const IDB_STORE = "snapshots";
const LS_PREFIX = "kestrel:swr:v1:";
const MAX_LOCAL_STORAGE_CHARS = 180_000;

export const PAGE_SW_CACHE_NAME = "kestrel-pages-v1";
export const STATIC_SW_CACHE_PREFIX = "kestrel-static-";

const memoryStore = new Map<SnapshotCacheKey, CachedSnapshotEnvelope<unknown>>();
const hydratedFromLocalStorage = new Set<SnapshotCacheKey>();
const pendingPersistHandles = new Map<SnapshotCacheKey, number>();
let idbPrimePromise: Promise<void> | null = null;
let clientAppHydrated = false;

function cancelPendingPersist(key: SnapshotCacheKey): void {
  const handle = pendingPersistHandles.get(key);
  if (handle === undefined) {
    return;
  }
  pendingPersistHandles.delete(key);
  if (isBrowser() && typeof window.cancelIdleCallback === "function") {
    try {
      window.cancelIdleCallback(handle);
    } catch {
      // Ignore cancel errors
    }
  }
}

function flushEnvelopeToStorage<T>(
  key: SnapshotCacheKey,
  envelope: CachedSnapshotEnvelope<T>,
): void {
  const latest = memoryStore.get(key);
  if (latest && (latest.dirty || latest.savedAtMs > envelope.savedAtMs)) {
    return;
  }

  try {
    const serialized = JSON.stringify(envelope);
    if (serialized.length <= MAX_LOCAL_STORAGE_CHARS) {
      window.localStorage?.setItem(`${LS_PREFIX}${key}`, serialized);
    } else {
      window.localStorage?.removeItem(`${LS_PREFIX}${key}`);
    }
  } catch {
    // Quota exceeded or disabled storage; IndexedDB below still persists.
  }

  void (async () => {
    const db = await openSnapshotDb();
    if (!db) {
      return;
    }
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(envelope);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // Ignore IDB write failures in restricted environments.
    } finally {
      db.close();
    }
  })();
}

export function markClientAppHydrated(): void {
  clientAppHydrated = true;
}

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function parseEnvelope<T>(
  raw: string | null,
  expectedKey: SnapshotCacheKey,
): CachedSnapshotEnvelope<T> | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CachedSnapshotEnvelope<T>> | null;
    if (
      !parsed ||
      parsed.key !== expectedKey ||
      parsed.data === undefined ||
      parsed.data === null ||
      typeof parsed.savedAtMs !== "number"
    ) {
      return null;
    }
    return {
      key: expectedKey,
      data: parsed.data,
      savedAtMs: parsed.savedAtMs,
      dirty: Boolean(parsed.dirty),
    };
  } catch {
    return null;
  }
}

function hydrateKeyFromLocalStorage<T>(
  key: SnapshotCacheKey,
): CachedSnapshotEnvelope<T> | null {
  if (!isBrowser() || hydratedFromLocalStorage.has(key)) {
    return (memoryStore.get(key) as CachedSnapshotEnvelope<T> | undefined) ?? null;
  }
  hydratedFromLocalStorage.add(key);
  try {
    const raw = window.localStorage?.getItem(`${LS_PREFIX}${key}`) ?? null;
    const parsed = parseEnvelope<T>(raw, key);
    if (parsed) {
      const existing = memoryStore.get(key);
      if (!existing || parsed.savedAtMs >= existing.savedAtMs) {
        memoryStore.set(key, parsed);
      }
      return (memoryStore.get(key) as CachedSnapshotEnvelope<T>) ?? parsed;
    }
  } catch {
    // Ignore private-mode or storage security errors.
  }
  return (memoryStore.get(key) as CachedSnapshotEnvelope<T> | undefined) ?? null;
}

function openSnapshotDb(): Promise<IDBDatabase | null> {
  if (!isBrowser() || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Warms the synchronous `memoryStore` from `IndexedDB` once at app startup so
 * even large snapshots (> 180 KB) are available in `0ms` on tab switches.
 */
export function primeSnapshotCache(): Promise<void> {
  if (!isBrowser()) {
    return Promise.resolve();
  }
  if (idbPrimePromise) {
    return idbPrimePromise;
  }
  idbPrimePromise = (async () => {
    const db = await openSnapshotDb();
    if (!db) {
      return;
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result)
            ? (req.result as CachedSnapshotEnvelope<unknown>[])
            : [];
          for (const row of rows) {
            if (!row || typeof row.key !== "string" || row.data == null) {
              continue;
            }
            const existing = memoryStore.get(row.key);
            if (!existing || row.savedAtMs > existing.savedAtMs) {
              memoryStore.set(row.key, row);
            }
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  })();
  return idbPrimePromise;
}

/**
 * Synchronous `0ms` read used by route `loading.tsx` boundaries to render the
 * last known view immediately instead of flashing grey skeleton placeholders.
 */
export function getCachedSnapshotSync<T>(key: SnapshotCacheKey): T | null {
  const envelope =
    (memoryStore.get(key) as CachedSnapshotEnvelope<T> | undefined) ??
    hydrateKeyFromLocalStorage<T>(key);
  if (!envelope || envelope.dirty) {
    return null;
  }
  return envelope.data;
}

/**
 * Synchronous envelope read (includes `savedAtMs` and `dirty`).
 */
export function getCachedEnvelopeSync<T>(
  key: SnapshotCacheKey,
): CachedSnapshotEnvelope<T> | null {
  return (
    (memoryStore.get(key) as CachedSnapshotEnvelope<T> | undefined) ??
    hydrateKeyFromLocalStorage<T>(key)
  );
}

/**
 * Async read that checks `memoryStore` / `localStorage` first and falls back to
 * `IndexedDB` if needed.
 */
export async function readCachedSnapshotAsync<T>(
  key: SnapshotCacheKey,
): Promise<CachedSnapshotEnvelope<T> | null> {
  const syncHit = getCachedEnvelopeSync<T>(key);
  if (syncHit) {
    return syncHit;
  }
  await primeSnapshotCache();
  return (memoryStore.get(key) as CachedSnapshotEnvelope<T> | undefined) ?? null;
}

/**
 * Saves a fresh view snapshot to `memoryStore`, `localStorage` (if compact),
 * and `IndexedDB`.
 */
export function saveCachedSnapshot<T>(
  key: SnapshotCacheKey,
  data: T,
  savedAtMs: number = Date.now(),
): void {
  const envelope: CachedSnapshotEnvelope<T> = {
    key,
    data,
    savedAtMs,
    dirty: false,
  };
  memoryStore.set(key, envelope);
  hydratedFromLocalStorage.add(key);

  if (!isBrowser()) {
    return;
  }

  cancelPendingPersist(key);

  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(
      () => {
        pendingPersistHandles.delete(key);
        flushEnvelopeToStorage(key, envelope);
      },
      { timeout: 500 },
    );
    pendingPersistHandles.set(key, handle);
    return;
  }

  flushEnvelopeToStorage(key, envelope);
}

function purgeServiceWorkerCaches(mode: "pages" | "all"): void {
  if (!isBrowser()) {
    return;
  }

  if ("caches" in window) {
    void window.caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((name) =>
              mode === "all"
                ? name === PAGE_SW_CACHE_NAME ||
                  name.startsWith(STATIC_SW_CACHE_PREFIX) ||
                  name.startsWith("folio-static-")
                : name === PAGE_SW_CACHE_NAME,
            )
            .map((name) => window.caches.delete(name)),
        ),
      )
      .catch(() => {});
  }

  try {
    const messageType = mode === "all" ? "PURGE_ALL" : "PURGE_PAGES";
    navigator.serviceWorker?.controller?.postMessage({ type: messageType });
  } catch {
    // Ignore if SW is not active.
  }
}

/**
 * Marks cached view snapshots dirty and purges Service Worker HTML page caches
 * immediately when the user mutates transactions, portfolios, holdings,
 * watchlists, corporate actions, imports, or settings.
 *
 * When `syncWidget` is true (default), also triggers an immediate background
 * sync of the Android Home Screen Widget so widget numbers/settings update too.
 */
export function invalidateClientCaches(options?: {
  keys?: SnapshotCacheKey[];
  syncWidget?: boolean;
}): void {
  const targetKeys: SnapshotCacheKey[] = options?.keys ?? [
    "dashboard",
    "holdings",
    "watchlist",
    "benchmarks",
  ];
  const syncWidget = options?.syncWidget ?? true;

  for (const key of targetKeys) {
    cancelPendingPersist(key);
    const existing = memoryStore.get(key);
    if (existing) {
      memoryStore.set(key, { ...existing, dirty: true });
    }
    if (isBrowser()) {
      try {
        window.localStorage?.removeItem(`${LS_PREFIX}${key}`);
      } catch {
        // Ignore storage errors
      }
    }
  }

  if (!isBrowser()) {
    return;
  }

  void (async () => {
    const db = await openSnapshotDb();
    if (!db) {
      return;
    }
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        for (const key of targetKeys) {
          store.delete(key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // Ignore IDB delete errors
    } finally {
      db.close();
    }
  })();

  purgeServiceWorkerCaches("pages");

  window.dispatchEvent(
    new CustomEvent("kestrel:ledger-mutated", {
      detail: { keys: targetKeys },
    }),
  );

  if (syncWidget) {
    window.dispatchEvent(new Event("kestrel:widget-refresh"));
  }
}

/**
 * Completely wipes in-memory, `localStorage`, `IndexedDB`, and Service Worker
 * caches on Sign out, and clears Android widget credentials.
 */
export async function clearAllClientCachesOnLogout(): Promise<void> {
  for (const key of [...pendingPersistHandles.keys()]) {
    cancelPendingPersist(key);
  }
  memoryStore.clear();
  hydratedFromLocalStorage.clear();
  idbPrimePromise = null;

  if (!isBrowser()) {
    return;
  }

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(LS_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }

  purgeServiceWorkerCaches("all");
  window.dispatchEvent(new Event("kestrel:widget-logout"));

  const db = await openSnapshotDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // Ignore IDB clear errors
    } finally {
      db.close();
    }
  }
}

/**
 * Hydration-safe hook for route `loading.tsx` boundaries:
 * - On client-side tab switches (after initial hydration), returns the cached
 *   snapshot synchronously on Frame 1 (`0ms`) so skeletons never flash.
 * - On an initial server-streamed fallback, matches SSR (`null`) during
 *   hydration and upgrades from `localStorage` / `IndexedDB` immediately after.
 */
export function useInstantCachedSnapshot<T>(key: SnapshotCacheKey): T | null {
  const [cached, setCached] = useState<T | null>(() =>
    clientAppHydrated ? getCachedSnapshotSync<T>(key) : null,
  );

  useEffect(() => {
    clientAppHydrated = true;
    if (cached !== null) {
      return;
    }
    let cancelled = false;
    void readCachedSnapshotAsync<T>(key).then((envelope) => {
      if (!cancelled && envelope && !envelope.dirty) {
        setCached(envelope.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [key, cached]);

  return cached;
}

/**
 * Test-only reset helper for unit tests.
 */
export function __resetSnapshotCacheForTests(): void {
  memoryStore.clear();
  hydratedFromLocalStorage.clear();
  idbPrimePromise = null;
  clientAppHydrated = false;
}
