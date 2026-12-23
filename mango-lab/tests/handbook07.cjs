// Test complete, machine-readable examples. A file and ordinal identify failures.
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  Graph = require("../flow/graph"),
  privacy = require("../flow/privacy");
let total = 0;
for (const page of [
  "README.md",
  ...fs
    .readdirSync("docs")
    .filter((n) => n.endsWith(".md"))
    .map((n) => "docs/" + n),
]) {
  let i = 0;
  for (const match of fs
    .readFileSync(page, "utf8")
    .matchAll(/^```mango-flow\s*\n([\s\S]*?)^```/gm)) {
    i++;
    total++;
    try {
      const model = Graph.migrate(JSON.parse(match[1]));
      Graph.compile(model);
      Graph.run(model, {}, 0);
    } catch (e) {
      throw Error(page + " #" + i + " · " + e.message);
    }
  }
}
assert(total > 0, "Missing examples");
for (const paste of [
  "password=demo",
  '{"token":"example"}',
  "пароль: пример",
  "Authorization: Bearer demo",
  'wifi_pass = "value"',
])
  assert.throws(() => privacy(paste));
privacy("Проверить датчик и светодиод");
console.log(
  "Handbook · " +
    total +
    " validated Flow examples, assistant credential guard OK",
);
