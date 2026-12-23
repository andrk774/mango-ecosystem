// Run with node tests/practicum07.cjs, a C compiler and no devices.
const fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  cp = require("node:child_process"),
  os = require("node:os");
const root = path.resolve(__dirname, "..");
const {
  Practicum07: p,
  Retro07: r,
  Print07: cad,
  meshSTL,
  cutMesh,
  mazeSteps,
  seedMaze07,
  mazeGrid07,
  robotSearch,
  enclosure,
} = vm.runInNewContext(
  ["retro", "robot3d", "experiments", "extras", "practicum07"]
    .map((name) =>
      fs.readFileSync(path.join(root, "studio", name + ".js"), "utf8"),
    )
    .join("\n") +
    ";({Practicum07,Retro07,Print07,meshSTL,cutMesh,mazeSteps,seedMaze07,mazeGrid07,robotSearch,enclosure})",
  { tr: (a, b) => b },
);
const trial = p.run({ right: 66, cable: 50 });
assert(
  trial.complete &&
    trial.events.some((e) => e[1] === "lost") &&
    trial.events.some((e) => e[1] === "found"),
);
assert(
  trial.samples.some((e) => e.l !== e.r) && trial.limit > 0 && trial.error > 10,
);
assert(p.run({ gain: 0 }).mean > trial.mean);
const straight = { right: 66, straight: true };
assert(
  p.run(straight).mean > 4 && p.run({ ...straight, trim: true }).mean < 0.01,
);
assert.equal(p.contact(-0.45, 0.1), "L");
const passing = p.passing();
for (let i = 1; i < passing.length; i++) {
  const [a, b] = passing[i],
    [c, d] = passing[i - 1];
  assert.notEqual(String(a), String(b));
  assert(!(String(a) === String(d) && String(b) === String(c)));
  for (const [u, v] of [
    [a, c],
    [b, d],
  ])
    assert(Math.hypot(u[0] - v[0], u[1] - v[1]) <= 1);
}
assert.equal(String(passing.at(-1)), "6,0,0,0");
for (let seed = 0; seed < 30; seed++)
  for (const length of [12, 14, 16, 18, 20, 22, 24]) {
    const walls = seedMaze07(seed, length, length);
    assert.deepEqual(walls, seedMaze07(seed, length, length));
    assert.equal(mazeSteps(walls), length);
    const grid = new Set(mazeGrid07(walls));
    const walk = robotSearch(
      10,
      70,
      (i, j) => j >= 0 && j < 81 && !grid.has(j),
    );
    assert.equal(walk.path.length - 1, length);
  }
assert.equal(r.levels.length, 5);
for (const level of r.levels) {
  const bits = [0, 0, 0];
  for (const parcel of level) {
    bits[0] = parcel >> 1;
    bits[1 + bits[0]] = parcel & 1;
    assert.equal(r.destination(bits), parcel);
  }
}
const frames = [
  { rows: Array(8).fill(2), delay: 120 },
  { rows: Array(8).fill(7), delay: 230 },
];
const stats = r.budget(16, frames, 39, 20000, 33);
assert.equal(stats.full, 153600);
assert.equal(stats.changed, 2);
assert.equal(stats.dirty, 512);
assert.equal(stats.missed.length, 2);
assert.equal(r.budget(4, frames, 31, 20000, 33).palette, 32);
assert.equal(r.glyphs("Menu=Ё", "ABC")[0], "Menu=Ё → Ё");
const song = r.score("440/150 0/220 880/120");
assert.throws(() => r.score("441/4"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mango-frames-"));
try {
  const source = path.join(dir, "frame.c");
  fs.writeFileSync(path.join(dir, "frames.h"), r.header(frames, song));
  fs.writeFileSync(
    source,
    '#include "frames.h"\n#include <stdio.h>\nint main(void){for(int i=0;i<1100;i++)putchar(48+mango_at(i)->rows[0]);return (mango_hz_ms[0][1]+mango_hz_ms[1][1]+mango_hz_ms[2][1])!=490;}',
  );
  const binary = path.join(dir, "frame");
  cp.execFileSync("cc", [source, "-o", binary]);
  const result = cp.execFileSync(binary, { encoding: "utf8" });
  for (let ms = 0; ms < 1100; ms++)
    assert.equal(+result[ms], frames[r.at(frames, ms)].rows[0]);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
const cube = cutMesh({ add: [[0, 0, 0, 10, 10, 10]], cut: [] });
assert.equal(cad.inspect(meshSTL(cube)).volume, 1000);
const opened = cad.inspect(meshSTL(cube.slice(1)));
assert.equal(opened.issues.length, 3);
assert(opened.issues[0].includes("→"));
assert.equal(cad.inspect(meshSTL(cutMesh(cad.coupon()))).issues.length, 0);
const o = {
  w: 90,
  d: 56,
  h: 28,
  t: 2,
  nozzle: 0.4,
  gap: 0.3,
  height: 12,
  ports: [
    [-20, 11, 6],
    [0, 10, 10],
    [20, 15, 4],
  ],
  portNames: ["USB", "DC", "SD"],
  windowW: 49,
  windowD: 37,
  vent: 0,
  board: "pico",
  lid: "screw",
  postHeight: 5,
  pcb: 1.6,
  tool: 5,
  labels: true,
  stroke: 0.6,
};
const model = cad.features(o, enclosure(o));
assert.equal(cad.inspect(meshSTL(cutMesh(model.base))).issues.length, 0);
assert(!model.blocked.some(Boolean));
assert(cad.toolCheck(model.posts, { ...o, tool: 25 }).some(Boolean));
assert.throws(() => cad.features({ ...o, stroke: 0.2 }, enclosure(o)));
const game = new WebAssembly.Instance(
  new WebAssembly.Module(fs.readFileSync(path.join(root, "retro/orbit.wasm"))),
).exports;
game.tick(12);
let hits = 0;
for (let i = 0; i < 3000; i++) {
  const previous = game.health();
  game.tick(8);
  if (game.health() < previous) hits++;
  const buffer = new Uint16Array(game.memory.buffer, game.pixels(), 160 * 120);
  assert.equal(
    buffer[99 * 160 + 80],
    0xcfff,
    "skiff must remain visible after impact",
  );
}
assert(hits > 0);
console.log(
  "Practicum · line, maze, five postal levels, C timeline, mesh and gentle mode OK",
);
