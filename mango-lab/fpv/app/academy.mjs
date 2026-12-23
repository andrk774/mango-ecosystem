import {
  $,
  all,
  panel,
  read,
  write,
  escape,
  note,
  close,
  mapCanvas,
} from "./ui.mjs";
import { fmt, presets, vehicle, clamp, sample } from "./course.mjs";
import {
  drills,
  week,
  exercise,
  postpone,
  adapt,
  series,
} from "./training.mjs";
import { dragFactor } from "./dynamics.mjs";

const today = () => Math.floor(Date.now() / 86400000);
function progress() {
  const p = read("academy07", {});
  const plan = Array.isArray(p?.plan)
    ? p.plan
        .filter(
          (x) =>
            Object.hasOwn(drills, x?.id) &&
            Number.isSafeInteger(x.day) &&
            Math.abs(x.day) < 100000,
        )
        .slice(0, 7)
    : [];
  return {
    plan,
    left: typeof p?.left === "string" ? p.left : "—",
    right: typeof p?.right === "string" ? p.right : "—",
    stage:
      Number.isInteger(p?.stage?.n) &&
      p.stage.n > 0 &&
      p.stage.n <= 24 &&
      [0, 1, 2].includes(p.stage.streak)
        ? p.stage
        : null,
  };
}
const routeKey = (c) => JSON.stringify([c.name, c.map, c.points]);
function stageFor(track) {
  const s = progress().stage;
  return s?.key === routeKey(track) ? s : { n: 1, streak: 0 };
}
export function startPractice(id, track) {
  return exercise(id, track, stageFor(track));
}
export function recordPractice(r, practice, track) {
  if (!practice) return "";
  const p = progress(),
    id = r.task,
    score = practice.score(r.time);
  if (id === "mirrorL") p.left = score;
  if (id === "mirrorR") p.right = score;
  if (id === "adaptive")
    p.stage = {
      ...adapt(stageFor(track), r.win, track.points.length),
      key: routeKey(track),
    };
  const task = p.plan.find((x) => x.id === id);
  if (task && r.win) task.done = true;
  write("academy07", p);
  r.score = score;
  if (id === "analysis") r.firstError = practice.error ?? null;
  if (id === "panorama") r.jerks = practice.jerks;
  if (id.startsWith("mirror"))
    return (
      "<p>Точность по центрам · влево " +
      escape(p.left) +
      " · вправо " +
      escape(p.right) +
      "</p>"
    );
  if (id === "adaptive")
    return (
      "<p>Дальше ворот " + p.stage.n + " · серия " + p.stage.streak + "/3</p>"
    );
  return score ? "<p>" + escape(score) + "</p>" : "";
}
export function coach(track, run) {
  const p = progress(),
    s = stageFor(track),
    day = today();
  panel(
    "Персональные занятия",
    '<div class="rack"><button data-act="flightLab">Лаборатория полёта</button><button data-act="school">Школа</button></div>' +
      '<details class="study" id="weekPlan"><summary>План на неделю · ' +
      p.plan.filter((d) => d.done).length +
      " / " +
      p.plan.length +
      "</summary>" +
      '<label>Минут на неделю<input type="number" min="5" max="35" step="5" value="' +
      (p.plan.length * 5 || 20) +
      '" id="budget"></label><button id="schedule">Распределить по 5 минут</button><p>Даты в UTC. Зачтённые занятия сохраняются при переносе.</p>' +
      p.plan
        .map(
          ({ id, day: d, done }, i) =>
            '<div class="row line"><button data-drill="' +
            id +
            '">' +
            new Date(d * 86400000).toISOString().slice(5, 10) +
            " · " +
            drills[id][0] +
            "</button>" +
            (done
              ? "Зачёт"
              : '<button data-later="' + i + '">Перенести</button>') +
            "</div>",
        )
        .join("") +
      "</details>" +
      "<p>Виражи · влево " +
      escape(p.left) +
      " · вправо " +
      escape(p.right) +
      "</p>" +
      Object.entries(drills)
        .map(
          ([id, [title, desc]], i) =>
            '<button class="choice" data-drill="' +
            id +
            '"><span>' +
            (i + 1) +
            "</span><span>" +
            title +
            "<small>" +
            desc +
            (id === "adaptive"
              ? " · " +
                escape(track.name) +
                " · " +
                s.n +
                "/" +
                track.points.length +
                " · серия " +
                s.streak +
                "/3"
              : "") +
            "</small></span></button>",
        )
        .join(""),
  );
  const save = (plan) => {
    if (write("academy07", { ...p, plan })) {
      coach(track, run);
      $("#weekPlan").open = true;
    }
  };
  $("#schedule").onclick = () =>
    save(
      week(+$("#budget").value, day).map(
        (x) => p.plan.find((y) => x.id === y.id && y.done) || x,
      ),
    );
  for (const b of all("[data-later]"))
    b.onclick = () => save(postpone(p.plan, +b.dataset.later, day));
  for (const b of all("[data-drill]")) b.onclick = () => run(b.dataset.drill);
}
export function stability(rows) {
  const data = rows.filter((r) => r.win && Number.isFinite(r.time)),
    histories = new Map();
  for (const r of data) {
    if (typeof r.skill !== "string") continue;
    if (!histories.has(r.skill)) histories.set(r.skill, []);
    histories.get(r.skill).push(r.time);
  }
  const out = [];
  for (const [skill, list] of histories) {
    if (list.length < 3) continue;
    const a = series(list.slice(0, 3)),
      b = list.length >= 6 && series(list.slice(3, 6));
    const line = (s, title) =>
      title + " · " + s.mean.toFixed(2) + " с · σ " + s.sigma.toFixed(2) + " с";
    out.push(
      "<h3>" +
        escape(skill) +
        "</h3><p>" +
        line(a, "Последняя") +
        (b
          ? "<br>" +
            line(b, "Предыдущая") +
            "<br><b>" +
            (a.sigma === b.sigma
              ? "Равный разброс"
              : a.sigma < b.sigma
                ? "Стабильнее последняя"
                : "Стабильнее предыдущая") +
            "</b>"
          : "") +
        "</p>",
    );
  }
  return (
    '<details class="study"><summary>Стабильность серий</summary><small>Среднее и разброс времени по трём финишам. Для сравнения нужны шесть финишей одного упражнения.</small>' +
    out.join("") +
    "</details>"
  );
}
export function training() {
  const t = read("training07", {});
  return {
    drop: [0, 100, 250, 500].includes(t?.drop) ? t.drop : 0,
    side: t?.side === true,
  };
}
export function flightLab(model, visual, fly) {
  const settings = training();
  panel(
    "Лаборатория полёта",
    '<div class="rack"><button data-act="coach">Занятия</button><button data-act="settings">Кривая стиков</button></div>' +
      "<h3>Виртуальная труба · " +
      escape(model.name) +
      '</h3><label>Поток, м/с<input id="airflow" type="range" min="1" max="25" value="10"><output></output></label><label>Тангаж, °<input type="range" id="attitude" min="0" max="90" value="30"><output></output></label><div id="tunnel"></div>' +
      '<h3>Баланс Scout</h3><label>Сдвиг батареи, мм<input id="shift" type="range" min="-50" max="50" value="0"><output></output></label><p id="balance"></p>' +
      '<h3>Тренировочная камера</h3><label>Задержка FPV, мс<input id="latency" type="number" min="0" max="400" step="10" value="' +
      visual.delay +
      '"></label>' +
      '<label>Заморозка каждые 3 с<select id="gapMs"><option value="0">Нет</option><option value="100">100 мс</option><option value="250">250 мс</option><option value="500">500 мс</option></select></label><label>Вид сбоку<input id="profileView" type="checkbox" ' +
      (settings.side ? "checked" : "") +
      "></label>" +
      "<p>Наберите 5–12 м и удерживайте высоту 3 секунды. Условия камеры сохраняются для одиночных полётов. На финише можно повторить упражнение без пропусков.</p>" +
      '<div class="rack"><button id="applyFlight">Сохранить</button><button class="orange" id="testBalance">Зависание на Scout</button></div>',
  );
  function show() {
    const spec = vehicle(model),
      v = +$("#airflow").value,
      a = +$("#attitude").value;
    const force = (angle) =>
        dragFactor(spec, Math.sin((angle * Math.PI) / 180)) * v * v,
      scale = 65 / force(90);
    const xy = (i) => 3.5 * i + 10 + "," + (90 - force(i) * scale);
    $("#tunnel").innerHTML =
      '<svg viewBox="0 0 340 110" role="img" aria-label="Сопротивление от угла тангажа"><path d="M10 8 V90 H330" stroke="#91c5c4" fill="none"/><polyline points="' +
      Array.from({ length: 91 }, (_, i) => xy(i)).join(" ") +
      '" stroke="#74e7ca" stroke-width="3" fill="none"/><circle cx="' +
      (10 + 3.5 * a) +
      '" cy="' +
      (90 - force(a) * scale) +
      '" r="5" fill="#ff8d5a"/><g fill="currentColor" font-size="10"><text x="12" y="104">0°</text><text x="306" y="104">90°</text><text x="14" y="17">' +
      force(90).toFixed(2) +
      " Н</text></g></svg><small>Сопротивление " +
      force(a).toFixed(3) +
      " Н · учебная модель эффективной площади</small>";
    const offset = +$("#shift").value,
      s = vehicle({ ...presets[0], offset });
    const front =
      (s.layout.reduce(
        (n, { z }) => n + (z < 0 ? 1 - (2 * z * s.cg) / (1000 * s.arm) : 0),
        0,
      ) *
        s.kg *
        9.81) /
      s.layout.length;
    $("#balance").textContent =
      "Центр масс " +
      s.cg.toFixed(1) +
      " мм · тяга висения спереди " +
      front.toFixed(2) +
      " Н · сзади " +
      (s.kg * 9.81 - front).toFixed(2) +
      " Н";
    for (const e of all("#sheet input[type=range]"))
      e.nextElementSibling.value = e.value;
  }
  $("#gapMs").value = settings.drop;
  $("#airflow").oninput = $("#attitude").oninput = $("#shift").oninput = show;
  show();
  const save = () => {
    visual.delay = clamp(+$("#latency").value, 0, 400);
    write("visual", visual);
    write("training07", {
      side: $("#profileView").checked,
      drop: +$("#gapMs").value,
    });
  };
  $("#applyFlight").onclick = () => {
    save();
    close();
  };
  $("#testBalance").onclick = () => {
    save();
    fly({
      course: { map: 0, name: "Зависание · баланс", points: [] },
      config: { ...presets[0], offset: +$("#shift").value },
      mode: "assist",
      wind: 0,
      lesson: 0,
      task: "balance",
    });
  };
}
export function handoff(practice, neutral, resume) {
  panel(
    "Передача управления",
    "<p>Сейчас управляет " +
      practice.owner +
      '. Отпустите клавиши и верните стики в центр.</p><label>Инструктор согласен<input type="checkbox" id="teacherOK"></label><label>Ученик согласен<input type="checkbox" id="pupilOK"></label><p role="status" id="handState"></p><button class="orange" id="transfer">Передать</button><button id="cancelTransfer">Отмена</button>',
    null,
    resume,
  );
  $("#cancelTransfer").onclick = resume;
  $("#transfer").onclick = () => {
    if (
      !practice.handoff(
        $("#teacherOK").checked,
        $("#pupilOK").checked,
        neutral(),
      )
    ) {
      $("#handState").textContent = "Нужны оба согласия и нейтраль.";
      return;
    }
    resume();
    note("Управляет " + practice.owner);
  };
}
export function sideView(p, time, frames) {
  let c = $("#sideView");
  if (!c) {
    c = document.createElement("canvas");
    c.id = "sideView";
    c.width = 360;
    c.height = 170;
    c.setAttribute("aria-label", "Профиль высоты и тангаж за 6 секунд");
    $("#hud").append(c);
  }
  const ctx = c.getContext("2d"),
    scale = 125 / Math.max(15, p[1] + 2);
  ctx.clearRect(0, 0, 360, 170);
  ctx.strokeStyle = "#65dfbf";
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const t = time - 6 + i / 10;
    if (t >= 0) ctx.lineTo(12 + 4.8 * i, 145 - sample(frames, t)[1] * scale);
  }
  ctx.stroke();
  const pitch = Math.asin(clamp(2 * (p[3] * p[6] - p[4] * p[5]), -1, 1));
  ctx.fillStyle = "#fff";
  ctx.font = "18px sans-serif";
  ctx.fillText(
    fmt(time) +
      "   " +
      p[1].toFixed(1) +
      " м   " +
      Math.round((pitch * 180) / Math.PI) +
      "°",
    12,
    164,
  );
  ctx.save();
  ctx.translate(300, 145 - p[1] * scale);
  ctx.rotate(-pitch);
  ctx.fillStyle = "#ff9c57";
  ctx.fillRect(-32, -4, 64, 8);
  ctx.fillRect(-12, -8, 27, 16);
  ctx.fillStyle = "#fff";
  ctx.fillRect(-43, -9, 24, 3);
  ctx.fillRect(19, -9, 24, 3);
  ctx.restore();
}
export function pilotViews(group, course, time, offset) {
  let box = $("#pilotViews");
  if (!box) {
    box = document.createElement("div");
    box.id = "pilotViews";
    $("#hud").append(box);
  }
  for (let i = 0; i < Math.min(3, group.length); i++) {
    if (!box.children[i]) {
      const el = document.createElement("div");
      el.innerHTML =
        '<canvas width="212" height="212"></canvas><small></small>';
      box.append(el);
    }
    const panel = box.children[i],
      r = group[(i + offset) % group.length];
    panel.lastChild.textContent = r.name + " · " + fmt(time);
    mapCanvas(
      panel.firstChild,
      course.points,
      0,
      sample(r.frames, time, r.splits),
    );
  }
}
