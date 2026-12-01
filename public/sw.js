const STATIC_CACHE = "kestrel-static-v3";
const PAGE_CACHE = "kestrel-pages-v1";

const SWR_APP_EXACT_PATHS = new Set([
  "/dashboard",
  "/holdings",
  "/watchlist",
  "/benchmarks",
  "/transactions",
  "/import-export",
  "/settings",
]);

function isLocalhostOrigin() {
  const host = self.location.hostname;
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "10.0.2.2"
  );
}

function isSwrAppNavigationPath(pathname) {
  if (SWR_APP_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return pathname.startsWith("/holdings/") && pathname.length > "/holdings/".length;
}

function isCacheableHtmlResponse(response) {
  if (!response || response.status !== 200 || response.redirected) {
    return false;
  }
  const contentType = response.headers.get("content-type") || "";
  return contentType.includes("text/html");
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => {
              if (isLocalhostOrigin()) {
                return (
                  key.startsWith("folio-static-") ||
                  key.startsWith("kestrel-static-") ||
                  key.startsWith("kestrel-pages-")
                );
              }
              return (
                key.startsWith("folio-static-") ||
                (key.startsWith("kestrel-static-") && key !== STATIC_CACHE) ||
                (key.startsWith("kestrel-pages-") && key !== PAGE_CACHE)
              );
            })
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() =>
        isLocalhostOrigin()
          ? self.registration.unregister()
          : self.clients.claim(),
      ),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "PURGE_PAGES") {
    event.waitUntil(caches.delete(PAGE_CACHE));
  } else if (type === "PURGE_ALL") {
    event.waitUntil(
      Promise.all([caches.delete(PAGE_CACHE), caches.delete(STATIC_CACHE)]),
    );
  }
});

function isImmutableStaticPath(pathname) {
  return pathname.startsWith("/_next/static/");
}

function isStaticIconAsset(pathname) {
  return (
    pathname === "/favicon.ico" ||
    pathname === "/icon.svg" ||
    pathname === "/icon" ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/icon/") ||
    pathname === "/apple-icon"
  );
}

self.addEventListener("fetch", (event) => {
  if (isLocalhostOrigin()) {
    return;
  }

  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never cache API endpoints, RSC flight sub-requests (handled by client
  // SnapshotCache + Next Router Cache), or authentication pages.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/login" ||
    url.searchParams.has("_rsc")
  ) {
    return;
  }

  // Stale-While-Revalidate for authenticated app HTML cold launches:
  // Serves the last cached app shell & snapshot in < 25ms while refreshing the
  // HTML cache in the background. If the session expired (redirect to /login),
  // purges PAGE_CACHE so unauthenticated sessions never retain cached HTML.
  if (request.mode === "navigate" && isSwrAppNavigationPath(url.pathname)) {
    const cacheKeyUrl = url.origin + url.pathname;
    event.respondWith(
      caches.open(PAGE_CACHE).then((cache) =>
        cache.match(cacheKeyUrl).then((cached) => {
          const networkPromise = fetch(request)
            .then((response) => {
              if (isCacheableHtmlResponse(response)) {
                cache.put(cacheKeyUrl, response.clone());
              } else if (
                response.redirected ||
                response.status === 401 ||
                response.status === 403
              ) {
                cache.delete(cacheKeyUrl);
              }
              return response;
            })
            .catch((err) => {
              if (cached) {
                return cached;
              }
              throw err;
            });

          if (cached) {
            event.waitUntil(networkPromise.catch(() => {}));
            return cached;
          }
          return networkPromise;
        }),
      ),
    );
    return;
  }

  if (isImmutableStaticPath(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  if (isStaticIconAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
  }
});
