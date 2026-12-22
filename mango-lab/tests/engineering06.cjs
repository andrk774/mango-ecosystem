// Host comparison exercises the generated loop itself, including uint32 wrap.
// No board or Arduino SDK is required for these tests.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const G = require("../flow/graph"),
  E = require("../studio/engineering");
const p = G.make("dev", ["button", "pulse", "led"]);
p.nodes[1].value = 120;
G.line(p, ["analog", "threshold", "led"], 1);
G.line(p, ["timer", "led"], 2);
G.line(p, ["button", "repeat", "led"], 3);
G.line(p, ["button", "counter", "threshold", "led"], 4);
G.line(p, ["button", "toggle", "led"], 5);
p.nodes[13].value = 2;
const inputs = p.nodes.filter((n) => E.limits(p, n));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flow-test-"));
try {
  const ino = G.compile(p);
  fs.writeFileSync(
    path.join(dir, "Arduino.h"),
    `
#include <cstdint>
#include <cstdio>
#include <iostream>
constexpr int OUTPUT=1,INPUT_PULLUP=2,LOW=0,HIGH=1;
struct {void begin(int){}} Serial;
uint32_t ticks;
int pins[100];
uint32_t millis(){return ticks;}
void delay(int){}
void pinMode(int,int){}
int analogRead(int pin){return pins[pin];}
int digitalRead(int pin){return !pins[pin];}
void digitalWrite(int pin,int value){pins[pin]=value;}
`,
  );
  const exe = path.join(dir, "compare");
  fs.writeFileSync(
    exe + ".cpp",
    ino +
      `
int main(){
  setup();
  uint64_t time;
  while(std::cin>>time){
    ticks=time;
    ${inputs.map((n) => "std::cin>>pins[" + n.pins[0] + "];").join("\n")}
    loop();
    std::cout<<time ${p.nodes
      .filter((n) => n.type === "led")
      .map((n) => '<<","<<pins[' + n.pins[0] + "]")
      .join(" ")} <<"\\n";
  }
}`,
  );
  execFileSync("g++", ["-std=c++17", "-I", dir, exe + ".cpp", "-o", exe]);
  for (const mode of ["boundary", "noise", "wrap", "bounce"]) {
    const csv = E.stimuli(p, mode, 500, 10, 123, 115);
    const expected = E.reference(E.simulate(p, csv));
    const input = csv.split("\n").slice(1).join("\n").replaceAll(",", " ");
    const actual = execFileSync(exe, { input, encoding: "utf8" })
      .trim()
      .split("\n")
      .map((s) => s.split(",").map(Number));
    assert.deepEqual(
      actual,
      expected,
      mode + " step " + E.mismatch(expected, actual),
    );
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
const project = G.make();
const clip = E.fragment(project, new Set([1, 2]));
assert.deepEqual([...E.paste(project, clip)], [4, 5]);
assert.deepEqual(project.edges.at(-1), [4, 5, 0]);
assert.deepEqual(E.issues(project), [[5, "OUT"]]);
const changed = E.reassign(project, "s3");
assert.notDeepEqual(changed.nodes[0].pins, project.nodes[0].pins);
assert.deepEqual([...E.downstream(project, [1])], [1, 2, 3]);
E.layout(project);
assert.ok(project.nodes[1].x > project.nodes[0].x);
const adc = G.make("dev", ["analog", "threshold", "led"]);
assert.match(E.stimuli(adc), /499\n20,500\n30,501/);
assert.throws(() => E.simulate(adc, "ms,1\n0,3\n0,5"));
assert.throws(() => E.simulate(adc, "ms,1\n0,4096"));
const faults = E.simulate(adc, "ms,1\n0,510\n10,NaN\n20,OPEN");
assert.deepEqual(E.reference(faults), [
  [0, 1],
  [10, 1],
  [20, 0],
]);
assert.deepEqual(E.widths(E.reference(faults), 1), [20]);
assert.match(E.vcd(adc, faults.samples), /\$timescale 1ms/);
assert.equal(E.mismatch([[1, 2]], [[1, 3]]), 0);
assert.equal(
  E.truth({ type: "both", value: 0 }),
  "A,B,Y\n0,0,0\n1,0,0\n0,1,0\n1,1,1",
);
assert.equal(
  E.simulate(adc, "ms,1\n0,4095", new Set([2, 3])).samples[0].values[3],
  0,
);
for (const type of ["ads", "expander", "lux"]) {
  const bus = G.line(G.make("dev", [type, "debug"]), [type, "debug"], 1);
  assert.throws(() => G.plan(bus), /I²C/);
  bus.nodes[2].value = 1;
  assert.match(G.compile(bus), /Wire/);
}
assert.equal(G.cloudBody("prompt").contents[0].parts.length, 1);
assert.throws(() => G.cloudBody("prompt", "data:text/html;base64,A"));
console.log(
  "Flow · graph tools, buses, CSV, faults, VCD and 2000 C++/simulator samples OK",
);
const rtc = G.make("dev", ["hour", "debug"]);
const rtcRun = E.simulate(rtc, E.stimuli(rtc, "rtc", 24, 3600000));
assert.equal(rtcRun.samples[10].values[1], 10);
assert.equal(rtcRun.samples[10].values[2], 0);
assert.equal(rtcRun.samples[13].values[2], 13);
assert.throws(() =>
  G.validate({ ...rtc, testRun: { csv: "", ref: [{}], out: [2] } }),
);
const gpio = G.make("dev", ["expander", "expOut"]);
gpio.nodes[1].value = 15;
gpio.reportVersion = true;
assert.match(G.compile(gpio), /writeMCP\(0x14,levelsMCP\)/);
assert.equal(G.run(gpio, { 1: { pressed: true } }, 0)[2].y, 1);
assert.ok(G.compile(gpio).includes(G.programId(gpio)));
const changedGPIO = G.sync(
  gpio,
  G.compile(gpio).replace("K2 = 15;", "K2 = 9;"),
);
assert.notEqual(G.programId(changedGPIO), G.programId(gpio));
gpio.nodes[1].value = 0;
assert.throws(() => G.validate(gpio), /I²C/);
// Both direct vertical escapes are blocked, so the wire needs multiple bends.
const trapped = G.make("dev", ["button", "led"]);
Object.assign(trapped.nodes[0], { x: 0, y: 0 });
Object.assign(trapped.nodes[1], { x: 1050, y: 0 });
for (const [x, y] of [
  [370, 0],
  [150, -155],
  [150, 155],
  [760, -155],
  [760, 155],
])
  trapped.nodes.push({ type: "button", x, y, id: trapped.nodes.length + 1 });
const detour = E.wire(trapped, trapped.edges[0]).d;
let wx = 196,
  wy = 62;
for (const [, axis, pos] of detour.matchAll(/([HV])(-?[\d.]+)/g)) {
  const nx = axis === "H" ? Number(pos) : wx,
    ny = axis === "V" ? Number(pos) : wy;
  for (const n of trapped.nodes.slice(2)) {
    assert(
      !(
        Math.max(nx, wx) > n.x &&
        Math.min(nx, wx) < n.x + 196 &&
        Math.max(ny, wy) > n.y &&
        Math.min(ny, wy) < n.y + 124
      ),
      detour,
    );
  }
  wx = nx;
  wy = ny;
}
assert.deepEqual([wx, wy], [1038, 62]);
