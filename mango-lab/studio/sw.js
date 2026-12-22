const files = [
  "/",
  "/fpv.html",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];
self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(cache).then((c) => c.addAll(files))),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("mango-lab-") && k !== cache)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  const key = u.pathname === "/index.html" ? "/" : u.pathname;
  if (
    e.request.method === "GET" &&
    u.origin === location.origin &&
    files.includes(key)
  )
    e.respondWith(
      caches
        .open(cache)
        .then((c) => c.match(key))
        .then((x) => x || fetch(e.request)),
    );
});
