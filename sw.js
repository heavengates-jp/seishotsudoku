import { cacheAssetsIndividually, resolveNotificationUrl } from "./sw-utils.js?v=26";

const CACHE_NAME = "seishotsudoku-pwa-v29-brand-cache-bust";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./install.html",
  "./public-config.js?v=26",
  "./app.js?v=26",
  "./app-core.js?v=26",
  "./sw-utils.js?v=26",
  "./manifest.webmanifest",
  "./data/readings-plan.json",
  "./data/announcements-2026.json",
  "./icons/favicon.ico",
  "./icons/favicon-32.png",
  "./icons/icon-96.png?v=28",
  "./icons/icon-192.png?v=28",
  "./icons/icon-512.png?v=28",
  "./icons/apple-touch-icon.png?v=28"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cacheAssetsIndividually(cache, PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("./index.html").then((response) => response ?? caches.match("./")))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== "basic") return response;
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      });
    })
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Heaven Gates 聖書通読", {
      body: data.body || "今日のみことばを確認しましょう。",
      icon: "./icons/icon-192.png?v=28",
      badge: "./icons/icon-192.png?v=28",
      data: { url: data.url || "./" }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = resolveNotificationUrl(event.notification.data?.url, self.registration.scope);
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const existing = windows.find((client) => client.url === target);
      return existing ? existing.focus() : clients.openWindow(target);
    })
  );
});
