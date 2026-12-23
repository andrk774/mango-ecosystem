import { tramCourse } from "./scene-tools.mjs";
import { PerformanceLog } from "./recording.mjs";
import {
  engine,
  drills,
  cameraTime,
  saturation,
  missedSteps,
} from "./training.mjs";
import {
  coach,
  flightLab,
  stability,
  recordPractice,
  startPractice,
  sideView,
  pilotViews,
  handoff,
  training,
} from "./academy.mjs";
import { english, flightLocale } from "./language.mjs";
import { protocolCSV, splitDelta, phases, classes } from "./arena-rules.mjs";
import {
  report,
  metrics,
  timeline,
  topClips,
  raceGhost,
  progressChart,
  lessonFor,
  replayTools,
} from "./review.mjs";
import { log, updateStoredBuild } from "./bench.mjs";
import { disconnect } from "./telemetry.mjs";
import {
  start,
  clamp,
  courses,
  lessons,
  vehicle,
  presets,
  sample,
  fmt,
  routeLength,
  validateTrack,
} from "./course.mjs";
import { loadPhysics, Flight, stepSize } from "./physics.mjs";
import { createScene } from "./scenery.mjs";
import {
  $,
  all,
  panel,
  sheet,
  close,
  read,
  write,
  escape,
  icon,
  mapCanvas,
  download,
  note,
} from "./ui.mjs";
import { bind, input, prefs, settings, reset, modes } from "./controls.mjs";
import { hangar } from "./garage.mjs";
import { library } from "./library.mjs";
import { editor, timing } from "./workshop.mjs";
import {
  setupPortable,
  toolsMenu,
  movie,
  stopMovie,
  photo,
} from "./portable.mjs";
import { bestFor as best, keepRecent, validRecord } from "./journal.mjs";
import { visual, cinema, worldMenu, places } from "./worlds.mjs";
import { collisions } from "./construction.mjs";
import {
  bot,
  markers,
  Assessment,
  speak,
  program,
  downloadDiploma,
  careerProgress,
  missions,
  menu,
  taskSession,
} from "./missions.mjs";
import { telemetry, sendTelemetry } from "./telemetry.mjs";
import { normalizeModel } from "./vehicle.mjs";
import * as controls from "./controls.mjs";
import { online, phoneInput, phonePanel, judge } from "./online.mjs";

const array = (key) => {
  const value = read(key, []);
  return Array.isArray(value) ? value : [];
};
let perf,
  pendingInput = [],
  activity = performance.now();
function wake() {
  activity = performance.now();
  drawn = -Infinity;
}
for (const event of ["pointerdown", "keydown"])
  window.addEventListener(event, wake, { passive: true });
let assessment,
  camera = {},
  gaps = [],
  limits = [],
  checkpointAt,
  frameTime = -100,
  shot = false,
  info = null,
  lastNotice = -2;
const savedLessons = read("school", {});
const tracks = [...courses],
  progress = Object.fromEntries(
    lessons.flatMap((_, i) => {
      const t = savedLessons[i];
      return Number.isFinite(t) && t > 0 && t <= 300 ? [[i, t]] : [];
    }),
  ),
  remote = new Map();
for (const item of array("custom")) {
  try {
    tracks.push(validateTrack(item));
  } catch {}
}
let selected = clamp(
    Math.trunc(read("selected", 0)) || 0,
    0,
    tracks.length - 1,
  ),
  model = normalizeModel(read("model", presets[0])),
  records = array("records")
    .filter(validRecord)
    .map((r) => ({ ...r, config: normalizeModel(r.config) }));
let art,
  session,
  flight,
  tape,
  data,
  ghost,
  replay,
  network,
  current,
  paused = false,
  elapsed = 0,
  view = "fpv",
  sound = false,
  audio,
  acc = 0,
  previous = 0,
  drawn = 0;
const empty = [...start, 0, 0, 0, 1, 0, 1, 0],
  cameras = ["fpv", "chase", "los"],
  names = ["FPV", "Погоня", "С земли"];
const pack = (p) => p.map((n) => +n.toFixed(4));
const bestFor = (s) => best(records, s);
function beep(message, hz = 580, t = 0.1) {
  if (window.studioHost?.a11y?.captions) {
    // A gate and finish can occur on the same tick. Keep both captions,
    // even if the result dialog opened synchronously on that tick.
    queueMicrotask(() => {
      const parent = sheet.open ? sheet : document.body;
      let box = parent.querySelector(":scope > .fpvCaptions");
      if (!box) {
        box = document.createElement("div");
        box.className = "fpvCaptions";
        box.setAttribute("role", "status");
        parent.append(box);
      }
      const text = document.createElement("div");
      text.textContent = message;
      box.append(text);
      setTimeout(() => {
        text.remove();
        if (!box.childElementCount) box.remove();
      }, 2200);
    });
  }
  if (!sound || !audio) return;
  const osc = audio.createOscillator(),
    g = audio.createGain();
  osc.type = "sine";
  osc.frequency.value = hz;
  g.gain.setValueAtTime(0.055, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t);
  osc.connect(g).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + t);
}
const locate = ["Йосемити · США", "Лаутербруннен · Швейцария"];
const length = (course) => Math.round(routeLength(course));
const gatesText = (n) =>
  n + " " + ([1, 2, 3, 4, 21, 22, 23, 24].includes(n) ? "ворота" : "ворот");
function preview(c, active) {
  const color = active ? "#ff8348" : "#88d9cd";
  return `<svg viewBox="-52 -52 104 104" width="72" height="72" fill="none"><polyline points="${[start, ...c.points].map(([x, , z]) => x + "," + z).join(" ")}" stroke-linecap="round" stroke-linejoin="round" stroke="${color}" stroke-width="4"/>${c.points.map(([x, , z]) => `<circle cx="${x}" cy="${z}" r="4" fill="${color}" stroke="#0e2629" stroke-width="1.5"/>`).join("")}<path fill="#fff" d="M0 26L7 43L0 40L-7 43Z"/></svg>`;
}
function choose(n) {
  selected = n;
  write("selected", n);
  const c = tracks[n];
  art.setup(c, model);
  const title = (track, i) =>
    english && i < courses.length
      ? ["Sunny Meadow", "Ice Arc", "Figure Eight"][i]
      : track.name;
  $("#name").textContent = title(c, n);
  $("#name").classList.toggle("long", c.name.length > 16);
  $("#location").innerHTML =
    icon("MapPin", 17) +
    (visual.place ? places[visual.place] : locate[c.map]) +
    icon("ChevronRight", 16);
  $("#metrics").innerHTML =
    `<span>${icon("Route")}${length(c)} м</span><span>${icon("Flag")}${gatesText(c.points.length)}</span><span>${icon("Mountain")}${["Легко", "Средне", "Сложно"][n] || "Авторская"}</span>`;
  $("#machine").textContent =
    `Mango ${model.name}   ·   ${Math.round(vehicle(model).kg * 1000)} ${english ? "g" : "г"}   ·   ${model.capacity} ${english ? "mAh" : "мА·ч"}`;
  const scroll = $("#cards").scrollLeft;
  $("#cards").innerHTML =
    tracks
      .map(
        (track, i) =>
          `<button class="routeCard ${n === i ? "picked" : ""}" data-track="${i}" aria-pressed="${i === n}">${preview(track, n === i)}<span><b>${String(i + 1).padStart(2, "0")} / ${i >= courses.length ? "МОЯ" : track.map ? "АЛЬПЫ" : "США"}</b><strong translate="no">${escape(title(track, i))}</strong><small>${length(track)} м · ${gatesText(track.points.length)}</small></span></button>`,
      )
      .join("") +
    `<button id="edit" data-act="edit">${icon("Plus", 24)}Редактор</button>`;
  $("#cards").scrollLeft = scroll;
  $(".picked.routeCard").scrollIntoView({
    block: "nearest",
    inline: "nearest",
  });
}
function release() {
  stopMovie();
  shot = false;
  $("#sideView")?.remove();
  $("#pilotViews")?.remove();
  info = null;
  assessment = null;
  lastNotice = -2;
  window.speechSynthesis?.cancel();
  $("#stats").hidden = true;
  for (const id of ["gridOverlay", "axesOverlay", "forceMap"])
    $("#" + id).setAttribute("hidden", "");
  $("#special").hidden = true;
}
function home() {
  art.endXR();
  release();
  close();
  network?.leave();
  network = null;
  remote.clear();
  flight?.dispose();
  flight = null;
  session = null;
  paused = false;
  replay = null;
  ghost = null;
  reset();
  $("#home").hidden = false;
  $("#hud").hidden = true;
  choose(selected);
}
function init(s, play = false, net = null) {
  if (!play && !net) {
    const { errors } = vehicle(s.config);
    if (errors.length) {
      home();
      panel(
        "Проверка перед полётом",
        `<p>${escape(errors.join(" "))}</p><button class="orange" data-act="hangar">Открыть ангар</button>`,
      );
      return;
    }
  }
  close();
  flight?.dispose();
  flight = null;
  reset();
  release();
  controls.beginControl();
  if (!play && !net)
    s = {
      ...s,
      independent: !!(
        prefs.noHints ||
        s.rubric?.independent ||
        s.task === "compass"
      ),
    };
  camera = { ...training(), delay: visual.delay, ...s.camera };
  if (!play && !net) s = { ...s, camera, engine };
  gaps = [];
  limits = [];
  checkpointAt = 2;
  perf = new PerformanceLog();
  pendingInput = [];
  remote.clear();
  session = s;
  network = net;
  replay = play ? { speed: 1, playing: true } : null;
  ghost = !net && !play && prefs.ghost && !s.independent ? bestFor(s) : null;
  elapsed = 0;
  paused = false;
  acc = 0;
  previous = performance.now();
  view = play ? "chase" : "fpv";
  art.setup(s.course, s.config, s.task, s.place ?? visual.place);
  const special = $("#special");
  if (!play && !net) {
    assessment = new Assessment(s);
    const hint =
      drills[s.task]?.[1] || missions[s.task]?.[1] || lessons[s.lesson]?.[1];
    if (!s.independent) speak(hint);
    if (s.task === "compass") {
      special.hidden = false;
      special.textContent = "Подсказать";
      special.onclick = () => {
        const a = assessment.practice;
        a.hints++;
        note(
          (a.direction === 0 ? "Прямо" : a.direction < 0 ? "Влево" : "Вправо") +
            " · подсказок " +
            a.hints,
        );
      };
    }
    if (s.task === "tutor") {
      special.hidden = false;
      special.textContent = "Передать управление";
      special.onclick = () => {
        paused = true;
        const neutral = () =>
          !controls.neutralIssue() &&
          input("keyboard").every((v) => v === 0) &&
          phoneInput(input("sticks")).every((v) => Math.abs(v) < 0.02);
        handoff(assessment.practice, neutral, () => {
          close();
          previous = performance.now();
          paused = false;
        });
      };
    }
    if (s.task === "free" || s.task === "photo") {
      special.hidden = false;
      special.textContent = s.task === "free" ? "Завершить" : "Снимок";
      special.onclick = () => {
        if (s.task === "free") finish("finish");
        else if (view === "fpv") shot = true;
        else note("Переключитесь в FPV");
      };
    }
  }
  $("#home").hidden = true;
  $("#hud").hidden = false;
  $("#playback").hidden = !play;
  $("#pause").hidden = play || !!net;
  $("#count").textContent = net ? "3" : "";
  $("#posInfo").textContent = "";
  $("#pilotTag").textContent = net
    ? "Сеть"
    : play
      ? "Повтор"
      : s.lesson != null
        ? "Школа"
        : modes[s.mode];
  for (const el of all(".joy"))
    el.hidden = play || (!prefs.touch && s.task !== "tutor");
  radarVisibility();
  $("#telemetry").classList.toggle("raise", play);
  current = empty;
  if (play) {
    $("#seek").max = s.time;
    $("#speed").textContent = "1×";
    showPlay();
  } else {
    tape = [[0, ...empty]];
    if (!net)
      flight = new Flight(s.course, s.config, s.mode, s.wind, s.lesson === 0);
    if (flight) {
      if (s.checkpoint) {
        const [x, y, z] = s.checkpoint;
        flight.pos.set(x, y, z);
        flight.body.setTranslation({ x, y, z }, true);
        const g = flight.gates[0];
        flight.heading = g.angle;
        flight.rot.setFromAxisAngle({ x: 0, y: 1, z: 0 }, g.angle);
        flight.body.setRotation(flight.rot, true);
      }
      data = [metrics(flight, [0, 0, 0, 0])];
      collisions(flight, s.course.objects);
      tape[0] = [0, ...pack(flight.pose())];
    }
  }
  beep(play ? "Начало повтора" : net ? "Подготовка к гонке" : "Начало полёта");
}
function radarVisibility() {
  $("#radar").hidden =
    !!session?.independent ||
    !visual.radar ||
    (prefs.touch && !replay && innerWidth >= innerHeight);
}
function newTask(id) {
  const s = taskSession(id, tracks[selected], model);
  if (id === "indoor") s.place = 20;
  if (id === "photo" && !visual.place) s.place = 2;
  init(s);
}
function launch(lesson) {
  const l = lessons[lesson];
  const course = l
    ? {
        name: l[0],
        map: lesson === 6 ? 1 : 0,
        points: lesson === 0 ? [] : l[2],
      }
    : tracks[selected];
  const mode = l
    ? lesson === 5
      ? "acro"
      : lesson >= 4
        ? "angle"
        : "assist"
    : prefs.mode;
  init({
    course,
    config: l ? presets[0] : model,
    mode,
    wind: l ? 0 : prefs.wind,
    lesson,
  });
}
function school() {
  panel(
    "Лётная школа",
    `<div class="rack"><button data-act="coach">Персональные занятия</button><button data-act="flightLab">Лаборатория полёта</button></div><div class="rack"><button class="orange" data-act="practice">Практикум и экзамен</button><button data-act="tips">Как летать</button></div><p>${program(progress)}</p><p>Семь заданий на Scout. У каждого свой режим и личный рекорд. Выберите урок для старта.</p>` +
      progressChart() +
      `<details class="study"><summary>Задание преподавателя</summary>
      <p>Трасса «${escape(tracks[selected].name)}», от старта до выбранных ворот. Для своего маршрута сохраните его в редакторе.</p>
      <label>До ворот №<input type="number" min="1" max="${tracks[selected].points.length}" id="lastGate" value="${tracks[selected].points.length}"></label>
      <label>Лимит, с<input type="number" id="timeRule" min="1" max="300" value="60"></label>
      <label>Плавность, %<input id="smoothRule" type="number" min="0" max="100" value="65"></label>
      <label>Без подсказок<input id="solo" type="checkbox"></label><button id="teach">Начать зачёт</button></details>` +
      lessons
        .map(
          ([title, hint], i) =>
            `<button class="choice" data-lesson="${i}"><span>${progress[i] ? icon("Check") : "0" + (i + 1)}</span><span><b>${title} ${progress[i] ? "· " + fmt(progress[i]) : ""}</b><small>${hint}</small></span></button>`,
        )
        .join(""),
  );
  $("#teach").onclick = () => {
    const track = tracks[selected];
    const course = {
      ...track,
      points: track.points.slice(
        0,
        clamp(Math.round(+$("#lastGate").value), 1, track.points.length),
      ),
    };
    if (course.bearings)
      course.bearings = course.bearings.slice(0, course.points.length);
    if (course.gateLayers)
      course.gateLayers = course.gateLayers.slice(0, course.points.length);
    const rubric = {
      limit: clamp(+$("#timeRule").value, 1, 300),
      smooth: clamp(+$("#smoothRule").value, 0, 100),
      independent: $("#solo").checked,
    };
    init({
      course,
      mode: "assist",
      wind: 0,
      config: presets[0],
      task: "teacher",
      rubric,
    });
  };
}
function remember(result) {
  const old = bestFor(result);
  const pb =
    result.task !== "free" && result.win && (!old || result.time < old.time);
  const previousRecords = records;
  records = keepRecent(records, result);
  for (const old of previousRecords) {
    if (records.length >= 9 || records.includes(old)) continue;
    if (JSON.stringify([...records, old]).length <= 2100000) records.push(old);
  }
  if (write("records", records)) write("recovery07", null);
  return pb;
}
function saveSegment() {
  // Overwrite a single atomic key only after a complete 2 s segment.
  // LocalStorage preserves the last committed prefix on quota failure.
  const r = {
    ...session,
    place: session.place ?? visual.place,
    win: false,
    time: flight.t,
    perf: perf.summary(performance.now()),
    frames: tape,
    data,
    contacts: flight.contacts,
    splits: flight.splits,
    gaps,
    limits,
    issue: "Незавершённый полёт",
    stamp: Date.now(),
  };
  if (!write("recovery07", r)) checkpointAt = Infinity;
}
function finish(reason) {
  if (paused) return;
  paused = true;
  const issue = assessment.success(elapsed, session.lesson);
  const win = reason === "finish" && !issue;
  if (!tape.length || tape.at(-1)[0] < +elapsed.toFixed(5)) {
    tape.push([elapsed, ...pack(flight.pose())]);
    data.push(metrics(flight, assessment.input));
  }
  if (win && session.task === "career")
    write(
      "stage",
      Math.max(careerProgress(), courses.indexOf(session.course) + 1),
    );
  let diploma;
  if (win && session.task === "exam") {
    diploma =
      new Date().toLocaleDateString("ru") +
      " · " +
      fmt(elapsed) +
      " · Плавность " +
      assessment.smooth +
      "%";
    write("diploma", diploma);
  }
  if (session.lesson == null && !session.task) {
    model = normalizeModel({ ...model, ...flight.service() });
    if (write("model", model)) updateStoredBuild(model);
  }
  const r = {
    ...session,
    place: session.place ?? visual.place,
    time: elapsed,
    win,
    frames: tape,
    data,
    contacts: flight.contacts,
    gaps,
    limits,
    perf: perf.summary(performance.now()),
    issue: win ? "" : reason === "finish" ? issue : reason,
    skill: missions[session.task]?.[0] || session.course.name,
    smooth: assessment.smooth,
    splits: flight.splits,
    stamp: Date.now(),
  };
  const practiceReport = recordPractice(
    r,
    assessment.practice,
    tracks[selected],
  );
  const pair = session.paired;
  log(session.config, {
    stamp: r.stamp,
    time: r.time,
    win,
    skill: r.skill,
    smooth: r.smooth,
    issue: r.issue,
    damage: flight.rotors.some((v, i) => v.damage > session.config.damage[i]),
  });
  const pb = remember(r);
  if (win && session.lesson != null && !session.task) {
    progress[session.lesson] = Math.min(
      progress[session.lesson] || Infinity,
      elapsed,
    );
    write("school", progress);
  }
  beep(
    win ? "Финиш · зачтено" : r.issue || "Попытка завершена",
    win ? 900 : 174,
    0.32,
  );
  panel(
    win
      ? pb
        ? "Личный рекорд"
        : "Финиш"
      : reason === "finish"
        ? issue
        : reason,
    `<p>${escape(session.course.name)} · ${modes[session.mode]}</p><h2>${fmt(elapsed)}</h2>
 ${!session.course.points.length ? "" : `<p>Пройдено ворот — ${flight.index} из ${session.course.points.length}</p>`}
 ${practiceReport}
 ${session.task === "analysis" ? '<label>Когда высота вышла за 3–4 м? Секунды<input min="0" max="' + elapsed + '" step="0.05" id="guessAt" type="number"></label><button id="guess">Сверить</button><p id="reveal"></p>' : "<div>" + assessment.report(reason) + report(r) + "</div>"}
 ${pair ? "<p>Сравнение · с пропусками " + fmt(pair.time) + " (" + escape(pair.outcome) + "), без пропусков " + fmt(elapsed) + " (" + escape(win ? "финиш" : r.issue) + ")</p>" : camera.drop ? '<button id="noDrop">Та же попытка без пропусков</button>' : ""}
 ${!win ? `<div class="rack"><button id="mistake">Ошибка · ${fmt(elapsed)}</button><button data-lesson="${lessonFor(r.issue)}">Тренировать · ${lessons[lessonFor(r.issue)][0]}</button></div>` : ""}
 ${diploma ? '<button id="cert">Мой сертификат</button>' : ""}
 ${ghost ? `<p>Предыдущий рекорд · ${fmt(ghost.time)}</p>` : ""}
 <div class="rack">${win && session.lesson != null && session.lesson < 6 ? `<button class="orange" data-lesson="${session.lesson + 1}">Дальше</button>` : ""}<button class="orange" data-act="retry">Ещё раз</button><button data-record="0">Повтор</button><button data-act="exit">На главную</button></div>
 ${flight.splits.map((t, i) => `<div class="row line"><button data-rehearse="${i}">Тренировать №${i + 1}</button><b>${fmt(t)}</b></div>`).join("")}`,
    null,
    home,
  );
  if ($("#guess"))
    $("#guess").onclick = () => {
      const value = $("#guessAt").valueAsNumber;
      if (!(value >= 0 && value <= elapsed))
        return ($("#reveal").textContent = "Укажите время в пределах полёта.");
      $("#reveal").textContent =
        r.firstError == null
          ? "Вы удержали высоту в коридоре."
          : "Первый выход " +
            fmt(r.firstError) +
            " · расхождение " +
            Math.abs(value - r.firstError).toFixed(2) +
            " с";
      $("#reveal").insertAdjacentHTML(
        "beforeend",
        assessment.report(reason) + report(r),
      );
      $("#guess").disabled = true;
    };
  if ($("#noDrop"))
    $("#noDrop").onclick = () =>
      init({
        ...session,
        camera: { ...camera, drop: 0 },
        paired: { time: elapsed, outcome: win ? "финиш" : r.issue },
      });
  if ($("#mistake"))
    $("#mistake").onclick = () => {
      init(r, true);
      elapsed = Math.max(0, r.time - 3);
      note(
        r.issue + " · " + fmt(r.time) + " · " + lessons[lessonFor(r.issue)][0],
      );
    };
  if (!win && flight.index < session.course.points.length)
    $("#mistake").insertAdjacentHTML(
      "afterend",
      `<button data-rehearse="${flight.index}">Отработать ворота №${flight.index + 1}</button>`,
    );
  for (const b of all("[data-rehearse]"))
    b.onclick = () => {
      const i = +b.dataset.rehearse,
        g = flight.gates[i];
      const prior =
        session.course.points[i - 1] || session.course.origin || start;
      const fraction = 6 / Math.hypot(g.x - prior[0], g.z - prior[2]);
      const checkpoint = [
        g.x - g.dx * 6,
        g.y + (prior[1] - g.y) * fraction,
        g.z - g.dz * 6,
      ];
      const course = { ...session.course, points: [session.course.points[i]] };
      delete course.lapLength;
      if (course.gateLayers) course.gateLayers = [course.gateLayers[i]];
      delete course.bearings;
      // Use the original gate orientation on approach and during the replay.
      course.origin = checkpoint;
      init({
        course,
        config: session.config,
        wind: session.wind,
        mode: session.mode,
        checkpoint,
        task: "checkpoint",
      });
    };
  if (diploma) $("#cert").onclick = () => downloadDiploma(diploma);
}
let playlist = [];
function nextClip() {
  const clip = playlist.shift();
  if (!clip) return;
  init(clip.r, true);
  elapsed = clip.start;
  replay.stop = clip.stop;
  replay.clip = true;
  note(clip.r.course.name + " · " + fmt(clip.start));
}
function journal() {
  const interrupted = read("recovery07", null);
  const restore = validRecord(interrupted) && !interrupted.win;
  panel(
    "Журнал полётов",
    `<p>Последний полёт и лучшие заезды на этом устройстве. Выберите запись для просмотра.</p>` +
      progressChart() +
      stability(array("logbook").filter(Boolean)) +
      (restore
        ? '<div class="rack"><button id="recoverFlight">Незавершённый полёт · ' +
          fmt(interrupted.time) +
          '</button><button id="dropFlight">Забыть</button></div>'
        : "") +
      (records.length
        ? `<div class="rack"><button id="highlights">Лучшие участки</button><button id="sessionReport">Отчёт занятий</button></div><label>Записи<select id="recordType"><option value="all">Все полёты</option><option value="practice">Тренировка</option><option value="exam">Экзамен и зачёт</option></select></label>` +
          records
            .map(
              (r, i) =>
                `<button class="choice" data-record="${i}"><span>${icon("Play")}</span><span>${escape(r.course.name)} · ${fmt(r.time)}<small>${r === bestFor(r) ? "Рекорд" : r.win ? "Финиш" : "Сход"} · ${escape(r.config.name)} · ${modes[r.mode]} · ${new Date(r.stamp).toLocaleString("ru")}</small></span></button>${window.studioHost?.openTelemetry ? `<button data-lab-flight="${i}">Графики в лаборатории</button>` : ""}`,
            )
            .join("") +
          '<div class="rack"><button id="erase">Очистить записи</button></div>'
        : "<p>Пока здесь пусто. Начните с прямой в лётной школе.</p>"),
  );
  for (const b of all("[data-lab-flight]"))
    b.onclick = () =>
      window.studioHost?.openTelemetry?.(records[+b.dataset.labFlight]);
  if (restore) {
    $("#dropFlight").onclick = () => {
      write("recovery07", null);
      journal();
    };
    $("#recoverFlight").onclick = () => {
      interrupted.config = normalizeModel(interrupted.config);
      remember(interrupted);
      init(interrupted, true);
    };
  }
  if ($("#recordType")) {
    $("#recordType").onchange = (e) =>
      all("#sheet [data-record]").forEach((b, i) => {
        const r = records[i],
          exam = r.lesson === 6 || ["exam", "teacher"].includes(r.task);
        b.hidden =
          e.target.value !== "all" && exam !== (e.target.value === "exam");
        const button = $('[data-lab-flight="' + i + '"]');
        if (button) button.hidden = b.hidden;
      });
    $("#highlights").onclick = () => {
      playlist = topClips(records);
      if (!playlist.length) {
        $("#highlights").textContent = "Нужен финиш с воротами";
        return;
      }
      nextClip();
    };
    $("#sessionReport").onclick = () => {
      panel(
        "Отчёт занятий",
        progressChart() +
          records
            .map(
              (r, i) =>
                `<div class="line"><b>${escape(r.skill || r.course.name)}</b><p>${r.win ? "Зачтено" : escape(r.issue || "Сход")} · ${fmt(r.time)} · плавность ${Number.isFinite(r.smooth) ? r.smooth + "%" : "—"}</p><button data-record="${i}">Повтор №${i + 1}</button></div>`,
            )
            .join(""),
        null,
        journal,
      );
    };
  }
  if ($("#erase"))
    $("#erase").onclick = () => {
      if (confirm("Удалить все записи и лучшие полёты?")) {
        records = [];
        write("records", []);
        write("recovery07", null);
        journal();
      }
    };
}
function showPlay() {
  $('[data-act="replayPause"]').innerHTML = icon(
    replay.playing ? "Pause" : "Play",
  );
}
function playPause() {
  if (elapsed >= session.time) elapsed = 0;
  replay.playing = !replay.playing;
  if (!replay.playing) stopMovie();
  showPlay();
}
$("#seek").oninput = (e) => (elapsed = Number(e.target.value));
$("#analyse").onclick = () => {
  replay.playing = false;
  stopMovie();
  showPlay();
  replayTools(session, replay, elapsed, records, (t, playing = false) => {
    elapsed = t;
    replay.playing = playing;
    previous = performance.now();
    showPlay();
  });
};
function pause(reason = "") {
  if (!session || paused || network) return;
  if (replay) {
    playPause();
    return;
  }
  paused = true;
  reset();
  panel(
    "Пауза",
    `<p class="alert" id="lostReason">${escape(reason)}</p><p id="neutralState"></p><p>${escape(session.course.name)} · ${fmt(elapsed)}</p><p>${session.independent ? "Без подсказок" : drills[session.task]?.[1] || missions[session.task]?.[1] || lessons[session.lesson]?.[1] || "W/S — высота, A/D — поворот. Стрелки управляют наклоном. C переключает камеру."}</p>
 <div class="rack"><button class="orange" data-act="resume">Продолжить</button><button data-act="retry">Заново</button><button data-act="exit">Выйти</button></div>`,
    null,
    resume,
  );
}
function resume() {
  const issue =
    controls.neutralIssue() ||
    (phoneInput([0, 0, 0, 0]).some((v) => Math.abs(v) > 0.02)
      ? "Верните стики телефона в центр."
      : "");
  if (issue) {
    $("#neutralState").textContent = issue;
    return;
  }
  close();
  previous = performance.now();
  paused = false;
}
function tips() {
  panel(
    "Первый полёт",
    `<p>Дрон уже висит на высоте 3,5 м. Для старта на лугу удерживайте ↑ или сдвиньте правый стик вверх. Летите по пунктиру через оранжевые ворота с лицевой стороны.</p>
 <h3>Левый стик · W S A D</h3><p>Вверх и вниз меняют высоту. Влево и вправо поворачивают нос дрона.</p>
 <h3>Правый стик · стрелки</h3><p>Вперёд, назад и вбок. Для точного манёвра кратко отклоняйте стик. На мини-карте жёлтая стрелка показывает ваш курс.</p>
 <p>С — камера, R — заново, пробел или Esc — пауза. В настройках можно включить стики на экране и USB-пульт. Голубой силуэт повторяет лучший полёт с теми же настройками.</p>
 <div class="rack"><button data-act="school" class="orange">В школу</button><button data-act="settings">Управление</button></div>
 <h3>О рельефе</h3><p>Высоты Mapzen обрезаны и масштабированы. Площадка выровнена. Декорации и трассы вымышлены.</p>
 <small>United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers.</small>`,
  );
}
function display(p, time) {
  const delayed =
    flight && view === "fpv" && !flight.end && (camera.delay || camera.drop);
  const videoTime = delayed
    ? cameraTime(time, camera.delay, camera.drop)
    : time;
  const video = videoTime < time ? sample(tape, videoTime, flight.splits) : p;
  if (flight && camera.side) sideView(p, time, tape);
  if (replay?.follow != null && session.group)
    pilotViews(session.group, session.course, time, replay.follow);
  const rival = ghost
    ? sample(ghost.frames, time, ghost.splits)
    : raceGhost(session, time, replay?.other);
  if (replay) timeline(session, time, replay.other);
  $("#gridOverlay").hidden = !prefs.grid || view !== "fpv";
  if (flight && visual.details) {
    const force = $("#forceMap"),
      f = flight;
    force.removeAttribute("hidden");
    const ray = force.querySelector("line"),
      center = force.querySelectorAll("circle")[1];
    const sum = f.rotors.reduce((n, r) => n + r.thrust, 0) || 1;
    const x = (f.rotors.reduce((n, r) => n + r.x * r.thrust, 0) / sum) * 39,
      z = (f.rotors.reduce((n, r) => n + r.z * r.thrust, 0) / sum) * 39;
    center.setAttribute("cx", x);
    center.setAttribute("cy", z);
    for (const [k, v] of Object.entries({
      x1: x,
      y1: z,
      x2: x + f.up.x * 43,
      y2: z + f.up.z * 43,
    }))
      ray.setAttribute(k, v);
  }
  const { course, config, lesson } = session;
  if (session.task === "duel") {
    const peer = bot(course, time);
    if (peer) remote.set("ai", peer);
    else remote.delete("ai");
  }
  if (flight && time - lastNotice > 0.12) {
    info = flight.telemetry();
    lastNotice = time;
    const extra = $("#stats");
    extra.hidden = !info.warning && !visual.details;
    extra.classList.toggle("warning", !!info.warning);
    extra.textContent = [
      info.warning,
      visual.details
        ? `Земля ${info.groundSpeed.toFixed(1)} · воздух ${info.airSpeed.toFixed(1)} м/с\nЗапас ${Number.isFinite(info.margin) ? info.margin.toFixed(1) + " м" : "нет"} · опоры ${Math.round(info.deformation * 1000)} мм ${info.contact || ""}`
        : null,
      visual.details
        ? `${info.voltage.toFixed(1)} В · ${info.current.toFixed(1)} А · Мотор ${Math.round(info.motorTemp)}° · ESC ${Math.round(info.escTemp)}° · ≈ ${fmt(info.seconds)}\nАКБ ${Math.round(info.batteryTemp)}° · ${info.cellVoltages.map((v) => v.toFixed(2)).join(" / ")} В`
        : null,
    ]
      .filter(Boolean)
      .join("\n");
  }
  sendTelemetry(p, time, course.points.length);
  const g = art.pilot(
    video,
    view,
    videoTime,
    config,
    rival,
    remote,
    info,
    assessment?.active,
    session.independent,
    !!replay,
  );
  if (shot) {
    photo();
    shot = false;
    assessment?.capture(video, videoTime, config.tilt);
  }
  const marker = $("#target");
  marker.hidden = !g || g.meters < 2;
  if (g) {
    let x = g.front ? g.u : -g.u,
      y = g.front ? g.v : -g.v;
    if (!g.front) {
      x = x < 0 ? -1 : 1;
      y = 0;
    }
    marker.style.left = clamp(50 + x * 50, 9, 91) + "%";
    marker.style.top = clamp(50 - y * 50 - 19, 22, 77) + "%";
    marker.innerHTML = `<b>${!g.front || Math.abs(x) > 0.95 ? (x < 0 ? "← " : "→ ") : ""}${Math.round(g.meters)} м</b>`;
  }
  const i = p[9],
    next = course.points[i];
  $("#objective").textContent =
    lesson === 0 && !replay
      ? `Высота 5–12 м · Удержание ${(flight?.hold ?? 0).toFixed(1)} / 3 с`
      : lesson === 0
        ? "Зависание"
        : next
          ? `Ворота ${i + 1} / ${course.points.length} · Высота ${next[1]} м${lesson === 6 ? " · до 0:55" : ""}`
          : "Финиш";
  if (assessment?.goal) $("#objective").textContent = assessment.goal;
  else if (session.task && !course.points.length)
    $("#objective").textContent = missions[session.task]?.[0] || "Полёт";
  if ((visual.stereo && view === "fpv") || session.independent)
    marker.hidden = true;
  if (session.independent)
    $("#objective").textContent =
      "Самостоятельно · " + i + " / " + course.points.length;
  $("#timer").textContent = fmt(time);
  if (!network) {
    const delta =
      ghost && flight && i ? flight.splits[i - 1] - ghost.splits[i - 1] : null;
    $("#posInfo").textContent =
      delta != null
        ? (delta > 0 ? "+" : "") + delta.toFixed(2) + " с"
        : ghost
          ? "Рекорд " + fmt(ghost.time)
          : "";
  }
  $("#telemetry").innerHTML =
    `<span>${icon("Gauge")}${Math.round(p[7] * 3.6)} км/ч</span><span>${icon("ArrowUpFromLine")}${p[1].toFixed(1)} м</span><span>${icon("Battery")}${Math.round(p[8] * 100)}%</span>`;
  if (!$("#radar").hidden)
    mapCanvas(
      $("#radar"),
      course.points.length
        ? course.points
        : markers(session.task, time).filter(
            (a, n) => !assessment?.active.has(n),
          ),
      i,
      p,
      rival,
      remote,
    );
}
function tick(now) {
  const wall = Math.max(0, (now - previous) / 1000);
  const dt = Math.min(0.1, wall);
  previous = now;
  if (!session) {
    if (
      now - drawn >=
        (visual.savePower && now - activity > 12000
          ? 500
          : Math.max(40, 1000 / visual.fps - 1)) &&
      !sheet.open
    ) {
      art.pilot(empty, "home", now / 1000, model, null, remote);
      drawn = now;
    }
  } else if (!paused) {
    if (replay) {
      const end = replay.stop ?? session.time;
      if (replay.playing) {
        const next = Math.min(end, elapsed + dt * replay.speed);
        const hit =
          replay.contacts &&
          session.contacts?.find((t) => t > elapsed + 1e-6 && t <= next + 1e-5);
        elapsed = hit ? Math.min(hit, end) : next;
        if (hit) {
          replay.playing = false;
          stopMovie();
          showPlay();
          note("Касание · " + fmt(hit));
        }
      }
      if (elapsed >= end && replay.playing) {
        if (replay.clip && playlist.length) {
          nextClip();
          return;
        }
        delete replay.stop;
        stopMovie();
        replay.playing = false;
        showPlay();
      }
      $("#seek").value = elapsed;
      if (session.group && replay.follow != null) {
        remote.clear();
        session.group.forEach((pilot, i) => {
          const p = sample(pilot.frames, elapsed, pilot.splits);
          if (i === replay.follow) {
            current = p;
            $("#judgePilot").textContent = pilot.name + " →";
          } else remote.set(i, p);
        });
      } else current = sample(session.frames, elapsed, session.splits);
    } else if (network) {
      network.send(phoneInput(input()));
    } else {
      acc += dt;
      missedSteps(gaps, wall, flight.t, stepSize);
      const tutor = session.task === "tutor";
      const sticks =
          tutor && assessment.practice.owner === "Инструктор"
            ? input("keyboard")
            : phoneInput(input(tutor ? "sticks" : "all")),
        index = flight.index;
      while (acc >= stepSize && !flight.end) {
        if (pendingInput.length) {
          const tickAt = performance.now();
          for (const at of pendingInput)
            perf.add("events", tickAt, tickAt - at);
          pendingInput = [];
        }
        flight.step(sticks);
        saturation(limits, flight.t, stepSize, flight.saturation);
        assessment.fpv = view === "fpv";
        assessment.step(flight, sticks, stepSize);
        if (flight.impact > 1.5) controls.buzz?.();
        acc -= stepSize;
        if (Math.round(flight.t / stepSize) % 6 === 0 || flight.end) {
          tape.push([+flight.t.toFixed(5), ...pack(flight.pose())]);
          data.push(metrics(flight, sticks));
          if (!flight.end && flight.t + 1e-8 >= checkpointAt) {
            checkpointAt += 2;
            saveSegment();
          }
        }
      }
      if (flight.index > index) {
        beep("Пройдены ворота №" + flight.index);
        if (
          !session.independent &&
          session.lesson != null &&
          flight.gates[flight.index]
        )
          speak(
            "Ворота " +
              (flight.index + 1) +
              ", высота " +
              flight.gates[flight.index].y,
          );
      }
      current = flight.pose();
      elapsed = flight.t;
    }
    if (
      now - frameTime >= 1000 / visual.fps - 1 ||
      flight?.end ||
      now < frameTime
    ) {
      frameTime = now;
      const renderAt = performance.now();
      display(current, elapsed);
      if (flight) perf.add("draws", renderAt, performance.now() - renderAt);
    }
    if (flight?.end) finish(flight.end);
  }
}
function openRoom() {
  online({
    selected: Math.min(selected, 2),
    exit: home,
    launch(course, room) {
      init(
        {
          course,
          mode: "assist",
          config: presets[classes[room.category]],
          wind: 0,
        },
        false,
        room,
      );
    },
    state(me, others, delay) {
      if (!network) return;
      current = me.pose;
      elapsed = me.time;
      remote.clear();
      for (const o of others) remote.set(o.id, o.pose);
      $("#count").textContent = delay > 0 ? Math.ceil(delay / 1000) : "";
      $("#posInfo").textContent = me.end
        ? (me.end === "finish" ? "Финиш" : me.end) + "\nЖдём остальных"
        : others
            .map(
              (o) =>
                o.name +
                " · " +
                (o.end
                  ? o.end === "finish"
                    ? fmt(o.time)
                    : "сход"
                  : o.pose[9] + "/" + session.course.points.length) +
                splitDelta(me, o),
            )
            .join("\n");
    },
    results(players, summary) {
      paused = true;
      panel(
        "Итоги гонки",
        (summary.teams
          ?.map(
            (t) =>
              `<h3>${escape(t.team)} · ${fmt(t.time)}</h3><small>${escape(t.names.join(", "))}</small>`,
          )
          .join("") || "") +
          players
            .map(
              (p, i) =>
                `<div class="row line"><b>${p.rank ?? i + 1}. ${escape(p.name)}</b><span>${p.end === "finish" ? fmt(p.time) : escape(p.end)}</span></div>`,
            )
            .join("") +
          `<div class="rack">${summary.host ? '<button id="resultsCSV">Протокол CSV</button><button id="judge">Решение судьи</button>' : ""}${summary.replays.map((r, i) => `<button data-referee="${i}">Повтор · ${phases[r.phase]}</button>`).join("")}</div>
          <details class="study"><summary>События</summary>${summary.events.map((e) => `<p>${new Date(e.stamp).toLocaleTimeString(flightLocale)} · ${escape(e.name)} · ${escape(e.note)}</p>`).join("")}</details><div class="rack"><button data-act="exit" class="orange">На главную</button></div>`,
        null,
        home,
      );
      if ($("#judge"))
        $("#judge").onclick = () =>
          judge(players, summary, () => this.results(players, summary));
      if ($("#resultsCSV"))
        $("#resultsCSV").onclick = () =>
          download("Mango-race.csv", protocolCSV(players, summary.events));
      for (const btn of all("[data-referee]"))
        btn.onclick = () => {
          const group = summary.replays[btn.dataset.referee].players;
          const leader = group.reduce((a, b) => (a.time > b.time ? a : b));
          init(
            {
              ...leader,
              course: summary.course,
              mode: "assist",
              config: presets[classes[summary.category || "Scout"]],
              wind: 0,
              engine,
              group,
            },
            true,
          );
          replay.follow = 0;
          $("#pilotTag").innerHTML = '<button id="judgePilot"></button>';
          $("#judgePilot").onclick = () =>
            (replay.follow = (replay.follow + 1) % group.length);
        };
    },
  });
}
function changeView() {
  view = cameras[(cameras.indexOf(view) + 1) % 3];
  note(names[cameras.indexOf(view)]);
}
const actions = {
  tramShort: () =>
    init({
      course: tramCourse(false),
      mode: "assist",
      wind: 0,
      config: presets[0],
      place: 17,
      task: "tram",
    }),
  tramLong: () =>
    init({
      course: tramCourse(true),
      mode: "assist",
      wind: 0,
      config: presets[0],
      place: 17,
      task: "tram",
    }),
  tools: toolsMenu,
  telemetry,
  phone: phonePanel,
  world: () => worldMenu(home),
  cinema: () => cinema(home),
  xr: async () => {
    try {
      await art.xr();
      launch();
    } catch {
      note("Нужны совместимая VR-гарнитура и WebXR по HTTPS или localhost");
      close();
    }
  },
  modes: () => menu(newTask),
  practice: () => menu(newTask, true),
  fly: () => launch(),
  settings,
  tips,
  school,
  coach: () =>
    coach(tracks[selected], (id) => init(startPractice(id, tracks[selected]))),
  flightLab: () => flightLab(model, visual, (s) => init(s)),
  timing,
  journal,
  online: openRoom,
  hangar: () =>
    hangar(model, (m) => {
      if (!write("model", m)) return false;
      model = m;
      choose(selected);
      return true;
    }),
  library: () =>
    library(tracks, selected, choose, (track) => {
      if (!write("custom", [...tracks.slice(courses.length), track]))
        return false;
      tracks.push(track);
      close();
      choose(tracks.length - 1);
      return true;
    }),
  edit: (fresh = false) => {
    // Opening a blank editor must not discard the selected course or update it on save.
    const custom = !fresh && selected >= courses.length;
    const initial = fresh ? { map: 0, points: [] } : tracks[selected];
    editor(initial, custom, (c) => {
      const idx = custom ? selected : tracks.length;
      const next = tracks.slice(courses.length);
      if (c) next[idx - courses.length] = c;
      else next.splice(idx - courses.length, 1);
      if (!write("custom", next)) return false;
      tracks.splice(courses.length, tracks.length, ...next);
      choose(c ? idx : 0);
      return true;
    });
  },
  pause,
  view: changeView,
  resume,
  exit: home,
  retry: () =>
    session.task === "adaptive"
      ? init(startPractice("adaptive", tracks[selected]))
      : init(
          session.lesson == null && !session.task
            ? { ...session, config: model }
            : session,
        ),
  replayPause: playPause,
  speed: () => {
    replay.speed = replay.speed === 2 ? 0.25 : replay.speed * 2;
    $("#speed").textContent = replay.speed + "×";
  },
  sound: () => {
    if (!window.AudioContext) return note("Звук недоступен");
    audio ??= new AudioContext();
    audio.resume();
    sound = !sound;
    beep(sound ? "Звук включён" : "Звук выключен");
    $('[data-act="sound"]').innerHTML = icon(sound ? "Volume2" : "VolumeX");
  },
  full: async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      note("Браузер не разрешает полноэкранный режим");
    }
  },
};
window.addEventListener("phoneLost", () => {
  if (flight && !sheet.open) pause("Нет связи с телефоном");
});
bind(
  (code, reason) => {
    if (!session || sheet.open) return;
    if (code === "KeyC") changeView();
    if (code === "KeyR" && !replay && !network) actions.retry();
    if (code === "lost") {
      if (!replay || replay.playing) pause(reason);
      return;
    }
    if (code === "Escape" || code === "Space") {
      if (network) {
        if (code === "Escape") home();
      } else pause();
    }
  },
  (at) => {
    if (flight && !paused && pendingInput.length < 256) pendingInput.push(at);
  },
);
async function initGame() {
  all("[data-icon]").forEach((b) =>
    b.insertAdjacentHTML("afterbegin", icon(b.dataset.icon)),
  );
  $('[data-act="sound"]').innerHTML = icon("VolumeX");
  await loadPhysics();
  art = createScene($("#sky"));
  choose(selected);
  window.addEventListener("resize", () => {
    art.resize();
    radarVisibility();
  });
  document.addEventListener("click", (e) => {
    const el = e.target.closest("button");
    if (!el) return;
    const d = el.dataset;
    if (d.act) actions[d.act]();
    else if (d.track != null) choose(+d.track);
    else if (d.lesson != null) launch(+d.lesson);
    else if (d.record != null) init(records[d.record], true);
  });
  $("#fly").disabled = false;
  $("#boot").hidden = true;
  $("#movie").onclick = () => {
    if (replay && movie(replay)) {
      if (elapsed >= session.time) elapsed = 0;
      showPlay();
    }
  };
  art.loop(tick);
  const host = window.studioHost;
  if (host) {
    window.releaseStudio = () => {
      window.exitStudioRoom?.();
      void disconnect();
      close();
      release();
      flight?.dispose();
      audio?.close();
      art.destroy();
    };
    const a = host.action;
    if (host.locale === "en") {
      document.documentElement.lang = "en";
      const labels = {
        school: "School",
        hangar: "Hangar",
        online: "Online",
        journal: "Log",
        fly: "Fly",
        modes: "Modes",
        practice: "Training",
        library: "Courses",
        cinema: "Graphics",
        tools: "Tools",
      };
      for (const b of all("#home [data-act]")) {
        const label = labels[b.dataset.act];
        if (label)
          for (const n of b.childNodes)
            if (n.nodeType === 3 && n.textContent.trim()) n.textContent = label;
      }
      $(".sectionLabel b").textContent = "Courses";
    }
    if (/^track-\d+$/.test(a)) {
      const n = Number(a.slice(6));
      if (tracks[n]) choose(n);
    } else if (a === "world" || a === "new") {
      actions.edit(a === "new");
      if (a === "world") $("#world").click();
    } else if (
      [
        "hangar",
        "school",
        "coach",
        "flightLab",
        "settings",
        "journal",
        "library",
        "edit",
        "cinema",
        "timing",
        "telemetry",
        "online",
      ].includes(a)
    )
      actions[a]();
    return;
  }
  setupPortable();
  const languageButton = document.createElement("button");
  languageButton.textContent = english ? "RU" : "EN";
  languageButton.id = "fpvLocale";
  languageButton.setAttribute("aria-label", english ? "Русский" : "English");
  languageButton.onclick = () => {
    try {
      localStorage.setItem("fpv1.language", english ? "ru" : "en");
      location.reload();
    } catch {
      note(english ? "Storage unavailable" : "Хранилище недоступно");
    }
  };
  $("#home header .icons").prepend(languageButton);
  if (window.mangoRace && /^#race=[A-F0-9]{6}$/.test(location.hash)) openRoom();
}
initGame().catch((e) => {
  console.error(e);
  $("#boot span").textContent =
    "Ошибка запуска. Нужен браузер с WebGL 2 и WebAssembly.";
});
