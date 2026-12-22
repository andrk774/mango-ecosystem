import assert from "node:assert/strict";
import { Flight, loadPhysics } from "../fpv/app/physics.mjs";
import {
  axes,
  clamp,
  fmt,
  GateTimer,
  courses,
  lessons,
  validateTrack,
  presets,
  gates,
  crosses,
  sample,
  vehicle,
  start,
} from "../fpv/app/course.mjs";
await loadPhysics();
for (const c of courses) assert.deepEqual(validateTrack(c), c);
for (const points of [
  [],
  [start],
  [[1, 3, -89]],
  [[0, 2, 0]],
  [
    [10, 3, 10],
    [11, 3, 14],
  ],
  [[1, NaN, 12]],
])
  assert.throws(() => validateTrack({ name: "x", map: 0, points }));
const g = gates(courses[0])[0];
assert(crosses(g, start, [0, 3.5, 13]));
assert(!crosses(g, [0, 3.5, 13], start));
assert(!crosses(g, start, [15, 3, 5]));
assert.deepEqual(
  axes(
    [1, -1],
    [
      [0, true, 0, -1, 1],
      [1, false, 0, -1, 1],
    ],
  ),
  [-1, -1],
);
assert.deepEqual(
  sample(
    [
      [0, 1, 1, 1, 0, 0, 0, 1],
      [1, 3, 1, 1, 0, 0, 0, -1],
    ],
    0.5,
  ),
  [2, 1, 1, 0, 0, 0, 1],
);
assert(vehicle(presets[0]).ratio > 1.3);
const t = new GateTimer();
assert.equal(t.read("GATE,1,4294967290"), "start");
assert.equal(t.read("GATE,2,994"), "lap");
assert.equal(t.read("GATE,2,994"), undefined);
assert.equal(t.read("GATE,4,1994"), "gap");
assert.equal(t.read("GATE,5,2010"), "gap");
assert.deepEqual(t.laps, [1]);
assert.equal(t.read("MANGO-GATE 1"), "ready");
for (const config of presets) {
  const f = new Flight(courses[0], config);
  for (let i = 0; i < 600; i++) f.step([0, 0, 0, 0]);
  assert(Math.abs(f.pos.y - 3.5) < 0.05);
  assert(f.battery < 1);
  f.dispose();
}
const hover = new Flight({ points: [] }, presets[0], "assist", 0, true);
for (let i = 0; i < 800; i++) hover.step([0, i < 85 ? 1 : 0, 0, 0]);
assert.equal(hover.end, "finish");
hover.dispose();
const straight = new Flight({ points: lessons[1][2] }, presets[0]);
for (let i = 0; i < 3000 && !straight.end; i++) straight.step([0, 0, 0, 1]);
assert.equal(straight.end, "finish");
assert.equal(straight.splits.length, 3);
console.log("Straight", straight.t, straight.pos.y);
straight.dispose();
const crash = new Flight(courses[0], presets[0]);
for (let i = 0; i < 1000 && !crash.end; i++) crash.step([0, -1, 0, 0]);
assert.equal(crash.end, "Удар о препятствие");
crash.dispose();
for (const course of courses) {
  const f = new Flight(course, presets[0]);
  while (!f.end) {
    const { x, y, z, dx, dz } = f.gates[f.index];
    const steer = (d, v) => clamp(0.45 * d - 0.48 * v, -1, 1);
    f.step([
      0,
      clamp((y - f.pos.y) * 0.55, -1, 1),
      steer(x + dx * 1.9 - f.pos.x, f.vel.x),
      steer(f.pos.z - z - dz * 1.9, -f.vel.z),
    ]);
  }
  console.log(course.name, fmt(f.t), f.index, f.end);
  assert.equal(f.end, "finish");
  f.dispose();
}
console.log("Mango FPV physics, timer, tracks, replay OK");
