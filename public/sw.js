// DliteLoom service worker: lets the home-screen app open its shell when the desktop is out of
// reach. Pages: network first, the last shell when offline or when nothing came for `PAGE_MS`. Hashed bundles: cache first (their
// names change with their content). The host's socket is never cached.
// It also shows the desktop's notifications (Web Push): a push carries only a code, worded here,
// and tapping the notification opens the app.
const CACHE = "loom-shell";
/** More than one UI has files (some 700): what is needed with the desktop off must not make way for icons. */
const KEEP = 1024;
/** A desktop that is off leaves the request unanswered for minutes; the shell is what says so to the user. */
const PAGE_MS = 3000;
/** The files of the UIs kept from desktops, under `b/` (ui/services/webgate/uiBundle.ts puts them there). */
const KEPT = "loom-ui";
/** Where the app lives: the host's root, or a static host's path for Easy Connect's web app. */
const BASE = new URL(self.registration.scope).pathname;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - KEEP))) await cache.delete(key);
}

async function page(event) {
  const cache = await caches.open(CACHE);
  const last = await cache.match(BASE);
  const fresh = fetch(event.request).then(async (response) => {
    if (response.ok) await cache.put(BASE, response.clone());
    return response;
  });
  const late = last ? [new Promise((resolve) => setTimeout(resolve, PAGE_MS, last))] : [];
  // One that comes late is kept for the next time.
  event.waitUntil(fresh.catch(() => {}));
  return Promise.race([fresh, ...late]).catch(() => last ?? Response.error());
}

async function kept(event) {
  const { request } = event;
  const cache = await caches.open(KEPT);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  // Not come yet: the page running this UI asks its desktop for it now (`serveMissing`).
  const page = event.clientId && await self.clients.get(event.clientId);
  if (!page) return Response.error();
  const came = await new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(data);
    setTimeout(resolve, 60_000, false);
    page.postMessage({ loomMissing: new URL(request.url).pathname.slice(BASE.length + 2) }, [port2]);
  });
  return (came && await cache.match(request.url)) || Response.error();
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
  if (path === "ws" || request.destination === "iframe") return;
  if (request.mode === "navigate") event.respondWith(page(event));
  else if (path.startsWith("b/")) event.respondWith(kept(event));
  else if (path.startsWith("assets/")) event.respondWith(bundle(request));
});

/** What each notification code says. A lock screen shows these, so they say nothing private. */
const NOTES = {
  test: "알림이 이 기기에 잘 도착해요.",
  quota_reset: "사용 한도가 초기화되었어요.",
  task_complete: "에이전트 작업이 완료되었어요.",
  waiting: "에이전트가 답을 기다리고 있어요.",
};
/** An agent's notification carries its own words (`xhana notify`); the codes above carry none. */

self.addEventListener("push", (event) => {
  let data = null;
  try { data = event.data?.json() ?? null; } catch { data = null; }
  const kind = data?.kind ?? null;
  const body = (kind === "agent" && typeof data.text === "string" && data.text) || NOTES[kind] || "데스크톱에서 알림이 왔어요.";
  event.waitUntil(self.registration.showNotification("DliteLoom", {
    body, tag: `loom-${kind ?? "note"}`, icon: `${BASE}icons/loom-192.png`, badge: `${BASE}icons/loom-badge.png`,
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = open.find((client) => new URL(client.url).pathname.startsWith(BASE));
    if (app) return app.focus();
    return self.clients.openWindow(BASE);
  })());
});
