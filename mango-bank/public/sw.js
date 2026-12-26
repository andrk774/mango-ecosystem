"use strict";
const shell = "mango-bank-static-0.4.0";
const assets = [
  "offline.html",
  "mango.svg",
  "app.css",
  "cyrillic.woff2",
  "latin.woff2",
  "bank-192.png",
  "bank-512.png",
].map((name) => "/static/" + name);
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(shell)
      .then((cache) =>
        cache.addAll(
          assets.map(
            (path) =>
              new Request(path, { credentials: "omit", redirect: "error" }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("mango-bank-static-") && name !== shell)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const req = e.request,
    url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate" && url.pathname === "/") {
    e.respondWith(
      fetch(req).catch(async () =>
        (await caches.open(shell)).match("/static/offline.html"),
      ),
    );
  } else if (!url.search && assets.includes(url.pathname)) {
    e.respondWith(
      fetch(req).catch(async () =>
        (await caches.open(shell)).match(url.pathname),
      ),
    );
  }
});
