const key = "mango-fpv-/*HASH*/";
const files = ["/", "/icon-192.png", "/icon-512.png", "/fpv.webmanifest"];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(key)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("mango-fpv-") && k !== key)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    u.origin !== location.origin ||
    !files.includes(u.pathname)
  )
    return;
  e.respondWith(
    fetch(e.request).catch(async () => {
      const cached = await (await caches.open(key)).match(u.pathname);
      if (u.pathname === "/" && cached)
        return new Response(
          (await cached.text()).replace(
            "window.mangoRace=true;",
            "window.mangoRace=false;",
          ),
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      return cached || Response.error();
    }),
  );
});
