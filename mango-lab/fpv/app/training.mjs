import { clamp, start, lessons, presets } from "./course.mjs";

export const engine = "Mango Flight 0.7 · Rapier 0.21 · 120 Гц";
export function controlKnots(points) {
  if (
    !Array.isArray(points) ||
    points.length !== 3 ||
    points.some(
      (x, i) => !Number.isFinite(x) || x <= (points[i - 1] ?? 0) || x >= 100,
    )
  )
    throw Error("Задайте три возрастающих выхода между 0 и 100%.");
  return points.slice();
}
export function shapeStick(value, knots) {
  const u = Math.min(1, Math.abs(value)) * 4,
    i = Math.min(3, Math.floor(u));
  const a = knots[i - 1] ?? 0;
  return (Math.sign(value) * (a + ((knots[i] ?? 100) - a) * (u - i))) / 100;
}

// Simulated camera time only. Repeat a fixed pattern every 3 seconds.
export function cameraTime(t, delay, drop) {
  const at = Math.max(0, t - delay / 1000),
    phase = at % 3;
  return phase >= 1 && phase < 1 + drop / 1000 ? at - phase + 1 : at;
}
export function saturation(intervals, t, dt, bits) {
  if (!bits) return;
  const last = intervals.at(-1);
  if (last && last[2] === bits && Math.abs(last[1] + dt - t) < 1e-6)
    last[1] = t;
  else intervals.push([t - dt, t, bits]);
}
export function missedSteps(gaps, dt, t, step) {
  if (!Number.isFinite(dt) || dt <= 0.1) return;
  const count = Math.floor((dt - 0.1 + 1e-9) / step);
  if (!count) return;
  const last = gaps.at(-1);
  if (last && t <= last[1] + step) {
    last[1] = t + 0.1;
    last[2] += count;
  } else gaps.push([t, t + 0.1, count]);
}
export function series(values) {
  if (!values.length) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    sigma: Math.sqrt(
      values.reduce((s, t) => s + (t - mean) ** 2, 0) / values.length,
    ),
  };
}
export function adapt(stage, ok, limit) {
  const n = clamp(stage?.n || 1, 1, limit),
    streak = ok ? (stage?.streak || 0) + 1 : 0;
  if (!ok) return { n: Math.max(1, n - 1), streak: 0 };
  if (streak >= 3) return { n: Math.min(limit, n + 1), streak: 0 };
  return { n, streak };
}

export const drills = {
  ridge: [
    "Над склоном",
    "Держите высоту 3–4 м над поверхностью. Цель — 60% полёта в коридоре.",
  ],
  mirrorL: ["Левый вираж", "Пройдите трое ворот как можно ближе к центру."],
  mirrorR: ["Правый вираж", "Зеркальный маршрут. Сравните точность виражей."],
  circle: [
    "Посадка в круг",
    "Снижайтесь над оранжевым кругом. Удержитесь на земле 2 секунды после касания.",
  ],
  panorama: [
    "Пейзаж",
    "Пройдите маршрут в FPV со скоростью 3 ± 0,7 м/с и креном до 6°. Цель — половина полёта.",
  ],
  analysis: [
    "Найди ошибку",
    "Пройдите прямую на высоте 3–4 м. Вспомните первый выход из коридора перед разбором.",
  ],
  adaptive: [
    "Растущий маршрут",
    "Три финиша с плавностью от 65% добавят ворота. Ошибка укоротит маршрут.",
  ],
  tutor: [
    "Инструктор и ученик",
    "На одном экране. Инструктор использует клавиатуру, ученик — стики. Передайте управление у первых ворот.",
  ],
  compass: [
    "Без карты",
    "Летите по номерам. После каждых ворот выберите первый поворот левым стиком. Подсказки учитываются.",
  ],
};
export function exercise(id, track, stage) {
  const s = {
    task: id,
    config: presets[0],
    mode: "assist",
    wind: 0,
    course: { name: drills[id][0], map: track.map, points: lessons[1][2] },
  };
  const c = s.course;
  switch (id) {
    case "adaptive": {
      const n = clamp(stage?.n || 1, 1, track.points.length);
      s.course = { ...track, points: track.points.slice(0, n) };
      if (track.bearings) s.course.bearings = track.bearings.slice(0, n);
      if (track.gateLayers) s.course.gateLayers = track.gateLayers.slice(0, n);
      break;
    }
    case "circle":
      c.points = [];
      break;
    case "ridge": {
      const terrain = [0.5, 1, 1.5, 2, 2.5, 3, 2.5, 2, 1.5, 1, 0.5];
      c.objects = terrain.map((h, i) => ["hill", 0, 25 - 5 * i, 22, 5, h, 0]);
      c.points = [
        [0, 4.5, 20],
        [0, 6, 5],
        [0, 5.5, -10],
        [0, 4, -25],
      ];
      break;
    }
    case "mirrorL":
    case "mirrorR":
      c.points = lessons[2][2]
        .slice(0, 3)
        .map(([x, y, z]) => [id === "mirrorL" ? -x : x, y, z]);
      break;
    case "compass":
      s.independent = true;
      c.points = [
        [0, 3.5, 20],
        [-10, 3.5, 5],
        [0, 3.5, -10],
        [-12, 3.5, -27],
        [0, 3.5, -42],
      ];
      break;
    case "panorama":
      c.points = [
        [0, 3.5, 20],
        [2, 4, 3],
        [6, 5, -15],
        [6, 6, -34],
      ];
      c.map = 1;
      s.place = 9;
      break;
  }
  return s;
}
export function ground(p, props) {
  let y = 0;
  for (const [k, x, z, w, d, h, b] of props)
    if (
      k === "hill" &&
      Math.abs(p.x - x) <= w / 2 &&
      Math.abs(p.z - z) <= d / 2
    )
      y = Math.max(y, b + h);
  return y;
}
export function landingScore(dist, speed, steady) {
  return Math.round(
    40 * clamp(1 - dist / 1.6, 0, 1) +
      30 * clamp(1 - speed / 1.5, 0, 1) +
      30 * clamp(steady / 2, 0, 1),
  );
}
const degree = 180 / Math.PI;
export class Practice {
  constructor(s) {
    this.id = s.task;
    this.course = s.course;
    this.good =
      this.steady =
      this.hints =
      this.correct =
      this.index =
      this.transfers =
        0;
    this.aim = [];
    this.jerks = [];
    this.owner = "Инструктор";
  }
  get direction() {
    const i = this.index,
      p = this.course.points;
    if (!i || !p[i]) return 0;
    const [x, , z] = p[i - 1],
      [a, , b] = p[i - 2] || start;
    return Math.sign((x - a) * (p[i][2] - z) - (z - b) * (p[i][0] - x));
  }
  handoff(left, right, neutral) {
    if (!left || !right || !neutral) return false;
    this.owner = this.owner === "Инструктор" ? "Ученик" : "Инструктор";
    this.transfers++;
    return true;
  }
  step(f, input, dt, fpv) {
    const { id } = this,
      p = f.pos;
    if (f.index > this.index) {
      const g = f.gates[this.index];
      this.aim.push(
        clamp(
          1 - Math.hypot(p.x - g.x, p.y - g.y, p.z - g.z) / (g.size - 0.4),
          0,
          1,
        ),
      );
      this.index = f.index;
      this.answered = false;
    }
    if (id === "ridge" || id === "analysis") {
      const h = p.y - ground(p, this.course.objects || []);
      if (h >= 3 && h <= 4) this.good += dt;
      else this.error ??= f.t;
      if (id === "ridge")
        this.goal =
          "Над склоном " +
          h.toFixed(1) +
          " м · в коридоре " +
          this.good.toFixed(1) +
          " с";
    }
    if (id === "circle") {
      const dist = Math.hypot(p.x, p.z - 19);
      if (f.contact && !this.touch)
        this.touch = { dist, speed: Math.abs(this.previousVy ?? 0), at: f.t };
      this.previousVy = f.vel.y;
      if (this.touch) {
        if (dist < 1.6 && p.y < 0.32 && f.vel.length() < 0.35 && f.up.y > 0.98)
          this.steady += dt;
        else this.steady = 0;
        if (!f.end && (this.steady >= 2 || f.t - this.touch.at >= 4))
          f.end = "finish";
      }
      this.goal =
        "До центра " +
        dist.toFixed(1) +
        " м · покой " +
        this.steady.toFixed(1) +
        " / 2 с";
    }
    if (id === "panorama") {
      const bank = Math.abs(f.euler.z) * degree,
        v = f.vel.length(),
        rate = f.w.length();
      if (fpv && bank <= 6 && Math.abs(v - 3) <= 0.7) this.good += dt;
      if (
        Math.abs(rate - (this.rate ?? 0)) / dt > 14 &&
        f.t - (this.jerks.at(-1) ?? -1) > 0.25
      )
        this.jerks.push(f.t);
      this.rate = rate;
      this.goal =
        "Крен " +
        bank.toFixed(0) +
        "° · " +
        v.toFixed(1) +
        " м/с · ровно " +
        this.good.toFixed(1) +
        " с";
    }
    if (
      id === "compass" &&
      this.direction &&
      !this.answered &&
      Math.abs(input[0]) > 0.18
    ) {
      this.answered = true;
      if (Math.sign(input[0]) === this.direction) this.correct++;
    }
    if (id === "tutor") this.goal = this.owner + " · передач " + this.transfers;
  }
  issue(time, smooth) {
    switch (this.id) {
      case "ridge":
        if (this.good < 0.6 * time) return "Нужно 60% в коридоре";
        break;
      case "circle":
        if (
          this.steady < 2 ||
          this.touch?.dist >= 1.6 ||
          this.touch?.speed >= 1.5
        )
          return "Нужны мягкое касание в круге и 2 с покоя";
        break;
      case "panorama":
        if (this.good < 0.5 * time) return "Нужны 50% ровной съёмки";
        break;
      case "adaptive":
        if (smooth < 65) return "Нужна плавность от 65%";
        break;
      case "tutor":
        if (!this.transfers) return "Передайте управление ученику";
        break;
    }
    return "";
  }
  score(time) {
    const pct = (n) => Math.round(n * 100) + "%";
    if (this.id === "compass")
      return (
        "Верные повороты " +
        this.correct +
        "/" +
        (this.course.points.length - 1) +
        " · подсказок " +
        this.hints
      );
    if (this.id === "circle" && this.touch) {
      const { dist, speed } = this.touch;
      return (
        landingScore(dist, speed, this.steady) +
        "/100 · от центра " +
        dist.toFixed(2) +
        " м · скорость снижения " +
        speed.toFixed(2) +
        " м/с · покой " +
        this.steady.toFixed(1) +
        " с"
      );
    }
    if (this.id === "ridge" || this.id === "panorama")
      return (
        "В цели " +
        this.good.toFixed(1) +
        " с · " +
        pct(this.good / (time || 1)) +
        " · " +
        Math.floor(this.good * 10) +
        " баллов"
      );
    if (this.id === "tutor") return "Передач управления " + this.transfers;
    if (this.id.startsWith("mirror"))
      return pct(
        this.aim.reduce((a, b) => a + b, 0) / this.course.points.length,
      );
    return "";
  }
}

export function week(minutes, day) {
  const ids = [
    "ridge",
    "mirrorL",
    "mirrorR",
    "circle",
    "panorama",
    "analysis",
    "adaptive",
  ];
  return ids
    .slice(0, clamp(Math.floor(minutes / 5), 1, 7))
    .map((id, i) => ({ id, day: day + i, done: false }));
}
export function postpone(plan, index, today) {
  return plan.map((p, i) =>
    i === index && !p.done ? { ...p, day: Math.max(today, p.day) + 1 } : p,
  );
}
