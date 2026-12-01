import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  __resetSnapshotCacheForTests,
  clearAllClientCachesOnLogout,
  getCachedEnvelopeSync,
  getCachedSnapshotSync,
  invalidateClientCaches,
  saveCachedSnapshot,
} from "@/lib/client/snapshot-cache";

class MemoryStorage {
  private readonly data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  clear(): void {
    this.data.clear();
  }
}

/** Minimal browser stub: EventTarget + localStorage (no IndexedDB / CacheStorage). */
function createFakeWindow() {
  const target = new EventTarget();
  return {
    localStorage: new MemoryStorage(),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
}

describe("client SWR snapshot cache", () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const originalWindow = globals.window;
  let fakeWindow: ReturnType<typeof createFakeWindow>;

  beforeAll(() => {
    fakeWindow = createFakeWindow();
    globals.window = fakeWindow;
  });

  afterAll(() => {
    if (originalWindow === undefined) {
      delete globals.window;
    } else {
      globals.window = originalWindow;
    }
  });

  beforeEach(() => {
    fakeWindow.localStorage.clear();
    __resetSnapshotCacheForTests();
  });

  it("returns a saved snapshot synchronously", () => {
    saveCachedSnapshot("holdings", { hello: "world" });
    expect(getCachedSnapshotSync<{ hello: string }>("holdings")).toEqual({
      hello: "world",
    });
  });

  it("rehydrates synchronously from localStorage after a cold start", () => {
    saveCachedSnapshot("dashboard", { total: 123 });
    __resetSnapshotCacheForTests();
    expect(getCachedSnapshotSync<{ total: number }>("dashboard")).toEqual({
      total: 123,
    });
  });

  it("marks snapshots dirty and hides them from instant reads after invalidation", () => {
    saveCachedSnapshot("watchlist", { items: [1] });
    invalidateClientCaches({ keys: ["watchlist"], syncWidget: false });
    expect(getCachedSnapshotSync("watchlist")).toBeNull();
    expect(getCachedEnvelopeSync("watchlist")?.dirty).toBe(true);
  });

  it("only invalidates the requested keys", () => {
    saveCachedSnapshot("watchlist", { a: 1 });
    saveCachedSnapshot("holdings", { b: 2 });
    invalidateClientCaches({ keys: ["watchlist"], syncWidget: false });
    expect(getCachedSnapshotSync("holdings")).toEqual({ b: 2 });
  });

  it("dispatches a widget refresh event unless syncWidget is false", () => {
    let widgetRefreshes = 0;
    const listener = () => {
      widgetRefreshes += 1;
    };
    fakeWindow.addEventListener("kestrel:widget-refresh", listener);
    invalidateClientCaches({ syncWidget: false });
    expect(widgetRefreshes).toBe(0);
    invalidateClientCaches();
    expect(widgetRefreshes).toBe(1);
    fakeWindow.removeEventListener("kestrel:widget-refresh", listener);
  });

  it("wipes every cache and notifies the widget on logout", async () => {
    saveCachedSnapshot("dashboard", { x: 1 });
    saveCachedSnapshot("benchmarks", { y: 2 });
    let loggedOut = 0;
    const listener = () => {
      loggedOut += 1;
    };
    fakeWindow.addEventListener("kestrel:widget-logout", listener);

    await clearAllClientCachesOnLogout();

    expect(getCachedSnapshotSync("dashboard")).toBeNull();
    expect(getCachedSnapshotSync("benchmarks")).toBeNull();
    expect(fakeWindow.localStorage.length).toBe(0);
    expect(loggedOut).toBe(1);
    fakeWindow.removeEventListener("kestrel:widget-logout", listener);
  });
});
