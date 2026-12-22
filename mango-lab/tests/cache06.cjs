// Execute the actual worker against a cache double, including a failed upgrade.
const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const handlers = {},
  saved = new Map(),
  keys = new Set(["mango-lab-old", "another-app"]);
let corrupt = true;
const context = {
  self: { addEventListener: (kind, fn) => (handlers[kind] = fn) },
  crypto: require("node:crypto").webcrypto,
  caches: {
    keys: async () => Array.from(keys),
    delete: async (key) => keys.delete(key),
    open: async (key) => {
      keys.add(key);
      return { put: (k, v) => saved.set(k, v) };
    },
  },
  fetch: async (path) =>
    new Response(
      corrupt && path === "/fpv.html"
        ? "incomplete"
        : fs.readFileSync("dist" + (path === "/" ? "/index.html" : path)),
    ),
};
vm.runInNewContext(fs.readFileSync("dist/sw.js", "utf8"), context);
function run(key) {
  let done;
  handlers[key]({ waitUntil: (p) => (done = p) });
  return done;
}
(async () => {
  await assert.rejects(run("install"), /Incomplete update/);
  assert.equal(saved.size, 0);
  assert(keys.has("mango-lab-old"));
  corrupt = false;
  await run("install");
  assert.equal(saved.size, 5);
  assert(keys.has("mango-lab-old"));
  await run("activate");
  assert(!keys.has("mango-lab-old"));
  assert(keys.has("another-app"));
  console.log("PWA verified cache and failed upgrade OK");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
