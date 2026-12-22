import { strict as assert } from "node:assert";
import {
  courses,
  presets,
  fmt,
  sample,
  validateTrack,
  gates,
} from "../fpv/app/course.mjs";
import { keepRecent, bestFor, validRecord } from "../fpv/app/journal.mjs";
import {
  checkedProps,
  directPath,
  generated,
  footprints,
} from "../fpv/app/maps.mjs";
import { loadPhysics, Flight, stepSize } from "../fpv/app/physics.mjs";
global.document = { querySelector: () => ({}) };
const { taskSession, Assessment, missions, bot, markers } = await import(
  "../fpv/app/missions.mjs"
);
const { loadMesh, collisions } = await import("../fpv/app/construction.mjs");
await loadPhysics();
const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const mesh = {
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, count: 3, componentType: 5126, type: "VEC3" }],
  buffers: [
    {
      uri:
        "data:application/octet-stream;base64," +
        Buffer.from(data.buffer).toString("base64"),
    },
  ],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
};
const encode = () => new TextEncoder().encode(JSON.stringify(mesh)).buffer;
assert.equal(loadMesh(encode())[7].length, 9);
mesh.buffers[0] = { byteLength: 36 };
const body = Buffer.from(
    JSON.stringify(mesh).padEnd(Math.ceil(encode().byteLength / 4) * 4),
  ),
  glb = Buffer.alloc(28 + body.length + 36);
glb.writeUInt32LE(0x46546c67);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(body.length, 12);
glb.writeUInt32LE(0x4e4f534a, 16);
body.copy(glb, 20);
glb.writeUInt32LE(36, 20 + body.length);
glb.writeUInt32LE(0x004e4942, 24 + body.length);
Buffer.from(data.buffer).copy(glb, 28 + body.length);
assert.equal(loadMesh(glb.buffer)[0], "mesh");
mesh.buffers[0].uri = "https://example.com/model.bin";
assert.throws(() => loadMesh(encode()));
assert.equal(
  footprints({
    features: [
      {
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [1, 1],
              [1, 2],
              [2, 2],
              [1, 1],
            ],
          ],
        },
      },
    ],
  }).length,
  1,
);
assert.throws(() => checkedProps([["tower", 1, 1, 4, 2, Infinity, 0]]));
assert.throws(() => checkedProps([["unknown", 1, 1, 4, 2, 3, 0]]));
assert(directPath(courses[0].points, [["wall", 0, 30, 4, 2, 5, 0]]));
assert.equal(
  directPath(courses[0].points, [["bridge", 0, 30, 5, 1, 1, 9]]),
  "",
);
for (let i = 0; i < 100; i++)
  assert.doesNotThrow(() =>
    validateTrack({ ...courses[0], points: generated() }),
  );
const rec = {
  course: { ...courses[0], points: courses[0].points.slice(0, 1) },
  mode: "assist",
  wind: 0,
  config: presets[0],
  time: 12,
  win: true,
  frames: [
    [0, 0, 3.5, 35, 0, 0, 0, 1, 0, 1, 0],
    [12, 0, 3.5, 20, 0, 0, 0, 1, 4, 1, 1],
  ],
  splits: [12],
};
assert(validRecord(rec));
assert(!validRecord({ ...rec, frames: [[]] }));
assert.equal(sample(rec.frames, 0.5)[9], 0);
assert.equal(sample(rec.frames, 12)[9], 1);
assert.equal(fmt(59.996), "1:00.00");
let stored = [rec];
for (const time of [16, 15, 18]) {
  stored = keepRecent(stored, { ...rec, time });
  assert.equal(bestFor(stored, rec).time, 12);
  assert.equal(stored[0].time, time);
  assert.equal(stored.length, 2);
}
stored = keepRecent(stored, { ...rec, time: 11 });
assert.equal(stored.length, 1);
assert.equal(bestFor(stored, rec).time, 11);
assert(!bestFor(stored, { ...rec, wind: 1 }));
assert.equal(bot(courses[0], 1000), null);
assert.equal(markers("deck", 1).length, 1);
const mission = (id) => taskSession(id, courses[0], presets[0], 20000);
assert.deepEqual(mission("daily"), mission("daily"));
for (const id in missions) {
  const s = mission(id),
    a = new Assessment(s),
    f = new Flight(s.course, s.config, s.mode);
  collisions(f, s.course.objects);
  for (let i = 0; i < 60; i++) {
    const u = [0, 0, 0, 0];
    f.step(u);
    a.step(f, u, stepSize);
  }
  assert(f.pose().every(Number.isFinite), id);
  assert(
    validRecord({
      ...s,
      win: false,
      time: f.t,
      splits: f.splits,
      frames: [
        [0, ...f.pose()],
        [+f.t.toFixed(5), ...f.pose()],
      ],
    }),
    "recording rejected: " + id,
  );
  assert(!f.end, id + " ended before input");
  f.dispose();
}
function run(id) {
  const s = mission(id),
    a = new Assessment(s),
    f = new Flight(s.course, s.config, s.mode);
  collisions(f, s.course.objects);
  const clamp = (x) => Math.min(1, Math.max(-1, x));
  const target = (g) => [g.x + 1.55 * g.dx, g.y, g.z + 1.55 * g.dz];
  const steer = (d, v) => clamp(0.5 * d - 0.52 * v);
  while (!f.end) {
    const g = f.gates[f.index];
    let [x, y, z] = g
      ? target(g)
      : [0, Math.abs(f.pos.z - 19) > 1 ? 3 : -0.25, 19];
    const marker = markers(id, f.t)[a.active.size];
    if (["parcel", "hunt", "rescue", "photo"].includes(id)) {
      [x, y, z] = marker;
      if (id === "rescue") y = 4;
      if (id === "photo") z += 10;
    }
    if (id === "deck") x = markers(id, f.t + 0.9)[0][0];
    if (id === "film") {
      x = 0;
      z = 33;
      y = 2;
    }
    if (id === "photo" || id === "film") {
      a.fpv = true;
      if (
        id === "photo" &&
        a.inFrame(f.pose(), f.t, f.config.tilt) === a.active.size
      )
        a.capture(f.pose(), f.t, f.config.tilt);
    }
    const u = [
      0,
      clamp((y - f.pos.y) * (g ? 0.55 : 0.17)),
      steer(x - f.pos.x, f.vel.x),
      steer(f.pos.z - z, -f.vel.z),
    ];
    f.step(u);
    a.step(f, u, stepSize);
  }
  if (f.end !== "finish") console.log("final", f.pose(), f.vel, f.impact);
  console.log(id, f.end, fmt(f.t), f.index, a.smooth);
  assert.equal(f.end, "finish", id);
  assert.equal(a.success(f.t), "", id);
  f.dispose();
}
for (const id of [
  "land",
  "gap",
  "exam",
  "indoor",
  "maze",
  "duel",
  "endurance",
  "daily",
  "career",
  "parcel",
  "hunt",
  "rescue",
  "photo",
  "film",
  "eco",
  "deck",
])
  run(id);
console.log(
  "Saved records, GLB/glTF, GeoJSON, path checks and all 19 mission starts OK",
);
assert.equal(
  bestFor([{ ...rec, task: "free" }], { ...rec, task: "free" }),
  null,
);
const both = gates(mission("endurance").course);
assert.deepEqual(both.slice(0, 7), both.slice(7));
const camera = new Assessment(mission("photo"));
const level = [0, 5, 30, 0, 0, 0, 1];
camera.capture(level, 0, 47);
assert.equal(camera.active.size, 0);
camera.capture(level, 0, 0);
assert(camera.active.has(2));

for (const id of ["style", "roll"]) {
  const s = taskSession(id, courses[0], presets[0]),
    a = new Assessment(s),
    f = new Flight(s.course, s.config, s.mode);
  let active = false;
  const clamp = (x) => Math.max(-1, Math.min(1, x));
  const count = id === "roll" ? 1 : 3;
  let theta = 0;
  while (!f.end) {
    if (f.pos.y > 25) active = true;
    const roll = active
      ? clamp(0.95 * (2 * Math.PI * count - theta) - 0.085 * f.w.z)
      : 0;
    const u = [
      0,
      active
        ? -0.69 + 1.03 * Math.max(0, Math.cos(theta))
        : clamp(0.07 * (9 - f.vel.y)),
      roll,
      0,
    ];
    f.step(u);
    a.step(f, u, stepSize);
    theta -= f.w.z * stepSize;
  }
  console.log(id, f.end, fmt(f.t), a.turns);
  assert.equal(f.end, "finish");
  assert.equal(a.turns, count);
  f.dispose();
}
