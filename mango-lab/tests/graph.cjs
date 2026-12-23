const assert = require("node:assert/strict"),
  G = require("../flow/graph"),
  F = require("../flow/compiler");
for (const b of Object.keys(G.boards)) {
  const p = G.make(b);
  assert.match(G.compile(p), /INPUT_PULLUP/);
  const mem = { 1: { pressed: true } };
  G.run(p, mem, 0);
  assert.equal(mem[3].y, 1);
  mem[1].pressed = false;
  G.run(p, mem, 150);
  assert.equal(mem[3].y, 1);
  mem[1].pressed = true;
  G.run(p, mem, 200);
  assert.equal(mem[3].y, 0);
}
for (const type of Object.keys(G.def)) {
  const [num, group] = G.def[type];
  const a = G.make(
    "dev",
    group === 0
      ? [type, "debug"]
      : group === 1
        ? ["value", type, "debug"]
        : ["value", type],
  );
  if (num === 2) {
    const b = G.node(a, "button", 0, 0);
    G.connect(a, b.id, 2, 1);
  }
  G.run(a, {}, 0);
  assert.doesNotMatch(G.compile(a), /undefined/);
}
const p = G.make();
assert.throws(() => G.connect(p, 2, 2, 0), /cycle/);
assert.throws(() => G.connect(p, 3, 2, 0));
assert.equal(p.edges.length, 2);
const code = G.compile(p);
assert.equal(G.sync(p, code.replace(" = 25;", " = 27;")).nodes[0].pins[0], 27);
assert.throws(() => G.sync(p, code + "test"));
assert.throws(() => G.sync(p, code.replace(" = 25;", " = 26;")), /GPIO/);
assert.throws(() => G.compile({ ...p, edges: [] }), /input/);
assert.throws(() => G.compile({ ...p, board: "constructor" }));
assert.throws(() => G.make("dev", ["constructor"]));
const bad = structuredClone(p);
bad.nodes[0].pins = ["25;"];
assert.throws(() => G.compile(bad));
assert.throws(
  () =>
    G.compile(G.line(G.make("dev", ["timer", "oled"]), ["timer", "oled"], 1)),
  /I²C/,
);
const tft = G.make("dev", ["button", "tft"]);
tft.nodes[0].pins = [18];
assert.throws(() => G.compile(tft), /GPIO/);
assert.throws(() => G.compile(G.make("nano", ["timer", "oled"])), /5 V/);
const v1 = F.make();
v1.rules[0].source = "analog";
v1.rules[0].input = 33;
assert.match(G.compile(G.migrate(v1)), /analogRead/);
const repeat = G.make("dev", ["button", "repeat", "led"]),
  m = { 1: { pressed: true } };
for (const [ms, v] of [
  [0, 1],
  [250, 0],
  [500, 1],
  [1000, 1],
  [1500, 0],
])
  assert.equal(G.run(repeat, m, ms)[3].y, v);
console.log(
  "Flow 2 ·",
  Object.keys(G.boards).length,
  "boards ·",
  Object.keys(G.def).length,
  "blocks · simulation, migration, pins, graph and code validation OK",
);

// Legacy touch-only pins must remain editable but must never compile as ADC.
const legacyP4 = G.make("p4", ["analog", "debug"]);
for (const pin of [2, 3, 5]) {
  legacyP4.nodes[0].pins = [pin];
  assert.deepEqual(G.migrate(legacyP4), legacyP4);
  assert.throws(() => G.compile(legacyP4), /unavailable/);
}
assert.deepEqual(G.boards.p4.adc, [20, 21, 22, 23]);
assert(!G.boards.s2.pins.includes(18));
for (const pin of [2, 3, 7]) assert(!G.boards.c5.pins.includes(pin));
