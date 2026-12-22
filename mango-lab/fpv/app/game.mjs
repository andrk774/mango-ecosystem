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
import { online, phoneInput, phonePanel } from "./online.mjs";

const array = (key) => {
  const value = read(key, []);
  return Array.isArray(value) ? value : [];
};
let assessment,
  feed = [],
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
function beep(hz = 580, t = 0.1) {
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
  $("#name").textContent = c.name;
  $("#name").classList.toggle("long", c.name.length > 16);
  $("#location").innerHTML =
    icon("MapPin", 17) +
    (visual.place ? places[visual.place] : locate[c.map]) +
    icon("ChevronRight", 16);
  $("#metrics").innerHTML =
    `<span>${icon("Route")}${length(c)} м</span><span>${icon("Flag")}${gatesText(c.points.length)}</span><span>${icon("Mountain")}${["Легко", "Средне", "Сложно"][n] || "Авторская"}</span>`;
  $("#machine").textContent =
    `Mango ${model.name}   ·   ${Math.round(vehicle(model).kg * 1000)} г   ·   ${model.capacity} мА·ч`;
  const scroll = $("#cards").scrollLeft;
  $("#cards").innerHTML =
    tracks
      .map(
        (track, i) =>
          `<button class="routeCard ${n === i ? "picked" : ""}" data-track="${i}" aria-pressed="${i === n}">${preview(track, n === i)}<span><b>${String(i + 1).padStart(2, "0")} / ${i >= courses.length ? "МОЯ" : track.map ? "АЛЬПЫ" : "США"}</b><strong>${escape(track.name)}</strong><small>${length(track)} м · ${gatesText(track.points.length)}</small></span></button>`,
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
  feed = [];
  info = null;
  assessment = null;
  lastNotice = -2;
  window.speechSynthesis?.cancel();
  $("#stats").hidden = true;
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
  session = s;
  network = net;
  replay = play ? { speed: 1, playing: true } : null;
  ghost = !net && !play && prefs.ghost ? bestFor(s) : null;
  elapsed = 0;
  paused = false;
  acc = 0;
  previous = performance.now();
  view = play ? "chase" : "fpv";
  art.setup(s.course, s.config, s.task, s.place ?? visual.place);
  const special = $("#special");
  if (!play && !net) {
    assessment = new Assessment(s);
    const hint = missions[s.task]?.[1] || lessons[s.lesson]?.[1];
    speak(hint);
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
  for (const el of all(".joy")) el.hidden = play || !prefs.touch;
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
      collisions(flight, s.course.objects);
      tape[0] = [0, ...pack(flight.pose())];
    }
  }
  beep();
}
function radarVisibility() {
  $("#radar").hidden =
    !visual.radar || (prefs.touch && !replay && innerWidth >= innerHeight);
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
    `<div class="rack"><button class="orange" data-act="practice">Практикум и экзамен</button><button data-act="tips">Как летать</button></div><p>${program(progress)}</p><p>Семь заданий на Scout. У каждого свой режим и личный рекорд. Выберите урок для старта.</p>` +
      lessons
        .map(
          ([title, hint], i) =>
            `<button class="choice" data-lesson="${i}"><span>${progress[i] ? icon("Check") : "0" + (i + 1)}</span><span><b>${title} ${progress[i] ? "· " + fmt(progress[i]) : ""}</b><small>${hint}</small></span></button>`,
        )
        .join(""),
  );
}
function remember(result) {
  const old = bestFor(result);
  const pb =
    result.task !== "free" && result.win && (!old || result.time < old.time);
  records = keepRecent(records, result);
  write("records", records);
  return pb;
}
function finish(reason) {
  if (paused) return;
  paused = true;
  const issue = assessment.success(elapsed, session.lesson);
  const win = reason === "finish" && !issue;
  if (!tape.length || tape.at(-1)[0] < +elapsed.toFixed(5))
    tape.push([elapsed, ...pack(flight.pose())]);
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
    write("model", model);
  }
  const r = {
    ...session,
    place: session.place ?? visual.place,
    time: elapsed,
    win,
    frames: tape,
    splits: flight.splits,
    stamp: Date.now(),
  };
  const pb = remember(r);
  if (win && session.lesson != null) {
    progress[session.lesson] = Math.min(
      progress[session.lesson] || Infinity,
      elapsed,
    );
    write("school", progress);
  }
  beep(win ? 900 : 174, 0.32);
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
 ${assessment.report(reason)}
 ${diploma ? '<button id="cert">Мой сертификат</button>' : ""}
 ${ghost ? `<p>Предыдущий рекорд · ${fmt(ghost.time)}</p>` : ""}
 <div class="rack">${win && session.lesson != null && session.lesson < 6 ? `<button class="orange" data-lesson="${session.lesson + 1}">Дальше</button>` : ""}<button class="orange" data-act="retry">Ещё раз</button><button data-record="0">Повтор</button><button data-act="exit">На главную</button></div>
 ${flight.splits.map((t, i) => `<div class="row line"><span>Ворота ${i + 1}</span><b>${fmt(t)}</b></div>`).join("")}`,
    null,
    home,
  );
  if (diploma) $("#cert").onclick = () => downloadDiploma(diploma);
}
function journal() {
  panel(
    "Журнал полётов",
    `<p>Последний полёт и лучшие заезды на этом устройстве. Выберите запись для просмотра.</p>` +
      (records.length
        ? records
            .map(
              (r, i) =>
                `<button class="choice" data-record="${i}"><span>${icon("Play")}</span><span>${escape(r.course.name)} · ${fmt(r.time)}<small>${r === bestFor(r) ? "Рекорд" : r.win ? "Финиш" : "Сход"} · ${escape(r.config.name)} · ${modes[r.mode]} · ${new Date(r.stamp).toLocaleString("ru")}</small></span></button>`,
            )
            .join("") +
          '<div class="rack"><button id="erase">Очистить записи</button></div>'
        : "<p>Пока здесь пусто. Начните с прямой в лётной школе.</p>"),
  );
  if ($("#erase"))
    $("#erase").onclick = () => {
      if (confirm("Удалить все записи и лучшие полёты?")) {
        records = [];
        write("records", []);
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
function pause() {
  if (!session || paused || network) return;
  if (replay) {
    playPause();
    return;
  }
  paused = true;
  reset();
  panel(
    "Пауза",
    `<p>${escape(session.course.name)} · ${fmt(elapsed)}</p><p>${missions[session.task]?.[1] || lessons[session.lesson]?.[1] || "W/S — высота, A/D — поворот. Стрелки управляют наклоном. C переключает камеру."}</p>
 <div class="rack"><button class="orange" data-act="resume">Продолжить</button><button data-act="retry">Заново</button><button data-act="exit">Выйти</button></div>`,
    null,
    resume,
  );
}
function resume() {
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
  const rival = ghost ? sample(ghost.frames, time, ghost.splits) : null;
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
        ? `${info.voltage.toFixed(1)} В · ${info.current.toFixed(1)} А · Мотор ${Math.round(info.motorTemp)}° · ESC ${Math.round(info.escTemp)}° · ≈ ${fmt(info.seconds)}\nАКБ ${Math.round(info.batteryTemp)}° · ${info.cellVoltages.map((v) => v.toFixed(2)).join(" / ")} В`
        : null,
    ]
      .filter(Boolean)
      .join("\n");
  }
  sendTelemetry(p, time, course.points.length);
  const g = art.pilot(
    p,
    view,
    time,
    config,
    rival,
    remote,
    info,
    assessment?.active,
  );
  if (shot) {
    photo();
    shot = false;
    assessment?.capture(p, time, config.tilt);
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
  if (visual.stereo && view === "fpv") marker.hidden = true;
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
  const dt = Math.min(0.1, Math.max(0, (now - previous) / 1000));
  previous = now;
  if (!session) {
    if (now - drawn >= Math.max(40, 1000 / visual.fps - 1) && !sheet.open) {
      art.pilot(empty, "home", now / 1000, model, null, remote);
      drawn = now;
    }
  } else if (!paused) {
    if (replay) {
      if (replay.playing)
        elapsed = Math.min(session.time, elapsed + dt * replay.speed);
      if (elapsed >= session.time && replay.playing) {
        stopMovie();
        replay.playing = false;
        showPlay();
      }
      $("#seek").value = elapsed;
      current = sample(session.frames, elapsed, session.splits);
    } else if (network) {
      network.send(phoneInput(input()));
    } else {
      acc += dt;
      const sticks = phoneInput(input()),
        index = flight.index;
      while (acc >= stepSize && !flight.end) {
        flight.step(sticks);
        assessment.fpv = view === "fpv";
        assessment.step(flight, sticks, stepSize);
        if (flight.impact > 1.5) controls.buzz?.();
        acc -= stepSize;
        if (Math.round(flight.t / stepSize) % 6 === 0 || flight.end)
          tape.push([+flight.t.toFixed(5), ...pack(flight.pose())]);
      }
      if (flight.index > index) {
        beep();
        if (session.lesson != null && flight.gates[flight.index])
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
      if (visual.delay && view === "fpv" && !replay && !flight?.end) {
        feed.push({ now, p: current, time: elapsed });
        while (feed.length > 1 && feed[1].now <= now - visual.delay)
          feed.shift();
        display(feed[0].p, feed[0].time);
      } else {
        feed.length = 0;
        display(current, elapsed);
      }
    }
    if (flight?.end) finish(flight.end);
  }
}
function openRoom() {
  online({
    selected: Math.min(selected, 2),
    exit: home,
    launch(track, room) {
      init(
        { course: courses[track], mode: "assist", config: presets[0], wind: 0 },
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
                  : o.pose[9] + "/" + session.course.points.length),
            )
            .join("\n");
    },
    results(players) {
      paused = true;
      panel(
        "Итоги гонки",
        players
          .map(
            (p, i) =>
              `<div class="row line"><b>${i + 1}. ${escape(p.name)}</b><span>${p.end === "finish" ? fmt(p.time) : escape(p.end)}</span></div>`,
          )
          .join("") +
          '<div class="rack"><button data-act="exit" class="orange">На главную</button></div>',
        null,
        home,
      );
    },
  });
}
function changeView() {
  view = cameras[(cameras.indexOf(view) + 1) % 3];
  note(names[cameras.indexOf(view)]);
}
const actions = {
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
    init(
      session.lesson == null && !session.task
        ? { ...session, config: model }
        : session,
    ),
  replayPause: playPause,
  speed: () => {
    replay.speed = replay.speed === 2 ? 0.5 : replay.speed * 2;
    $("#speed").textContent = replay.speed + "×";
  },
  sound: () => {
    if (!window.AudioContext) return note("Звук недоступен");
    audio ??= new AudioContext();
    audio.resume();
    sound = !sound;
    beep();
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
bind((code) => {
  if (!session || sheet.open) return;
  if (code === "KeyC") changeView();
  if (code === "KeyR" && !replay && !network) actions.retry();
  if (code === "lost") {
    if (!replay || replay.playing) pause();
    return;
  }
  if (code === "Escape" || code === "Space") {
    if (network) {
      if (code === "Escape") home();
    } else pause();
  }
});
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
      close();
      release();
      flight?.dispose();
      audio?.close();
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
  if (window.mangoRace && /^#race=[A-F0-9]{6}$/.test(location.hash)) openRoom();
}
initGame().catch((e) => {
  console.error(e);
  $("#boot span").textContent =
    "Ошибка запуска. Нужен браузер с WebGL 2 и WebAssembly.";
});
