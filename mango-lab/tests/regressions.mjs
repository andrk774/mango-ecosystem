import { test } from "node:test";
import assert from "node:assert/strict";
import Graph from "../flow/graph.js";
import { courses, presets } from "../fpv/app/course.mjs";
import { validRecord } from "../fpv/app/journal.mjs";

test("Flow selects the proper text color for SSD1306 and ST7789", () => {
  const sketch = (type) => Graph.compile(Graph.make("dev", ["value", type]));
  assert.match(sketch("oled"), /\.setTextColor\(SSD1306_WHITE\);/);
  assert.match(sketch("tft"), /\.setTextColor\(0xffff\);/);
});

test("digital outputs show on/off while debug preserves the number", () => {
  const p = Graph.make("dev", ["value", "led"]);
  p.nodes[0].value = 512;
  for (const type of ["pixels", "debug"]) {
    const n = Graph.node(p, type, 0, 0);
    Graph.connect(p, 1, n.id, 0);
  }
  const mem = Graph.run(p, {}, 0);
  assert.deepEqual([mem[2].y, mem[3].y, mem[4].y], [1, 1, 512]);
  p.nodes[0].value = 0;
  Graph.run(p, mem, 80);
  assert.deepEqual([mem[2].y, mem[3].y, mem[4].y], [0, 0, 0]);
});

test("S3 automatic pin assignment keeps SDA and SCL available for the OLED", () => {
  const p = Graph.make("s3", ["button", "toggle", "oled"]);
  assert.doesNotThrow(() => Graph.compile(p));
  p.nodes[0].pins[0] = 16;
  assert.throws(() => Graph.compile(p), /GPIO 16/);
});

const replay = {
  course: courses[0],
  config: presets[0],
  time: 2,
  mode: "assist",
  win: false,
  frames: [
    [0, 0, 3.5, 35, 0, 0, 0, 1, 0, 1, 0],
    [2, 0, 3.5, 18, 0, 0, 0, 1, 1, 1, 1],
  ],
  splits: [1.9],
};
test("a damaged drone recording cannot crash the scene or become a record", () => {
  assert.ok(validRecord(replay));
  for (const change of [
    { course: { ...replay.course, objects: [null] } },
    { course: { ...replay.course, points: [[0, 3.5, 35]] } },
    { splits: [4] },
    { splits: [] },
    { win: true },
    { time: 1 },
    { time: 30 },
    { frames: [replay.frames[0], [...replay.frames[1].slice(0, 10), -1]] },
  ])
    assert.ok(!validRecord({ ...replay, ...change }), JSON.stringify(change));
  assert.ok(
    validRecord({
      ...replay,
      course: { ...replay.course, points: [] },
      task: "free",
      frames: [replay.frames[0]],
      splits: [],
      time: 0,
      win: true,
    }),
  );
});

test("invalid video settings cannot freeze rendering or make the delay buffer grow forever", async () => {
  global.document = { querySelector: () => ({}) };
  global.localStorage = {
    getItem: (key) =>
      key === "fpv1.visual"
        ? JSON.stringify({
            fps: 0,
            delay: 1e10,
            fov: 0,
            place: 1,
            stereo: true,
          })
        : null,
  };
  try {
    const { visual } = await import("../fpv/app/worlds.mjs");
    assert.deepEqual(
      [visual.fps, visual.delay, visual.fov, visual.place, visual.stereo],
      [60, 0, 86, 1, true],
    );
  } finally {
    delete global.localStorage;
    delete global.document;
  }
});
