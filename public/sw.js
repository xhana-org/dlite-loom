// DliteLoom service worker: lets the home-screen app open its shell when the desktop is out of
// reach. Pages: network first, the last shell when offline. Hashed bundles: cache first (their
// names change with their content). The host's API and socket are never cached.
const CACHE = "loom-shell";
const KEEP = 64;
/** Where the app lives: the host's root, or a static host's path for Easy Connect's web app. */
const BASE = new URL(self.registration.scope).pathname;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - KEEP))) await cache.delete(key);
}

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(BASE, response.clone());
    return response;
  } catch {
    return (await cache.match(BASE)) ?? Response.error();
  }
}

async function bundle(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) { await cache.put(request, response.clone()); await trim(cache); }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(BASE)) return;
  const path = url.pathname.slice(BASE.length);
  if (path === "ws" || path.startsWith("api/")) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (path.startsWith("assets/")) event.respondWith(bundle(request));
});
