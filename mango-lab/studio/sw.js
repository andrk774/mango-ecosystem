const files = [
  "/",
  "/fpv.html",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];
// Integrity includes the static and arena variants of index.html.
// Never activate a truncated document or a mixture of two releases.
async function install() {
  const responses = await Promise.all(
    files.map(async (path) => {
      const res = await fetch(path, { cache: "reload" });
      if (!res.ok || res.redirected) throw Error(path);
      const bytes = await res.clone().arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      const hex = Array.from(new Uint8Array(hash), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      if (!integrity[path].includes(hex))
        throw Error("Incomplete update " + path);
      return res;
    }),
  );
  const target = await caches.open(cache);
  for (const [i, file] of files.entries()) await target.put(file, responses[i]);
}
self.addEventListener("install", (e) => e.waitUntil(install()));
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
