import { thrustCurve, peak, response } from "./dynamics.mjs";
// Fictional parts for the game. Dimensions are mm (frame) and inches (props).
export const motors = {
  M08: {
    kv: 21000,
    g: 2,
    cells: [1, 2],
    prop: [1, 2],
    thrust: 0.29,
    price: 650,
  },
  M14: {
    kv: 4500,
    g: 10,
    cells: [2, 4],
    prop: [2, 3.5],
    thrust: 1.9,
    price: 940,
  },
  M18: {
    kv: 2850,
    g: 18,
    cells: [3, 4],
    prop: [3, 4.5],
    thrust: 3,
    price: 1100,
  },
  M22: {
    kv: 1900,
    g: 30,
    cells: [4, 6],
    prop: [4, 5.5],
    thrust: 5.5,
    price: 1550,
  },
  M25: {
    kv: 1520,
    g: 36,
    cells: [4, 6],
    prop: [4.5, 6.5],
    thrust: 6.5,
    price: 1900,
  },
  M28: {
    kv: 1120,
    g: 48,
    cells: [5, 8],
    prop: [6, 8],
    thrust: 8.3,
    price: 2350,
  },
  M31: {
    kv: 840,
    g: 63,
    cells: [6, 8],
    prop: [7, 10],
    thrust: 10,
    price: 3100,
  },
};
export const controllers = {
  Pico: { g: 4, channels: 4, maxS: 4, response: 0.84, price: 1900 },
  Core: { g: 12, channels: 4, maxS: 6, response: 1, price: 2900 },
  Pro: { g: 16, channels: 8, maxS: 8, response: 1.14, price: 4450 },
};
export const materials = {
  plastic: { name: "Пластик", mass: 0.9, strength: 0.77, price: 650 },
  carbon: { name: "Карбон", mass: 1, strength: 1, price: 1800 },
  alloy: { name: "Алюминий", mass: 1.24, strength: 1.16, price: 1250 },
};
export const parts = {
  frame: "Рама",
  motor: "Один мотор",
  prop: "Один винт",
  fc: "Контроллер",
  esc: "Один регулятор",
  battery: "Батарея",
  camera: "Экшн-камера",
  guard: "Защита",
};

const fleet = [
  {
    name: "Scout",
    type: "Учебный",
    frame: 190,
    mass: 236,
    motor: "M18",
    diameter: 4,
    pitch: 3,
    cells: 4,
    capacity: 850,
    color: 0xff692e,
  },
  {
    name: "Sprint",
    type: "Гоночный",
    frame: 215,
    mass: 324,
    motor: "M22",
    diameter: 5,
    pitch: 4.5,
    cells: 6,
    capacity: 1300,
    tilt: 12,
    fc: "Pro",
    color: 0x38dbbd,
  },
  {
    name: "Vista",
    type: "Cinewhoop",
    frame: 200,
    mass: 215,
    motor: "M22",
    diameter: 4,
    pitch: 3.5,
    cells: 6,
    capacity: 1800,
    camera: 95,
    tilt: 6,
    guard: true,
    color: 0xfbb740,
  },
  {
    name: "Pico",
    type: "Tiny Whoop",
    frame: 65,
    mass: 11,
    motor: "M08",
    diameter: 1.25,
    pitch: 1,
    cells: 1,
    capacity: 350,
    fc: "Pico",
    guard: true,
    material: "plastic",
    color: 0xff85bc,
  },
  {
    name: "Flip",
    type: "Фристайл",
    frame: 240,
    mass: 255,
    motor: "M25",
    diameter: 5.5,
    pitch: 4,
    cells: 5,
    capacity: 1350,
    tilt: 19,
    color: 0x81c5ff,
  },
  {
    name: "Terra",
    type: "Дальнолёт",
    frame: 330,
    mass: 340,
    motor: "M28",
    diameter: 7,
    pitch: 4,
    blades: 2,
    cells: 6,
    capacity: 3600,
    chemistry: "Li-ion",
    color: 0xcee95c,
  },
  {
    name: "Hex",
    type: "Гексакоптер",
    rotors: 6,
    frame: 390,
    mass: 455,
    motor: "M25",
    diameter: 6,
    pitch: 4.5,
    cells: 6,
    capacity: 2600,
    fc: "Pro",
    color: 0xc498ff,
  },
  {
    name: "Octa",
    type: "Октокоптер",
    rotors: 8,
    frame: 580,
    mass: 720,
    motor: "M28",
    diameter: 7,
    pitch: 5,
    cells: 8,
    capacity: 3800,
    fc: "Pro",
    color: 0xe1668c,
  },
  {
    name: "Atlas",
    type: "Грузовой",
    frame: 445,
    mass: 520,
    motor: "M31",
    diameter: 9,
    pitch: 5,
    cells: 8,
    capacity: 4500,
    payload: 550,
    fc: "Pro",
    material: "alloy",
    color: 0xefa249,
  },
  {
    name: "Halo",
    type: "С защитой",
    frame: 150,
    mass: 92,
    motor: "M14",
    diameter: 3,
    pitch: 2.5,
    cells: 3,
    capacity: 650,
    guard: true,
    material: "plastic",
    color: 0x54e1e3,
  },
];

const bound = (x, fallback, min, max) =>
  Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : fallback;
const pick = (x, fallback, catalog) =>
  typeof x === "string" && Object.hasOwn(catalog, x) ? x : fallback;

// Normalize both old six-field saves and current garage settings. Never return
// shared mutable arrays, or let unknown part names select object properties.
export function normalizeModel(raw) {
  const c = raw ?? {};
  const p = fleet.find((m) => m.name === c.name) ?? fleet[0];
  const rotors = [4, 6, 8].includes(c.rotors) ? c.rotors : (p.rotors ?? 4);
  const motor = pick(c.motor, p.motor, motors);
  let curve;
  if (c.curve)
    try {
      curve = thrustCurve(c.curve);
    } catch {}
  const prices = {};
  for (const key of Object.keys(parts))
    if (Number.isFinite(c.prices?.[key]))
      prices[key] = Math.round(bound(c.prices[key], 0, 0, 999999));
  return {
    ...(typeof c.uid === "string" && /^[a-z0-9]{1,20}$/.test(c.uid)
      ? { uid: c.uid }
      : {}),
    name: p.name,
    type: p.type,
    frame: Math.round(bound(c.frame, p.frame, 55, 800)),
    rotors,
    material: pick(c.material, p.material ?? "carbon", materials),
    mass: Math.round(bound(c.mass, p.mass, 8, 1600)),
    color: Math.round(bound(c.color, p.color, 0, 0xffffff)),
    guard: typeof c.guard === "boolean" ? c.guard : (p.guard ?? false),
    motor,
    ...(curve ? { curve } : {}),
    shear: bound(c.shear, 0, -8, 8),
    wake: c.wake === true,
    surface: ["ice", "foam", "water", "dry"].includes(c.surface)
      ? c.surface
      : "dry",
    friction: bound(c.friction, 0.5, 0, 2),
    airModel: c.airModel === "isa" ? "isa" : "exp",
    power: curve ? peak(curve) : bound(c.power, motors[motor].thrust, 0.1, 14),
    diameter: bound(c.diameter, p.diameter, 1, 10),
    pitch: bound(c.pitch, p.pitch, 0.5, 8),
    blades: [2, 3, 4].includes(c.blades) ? c.blades : (p.blades ?? 3),
    fc: pick(c.fc, p.fc ?? "Core", controllers),
    cells: Math.round(bound(c.cells, p.cells, 1, 8)),
    capacity: Math.round(bound(c.capacity, p.capacity, 150, 9000)),
    chemistry: ["LiPo", "Li-ion"].includes(c.chemistry)
      ? c.chemistry
      : (p.chemistry ?? "LiPo"),
    offset: bound(c.offset, 0, -100, 100),
    camera: bound(c.camera, p.camera ?? 0, 0, 250),
    payload: bound(c.payload, p.payload ?? 0, 0, 1800),
    tilt: bound(c.tilt, p.tilt ?? 0, 0, 55),
    airTemp: bound(c.airTemp, 20, -25, 50),
    elevation: bound(c.elevation, 0, 0, 5000),
    pidP: bound(c.pidP, 18, 3, 35),
    pidI: bound(c.pidI, 7, 0, 24),
    pidD: bound(c.pidD, 0.22, 0, 0.65),
    charge: bound(c.charge, 100, 0, 100),
    wear: bound(c.wear, 0, 0, 100),
    damage: Array.from({ length: rotors }, (_, i) =>
      bound(c.damage?.[i], 0, 0, 100),
    ),
    prices,
  };
}

export const presets = fleet.map(normalizeModel);

export function vehicle(raw) {
  const c = normalizeModel(raw);
  const motor = motors[c.motor],
    fc = controllers[c.fc],
    material = materials[c.material];
  const n = c.rotors,
    arm = c.frame / 2000;
  const layout = Array.from({ length: n }, (_, i) => {
    const a = (Math.PI * (2 * i + 1)) / n;
    return { x: Math.sin(a), z: -Math.cos(a), spin: i % 2 ? -1 : 1 };
  });
  const ion = c.chemistry === "Li-ion";
  const batteryMass = c.capacity * c.cells * (ion ? 0.017 : 0.026);
  const guardMass = c.guard ? n * c.diameter ** 2 * 0.48 : 0;
  const baseFrame = fleet.find((p) => p.name === c.name).frame;
  const frameMass = c.mass * material.mass * (c.frame / baseFrame);
  const kg =
    (frameMass +
      batteryMass +
      guardMass +
      n * motor.g +
      fc.g +
      c.camera +
      c.payload) /
    1000;
  // Forward center of mass, in mm. Inertia is in local X/Y/Z order (pitch/yaw/roll).
  const cg = (batteryMass * c.offset + c.camera * c.frame * 0.28) / (kg * 1000);
  const radial =
    ((n * motor.g + guardMass + frameMass * 0.42 + 1000 * kg * 0.12) *
      arm ** 2) /
    1000;
  const axial = Math.max(
    0,
    (batteryMass * c.offset ** 2 + c.camera * (c.frame * 0.28) ** 2) / 1e9 -
      kg * (cg / 1000) ** 2,
  );
  const inertia = { x: radial / 2 + axial, y: radial + axial, z: radial / 2 };
  const density =
    c.airModel === "isa"
      ? 1.225 * (1 - 2.25577e-5 * c.elevation) ** 4.25588
      : (1.204 * Math.exp(-c.elevation / 8500) * 293.15) / (273.15 + c.airTemp);
  const nominalSize = (motor.prop[0] + motor.prop[1]) / 2;
  const propLoad =
    (c.diameter / nominalSize) ** 2 *
    (c.pitch / c.diameter / 0.75) ** 0.52 *
    (c.blades / 3) ** 0.45;
  const rpm =
    (motor.kv * 4.2 * c.cells * 0.79) / Math.sqrt(0.55 + 0.45 * propLoad);
  const nominalS =
    motor.cells[0] === 1
      ? 1
      : Math.round((motor.cells[0] + motor.cells[1]) / 2);
  const thrust =
    ((n *
      c.power *
      (c.cells / nominalS) ** 1.55 *
      (density / 1.204) *
      propLoad) /
      (0.55 + 0.45 * propLoad)) *
    (c.guard ? 0.93 : 1);
  const ratio = thrust / (kg * 9.81);
  const hover = response(c.curve, 1 / ratio, true);
  const disk = Math.PI * (0.0127 * c.diameter) ** 2;
  const efficiency =
    0.47 / (1 + 0.32 * Math.abs(1 - propLoad) + 0.04 * (c.blades - 2));
  const powerFactor = 1 / (efficiency * Math.sqrt(2 * density * disk));
  const idleWatts = fc.g * 0.25 + (c.camera ? 3 : 0);
  const hoverWatts = idleWatts + n * powerFactor * ((kg * 9.81) / n) ** 1.5;
  const usableMah =
    c.capacity *
    (1 - c.wear * 0.0045) *
    (1 - Math.max(0, 15 - c.airTemp) * 0.008);
  const hoverSeconds =
    (3.6 * usableMah * (c.charge / 100) * c.cells * (ion ? 3.6 : 3.7)) /
    hoverWatts;
  const clearance =
    c.frame * Math.sin(Math.PI / n) - c.diameter * 25.4 * (c.guard ? 1.12 : 1);
  const errors = [];
  if (clearance < 1)
    errors.push("Винты пересекаются. Увеличьте раму или уменьшите диаметр.");
  if (c.diameter < motor.prop[0] || c.diameter > motor.prop[1])
    errors.push(`Для ${c.motor} нужен диаметр ${motor.prop.join("–")}″.`);
  if (c.cells < motor.cells[0] || c.cells > motor.cells[1])
    errors.push(`Для ${c.motor} нужна батарея ${motor.cells.join("–")}S.`);
  if (n > fc.channels || c.cells > fc.maxS)
    errors.push(
      `${c.fc} поддерживает до ${fc.channels} моторов и ${fc.maxS}S.`,
    );
  if (Math.abs(c.offset) > c.frame * 0.4 || Math.abs(cg) > c.frame * 0.13)
    errors.push("Сместите батарею ближе к центру рамы.");
  if (ratio < 1.3)
    errors.push("Мало тяги. Снизьте массу или выберите более мощные моторы.");
  if (c.charge <= 0) errors.push("Зарядите батарею.");
  const prices = {
    frame: Math.round((material.price * c.frame) / 200),
    motor: motor.price,
    prop: Math.round(8 * c.diameter * c.blades),
    fc: fc.price,
    esc: c.cells * 95,
    battery: Math.round(c.cells * c.capacity * (ion ? 0.42 : 0.32)),
    camera: c.camera * 110,
    guard: Math.round(guardMass * 14),
    ...c.prices,
  };
  const counts = {
    frame: 1,
    motor: n,
    prop: n,
    fc: 1,
    esc: n,
    battery: 1,
    camera: +!!c.camera,
    guard: +c.guard,
  };
  const total = Object.keys(parts).reduce(
    (sum, k) => sum + counts[k] * prices[k],
    0,
  );
  return {
    config: c,
    kg,
    ratio,
    hover,
    thrust,
    cg,
    inertia,
    density,
    arm,
    layout,
    rpm,
    propLoad,
    powerFactor,
    idleWatts,
    usableMah,
    hoverWatts,
    hoverSeconds,
    batteryMass,
    masses: {
      "Основа с ESC и винтами": frameMass,
      Моторы: n * motor.g,
      Батарея: batteryMass,
      Защита: guardMass,
      Контроллер: fc.g,
      Камера: c.camera,
      Груз: c.payload,
    },
    clearance,
    errors,
    prices,
    counts,
    total,
  };
}

// Advance virtual charging time. The final 20% takes twice as long per point.
export function chargeBattery(raw, minutes) {
  const c = normalizeModel(raw);
  const speed = (c.chemistry === "Li-ion" ? 1.1 : 1.65) * (1 - c.wear * 0.003);
  const energy = bound(minutes, 0, 0, 240) * speed;
  const bulk = Math.min(energy, Math.max(0, 80 - c.charge));
  const added = Math.min(100 - c.charge, bulk + (energy - bulk) * 0.5);
  c.charge += added;
  c.wear = Math.min(100, c.wear + added * 0.001);
  return c;
}
