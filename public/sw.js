/*
 * Reelcruiter service worker.
 *
 * Two jobs:
 * 1. Make the app installable and resilient: precache the app
 *    shell, serve navigations network-first (new deploys always
 *    win) with the shell as offline fallback, cache hashed
 *    build assets cache-first, and never touch Supabase
 *    traffic (API, auth, storage) or video/range requests.
 *    The strategy rules mirror src/lib/pwaCacheRules.ts, which
 *    is unit-tested; keep the two in step.
 * 2. Web Push when the app is closed or in the background.
 *
 * Updates: skipWaiting plus clients.claim hand control to the
 * new worker immediately; the page reloads once on
 * controllerchange (see src/lib/registerServiceWorker.ts), so
 * users never run stale code after a deploy.
 */

const SHELL_CACHE = "reelcruiter-shell-v2";
const ASSET_CACHE = "reelcruiter-assets-v2";
const KNOWN_CACHES = [SHELL_CACHE, ASSET_CACHE];

const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            await cache.add(url);
          } catch {
            /* one missing file must not block install */
          }
        }),
      );
      try {
        const shell = await cache.match("/");
        if (shell) await cache.put("/index.html", shell.clone());
      } catch {
        /* offline fallback will use "/" */
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !KNOWN_CACHES.includes(key))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

/* Mirror of decideCacheStrategy in src/lib/pwaCacheRules.ts. */
function cacheStrategy(request) {
  if (request.method !== "GET") return "network-only";
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return "network-only";
  }
  if (url.hostname.endsWith(".supabase.co")) return "network-only";
  if (request.headers.has("range")) return "network-only";
  if (url.origin !== self.location.origin) return "network-only";
  if (url.pathname.startsWith("/auth/")) return "network-only";
  if (request.mode === "navigate") return "network-first";
  if (request.destination === "video" || request.destination === "audio") {
    return "network-only";
  }
  if (/\.(mp4|webm|mov|m4v)$/i.test(url.pathname)) return "network-only";
  if (url.pathname.startsWith("/assets/")) return "cache-first";
  return "stale-while-revalidate";
}

function offlineResponse() {
  return new Response(
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" />" +
      "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />" +
      "<title>Reelcruiter</title></head><body style=\"font-family:system-ui,sans-serif;padding:2rem;text-align:center\">" +
      "<h1>You are offline</h1><p>Reconnect to the internet and try again.</p>" +
      "</body></html>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      const cache = await caches.open(SHELL_CACHE);
      // The SPA shell is the same document for every route.
      await cache.put("/", copy);
    }
    return response;
  } catch {
    const shell =
      (await caches.match("/")) || (await caches.match("/index.html"));
    return shell || offlineResponse();
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    const cache = await caches.open(ASSET_CACHE);
    await cache.put(request, copy);
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  return cached || (await network) || fetch(request);
}

self.addEventListener("fetch", (event) => {
  const strategy = cacheStrategy(event.request);
  if (strategy === "network-only") return;
  if (strategy === "network-first") {
    event.respondWith(networkFirst(event.request));
  } else if (strategy === "cache-first") {
    event.respondWith(cacheFirst(event.request));
  } else {
    event.respondWith(staleWhileRevalidate(event.request));
  }
});

/* Web Push (unchanged behaviour). */

self.addEventListener("push", (event) => {
  let payload = { title: "Reelcruiter", body: "You have new activity", url: "/" };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    /* use defaults */
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || "Reelcruiter", {
      body: payload.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: payload.tag || "reelcruiter",
      data: { url: payload.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath = event.notification.data?.url || "/";
  const absolute = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          // Go to the page the notification is about, not just
          // whatever page happens to be open already.
          if ("navigate" in client) {
            try {
              const navigated = await client.navigate(absolute);
              if (navigated) return navigated.focus();
            } catch {
              /* fall through to focusing the open window */
            }
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(absolute);
      }
      return undefined;
    }),
  );
});
