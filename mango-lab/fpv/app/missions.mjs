import { drills, Practice } from "./training.mjs";
import { Vector3 } from "three";
import {
  start,
  routeLength,
  clamp,
  courses,
  presets,
  lessons,
  fmt,
} from "./course.mjs";
import { generated } from "./maps.mjs";
import { note, panel, escape, read, write, download, $, all } from "./ui.mjs";
export const missions = {
  free: [
    "Свободный полёт",
    "Исследуйте площадку. Нажмите «Завершить», чтобы сохранить полёт.",
  ],
  career: ["Карьера", "Три этапа. Завершите трассу, чтобы открыть следующую."],
  duel: [
    "Наперегонки",
    "Обгоните розового соперника. Он летит по центрам ворот со скоростью 2,4 м/с.",
  ],
  endurance: [
    "Выносливость",
    "Два круга на одном аккумуляторе. Следите за напряжением и временем.",
  ],
  style: [
    "Фристайл",
    "Выполните три полных переворота в Acro. Наберите высоту перед началом.",
  ],
  hunt: [
    "Поиск маяков",
    "Найдите три золотых маяка. Приблизьтесь к каждому на 3 м в любом порядке.",
  ],
  parcel: [
    "Курьер",
    "Заберите посылку у оранжевого знака. Доставьте к зелёному знаку ниже 2 м.",
  ],
  photo: [
    "Фотоохота",
    "Наведите камеру FPV на три маяка у достопримечательностей и снимите каждый с расстояния до 20 м.",
  ],
  rescue: [
    "Помощь туристу",
    "Найдите сигнал, затем зависните над ним на высоте 3–6 м на 4 секунды.",
  ],
  deck: [
    "Подвижная платформа",
    "Посадите дрон на движущуюся оранжевую платформу. Скорость относительно платформы при касании ниже 1,8 м/с.",
  ],
  indoor: [
    "Крытая трасса",
    "Пройдите ворота внутри ангара. Не задевайте перегородки.",
  ],
  maze: ["Лабиринт", "Следуйте через проёмы в стенах к последним воротам."],
  eco: ["Последние проценты", "Пройдите трассу с 15% заряда."],
  film: [
    "Кинооператор",
    "Снимайте движущийся автомобиль в FPV с расстояния 4–24 м не менее 8 секунд суммарно.",
  ],
  daily: [
    "Задание дня",
    "У всех один маршрут на день по UTC. Уложитесь в 45 секунд.",
  ],
  land: [
    "Точная посадка",
    "Снизьтесь до касания на оранжевом круге, не дальше 1,6 м от центра. Скорость ниже 1,5 м/с.",
  ],
  gap: ["Узкий проём", "Пройдите три проёма. Летите точно по пунктиру."],
  roll: [
    "Первый переворот",
    "Наберите 15 м и кратко удерживайте крен в Acro. Завершите полный оборот и выровняйтесь.",
  ],
  descent: [
    "Мягкое снижение",
    "Наберите 7 м. Удерживайте снижение от 0,6 до 1,4 м/с в течение 2 секунд. С клавиатуры кратко нажимайте S.",
  ],
  warm: [
    "Разминка",
    "Одновременно отклоните оба стика в указанных направлениях и верните их в центр. Цель — четыре пары команд.",
  ],
  orbit: [
    "Облёт маяка",
    "В режиме FPV облетите маяк на четверть круга, удерживая его в центре кадра. Радиус от 4 до 20 м, плавность от 65%.",
  ],
  exam: [
    "Экзамен",
    "Пройдите «Солнечный луг» за 60 с с плавностью не ниже 65%.",
  ],
};
const lane = [
  [0, 4, 20],
  [-9, 4, 2],
  [9, 4, -16],
  [0, 4, -36],
];
function corridor(points, width) {
  return points.flatMap(([x, y, z]) =>
    [-1, 1].map((dir) => {
      const w = 50 - width - dir * x;
      return ["wall", x + (width + w / 2) * dir, z, w, 1, 17, 0];
    }),
  );
}
const finishAt = (p, a, r) => Math.hypot(p[0] - a[0], p[2] - a[2]) <= r;
const styleKeys = ["roll", "style"];
export function careerProgress() {
  const stage = read("stage", 0);
  return Number.isInteger(stage) ? clamp(stage, 0, courses.length) : 0;
}
export function taskSession(
  id,
  track,
  model,
  day = Math.floor(Date.now() / 86400000),
) {
  const skill = [
    "gap",
    "land",
    "roll",
    "exam",
    "warm",
    "orbit",
    "descent",
  ].includes(id);
  let course = { name: missions[id][0], map: track.map, points: [] },
    config = skill ? presets[0] : model;
  if (id === "daily") {
    let n = day;
    course = {
      name: "Задание · " + new Date(day * 86400000).toISOString().slice(0, 10),
      map: day % 2,
      points: generated(
        () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296,
      ),
    };
    config = presets[0];
  }
  if (id === "land" && model.surface === "foam")
    config = { ...config, surface: "foam", friction: model.friction };
  if (id === "exam") course = courses[0];
  if (id === "career")
    course = courses[Math.min(courses.length - 1, careerProgress())];
  if (id === "maze" || id === "indoor" || id === "gap") {
    course.points = id === "gap" ? lessons[1][2] : lane;
    course.objects = corridor(
      course.points,
      id === "gap" ? 1.35 : id === "maze" ? 3.35 : 6,
    );
    if (id === "indoor")
      course.objects.push(
        ["wall", 0, 0, 106, 106, 1, 18],
        ...[-1, 1].map((s) => ["wall", s * 51, 0, 1, 106, 18, 0]),
      );
  }
  if (["eco", "duel", "endurance"].includes(id)) course = track;
  if (id === "endurance") {
    if (
      track.points.length > 12 ||
      Math.hypot(
        track.points.at(-1)[0] - track.points[0][0],
        track.points.at(-1)[2] - track.points[0][2],
      ) < 8
    )
      course = courses[0];
    course = {
      ...course,
      lapLength: course.points.length,
      points: [...course.points, ...course.points],
      ...(course.bearings
        ? { bearings: [...course.bearings, ...course.bearings] }
        : {}),
      ...(course.gateLayers
        ? { gateLayers: [...course.gateLayers, ...course.gateLayers] }
        : {}),
    };
  }
  if (id === "eco") config = { ...model, charge: 15 };
  return {
    course,
    task: id,
    mode: styleKeys.includes(id) ? "acro" : "assist",
    wind: 0,
    config,
  };
}
export function program(progress) {
  const weakest = lessons.findIndex((_, i) => !progress[i]);
  return weakest === -1
    ? "Все семь уроков пройдены. Время сдавать экзамен."
    : "Следующая тренировка — " + lessons[weakest][0];
}
export function menu(run, training = false) {
  const stage = careerProgress();
  panel(
    training ? "Практикум" : "Режимы полёта",
    `<p>${training ? "Выполните упражнения и сдайте экзамен на Scout." : "Карьера · " + Math.min(3, stage) + " из 3 этапов. Ваш результат сохраняется на этом устройстве."}</p>` +
      Object.entries(missions)
        .filter(
          ([id]) =>
            training ===
            [
              "land",
              "gap",
              "roll",
              "exam",
              "warm",
              "orbit",
              "descent",
            ].includes(id),
        )
        .map(
          ([id, [title, desc]], i) =>
            `<button data-task="${id}" class="choice"><span>${String(i + 1).padStart(2, "0")}</span><span>${title}<small>${desc}</small></span></button>`,
        )
        .join("") +
      (read("diploma", null) && training
        ? '<button id="cert" class="orange">Скачать сертификат</button>'
        : ""),
  );
  for (const el of all("[data-task]")) el.onclick = () => run(el.dataset.task);
  if ($("#cert"))
    $("#cert").onclick = () => downloadDiploma(read("diploma", ""));
}
export function downloadDiploma(result) {
  download(
    "Mango-Academy.txt",
    "Mango Academy • Игровой сертификат пилота\n" +
      result +
      "\nДействует только в симуляторе.",
  );
}
export function speak(line) {
  if (line && window.studioHost?.a11y?.captions) note(line);
  if (!read("coach", false) || !window.speechSynthesis || !line) return;
  speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(line);
  utter.lang = "ru-RU";
  utter.rate = clamp(Number(window.studioHost?.a11y?.speechRate) || 1, 0.5, 2);
  const local = speechSynthesis
    .getVoices()
    .find((v) => v.localService && /^ru/i.test(v.lang));
  if (local) utter.voice = local;
  speechSynthesis.speak(utter);
}
const rivalSpeed = 2.4;
export function bot(course, t) {
  let a = start,
    remaining = t * rivalSpeed;
  for (const b of course.points) {
    const d = b.map((n, j) => n - a[j]),
      l = Math.hypot(...d);
    if (remaining < l) {
      const heading = Math.atan2(-d[0], -d[2]);
      return [
        ...a.map((v, j) => v + (d[j] * remaining) / l),
        0,
        Math.sin(heading / 2),
        0,
        Math.cos(heading / 2),
      ];
    }
    a = b;
    remaining -= l;
  }
  return null;
}
const deckAmplitude = 5;
const deckFrequency = 0.45;
export function markers(id, t) {
  switch (id) {
    case "circle":
    case "land":
    case "deck":
      return [
        [
          id !== "deck" ? 0 : Math.sin(t * deckFrequency) * deckAmplitude,
          0.11,
          19,
        ],
      ];
    case "orbit":
      return [[0, 3.5, 20]];
    case "film":
      return [[Math.sin(t * 0.27) * 16, 0.85, 17 + Math.cos(t * 0.27) * 5]];
    case "parcel":
      return [
        [0, 1.4, 18],
        [15, 1.4, -9],
      ];
    case "rescue":
      return [[-12, 0.8, 3]];
    case "hunt":
    case "photo":
      return [
        [-19, 5, -15],
        [26, 6, 2],
        [0, 5, 15],
      ];
    default:
      return [];
  }
}
export class Assessment {
  constructor(session) {
    this.id = session.task;
    if (Object.hasOwn(drills, this.id)) this.practice = new Practice(session);
    this.rubric = session.rubric;
    if (this.id === "duel")
      this.rivalFinish = routeLength(session.course) / rivalSpeed;
    this.active = new Set();
    this.changes = 0;
    this.rot = 0;
    this.turns = 0;
    this.hold = 0;
    this.goal = "";
    this.found = false;
    this.input = [0, 0, 0, 0];
    this.maxSpeed = 0;
    this.airTime = 0;
  }
  // Match the attitude and tilt of the rendered FPV camera, including delayed frames.
  inFrame(p, time, tilt) {
    const angle = (tilt * Math.PI) / 180;
    const forward = new Vector3(
      0,
      Math.sin(angle),
      -Math.cos(angle),
    ).applyQuaternion({ x: p[3], y: p[4], z: p[5], w: p[6] });
    const film = this.id === "film";
    return markers(this.id, time).findIndex(([x, y, z]) => {
      const delta = new Vector3(x - p[0], y - p[1], z - p[2]),
        distance = delta.length();
      return (
        distance >= (film || this.id === "orbit" ? 4 : 1) &&
        distance <= (film ? 24 : 20) &&
        delta.dot(forward) > (this.id === "orbit" ? 0.985 : 0.94) * distance
      );
    });
  }
  capture(p, time, tilt) {
    const i = this.inFrame(p, time, tilt);
    if (this.id === "photo" && i >= 0) this.active.add(i);
  }
  get smooth() {
    return Math.round(
      clamp(100 - (16 * this.changes) / Math.max(2, this.airTime), 0, 100),
    );
  }
  step(f, u, dt) {
    const { id } = this,
      t = f.t,
      p = f.pose(),
      m = markers(id, t);
    this.airTime = t;
    if (this.practice) {
      this.practice.step(f, u, dt, this.fpv);
      this.goal = this.practice.goal;
    }
    this.changes += u.reduce((v, x, i) => v + Math.abs(x - this.input[i]), 0);
    this.input = u;
    this.maxSpeed = Math.max(this.maxSpeed, p[7]);
    // The flight can cross the final gate on the same step as the rival.
    if (id === "duel" && (!f.end || f.end === "finish")) {
      const gap = t - this.rivalFinish;
      // Repeated additions of 1/120 s accumulate small floating-point errors.
      if (gap >= -1e-9) {
        f.end =
          f.end === "finish" && gap <= 1e-9
            ? "Ничья"
            : "Соперник финишировал первым";
        return;
      }
    }
    if (f.end) return;
    const done = () => {
      f.end = "finish";
    };
    if (id === "descent") {
      this.found ||= p[1] >= 7;
      const rate = -f.vel.y;
      this.hold =
        this.found && rate >= 0.6 && rate <= 1.4 && p[1] > 0.6
          ? this.hold + dt
          : 0;
      this.goal = this.found
        ? `↓ ${rate.toFixed(1)} м/с · 0,6–1,4 · ${this.hold.toFixed(1)} / 2 с`
        : "Наберите 7 м";
      if (this.hold >= 2) done();
    }
    if (id === "warm") {
      const pairs = [
        [1, 1, 3, 1, "W + ↑"],
        [0, -1, 2, -1, "A + ←"],
        [0, 1, 2, 1, "D + →"],
        [1, -1, 3, -1, "S + ↓"],
      ];
      const [a, x, b, y, title] = pairs[this.turns];
      if (!this.found) this.found = u[a] * x > 0.32 && u[b] * y > 0.32;
      else if (u.every((v) => Math.abs(v) < 0.1)) {
        this.found = false;
        if (++this.turns >= pairs.length) done();
      }
      this.goal =
        (this.found ? "Оба стика в центр" : title) +
        " · " +
        this.turns +
        " / 4";
    }
    if (id === "orbit") {
      const angle = Math.atan2(p[0], p[2] - 20);
      if (this.fpv && this.inFrame(p, t, f.config.tilt) >= 0) {
        const d = angle - (this.lastAngle ?? angle);
        this.rot += Math.atan2(Math.sin(d), Math.cos(d));
        this.lastAngle = angle;
      } else {
        this.lastAngle = null;
        this.rot = 0;
      }
      this.goal = `Облёт ${Math.round((Math.abs(this.rot) * 180) / Math.PI)}° / 90° · плавность ${this.smooth}%`;
      if (Math.abs(this.rot) >= Math.PI / 2 && this.smooth >= 65) done();
    }
    if (styleKeys.includes(id)) {
      this.rot += f.w.z * dt;
      if (Math.abs(this.rot) > Math.PI * 1.92) {
        this.turns++;
        this.rot = 0;
      }
      const n = id === "roll" ? 1 : 3;
      this.goal = `Обороты ${this.turns} / ${n} · Выровняйтесь`;
      if (
        this.turns >= n &&
        1 - 2 * (p[3] ** 2 + p[5] ** 2) > 0.92 &&
        Math.abs(f.w.z) < 0.6 &&
        p[1] > 1
      )
        done();
    }
    if (["deck", "land"].includes(id)) {
      const dist = Math.hypot(p[0] - m[0][0], p[2] - m[0][2]);
      // Test the downward crossing of the deck surface plus the drone radius.
      // A parked drone must lift off before it can make another attempt.
      const touching = p[1] <= (f.config?.surface === "foam" ? 0.37 : 0.46);
      const contact = touching && this.aboveDeck;
      const speed =
        id === "land"
          ? p[7]
          : Math.hypot(
              f.vel.x -
                deckAmplitude * deckFrequency * Math.cos(t * deckFrequency),
              f.vel.y,
              f.vel.z,
            );
      this.aboveDeck = !touching;
      if (
        contact &&
        dist < 1.6 &&
        f.vel.y < 0 &&
        speed < (id === "land" ? 1.5 : 1.8) &&
        f.impact < 1.5
      ) {
        this.goal = "Посадка выполнена";
        done();
      } else {
        this.goal = touching
          ? "Поднимитесь над площадкой и повторите посадку"
          : `До центра ${dist.toFixed(1)} м · ${speed.toFixed(1)} м/с`;
      }
    }
    if (id === "rescue") {
      const inRange =
        finishAt(p, m[0], 2) && p[1] >= 3 && p[1] <= 6 && p[7] < 0.75;
      this.hold = inRange ? this.hold + dt : 0;
      this.goal = `Зависание ${this.hold.toFixed(1)} / 4 с · 3–6 м`;
      if (this.hold >= 4) done();
    }
    if (id === "hunt" || id === "parcel") {
      m.forEach((a, i) => {
        if (
          (id === "hunt" || (this.active.size === i && p[1] < 2)) &&
          Math.hypot(...a.map((v, j) => p[j] - v)) < 3
        )
          this.active.add(i);
      });
      this.goal =
        id === "parcel"
          ? this.active.size
            ? "К зелёному знаку · ниже 2 м"
            : "Заберите посылку · ниже 2 м"
          : "Маяки " + this.active.size + " / 3";
      if (this.active.size === m.length) done();
    }
    if (id === "film" || id === "photo") {
      const inFrame = this.fpv && this.inFrame(p, t, f.config.tilt) >= 0;
      if (inFrame) this.hold += dt;
      this.goal =
        id === "film"
          ? `Авто в кадре ${this.hold.toFixed(1)} / 8 с`
          : `${inFrame ? "Снимайте!" : "Наведите FPV"} · ${this.active.size} / 3`;
      if (id === "film" ? this.hold >= 8 : this.active.size === 3) done();
    }
  }
  success(t, lesson) {
    if (this.practice) return this.practice.issue(t, this.smooth);
    if (
      this.rubric &&
      (t > this.rubric.limit || this.smooth < this.rubric.smooth)
    )
      return (
        "Условия зачёта · " +
        this.rubric.limit +
        " с, плавность " +
        this.rubric.smooth +
        "%"
      );
    if (lesson === 6 && t >= 55) return "Лимит 55 секунд";
    if (this.id === "exam" && (t > 60 || this.smooth < 65))
      return "Для зачёта нужны 60 с и плавность 65%";
    if (this.id === "daily" && t > 45) return "Лимит 45 секунд";
    return "";
  }
  report(reason) {
    const tip = reason.includes("Удар")
      ? "Сбавьте скорость перед препятствием и заранее выровняйте высоту."
      : reason.includes("границ")
        ? "Следите за границей на мини-карте и раньше начинайте торможение."
        : this.smooth < 65
          ? "Снизьте чувствительность стиков и избегайте резких перекладок."
          : "Попробуйте следующий урок или более сложную трассу.";
    return `<p>Плавность ${this.smooth}% · Пиковая скорость ${Math.round(this.maxSpeed * 3.6)} км/ч</p><p>${tip}</p>`;
  }
}
