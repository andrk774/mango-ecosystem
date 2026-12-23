import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  courses,
  presets,
  vehicle,
  validateTrack,
  gates,
  clamp,
} from "../fpv/app/course.mjs";
import {
  cameraTime,
  controlKnots,
  shapeStick,
  saturation,
  missedSteps,
  exercise,
  ground,
  landingScore,
  Practice,
  week,
  postpone,
  series,
  adapt,
} from "../fpv/app/training.mjs";
import { dragFactor, speeds } from "../fpv/app/dynamics.mjs";
import { loadPhysics, Flight, stepSize } from "../fpv/app/physics.mjs";
import {
  curveGates,
  transform,
  planScale,
  blocked,
  materialList,
  tramCourse,
} from "../fpv/app/scene-tools.mjs";
import { terrainStroke, directPath } from "../fpv/app/maps.mjs";
import { qualification, ranks, protocolCSV } from "../fpv/app/arena-rules.mjs";
import { scoreboard } from "../fpv/app/arena-scores.mjs";
import { subtitles, PerformanceLog } from "../fpv/app/recording.mjs";
import { validRecord, courseKey } from "../fpv/app/journal.mjs";
await loadPhysics();
test("orientation-dependent drag, stationary airspeed, actual front rotor balance", () => {
  const s = vehicle(presets[0]);
  assert(Math.abs(dragFactor(s, 1) / dragFactor(s, 0) - 1.35) < 1e-8);
  assert.deepEqual(speeds({ x: 0, y: 0, z: 0 }, [3, 4]), {
    groundSpeed: 0,
    airSpeed: 5,
  });
  const actual = (offset) => {
    const f = new Flight({ points: [] }, { ...presets[0], offset });
    try {
      for (let i = 0; i < 240; i++) f.step([0, 0, 0, 0]);
      assert(Math.abs(f.pos.y - 3.5) < 0.03);
      return f.rotors.filter((r) => r.z < 0).reduce((v, r) => v + r.thrust, 0);
    } finally {
      f.dispose();
    }
  };
  assert(actual(35) > actual(-35));
});
test("fixed simulation clock, delayed and interrupted view, saturation and overload intervals", () => {
  assert.equal(cameraTime(0.8, 100, 0).toFixed(2), "0.70");
  for (const t of [1.2, 4.2, 7.2])
    assert.equal(cameraTime(t, 100, 250), Math.floor(t));
  assert.equal(stepSize, 1 / 120);
  const intervals = [],
    gaps = [];
  saturation(intervals, 0.1, 0.1, 4);
  saturation(intervals, 0.2, 0.1, 4);
  saturation(intervals, 0.3, 0.1, 0);
  assert.deepEqual(intervals, [[0, 0.2, 4]]);
  missedSteps(gaps, 0.15, 1, stepSize);
  missedSteps(gaps, 0.12, 1.1, stepSize);
  assert.equal(gaps[0][2], 8);
  const perf = new PerformanceLog();
  perf.add("events", 0, 1000);
  for (let i = 1; i <= 100; i++) perf.add("events", 1000 + i, i);
  assert.deepEqual(perf.summary(60500).events, [50, 95, 100]);
  const f = new Flight({ points: [] }, presets[0]);
  try {
    f.step([1, -1, 1, 1]);
    assert(f.saturation > 0);
  } finally {
    f.dispose();
  }
});
test("three monotonic knots and signed interpolation", () => {
  const a = controlKnots([15, 36, 64]);
  for (const [x, y] of [
    [0, 0],
    [0.25, 0.15],
    [0.5, 0.36],
    [-0.75, -0.64],
    [1, 1],
  ])
    assert.equal(shapeStick(x, a), y);
  for (const bad of [
    [0, 25, 50],
    [25, 50, 45],
    [45, 45, 70],
    [1, 2, 100],
    [NaN, 70, 90],
  ])
    assert.throws(() => controlKnots(bad));
});
test("terrain clearance, mirror symmetry, adaptive section, neutral and double confirmation", () => {
  const run = (id) => exercise(id, courses[0]);
  assert.equal(ground({ x: 0, z: 0 }, run("ridge").course.objects), 3);
  run("mirrorL").course.points.forEach(([x, y, z], i) =>
    assert.deepEqual([-x, y, z], run("mirrorR").course.points[i]),
  );
  assert(landingScore(0, 0.5, 2) > landingScore(0.7, 0.8, 1));
  const p = new Practice(run("tutor"));
  assert(!p.handoff(true, true, false));
  assert(!p.handoff(false, true, true));
  assert(p.handoff(true, true, true));
  assert.equal(p.owner, "Ученик");
  let stage;
  for (let i = 0; i < 3; i++) stage = adapt(stage, true, 7);
  assert.equal(stage.n, 2);
  assert.equal(adapt(stage, false, 7).n, 1);
  const orientation = new Practice(run("compass"));
  orientation.index = 1;
  assert.equal(orientation.direction, -1);
  orientation.index = 2;
  assert.equal(orientation.direction, 1);
});
test("stable series and missed session carryover keep completed items", () => {
  const a = series([9, 10, 11]),
    b = series([6, 10, 14]);
  assert.equal(a.mean, b.mean);
  assert(a.sigma < b.sigma);
  const plan = week(20, 100);
  plan[0].done = true;
  const moved = postpone(plan, 1, 106);
  assert(moved[0].done);
  assert.equal(moved[1].day, 107);
  assert.equal(plan[1].day, 101);
});
test("curve spacing, tangent orientation, layer and light persistence", () => {
  const path = [
    [0, 35],
    [0, 14],
    [0, -25],
  ];
  const curve = curveGates(path, 12);
  assert.equal(curve.points.length, 5);
  assert.equal(curveGates(path, 15).points.length, 4);
  const c = validateTrack({
    name: "route",
    map: 0,
    ...curve,
    hour: 7.5,
    layers: [{ name: "Floor", locked: true }],
    gateLayers: curve.points.map(() => 0),
  });
  assert.equal(c.hour, 7.5);
  assert(c.layers[0].locked);
  for (const g of gates(c)) assert(Math.abs(g.dz + 1) < 1e-8);
  assert.throws(() => validateTrack({ ...c, gateLayers: [0] }));
  assert.throws(() => validateTrack({ ...c, hour: 24 }));
  assert.equal(planScale([0, 0], [300, 400], 10), 0.02);
  assert.throws(() => planScale([0, 0], [0, 0], 10));
});
test("exact transform preserves distances, updated collision and line of sight agree", () => {
  const gate = [0, 3, 2],
    wall = ["wall", 0, 0, 8, 1, 5, 0];
  transform([gate, wall], [0, 0], [3, 5], 37.2);
  assert(Math.abs(Math.hypot(gate[0] - wall[1], gate[2] - wall[2]) - 2) < 1e-9);
  const saved = structuredClone([gate, wall]);
  assert.throws(() => transform([gate, wall], [0, 0], [60, 0], 90));
  assert.deepEqual([gate, wall], saved);
  const obstacle = ["wall", 2, 10, 8, 1, 6, 0],
    path = [[0, 3, 0]];
  assert.deepEqual(blocked(path, [obstacle]), [1]);
  assert.deepEqual(blocked(path, [obstacle], 28), []);
  transform([obstacle], [2, 10], [0, 0], 90);
  assert.equal(directPath(path, [obstacle]), "");
});
test("level and lower brush respect bounds and locked props", () => {
  const a = ["hill", 0, 35, 5, 5, 2, 0],
    b = ["hill", 5, 35, 5, 5, 5, 0],
    c = ["hill", 10, 35, 5, 5, 8, 0];
  const props = [a, b, c];
  terrainStroke(props, [0, 35], [0, 35], 1, 5, "level");
  assert.deepEqual([a[5], b[5], c[5]], [1, 1, 8]);
  terrainStroke(props, [0, 35], [0, 35], 1, 5, "lower", (p) => p !== a);
  assert.equal(a[5], 1);
  assert(b[5] < 1);
  assert.equal(c[5], 8);
});
test("tram courses have distinct keys, unblocked routes and can be flown with colliders", () => {
  const keys = [];
  for (const long of [false, true]) {
    const c = validateTrack(tramCourse(long));
    assert.equal(directPath(c.points, c.objects), "");
    assert(materialList(c).length >= c.objects.length);
    keys.push(courseKey({ course: c, config: presets[0] }));
    const f = new Flight(c, presets[0]);
    f.addObstacles(c.objects);
    try {
      while (!f.end) {
        const g = f.gates[f.index];
        const steer = (d, v) => clamp(0.5 * d - 0.52 * v, -1, 1);
        f.step([
          0,
          clamp((g.y - f.pos.y) * 0.55, -1, 1),
          steer(g.x + 1.55 * g.dx - f.pos.x, f.vel.x),
          steer(f.pos.z - g.z - 1.55 * g.dz, -f.vel.z),
        ]);
      }
      assert.equal(f.end, "finish");
    } finally {
      f.dispose();
    }
  }
  assert.notEqual(...keys);
});
test("seven pilots, three lanes, ties with timer precision, independent class records after restart", () => {
  const names = "ABCDEFG".split(""),
    heats = qualification(names, 3);
  for (const name of names)
    assert.equal(heats.flat().filter((p) => p === name).length, 3);
  const players = [10, 10.003, 10 + stepSize].map((time, i) => ({
    time,
    name: names[i],
    names: [names[i]],
    end: "finish",
    splits: [time],
  }));
  assert.deepEqual(ranks(players), [1, 1, 3]);
  assert.match(protocolCSV(players, []), /1,"B"/);
  const dir = mkdtempSync(join(tmpdir(), "ranks07-")),
    file = join(dir, "test.json");
  try {
    const board = scoreboard(file);
    board.record(0, players, false, null, "Sprint");
    board.record(0, players.slice(0, 1), false);
    const saved = scoreboard(file).public();
    assert.equal(saved.pilots.length, 4);
    assert.equal(saved.pilots.filter((p) => p.points === 5).length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("legacy poses need no engine; gate and instructor WebVTT cues use the clip origin", () => {
  const record = {
    course: { map: 0, name: "Legacy", points: [] },
    config: presets[0],
    mode: "assist",
    time: 0,
    win: true,
    splits: [],
    frames: [[0, 0, 3.5, 35, 0, 0, 0, 1, 0, 1, 0]],
  };
  assert(validRecord(record));
  assert(!validRecord({ ...record, limits: [["bad"]] }));
  const vtt = subtitles(
    {
      time: 90,
      splits: [4, 64.5],
      marks: [{ at: 6.25, text: "A --> B\n<c>" }],
    },
    5,
    80,
  );
  assert(vtt.startsWith("WEBVTT\n\n00:00:01.250 --> "));
  assert.match(vtt, /00:00:59\.500/);
  assert.match(vtt, /Ворота №2/);
  assert(!vtt.includes("№1"));
  assert(vtt.includes("A --&gt; B &lt;c&gt;"));
});
