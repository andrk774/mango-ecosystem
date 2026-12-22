import assert from "node:assert/strict";
import { Flight, loadPhysics } from "../fpv/app/physics.mjs";
import {
  presets,
  vehicle,
  normalizeModel,
  chargeBattery,
} from "../fpv/app/vehicle.mjs";

const scout = presets[0];
const build = (changes) => vehicle({ ...scout, ...changes });
assert.equal(new Set(presets.map((p) => p.type)).size, 10);
assert.deepEqual(
  presets.slice(0, 3).map((p) => p.name),
  ["Scout", "Sprint", "Vista"],
);
assert.deepEqual(
  normalizeModel({
    name: "Scout",
    motor: "__proto__",
    mass: NaN,
    damage: [0, -8],
    prices: { fc: "0" },
  }),
  scout,
);
assert.equal(normalizeModel({ name: "Sprint", capacity: 1780 }).capacity, 1780);
assert.deepEqual(
  normalizeModel({ cells: 20, damage: [999] }).damage,
  [100, 0, 0, 0],
);
for (let cells = 1; cells <= 8; cells++)
  assert.equal(build({ cells }).config.cells, cells);
for (const c of presets) {
  const s = vehicle(c);
  assert.deepEqual(s.errors, [], c.name);
  assert(s.ratio >= 1.3 && s.hover > 0 && s.hover < 1);
  assert(s.hoverSeconds > 0 && s.total > 0);
  assert.equal(s.layout.length, c.rotors);
  for (const k of ["x", "z", "spin"])
    assert(Math.abs(s.layout.reduce((sum, r) => sum + r[k], 0)) < 1e-8);
}
for (const change of [
  { frame: 85 },
  { diameter: 6 },
  { cells: 1 },
  { rotors: 8 },
  { offset: 99 },
  { payload: 1800 },
  { charge: 0 },
])
  assert(build(change).errors.length > 0, JSON.stringify(change));
const base = build({});
assert.equal(
  build({ prices: { motor: base.prices.motor + 10, camera: 1 } }).total,
  base.total + 40,
);
assert(build({ pitch: 4 }).thrust > base.thrust);
assert(build({ airTemp: 40, elevation: 2500 }).density < base.density);
assert(build({ material: "alloy" }).kg > base.kg);
assert(build({ offset: 42 }).inertia.x > base.inertia.x);
assert(build({ camera: 100 }).cg > base.cg);
assert(build({ chemistry: "Li-ion" }).batteryMass < base.batteryMass);
assert(build({ wear: 85 }).usableMah < base.usableMah);
assert(build({ airTemp: -20 }).usableMah < base.usableMah);
const used = { ...scout, charge: 10, wear: 11 };
assert(chargeBattery(used, 15).charge > 10);
assert(chargeBattery(used, 15).charge < 100);
assert.equal(chargeBattery(used, 120).charge, 100);
assert(chargeBattery(used, 120).wear > used.wear);
assert.equal(used.charge, 10);

await loadPhysics();
const run = (
  changes,
  count = 120,
  sticks = [0, 0, 0, 0],
  mode = "assist",
  wind = 0,
) => {
  const f = new Flight({ points: [] }, { ...scout, ...changes }, mode, wind);
  try {
    for (let i = 0; i < count && !f.end; i++)
      f.step(typeof sticks === "function" ? sticks(i) : sticks);
    const pose = f.pose();
    assert.equal(pose.length, 10);
    assert(pose.every(Number.isFinite));
    return {
      pose,
      stats: f.telemetry(),
      end: f.end,
      service: f.service(),
      w: f.w.toArray(),
    };
  } finally {
    f.dispose();
  }
};
for (const c of presets) {
  const { pose, end, stats, service } = run(c, 600);
  assert.equal(end, undefined, c.name);
  assert(Math.abs(pose[1] - 3.5) < 0.05, c.name);
  assert(
    stats.seconds > 0 &&
      stats.current > 0 &&
      stats.watts > 0 &&
      stats.usedMah > 0,
  );
  assert(stats.cell > 3 && stats.cell < 4.2 && stats.sag > 0);
  assert(Math.abs(stats.voltage - c.cells * stats.cell) < 1e-6);
  assert.equal(stats.cellVoltages.length, c.cells);
  assert(
    Math.abs(stats.cellVoltages.reduce((a, b) => a + b) - stats.voltage) < 1e-6,
  );
  assert.equal(stats.rpm.length, c.rotors);
  assert(stats.rpm.every((x) => x > 0));
  assert(
    stats.motorTemp > c.airTemp &&
      stats.escTemp > c.airTemp &&
      stats.batteryTemp > c.airTemp,
  );
  assert(service.wear > 0 && service.charge < 100);
  assert.equal(c.wear, 0);
}
// Exercise the full pack range with compatible frames and controllers.
for (const [i, presetIndex] of [3, 3, 9, 0, 4, 1, 7, 7].entries()) {
  const c = { ...presets[presetIndex], cells: i + 1 };
  assert.deepEqual(vehicle(c).errors, []);
  const { stats, end } = run(c);
  assert.equal(end, undefined);
  assert.equal(stats.cellVoltages.length, i + 1);
  assert(stats.cellVoltages.every((v) => v > 3 && v <= 4.2));
}
const overheated = run({ charge: 95, airTemp: 50, mass: 610 }, 120 * 45);
assert.match(overheated.stats.warning, /Перегрев мотора/);
assert.match(overheated.stats.warning, /Перегрев ESC/);
assert.equal(
  run({ charge: 6, wear: 90, airTemp: -25, capacity: 250 }).end,
  "Просадка напряжения",
);
assert(run({}, 240, [0, 0, 0, 0], "assist", 1.7).pose[0] > 0.1);
const roll = [0, 0, 0.6, 0];
const bank = run({}, 15, roll);
assert(new Set(bank.stats.rpm.map(Math.round)).size > 1);
assert(bank.pose[5] < 0);
assert.notEqual(bank.pose[5], run({ pidP: 5 }, 15, roll).pose[5]);
assert.notEqual(bank.pose[5], run({ pidD: 0 }, 15, roll).pose[5]);
assert.notEqual(bank.pose[5], run({ pidI: 0 }, 15, roll).pose[5]);
assert.notEqual(bank.pose[5], run({ fc: "Pro" }, 15, roll).pose[5]);
assert.notEqual(bank.pose[5], run({ frame: 350 }, 15, roll).pose[5]);
const idle = run({});
assert(Math.abs(run({}, 600, [0, 0, 0, 0], "acro").pose[1] - 3.5) < 0.05);
const offset = run({ offset: 35 }).stats.rpm;
assert(offset[0] > offset[1] && offset[3] > offset[2]);
const cold = run({ airTemp: -20, wear: 65 });
assert(
  cold.stats.sag > idle.stats.sag && cold.stats.seconds < idle.stats.seconds,
);
assert(run({ elevation: 3000 }).stats.rpm[0] > idle.stats.rpm[0]);
assert(run({}, 60, [0.7, 0, 0, 0]).pose[4] < 0);
assert(
  run({}, 45, [0, 0, 0, 1], "angle").pose[3] <
    run({}, 45, [0, 0, 0, 1]).pose[3],
);
const max = run({}, 60, [0, 1, 0, 0], "acro");
assert(
  max.stats.current > idle.stats.current && max.stats.cell < idle.stats.cell,
);
assert(max.stats.seconds < idle.stats.seconds);
assert(run({ chemistry: "Li-ion" }).stats.sag > idle.stats.sag);
assert(run({ charge: 15 }).stats.warning.length > 0);
assert.equal(run({ charge: 0.001 }).end, "Батарея разряжена");
assert.equal(run({}, 720, (i) => [0, i < 85 ? 1 : 0, 0, 0]).end, undefined);
const descent = run({}, 63, [0, -1, 0, 0]);
assert(descent.stats.wash > 0);
const hit = run({}, 300, [0, -1, 0, 0]);
assert.equal(hit.end, "Удар о препятствие");
assert(hit.stats.ground > 0);
assert(hit.service.damage.some((x) => x > 0));
assert(
  Math.max(...run({ guard: true }, 300, [0, -1, 0, 0]).service.damage) <
    Math.max(...hit.service.damage),
);
const damaged = run({ damage: [50] }, 12);
assert(damaged.stats.warning.length > 0 && Math.abs(damaged.pose[3]) > 0.001);
assert.deepEqual(run({}, 15, roll), bank);
console.log(
  "Garage, ten builds, per-rotor dynamics, power, weather, tuning, damage and service OK",
);
