// Reproducible host checks. The generated loop is built and run on the host.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const G = require("../flow/graph");
const E = require("../studio/engineering");
const F = require("../studio/engineering07");
const M = F.meter;

function checkFlow() {
  const timed = G.make("dev", ["dht", "milliseconds", "timed", "led"]);
  const button = G.node(timed, "button", 0, 0);
  G.connect(timed, button.id, 3, 1);
  const edges = structuredClone(timed.edges);
  assert.throws(() => G.connect(timed, 1, 3, 0), /°C.*duration.*Convert/);
  assert.deepEqual(edges, timed.edges);
  assert.equal(G.validate(timed).units.get(2), "ms");
  const chain = G.make("dev", ["button", "pass", "not", "toggle", "led"]);
  assert.throws(
    () => G.connect(chain, 4, 2, 0),
    (error) => {
      assert.deepEqual(error.cycle, [3, 4, 2, 3]);
      return true;
    },
  );
  const map = [],
    lines = G.compile(chain, map).split("\n");
  assert.equal(lines[map.indexOf(5)], "// #5 led");
  assert.equal(
    map[lines.findIndex((l) => l.includes("digitalWrite(P5_0, v"))],
    5,
  );
  const fresh = G.make("dev", ["dht", "threshold", "fresh", "led"]);
  fresh.nodes[1].value = 20;
  fresh.nodes[2].value = 1000;
  fresh.nodes[3].start = 1;
  assert.deepEqual(
    E.reference(E.simulate(fresh, "ms,1\n0,45\n999,NaN\n1000,NaN\n1100,60")),
    [
      [0, 1],
      [999, 1],
      [1000, 0],
      [1100, 1],
    ],
  );
  fresh.nodes[2].safe = 1;
  assert.equal(E.simulate(fresh, "ms,1\n0,NaN").samples[0].values[4], 1);
  assert.match(G.compile(fresh), /seen1 && now-sample1<K3/);
  const analog = G.make("dev", ["analog", "median", "debug"]);
  assert.equal(
    E.simulate(analog, "ms,1\n0,5\n1,5\n2,4000\n3,5\n4,5").samples.at(-1)
      .values[3],
    5,
  );
  const lagged = E.simulate(analog, "ms,1\n0,1\n30,300@20\n40,80@10");
  assert.deepEqual(lagged.samples.at(-1).late, [1]);
  assert.equal(lagged.samples.at(-1).values[1], 300);
  assert.throws(() => E.simulate(analog, "ms,1\n0,3@1"), /timestamp/);
  const machine = G.make("dev", ["machine", "debug"]);
  machine.nodes[0].states = [
    [10, 1],
    [20, 2],
    [30, 0],
  ];
  const restored = G.migrate(JSON.parse(JSON.stringify(machine)));
  assert.deepEqual(
    E.reference(E.simulate(restored, "ms\n0\n10\n30\n60\n600000001")),
    [
      [0, 0],
      [10, 1],
      [30, 2],
      [60, 0],
      [600000001, 0],
    ],
  );
  restored.nodes[0].states[0][0] = "12;";
  assert.throws(() => G.compile(restored));
  const fade = G.make("dev", ["value", "ramp", "pwm"]);
  assert.deepEqual(E.reference(E.simulate(fade, "ms\n0\n31\n500\n999\n1100")), [
    [0, 0],
    [31, 7],
    [500, 127],
    [999, 254],
    [1100, 255],
  ]);
  const hold = G.make("dev", ["analog", "hold", "led"]);
  assert.deepEqual(
    E.reference(E.simulate(hold, "ms,1\n0,1\n1,0\n900,1\n1000,0\n1900,0")),
    [
      [0, 1],
      [1, 1],
      [900, 1],
      [1000, 1],
      [1900, 0],
    ],
  );
  const cycle = G.make("dev", ["analog", "toggle", "led"]);
  G.line(cycle, ["analog", "hold", "led"], 1);
  cycle.nodes[1].keep = true;
  const csv = "ms,VCC,1,4\n0,1,1,1\n10,0,1,1\n20,1,0,0";
  assert.deepEqual(E.reference(E.simulate(cycle, csv)), [
    [0, 1, 1],
    [10, 0, 0],
    [20, 1, 0],
  ]);
  const bench = G.make("dev", ["analog", "threshold", "hold", "led"]);
  const test = E.stimuli(bench, "noise", 44, 50, 13);
  const original = E.simulate(bench, test, new Set(), true);
  const at = original.samples.length - 21;
  const snapshot = structuredClone(original.samples[at].memory);
  for (const next of original.samples.slice(at + 1)) {
    snapshot[1].level = next.values[1];
    snapshot[1].produced = next.t;
    G.run(bench, snapshot, next.t, { debounce: true });
    assert.deepEqual(snapshot, next.memory);
  }
  const series = E.sweep(bench, test, 2, 0, 100);
  assert.equal(series.length, 10);
  assert.equal(bench.nodes[1].value, 500);
  const ads = G.make("dev", ["ads", "debug"]);
  const bus = E.simulate(ads, "ms,1\n0,512\n10,OPEN");
  assert.match(
    E.virtualBus(ads, bus.samples[0]).join("\n"),
    /0x48 R 0x02 0x00 ACK/,
  );
  assert.match(E.virtualBus(ads, bus.samples[1]).join("\n"), /0x48 W .*NACK/);
}
function compareNative() {
  const graph = G.make("dev", [
    "analog",
    "median",
    "threshold",
    "hold",
    "ramp",
    "pwm",
  ]);
  graph.nodes[2].value = 2200;
  G.line(graph, ["machine", "stateIs", "led"], 1);
  graph.nodes[6].states = [
    [100, 1],
    [80, 2],
    [150, 0],
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flow07-"));
  try {
    const exe = path.join(tmp, "loop");
    fs.writeFileSync(
      path.join(tmp, "Arduino.h"),
      `
#include <algorithm>
#include <iostream>
#include <cstdint>
using std::min;using std::max;
constexpr int LOW=0,HIGH=1,OUTPUT=2;
struct {void begin(int){}} Serial;
int input,led,pwm;
uint32_t timeMs;
uint32_t millis(){return timeMs;}
int analogRead(int){return input;}
void pinMode(int,int){}
void delay(int){}
void digitalWrite(int,int x){led=x;}
void analogWrite(int,int x){pwm=x;}
`,
    );
    fs.writeFileSync(
      exe + ".cpp",
      G.compile(graph) +
        `
int main(){setup();uint64_t ms;
  while(std::cin>>ms>>input){
    timeMs=ms;loop();
    std::cout<<ms<<","<<pwm<<","<<led<<"\\n";
  }
}`,
    );
    execFileSync("g++", ["-std=c++17", "-I", tmp, exe + ".cpp", "-o", exe]);
    for (const mode of ["noise", "wrap"]) {
      const csv = E.stimuli(graph, mode, 400, 37, 48);
      const input = csv.split("\n").slice(1).join("\n").replaceAll(",", " ");
      const actual = execFileSync(exe, { encoding: "utf8", input }).trim();
      assert.equal(
        actual,
        E.reference(E.simulate(graph, csv))
          .map((r) => r.join(","))
          .join("\n"),
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
async function checkFailure() {
  const p = G.make("dev", ["analog", "threshold", "led"]);
  G.line(p, ["analog", "threshold", "led"], 1);
  G.line(p, ["timer", "led"], 2);
  p.nodes[0].note = "personal";
  p.nodes[0].group = "identifying";
  const csv = [
    "ms,1,4",
    ...Array.from({ length: 100 }, (_, i) =>
      [10 * i, i >= 42 ? 700 : 0, i <= 42 ? 550 : 0].join(","),
    ),
  ].join("\n");
  const trace = E.simulate(p, csv);
  assert.deepEqual(E.violation(trace, 3, 6), {
    start: 420,
    duration: 10,
    open: false,
  });
  assert.deepEqual(E.coverage(trace), [8]);
  const reduced = await E.reduceFailure(p, csv, 3, 6);
  assert.equal(reduced, "ms,1,4\n420,700,550");
  const report = E.failureProject(p, reduced, 3, 6);
  assert.deepEqual(report.testRun.exclusive, [3, 6]);
  assert.equal(report.nodes.length, 6);
  assert.doesNotMatch(JSON.stringify(report), /personal|identifying/);
  assert.ok(
    E.violation(E.simulate(G.migrate(report), report.testRun.csv), 3, 6),
  );
}
function checkMeasurements() {
  assert.equal(M.energy(M.parse("ms,W\n0,10\n1800000,10")).wh, 5);
  assert.deepEqual(
    M.energy(
      [
        [0, 10],
        [10, null],
        [20, 10],
        [60, 10],
      ],
      30,
    ),
    { wh: 0, gaps: 3, missingMs: 60 },
  );
  assert.equal(M.accuracy(10, 0.1, 1), "10.00 ± 0.20 · [9.80, 10.20]");
  assert.deepEqual(
    M.capture(
      [
        [0, 0],
        [5, 0],
        [10, 5],
        [20, 0],
      ],
      2,
      5,
      10,
    ),
    [
      [5, 0],
      [10, 5],
      [20, 0],
    ],
  );
  const signal = Array.from({ length: 1000 }, (_, i) => [
    i,
    Math.sin((Math.PI * i) / 10),
  ]);
  assert.equal(M.spectrum(signal).peak, 50);
  assert.equal(M.spectrum(signal).resolution, 1);
  const pulse = (i) => (i < 60 ? 0 : i < 95 ? 1 : 0);
  assert.equal(
    M.lag(
      Array.from({ length: 200 }, (_, i) => [i * 10, pulse(i), pulse(i - 20)]),
    ).ms,
    200,
  );
  assert.throws(() =>
    M.spectrum([
      [0, 0],
      [1, 0],
      [2, null],
      [3, 0],
    ]),
  );
  assert.throws(() => M.parse("ms,A\n0,2\n0,3"));
  assert.deepEqual(
    M.uart(
      "MANGO METER 50 SCD4x warming 0\nMANGO METER 5100 SCD4x ready 550\nMANGO METER 6100 SCD4x error 0",
    ).map((r) => r.value),
    [null, 550, null],
  );
  assert.throws(() => M.sketch("INA219", 0));
  assert.match(M.sketch("VL53L1X", 0.1), /RangeValid/);
}
function checkFirmware() {
  const image = new Uint8Array(4096).fill(255);
  for (const [i, record] of [
    [170, 80, 1, 2, 0, 144, 0, 0, 0, 80, 0, 0, 110, 118, 115, 0],
    [170, 80, 0, 16, 0, 0, 1, 0, 0, 0, 16, 0, 97, 112, 112, 48, 0],
    [170, 80, 0, 17, 0, 0, 17, 0, 0, 0, 16, 0, 97, 112, 112, 49, 0],
  ].entries())
    image.set(record, i * 32);
  const table = F.partitions(image, 4194304);
  assert.equal(F.partitionDiff(table, table, 4194304)[0].danger, true);
  assert.equal(F.partitionDiff(table, table.slice(1), 4096)[0].changed, true);
  assert.equal(F.otaSpace(table, 1048577).ok, false);
  assert.equal(F.otaSpace(table, 1048577).slots[1].free, -1);
  assert.equal(F.otaSpace(table, 1048576).ok, true);
  assert.throws(() => F.partitions(image, 131072));
  assert.throws(() => F.partitions(new Uint8Array(4096), 4194304, true));
  const p = G.make(),
    manifest = { board: "dev", code: G.compile(p) };
  assert.equal(F.buildReason(p, manifest), "");
  p.nodes[1].x = 900;
  assert.equal(F.buildReason(p, manifest), "");
  p.nodes[0].pins[0] = 27;
  assert.match(F.buildReason(p, manifest), /25.*27/);
  assert.equal(F.buildDiff({ sha256: "a" }, { sha256: "b" }).length, 1);
  assert.equal(
    F.usb.passport(
      'MANGO BOARD {"protocol":1,"interfaces":["I2C"],"extra":"kept"}',
    ).extra,
    "kept",
  );
}
(async () => {
  checkFlow();
  compareNative();
  await checkFailure();
  checkMeasurements();
  checkFirmware();
  console.log(
    "Flow 0.7 · typed ports, stale data, 800 native samples, rewind, reduction, instruments, partition safeguards OK",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
