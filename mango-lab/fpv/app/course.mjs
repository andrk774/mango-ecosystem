import { metadata } from "./scene-tools.mjs";
import { checkedProps } from "./maps.mjs";
export const start = [0, 3.5, 35],
  clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const courses = [
  {
    name: "Солнечный луг",
    map: 0,
    points: [
      [0, 3.5, 20],
      [0, 3.5, 2],
      [5, 4, -16],
      [21, 5, -27],
      [38, 5, -17],
      [39, 4, 8],
      [25, 3.5, 23],
    ],
  },
  {
    name: "Ледяная дуга",
    map: 1,
    points: [
      [0, 4, 21],
      [-10, 6, 5],
      [-26, 9, -7],
      [-24, 12, -28],
      [-6, 10, -39],
      [10, 7, -26],
      [21, 4, -10],
      [26, 6, 9],
      [15, 8, 24],
    ],
  },
  {
    name: "Восьмёрка",
    map: 0,
    points: [
      [0, 3.5, 20],
      [-9, 3, -1],
      [-24, 4, -19],
      [-21, 7, -37],
      [0, 6, -27],
      [9, 4, -5],
      [28, 6, 12],
      [40, 9, -3],
      [25, 9, -22],
      [0, 8, -10],
      [-18, 6, 10],
      [-20, 4, 29],
    ],
  },
];
export const lessons = [
  [
    "Зависание",
    "Зависните между 5 и 12 м на 3 секунды. Отпустите газ в режиме «Помощь». По горизонтали оставайтесь в радиусе 6 м от старта.",
    [[0, 5.5, 20]],
  ],
  [
    "Прямая",
    "Пролетите через три оранжевые арки по порядку. Для движения вперёд наклоните правый стик вверх.",
    [
      [0, 3.5, 21],
      [0, 3.5, 4],
      [0, 3.5, -16],
    ],
  ],
  [
    "Повороты",
    "Поворачивайте левым стиком. Перед поворотом сбавьте скорость и смотрите на следующий номер.",
    [
      [0, 3.5, 20],
      [5, 3.5, 2],
      [20, 3.5, -9],
      [39, 3.5, -9],
    ],
  ],
  [
    "Перепад высот",
    "Пройдите маршрут с набором высоты и снижением. Контролируйте высоту по индикатору.",
    [
      [0, 4, 20],
      [0, 8, 0],
      [0, 12, -18],
      [0, 5, -39],
    ],
  ],
  [
    "Слалом",
    "Пройдите шесть ворот в режиме «Угол». Отпустите правый стик, чтобы выровняться.",
    [
      [0, 3.5, 22],
      [6, 4, 9],
      [-4, 4, -5],
      [6, 5, -18],
      [-3, 5, -31],
      [0, 4, -44],
    ],
  ],
  [
    "Свободный крен",
    "В режиме Acro стик задаёт скорость вращения. Дайте обратный импульс для выравнивания и пройдите три арки.",
    [
      [0, 3.5, 20],
      [0, 4, 1],
      [0, 4, -21],
    ],
  ],
  [
    "Контрольный заезд",
    "Пройдите «Ледяную дугу» в режиме «Угол» быстрее 55 секунд.",
    courses[1].points,
  ],
];
export function validateTrack(v, { allowEmpty = false } = {}) {
  if (
    !v ||
    ![0, 1].includes(v.map) ||
    typeof v.name !== "string" ||
    !v.name.trim() ||
    v.name.length > 36 ||
    !Array.isArray(v.points) ||
    (!allowEmpty && v.points.length < 1) ||
    v.points.length > 24
  )
    throw Error("Нужны название и от 1 до 24 ворот");
  const points = [];
  for (const p of v.points) {
    if (
      !Array.isArray(p) ||
      p.length !== 3 ||
      !p.every(Number.isFinite) ||
      Math.abs(p[0]) > 46 ||
      Math.abs(p[2]) > 46 ||
      p[1] < 3 ||
      p[1] > 16
    )
      throw Error("Координаты вне поля");
    if (
      [start, ...points].some((a) => Math.hypot(p[0] - a[0], p[2] - a[2]) < 8)
    )
      throw Error("Между воротами и стартом нужно оставить 8 м");
    points.push(p.slice());
  }
  const result = { name: v.name.trim(), map: v.map, points };
  if (v.gateSize != null) {
    if (![1.15, 2, 3.05].includes(v.gateSize))
      throw Error("Неизвестный размер ворот");
    if (v.gateSize !== 3.05) result.gateSize = v.gateSize;
  }
  if (v.objects != null) result.objects = checkedProps(v.objects);
  return { ...result, ...metadata(v) };
}
export function routeLength(course) {
  return course.points.reduce((n, b, i) => {
    const a = course.points[i - 1] || course.origin || start;
    return n + Math.hypot(...a.map((v, k) => v - b[k]));
  }, 0);
}
export function gates(course) {
  return course.points.map(([x, y, z], i) => {
    const a = course.points[i - 1] || course.origin || start;
    let dx = x - a[0],
      dz = z - a[2];
    // A single physical entrance must work from the launch pad and from the last gate.
    if (course.lapLength && i % course.lapLength === 0) {
      const last = course.points[course.lapLength - 1];
      const firstLength = Math.hypot(x - start[0], z - start[2]),
        lastLength = Math.hypot(x - last[0], z - last[2]);
      dx = (x - start[0]) / firstLength + (x - last[0]) / lastLength;
      dz = (z - start[2]) / firstLength + (z - last[2]) / lastLength;
      if (Math.hypot(dx, dz) < 0.1) {
        dx = x - start[0];
        dz = z - start[2];
      }
    }
    const heading = course.bearings?.[i];
    if (Number.isFinite(heading)) {
      dx = -Math.sin(heading);
      dz = -Math.cos(heading);
    }
    const l = Math.hypot(dx, dz) || 1;
    return {
      x,
      y,
      z,
      dx: dx / l,
      dz: dz / l,
      angle: Math.atan2(-dx, -dz),
      size: course.gateSize ?? 3.05,
    };
  });
}
export function crosses(g, a, b) {
  if (!g) return false;
  const side = (p) => (p[0] - g.x) * g.dx + (p[2] - g.z) * g.dz;
  const p = side(a),
    q = side(b);
  if (p >= 0 || q < 0) return false;
  const at = (i) => a[i] + ((b[i] - a[i]) * -p) / (q - p);
  return (
    Math.abs((at(0) - g.x) * g.dz - (at(2) - g.z) * g.dx) < g.size - 0.4 &&
    Math.abs(at(1) - g.y) < g.size - 0.4
  );
}
export { vehicle, presets, normalizeModel } from "./vehicle.mjs";
export const fmt = (s) =>
  Number.isFinite(s)
    ? Math.floor(Math.round(s * 100) / 6000) +
      ":" +
      ((Math.round(s * 100) % 6000) / 100).toFixed(2).padStart(5, "0")
    : "—";
export const stick = (v) => zoned(v, 0.06);
const zoned = (v, dead) =>
  Math.abs(v) < dead
    ? 0
    : Math.sign(v) *
      Math.pow((Math.min(1, Math.abs(v)) - dead) / (1 - dead), 1.45);
export function axes(raw, cfg, dead = 0.06) {
  return cfg.map(([i, flip, mid, low, high]) => {
    const v = (raw[i] ?? mid) - mid;
    return zoned(
      (flip ? -v : v) / Math.max(0.1, v < 0 ? mid - low : high - mid),
      dead,
    );
  });
}
export function sample(frames, time, splits) {
  const pose = interpolate(frames, time);
  // Pose frames are sampled at 20 Hz. Splits keep the full physics timestamp.
  if (splits) {
    let i = pose[9];
    while (i > 0 && splits[i - 1] > time) i--;
    while (i < splits.length && splits[i] <= time) i++;
    pose[9] = i;
  }
  return pose;
}
function interpolate(frames, time) {
  const n = frames.length;
  if (time <= frames[0][0]) return frames[0].slice(1);
  if (time >= frames[n - 1][0]) return frames[n - 1].slice(1);
  let a = 0,
    b = n - 1;
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (frames[mid][0] <= time) a = mid;
    else b = mid;
  }
  const x = frames[a],
    y = frames[b],
    t = (time - x[0]) / (y[0] - x[0]),
    s = x.slice(4, 8).reduce((v, k, i) => v + k * y[i + 4], 0) < 0 ? -1 : 1;
  const f = x
    .slice(1)
    .map((v, i) => v + ((i >= 3 && i < 7 ? s : 1) * y[i + 1] - v) * t);
  if (f.length > 9) f[9] = x[10]; // Gate counters change discretely at crossings.
  const l = Math.hypot(...f.slice(3, 7)) || 1;
  for (let i = 3; i < 7; i++) f[i] /= l;
  return f;
}
export class GateTimer {
  constructor() {
    this.last = null;
    this.laps = [];
  }
  read(line) {
    if (line === "MANGO-GATE 1") {
      this.last = null;
      return "ready";
    }
    const m = /^GATE,(\d{1,10}),(\d{1,10})$/.exec(line);
    if (!m) return;
    const id = Number(m[1]),
      stamp = Number(m[2]);
    if (!id || Math.max(stamp, id) > 0xffffffff) return;
    if (!this.last) {
      this.last = { id, stamp };
      return "start";
    }
    if (id <= this.last.id) return;
    const delta = (stamp - this.last.stamp) >>> 0;
    if (id !== this.last.id + 1 || delta > 3600000 || delta < 800) {
      this.last = { id, stamp };
      return "gap";
    }
    this.last = { id, stamp };
    this.laps.push(delta / 1000);
    return "lap";
  }
}
