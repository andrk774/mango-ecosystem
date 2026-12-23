"use strict";
const fs = require("node:fs");
const vm = require("node:vm"),
  path = require("node:path");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const api = vm.runInNewContext(
  ["extras", "retro", "experiments"]
    .map((name) =>
      fs.readFileSync(path.join(root, "studio", name + ".js"), "utf8"),
    )
    .join("\n") +
    "\n;({parseReadings,validWeatherRow,dewPoint,calibrated,enclosure,frontPanelSVG,cutMesh,meshSTL,robotSearch,mazeSteps,validMaze,validExperimentBackup,frameSum,testFlightC,flowConditions})",
  { tr: (_, en) => en, validProgram: (s) => /^[FBLRW]{0,16}$/.test(s) },
);
const graph = {
  nodes: [
    { id: 1, type: "dht" },
    { id: 2, type: "humidity" },
    { id: 3, type: "threshold", value: 20 },
    { id: 4, type: "threshold", value: 60 },
    { id: 5, type: "not" },
    { id: 6, type: "both" },
    { id: 7, type: "not" },
  ],
  edges: [
    [1, 3, 0],
    [2, 4, 0],
    [4, 5, 0],
    [3, 6, 0],
    [5, 6, 1],
    [7, 7, 0],
  ],
};
const observed = api.flowConditions(
  graph,
  new Map([
    [1, "temperature"],
    [2, "humidity"],
  ]),
);
assert(!observed.some((r) => r.id === 7));
assert.deepEqual(JSON.parse(JSON.stringify(observed[0].expr)), [
  "both",
  ["gte", ["field", "temperature"], 20],
  ["not", ["gte", ["field", "humidity"], 60]],
]);
const csv =
  "UTC,C,RH,hPa,source,event,channel\n2025-01-02T03:04:05+03:00,15.7,55.5,1050,instrument,Start,A";
assert.equal(api.parseReadings(csv)[0][0], "2025-01-02T00:04:05.000Z");
for (const bad of [
  csv.replace("+03:00", ""),
  csv.replace("15.7", ""),
  csv.replace(",1050", ",10"),
  csv.replace("01-02", "02-30"),
  csv.replace("instrument", "anonymous"),
])
  assert.throws(() => api.parseReadings(bad));
assert(api.validWeatherRow(["2025-05-01T00:00:00Z", 0, 25, 970]));
assert.equal(Math.round(api.dewPoint(20, 50) * 10), 93);
assert(Number.isNaN(api.dewPoint(10, 0)));
assert.equal(api.calibrated(25, "0:5 50:15 100:20"), 10);
assert(Number.isNaN(api.calibrated(123, "0:0 50:15 100:20")));
assert.equal(api.mazeSteps([]), 12);
assert(!api.validMaze([1, 7]));
assert(!api.validMaze([1, 2, 2]));
assert(!api.validExperimentBackup({ routes06: [{ name: "A", p: "X" }] }));
assert(
  api.validExperimentBackup({
    levels06: [{ name: "A", walls: [] }],
    journal06: [{ note: "x", photo: "" }],
  }),
);
const pathResult = api.robotSearch(
  76,
  5,
  (i, j) => j >= 0 && j < 81 && Math.abs((i % 9) - (j % 9)) <= 1,
);
assert.equal(pathResult.path.length, 10);
assert.equal(api.robotSearch(76, 5, () => false).path.length, 0);

function manifold(part) {
  const mesh = api.cutMesh(part);
  assert(mesh.length >= 12);
  const stl = api.meshSTL(mesh);
  assert.equal(stl.byteLength, 84 + mesh.length * 50);
  const edges = new Set();
  let volume = 0;
  for (const [i, face] of mesh.entries()) {
    const n = [0, 1, 2].map((j) =>
      new DataView(stl).getFloat32(84 + i * 50 + j * 4, true),
    );
    assert.equal(Math.hypot(...n), 1);
    const [a, b, c] = face;
    volume +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) +
      a[1] * (b[2] * c[0] - b[0] * c[2]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
    for (let j = 0; j < 3; j++) {
      const v = face[j],
        u = face[(j + 1) % 3],
        edge = v + "→" + u;
      assert(!edges.has(edge), "duplicate edge " + edge);
      edges.add(edge);
    }
  }
  for (const e of edges)
    assert(edges.has(e.split("→").reverse().join("→")), "open mesh " + e);
  assert(volume > 0);
}
const cfg = {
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
  windowW: 49,
  windowD: 37,
  vent: 0,
  board: "pico",
  lid: "screw",
};
for (const lid of ["screw", "clip"])
  for (const board of ["pico", "zero"]) {
    const m = api.enclosure({ ...cfg, lid, board });
    manifold(m.base);
    manifold(m.cover);
    assert(api.frontPanelSVG(cfg, m).includes("90 × 28 mm"));
  }
for (const update of [
  { w: 45 },
  { height: 25 },
  { windowD: 55 },
  {
    ports: [
      [1, 10, 4],
      [2, 10, 4],
    ],
  },
  { vent: 6 },
  { t: 1, nozzle: 0.6 },
])
  assert.throws(() => api.enclosure({ ...cfg, ...update }));

const sequence = "4000111222040004000" + "012304567000112200004".repeat(28);
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "retro-native-"),
);
const native = path.join(dir, "native.c"),
  target = path.join(dir, "frames");
fs.writeFileSync(
  native,
  api.testFlightC(sequence) + "\nint main(void){app_main();return 0;}\n",
);
const source = path.join(root, "retro/main");
cp.execFileSync(process.env.RETRO_CC || "cc", [
  "-I" + source,
  native,
  path.join(source, "orbit.c"),
  "-o",
  target,
]);
const engine = new WebAssembly.Instance(
  new WebAssembly.Module(fs.readFileSync(path.join(root, "retro/orbit.wasm"))),
).exports;
engine.tick(0);
const runner = process.env.RETRO_RUNNER;
const lines = cp
  .execFileSync(runner || target, runner ? [target] : [], {
    encoding: "utf8",
    timeout: 30000,
  })
  .trim()
  .split("\n");
assert.equal(lines.length, sequence.length);
for (const [i, k] of [...sequence].entries()) {
  engine.tick(+k);
  assert.equal(lines[i], "FRAME " + i + " " + k + " " + api.frameSum(engine));
}
console.log(sequence.length, "matching frames ·", runner || "native");
fs.rmSync(dir, { recursive: true });
console.log(
  "Experiments · CSV, calibration, BFS, manifold STL, native C → WASM frame checks OK",
);
