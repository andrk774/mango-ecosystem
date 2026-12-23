import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import {
  gates,
  courses,
  presets,
  validateTrack,
  vehicle,
  axes,
  stick,
} from "../fpv/app/course.mjs";
import { loadPhysics, Flight } from "../fpv/app/physics.mjs";
import {
  response,
  thrustCurve,
  windAt,
  margin,
  landing,
} from "../fpv/app/dynamics.mjs";
import { directPath } from "../fpv/app/maps.mjs";
import {
  teamStandings,
  splitDelta,
  protocolCSV,
  canStart,
} from "../fpv/app/arena-rules.mjs";
import { scoreboard } from "../fpv/app/arena-scores.mjs";
import { validRecord } from "../fpv/app/journal.mjs";
global.document = { querySelector: () => ({}) };
const { experiment, drift, estimate } = await import("../fpv/app/bench.mjs");
const { loadMesh } = await import("../fpv/app/construction.mjs");
const { metrics, csv, median, breakdown, raceGhost, topClips } = await import(
  "../fpv/app/review.mjs"
);
const { Assessment, taskSession } = await import("../fpv/app/missions.mjs");
await loadPhysics();
const scout = presets[0],
  calm = [0, 0, 0, 0];

test("a measured curve changes mixer response, preserves source and rejects malformed units", () => {
  const curve = thrustCurve({
    source: "bench",
    unit: "gf",
    points: [
      [0, 0],
      [30, 40],
      [100, 300],
    ],
  });
  assert.equal(vehicle({ ...scout, curve }).config.curve.source, "bench");
  for (const unit of ["", null, "N/g"])
    assert.throws(() => thrustCurve({ ...curve, unit }));
  assert.throws(() =>
    thrustCurve({
      ...curve,
      points: [
        [0, 0],
        [20, 20],
        [100, 19],
      ],
    }),
  );
  assert.equal(response(curve, 0.3), 40 / 300);
  for (let i = 0; i <= 50; i++)
    assert(
      Math.abs(i / 50 - response(curve, response(curve, i / 50), true)) < 1e-9,
    );
  const f = new Flight({ points: [] }, { ...scout, curve });
  try {
    for (let i = 0; i < 300; i++) f.step(calm);
    assert(Math.abs(f.pos.y - 3.5) < 0.03);
    assert(f.rotors.every((r) => r.thrust > 0));
  } finally {
    f.dispose();
  }
});
test("surface compression, buoyancy, local wake and altitude profile", () => {
  const p = { x: 3, y: 2, z: 0 },
    config = { ...scout, wake: true, shear: 6 };
  const wall = [["wall", 0, 0, 2, 3, 6, 0]];
  const [x, z] = windAt(config, 0, 0.5, p, wall);
  assert(Math.abs(x - 0.6) < 1e-8 && z > 3);
  assert.deepEqual(windAt(config, 0, 0.5, { ...p, y: 22 }, wall), [6, 0]);
  assert.equal(windAt(config, 0, 0.5, { ...p, x: -3 }, wall)[1], 0);
  for (const surface of ["water", "foam"]) {
    const [depth, support] = landing({ surface }, { y: 0.28 }, { y: -0.5 });
    assert(depth > 0 && support > 9.81);
  }
  const f = new Flight({ points: [] }, { ...scout, surface: "water" });
  try {
    assert(f.parts.length >= 10);
    for (let i = 0; i < 700; i++) f.step([0, -1, 0, 0]);
    assert(!f.end);
    assert(f.contacts.length > 0);
    assert(f.pos.y > 0.27 && f.pos.y < 0.65);
    f.vel.y = -5;
    assert(margin(f) < 0);
  } finally {
    f.dispose();
  }
});
test("mass ledger, tolerance envelope, spare counts and frame-rate comparison", () => {
  for (const preset of presets) {
    const v = vehicle(preset),
      r = estimate(v, 5, 2, 3);
    assert(
      Math.abs(v.kg * 1000 - Object.values(v.masses).reduce((a, b) => a + b)) <
        1e-8,
    );
    assert(r.min < v.hoverSeconds && r.max > v.hoverSeconds);
    assert.equal(r.cost, v.total + 2 * v.prices.battery + 3 * v.prices.prop);
  }
  const c = { ...scout, elevation: 2000 };
  const a = experiment(c, 120),
    b = experiment(c, 30);
  assert.equal(a.path.length, 360);
  assert.equal(drift(a, experiment(c, 120)), 0);
  assert(drift(a, b) > 0 && drift(a, b) < 2);
  assert.notEqual(
    experiment({ ...c, airModel: "isa" }, 120).density,
    a.density,
  );
});
test("gate clearance and impact coordinates use selected model dimensions", () => {
  const wall = [["wall", 0.85, 27, 1, 1, 6, 0]];
  let hit;
  assert.equal(directPath(courses[0].points, wall, 0.26), "");
  assert(directPath(courses[0].points, wall, 0.45, (v) => (hit = v)));
  assert.deepEqual(hit, [0, 3.5, 27.95]);
  const c = validateTrack({ ...courses[0], gateSize: 1.15 });
  assert.equal(gates(c)[0].size, 1.15);
  assert.throws(() => validateTrack({ ...c, gateSize: -1 }));
});
test("glTF traverses multiple meshes, nodes, local transforms and rejects cycles", () => {
  const values = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const prim = { primitives: [{ attributes: { POSITION: 0 } }] };
  const mesh = {
    meshes: [prim, prim],
    nodes: [
      { children: [1], mesh: 0 },
      { mesh: 1, translation: [3, 0, 0], scale: [2, 1, 1] },
    ],
    accessors: [{ count: 3, type: "VEC3", componentType: 5126, bufferView: 0 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [
      {
        uri:
          "data:application/octet-stream;base64," +
          Buffer.from(values.buffer).toString("base64"),
      },
    ],
  };
  const run = () =>
    loadMesh(new TextEncoder().encode(JSON.stringify(mesh)).buffer);
  const item = run();
  assert.equal(item[7].length, 18);
  assert.equal(item[7][9], 0.1);
  assert.equal(item[7][12], 0.5);
  mesh.nodes[1].children = [0];
  assert.throws(run);
});
test("exam criteria, warm-up, tracked orbit and rate-limited descent", () => {
  const f = {
    t: 2,
    pose: () => [0, 8, 35, 0, 0, 0, 1, 0, 1, 0],
    config: scout,
    vel: { y: -1 },
  };
  const exercise = (id) => new Assessment(taskSession(id, courses[0], scout));
  const a = exercise("descent");
  for (let i = 0; i < 22; i++) a.step(f, calm, 0.1);
  assert.equal(f.end, "finish");
  f.end = null;
  const warm = exercise("warm");
  for (const u of [
    [0, 1, 0, 1],
    [-1, 0, -1, 0],
    [1, 0, 1, 0],
    [0, -1, 0, -1],
  ]) {
    warm.step(f, u, 0.1);
    warm.step(f, calm, 0.1);
  }
  assert.equal(f.end, "finish");
  f.end = null;
  const orbit = exercise("orbit");
  orbit.fpv = true;
  for (let i = 0; i < 20; i++) {
    const a = i / 10;
    f.pose = () => [
      10 * Math.sin(a),
      3.5,
      20 + 10 * Math.cos(a),
      0,
      Math.sin(a / 2),
      0,
      Math.cos(a / 2),
      0,
      1,
      0,
    ];
    orbit.step(f, calm, 0.1);
  }
  assert.equal(f.end, "finish");
  assert(new Assessment({ rubric: { limit: 12, smooth: 40 } }).success(20));
});
test("recording, review, synchronized gates, highlights, CSV, annotation validation", () => {
  const f = new Flight(courses[0], scout);
  const frames = [],
    data = [];
  try {
    for (let i = 0; i <= 120; i++) {
      if (i % 6 === 0) {
        frames.push([f.t, ...f.pose()]);
        data.push(metrics(f, calm));
      }
      f.step(calm);
    }
  } finally {
    f.dispose();
  }
  const r = {
    frames,
    data,
    course: courses[0],
    time: frames.at(-1)[0],
    mode: "assist",
    win: false,
    config: scout,
    splits: [],
  };
  assert(validRecord(r));
  assert(!validRecord({ ...r, data: [[0]] }));
  assert(!validRecord({ ...r, marks: [{ at: 0, text: "x", audio: "bad" }] }));
  assert.equal(csv(r).split("\r\n").length, 22);
  assert.match(csv(r), /rotor_4_N/);
  assert(breakdown(r).errors[0] < 0.01);
  assert.equal(median([6, 1, 5, 2]), 3.5);
  const a = { ...r, win: true, splits: [0.25, 0.6] },
    b = { ...a, splits: [0.45, 0.73] };
  assert(raceGhost(a, 0.2, b));
  assert.equal(raceGhost(b, 0.01, a), null);
  assert.equal(topClips([a, b]).length, 2);
  assert.equal(axes([0.14], [[0, false, 0, -1, 1]], 0.15)[0], 0);
  assert.deepEqual([1, 1, -1, -1].map(stick), [1, 1, -1, -1]);
});
test("squads, common gate differences and CSV-safe labels", () => {
  const players = [5, 4, 7, 9, 10, 3].map((t, i) => ({
    name: "=pilot," + i,
    team: i % 2,
    time: t,
    end: "finish",
    splits: [t],
  }));
  assert.equal(canStart("squads", 5), false);
  assert.equal(teamStandings(players)[0].time, 7);
  assert.equal(splitDelta(players[0], players[1]), " №1 -1.00 с");
  assert.match(protocolCSV(players, []), /"'=pilot,0"/);
});
test("season archive and tournament brackets survive restarts without exposing socket information", () => {
  const dir = mkdtempSync(join(tmpdir(), "flight-score-"));
  try {
    const path = join(dir, "ranking.json");
    const data = [{ name: "Лена", names: ["Лена"], time: 14, end: "finish" }];
    const b = scoreboard(path, "A");
    for (const phase of ["qualification", "final"])
      b.record(0, data, false, { phase, event: "event", course: "test" });
    const c = scoreboard(path, "B");
    assert.equal(c.public().tournaments[0].final[0].name, "Лена");
    assert.equal(c.public().archive[0].pilots[0].points, 10);
    assert.deepEqual(c.public().pilots, []);
    c.record(0, data, false);
    assert.deepEqual(scoreboard(path, "B").public(), c.public());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import { invitationStatus } from "../fpv/app/reachability.mjs";
test("Invitation distinguishes loopback, another active client and unknown", () => {
  const live = { readyState: 1, external: true, alive: true };
  assert.equal(invitationStatus("127.0.0.1", [live]), "loopback");
  assert.equal(invitationStatus("192.168.1.30", [live]), "peer");
  for (const patch of [
    { external: false },
    { alive: false },
    { readyState: 3 },
  ])
    assert.equal(
      invitationStatus("192.168.1.30", [{ ...live, ...patch }]),
      "unconfirmed",
    );
});

import { terrainStroke, checkedProps } from "../fpv/app/maps.mjs";
test("Terrain brush, smoothing, obstacle limits and serialization", () => {
  const props = [["crate", 0, 0, 1, 1, 1, 0]];
  const paint = () => terrainStroke(props, [-15, 0], [15, 0], 10, 5);
  assert(paint() > 7);
  const before = structuredClone(props);
  paint();
  assert.deepEqual(before, props);
  const center = props.find((p) => p[0] === "hill" && p[1] === 0 && p[2] === 0);
  assert.equal(center[5], 10);
  assert.equal(directPath([[0, 3, -20]], props).length > 0, true);
  terrainStroke(props, [0, 0], [0, 0], 5, 12, true);
  assert(center[5] < 10 && center[5] > 1);
  assert.deepEqual(props[0], before[0]);
  for (let z = -50; z <= 50; z += 5)
    terrainStroke(props, [-50, z], [50, z], 5, 8);
  assert.equal(props.length, 150);
  assert.deepEqual(checkedProps(JSON.parse(JSON.stringify(props))), props);
});

test("Pico thrust, hover current and consumed charge against Bitcraze reference", async () => {
  const { benchComparison } = await import("../fpv/app/bench.mjs");
  const s = vehicle(presets.find((p) => p.name === "Pico"));
  const ref = benchComparison(s);
  assert(Math.abs(ref.thrust - 0.2807384) < 0.000001);
  assert(Math.abs((ref.mahPerMinute * s.hoverSeconds) / 60 - 350) < 0.001);
  assert(Math.abs(ref.thrustDelta) < 1);
  assert(ref.currentDelta < -18 && ref.currentDelta > -20);
  console.log("Pico", ref, "hover seconds", s.hoverSeconds);
});
