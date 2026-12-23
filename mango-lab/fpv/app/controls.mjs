import { controlKnots, shapeStick } from "./training.mjs";
import { axes, stick, clamp } from "./course.mjs";
import {
  $,
  all,
  panel,
  close,
  read,
  write,
  sheet,
  escape,
  download,
} from "./ui.mjs";
export const modes = { assist: "Помощь", angle: "Угол", acro: "Acro" };
const standard = () => [0, 1, 2, 3].map((i) => [i, i % 2 === 1, 0, -1, 1]);
const layouts = {
  standard: "Стандартный HID",
  xbox: "Xbox · стандартная раскладка",
  ps: "PlayStation · стандартная раскладка",
  radio: "RadioMaster · AETR",
  taer: "RadioMaster · TAER",
  custom: "Своя раскладка",
};
function layout(name) {
  if (name === "radio" || name === "taer")
    return (name === "radio" ? [3, 2, 0, 1] : [3, 0, 1, 2]).map((axis) => [
      axis,
      false,
      0,
      -1,
      1,
    ]);
  return standard();
}
function suggested(pad) {
  if (/radio.?master|edgetx|opentx/i.test(pad.id)) return "radio";
  if (/xbox|xinput/i.test(pad.id)) return "xbox";
  if (/playstation|dualsense|dualshock|054c/i.test(pad.id)) return "ps";
  return "standard";
}

const defaults = {
  mode: "assist",
  pad: false,
  touch: matchMedia("(pointer:coarse)").matches,
  channels: standard(),
  wind: 0,
  ghost: true,
  rumble: false,
  gyro: false,
  grid: false,
  noHints: false,
  expo: 0,
  sensitivity: 100,
  device: "",
  profiles: {},
};
function validMapping(channels) {
  return (
    Array.isArray(channels) &&
    channels.length === 4 &&
    channels.every((c) => {
      if (!Array.isArray(c) || c.length !== 5) return false;
      const [axis, flip, center, low, high] = c;
      return (
        Number.isInteger(axis) &&
        axis >= 0 &&
        typeof flip === "boolean" &&
        [center, low, high].every(Number.isFinite) &&
        low >= -1 &&
        high <= 1 &&
        center - low >= 0.1 &&
        high - center >= 0.1
      );
    }) &&
    new Set(channels.map((c) => c[0])).size === 4
  );
}
function calibration(raw) {
  const mapped = validMapping(raw.channels);
  const result = {
    dead: Number.isFinite(raw.dead) ? clamp(raw.dead, 0, 40) : 6,
    ...Object.fromEntries(
      [0, 1, 2, 3].map((i) => [
        "gain" + i,
        Number.isFinite(raw["gain" + i])
          ? clamp(raw["gain" + i], 25, 150)
          : 100,
      ]),
    ),
    sensitivity:
      Number.isFinite(raw.sensitivity) &&
      raw.sensitivity >= 25 &&
      raw.sensitivity <= 150
        ? raw.sensitivity
        : defaults.sensitivity,
    expo:
      Number.isFinite(raw.expo) && raw.expo >= 0 && raw.expo <= 100
        ? raw.expo
        : defaults.expo,
    channels: mapped ? raw.channels : standard(),
  };
  if (
    typeof raw.layout === "string" &&
    Object.hasOwn(layouts, raw.layout) &&
    mapped
  )
    result.layout = raw.layout;
  return result;
}
function preferences(raw) {
  const result = { ...defaults, ...calibration(raw) };
  if (
    Array.isArray(raw.joys) &&
    raw.joys.length === 2 &&
    raw.joys.every(
      (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite),
    )
  )
    result.joys = raw.joys;
  for (const key of [
    "pad",
    "touch",
    "grid",
    "noHints",
    "ghost",
    "rumble",
    "gyro",
    "device",
  ])
    if (typeof raw[key] === typeof defaults[key]) result[key] = raw[key];
  if (typeof raw.mode === "string" && Object.hasOwn(modes, raw.mode))
    result.mode = raw.mode;
  if ([0, 0.65, 1.7].includes(raw.wind)) result.wind = raw.wind;
  try {
    result.knots = controlKnots(raw.knots);
  } catch {}
  result.profiles = {};
  for (const [key, c] of Object.entries(raw.profiles ?? {})) {
    if (key.startsWith("id:") && validMapping(c?.channels))
      result.profiles[key] = calibration(c);
  }
  return result;
}
export const prefs = preferences(read("controls", {}));
const keys = new Set(),
  fingers = [0, 0, 0, 0],
  sticks = all(".joy");
function pads() {
  try {
    return Array.from(navigator.getGamepads?.() ?? []).filter(
      (p) => p?.connected && p.axes.length >= 4,
    );
  } catch {
    return [];
  }
}
const getPad = (id = prefs.device) => {
  const list = pads();
  return list.find((p) => p.id === id) ?? list[0];
};
function profile(pad) {
  if (!pad) return prefs;
  const saved = prefs.profiles["id:" + pad.id];
  if (saved) return saved;
  // Continue using pre-profile calibration until the first device is saved.
  if (!prefs.device && prefs.layout) return prefs;
  if (!prefs.device && suggested(pad) === "standard") return prefs;
  const name = suggested(pad);
  return {
    ...calibration(prefs),
    layout: name,
    channels: layout(name),
    expo: prefs.expo,
    sensitivity: prefs.sensitivity,
  };
}
const curve = (value, config, i) =>
  clamp(
    (value *
      (1 + ((value * value - 1) * config.expo) / 100) *
      config.sensitivity *
      (config["gain" + i] ?? 100)) /
      100 /
      100,
    -1,
    1,
  );

let center,
  orientation,
  orientationAt = 0;
function measure(event) {
  if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
  const angle = screen.orientation?.angle ?? window.orientation ?? 0;
  orientation = { beta: event.beta, gamma: event.gamma, angle };
  orientationAt = performance.now();
  if (!center || center.angle !== angle) center = orientation;
}
function listen(yes) {
  if (yes) window.addEventListener("deviceorientation", measure);
  else {
    window.removeEventListener("deviceorientation", measure);
    orientation = center = null;
  }
}
function tilt() {
  if (!orientation || !center || performance.now() - orientationAt > 1000)
    return [0, 0];
  const radians = (center.angle * Math.PI) / 180;
  const x = orientation.gamma - center.gamma;
  const y = ((orientation.beta - center.beta + 540) % 360) - 180;
  return [
    stick((x * Math.cos(radians) + y * Math.sin(radians)) / 28),
    stick((x * Math.sin(radians) - y * Math.cos(radians)) / 28),
  ];
}
listen(prefs.gyro);

async function vibrate(pad) {
  try {
    const motor = pad?.vibrationActuator ?? pad?.hapticActuators?.[0];
    if (motor?.playEffect)
      return (
        (await motor.playEffect("dual-rumble", {
          startDelay: 0,
          duration: 180,
          weakMagnitude: 0.55,
          strongMagnitude: 0.8,
        })) !== "preempted"
      );
    if (motor?.pulse) return await motor.pulse(0.7, 180);
  } catch {}
  return false;
}
export function buzz() {
  if (prefs.pad && prefs.rumble) void vibrate(getPad());
}

function arrange() {
  sticks.forEach((el, i) => {
    const left = window.studioHost?.a11y?.left;
    const xy = prefs.joys?.[left ? 1 - i : i];
    if (!xy) {
      el.style.cssText = left
        ? i === 0
          ? "left:auto;right:var(--in)"
          : "right:auto;left:var(--in)"
        : "";
      return;
    }
    const size = clamp(
      xy[2],
      72,
      Math.min(innerWidth * 0.45, innerHeight * 0.4, 200),
    );
    el.style.cssText = `width:${size}px;left:clamp(calc(var(--in) + ${size / 2}px),${xy[0] * 100}%,calc(100% - var(--in) - ${size / 2}px));top:clamp(calc(var(--in) + ${size / 2 + 50}px),${xy[1] * 100}%,calc(100% - var(--in) - ${size / 2 + 24}px));bottom:auto;right:auto;transform:translate(-50%,-50%)`;
  });
}
window.addEventListener("resize", arrange);
arrange();
let usedPad = "";
export function beginControl() {
  usedPad = prefs.pad ? getPad()?.id || "" : "";
  arrange();
}
export function neutralIssue() {
  if (!prefs.pad) return "";
  const pad = getPad();
  if (usedPad && pad?.id !== usedPad)
    return "Подключите " + usedPad + " или выйдите для смены пульта.";
  if (!pad) return "";
  const c = profile(pad);
  return c.channels.some(([axis, , mid, lo, hi]) => {
    const delta = pad.axes[axis] - mid;
    return (
      !Number.isFinite(delta) ||
      Math.abs(delta) >
        Math.max(0.06, c.dead / 100) * (delta < 0 ? mid - lo : hi - mid)
    );
  })
    ? "Верните четыре оси в нейтраль."
    : "";
}
export function reset() {
  keys.clear();
  fingers.fill(0);
  for (const el of sticks) {
    el.pid = null;
    el.firstElementChild.style.cssText = "";
  }
}
for (const [idx, el] of sticks.entries()) {
  const move = (e) => {
    if (e.pointerId !== el.pid) return;
    const r = el.getBoundingClientRect(),
      x = clamp((e.clientX - r.left - r.width / 2) / (0.39 * r.width), -1, 1),
      y = clamp((e.clientY - r.top - r.height / 2) / (0.39 * r.height), -1, 1);
    el.firstElementChild.style.cssText = `left:${50 + 34 * x}%;top:${50 + 34 * y}%`;
    fingers[idx * 2] = stick(x);
    fingers[idx * 2 + 1] = stick(-y);
  };
  el.onpointerdown = (e) => {
    if (el.pid != null) return;
    el.pid = e.pointerId;
    el.setPointerCapture(e.pointerId);
    move(e);
  };
  el.onpointermove = move;
  el.onlostpointercapture =
    el.onpointercancel =
    el.onpointerup =
      (e) => {
        if (el.pid !== e.pointerId) return;
        fingers[idx * 2] = fingers[idx * 2 + 1] = 0;
        el.pid = null;
        el.firstElementChild.style.cssText = "";
      };
}
export function bind(cmd, onChange) {
  for (const type of [
    "keydown",
    "keyup",
    "pointerdown",
    "pointermove",
    "pointerup",
  ]) {
    window.addEventListener(
      type,
      (e) => {
        if (sheet.open || $("#hud").hidden || e.repeat) return;
        if (
          type.startsWith("pointer")
            ? !e.target.closest?.(".joy")
            : ![
                "KeyA",
                "KeyD",
                "KeyW",
                "KeyS",
                "ArrowLeft",
                "ArrowRight",
                "ArrowDown",
                "ArrowUp",
              ].includes(e.code)
        )
          return;
        onChange?.(e.timeStamp);
      },
      true,
    );
  }
  window.addEventListener("keydown", (e) => {
    if (sheet.open || $("#hud").hidden || e.ctrlKey || e.altKey || e.metaKey)
      return;
    if (
      ![
        "KeyW",
        "KeyS",
        "KeyA",
        "KeyD",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "KeyC",
        "KeyR",
        "Escape",
        "Space",
      ].includes(e.code)
    )
      return;
    e.preventDefault();
    keys.add(e.code);
    if (!e.repeat) cmd(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => {
    reset();
    cmd("lost", "Окно потеряло фокус");
  });
  window.addEventListener("gamepaddisconnected", (e) => {
    if (prefs.pad && (!e.gamepad || !usedPad || e.gamepad.id === usedPad))
      cmd("lost", "Отключён пульт " + (usedPad || e.gamepad?.id || ""));
  });
}
export function input(source = "all") {
  const k = (p, n) => Number(keys.has(p)) - Number(keys.has(n));
  const pad = prefs.pad && getPad(),
    config = profile(pad);
  if (pad && !usedPad) usedPad = pad.id;
  const physical = pad
    ? axes(pad.axes, config.channels, config.dead / 100)
    : fingers;
  const motion = prefs.gyro ? tilt() : null;
  return [
    k("KeyD", "KeyA"),
    k("KeyW", "KeyS"),
    k("ArrowRight", "ArrowLeft"),
    k("ArrowUp", "ArrowDown"),
  ].map((v, i) => {
    const analog = fingers[i] || motion?.[i - 2] || physical[i];
    const value =
      source === "keyboard" ? v : source === "sticks" ? analog : v || analog;
    // Undo the default power response for a custom curve. USB and
    // touch both apply it after the dead zone. Keys are at full travel.
    return prefs.knots
      ? shapeStick(
          Math.sign(value) * Math.abs(value) ** (1 / 1.45),
          prefs.knots,
        )
      : curve(value, config, i);
  });
}

// Detect one channel at a time, including its sign. A channel is complete
// only after both extremes and a return to neutral have been observed.
function wizard(raw) {
  const middle = Array.from(raw),
    found = [];
  let current;
  const prompts = [
    "Левый стик вправо",
    "Левый стик вверх",
    "Правый стик вправо",
    "Правый стик вверх",
  ];
  return (values) => {
    const step = found.length;
    if (!current) {
      let distance = 0.4;
      for (let i = 0; i < values.length; i++) {
        if (found.some((c) => c[0] === i)) continue;
        const delta = values[i] - middle[i];
        if (Math.abs(delta) > distance) {
          distance = Math.abs(delta);
          current = [i, delta < 0, middle[i], middle[i], middle[i]];
        }
      }
    }
    if (!current)
      return { message: step + 1 + "/4 · " + prompts[step] + " до упора" };
    const value = values[current[0]],
      mid = current[2];
    current[3] = Math.min(current[3], value);
    current[4] = Math.max(current[4], value);
    if (mid - current[3] < 0.4 || current[4] - mid < 0.4)
      return {
        message:
          "Ось " + (current[0] + 1) + " · Теперь до упора в обратную сторону",
      };
    if (Math.abs(value - mid) > 0.15)
      return { message: "Верните стик в центр" };
    found.push(current);
    current = null;
    return found.length === 4
      ? {
          channels: found,
          message: "Готово. Проверьте направления и сохраните.",
        }
      : {
          message:
            found.length + 1 + "/4 · " + prompts[found.length] + " до упора",
        };
  };
}

export function settings() {
  let device = prefs.device,
    active,
    automatic,
    manual = false,
    listKey = "",
    cfg;
  const names = ["Рыскание", "Газ", "Крен", "Тангаж"];
  const switcher = (id, label, value = prefs[id]) =>
    `<label>${label}<input id="${id}" type="checkbox" ${value ? "checked" : ""}></label>`;
  const slider = (id, label, min, max) =>
    `<label>${label}<input type="range" id="${id}" min="${min}" max="${max}"><output id="${id}Value"></output></label>`;
  const tuned = [
    "expo",
    "sensitivity",
    "dead",
    ...names.map((_, i) => "gain" + i),
  ];
  let joys = structuredClone(
      prefs.joys ?? [
        [0.2, 0.68, 120],
        [0.8, 0.68, 120],
      ],
    ),
    moved = !!prefs.joys;
  let samples = [],
    lastPoll = 0;
  const tick = setInterval(refresh, 33);
  panel(
    "Управление",
    `
    <label>Режим<select id="mode">${Object.entries(modes)
      .map(
        ([id, name]) =>
          `<option value="${id}" ${prefs.mode === id ? "selected" : ""}>${name}</option>`,
      )
      .join("")}</select></label>
    <p>«Помощь» тормозит при отпускании стиков. «Угол» выравнивает корпус. В Acro вы сами гасите вращение и держите высоту.</p>
    <label>Порывы ветра<select id="wind"><option value="0">Штиль</option><option value="0.65">Слабые</option><option value="1.7">Сильные</option></select></label>
    ${switcher("ghost", "Показывать лучший полёт")}${switcher("coach", "Голосовой инструктор", read("coach", false))}
    ${switcher("touch", "Стики на экране")}${switcher("gyro", "Наклон телефона · крен и тангаж")}
    ${switcher("grid", "Сетка кадра и горизонт FPV")}${switcher("noHints", "Самостоятельно · скрыть подсказки")}
    <details class="study"><summary>Положение экранных стиков</summary>
    <p>Перетаскивайте круги. Для изменения размера тяните нижний край круга вверх или вниз.</p>
    <div id="joyPreview"><button>Л</button><button>П</button></div><button id="defaultJoy">Сбросить</button></details>
    <div id="motion"><button id="zeroTilt">Принять наклон за центр</button><p id="gyroInfo" role="status"></p></div>
    ${slider("sensitivity", "Чувствительность", 25, 150)}${slider("expo", "Экспонента", 0, 100)}
    <details class="study"><summary>Чувствительность по осям</summary>${names.map((name, i) => slider("gain" + i, name, 25, 150)).join("")}</details>
    <details class="study"><summary>Кривая по трём точкам</summary>
    ${switcher("useKnots", "Заменить экспоненту и усиление", !!prefs.knots)}
    <p>Общие выходы после мёртвой зоны для USB и экранных стиков. В центре 0%, у края 100%.</p>
    ${[25, 50, 75].map((v, i) => "<label>Ход " + v + '% · выход, %<input type="number" id="knot' + i + '" value="' + (prefs.knots?.[i] ?? v) + '" min="1" max="99"></label>').join("")}
    <p role="status" id="knotState"></p></details>
    <small>Экспонента смягчает движения стика около центра. Чувствительность меняет силу команды.</small>
    ${switcher("padOn", "Управление с USB-пульта или геймпада", prefs.pad)}
    <div id="mapping">
      <p id="pad"></p>
      ${slider("dead", "Мёртвая зона", 0, 40)}
      <small id="poll"></small><p id="drift" class="alert"></p><small>Пики отклонений до и после мёртвой зоны, последние 30 опросов. Отпустите стики для проверки шума.</small>
      <div id="noise">${names.map((name, i) => `<div>${name}<meter min="0" max="1" id="raw${i}"></meter><meter min="0" max="1" id="clean${i}"></meter></div>`).join("")}</div>
      <label id="deviceRow">Профиль<select id="device"></select></label>
      <label>Раскладка<select id="layout">${Object.entries(layouts)
        .map(([k, v]) => `<option value="${k}">${v}</option>`)
        .join("")}</select></label>
      <small>Для RadioMaster включите USB Joystick, отключите передающий модуль и сверьте порядок каналов в микшере.</small>
      ${switcher("rumble", "Вибрация при ударе")}<button id="vibrate">Проверить вибрацию</button><p id="vibrateState" role="status"></p>
      <h3>Калибровка стиков</h3><p>Поставьте все стики в центр. Запустите мастер и двигайте одну ось за раз.</p>
      <button id="axisReport">Отчёт всех профилей JSON</button><small>Содержит сохранённые пределы. Перед отчётом пройдите мастер на каждом пульте.</small>
      <button id="wizard">Мастер калибровки</button>
      <p class="alert" id="wizardStep" role="status"></p>
      ${names
        .map(
          (
            name,
            i,
          ) => `<div class="row line"><b>${name}</b><select aria-label="Ось ${name}" id="ax${i}"></select>
         <label>Инверсия<input type="checkbox" id="inv${i}"></label><output id="ch${i}">—</output></div>`,
        )
        .join("")}
      <p>Для ручной калибровки выберите оси, поставьте стики в середину, нажмите «Центр» и отклоните их до упора в обе стороны.</p>
      <button id="center">Центр</button>
    </div>
    <p class="alert" id="issue" role="status"></p><button class="orange" id="save">Сохранить</button>`,
    () => {
      previousCleanup();
      clearInterval(tick);
      listen(prefs.gyro);
    },
  );
  $("#axisReport").onclick = () =>
    download(
      "Mango-axes.json",
      JSON.stringify(
        Object.entries(prefs.profiles).map(([id, p]) => ({
          device: id.slice(3),
          channels: p.channels.map(([axis, inverse, center, min, max], i) => ({
            channel: names[i],
            axis,
            min,
            center,
            max,
            direction: inverse ? -1 : 1,
          })),
        })),
        null,
        2,
      ),
    );
  function knots() {
    return controlKnots([0, 1, 2].map((i) => +$("#knot" + i).value));
  }
  const previewKnots = () => {
    try {
      $("#knotState").textContent = knots()
        .map((x, i) => (i + 1) * 25 + "% → " + x + "%")
        .join(" · ");
    } catch (e) {
      $("#knotState").textContent = e.message;
    }
  };
  for (let i = 0; i < 3; i++) $("#knot" + i).oninput = previewKnots;
  previewKnots();
  const form = $("#save");
  let edited = false;
  const mark = () => {
    edited = true;
  };
  $("#content").addEventListener("input", mark);
  const previousCleanup = () =>
    $("#content").removeEventListener("input", mark);
  window.studioDirty = () =>
    form.isConnected && (edited || moved || manual || !!automatic);
  function preview() {
    all("#joyPreview button").forEach((b, i) => {
      const [x, y, r] = joys[i];
      b.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${r * 0.4}px`;
      b.onpointerdown = (e) => {
        const field = $("#joyPreview").getBoundingClientRect();
        const resize = e.clientY > b.getBoundingClientRect().bottom - 15;
        b.setPointerCapture(e.pointerId);
        b.onpointermove = (k) => {
          if (!b.hasPointerCapture(k.pointerId)) return;
          moved = true;
          joys[i] = resize
            ? [x, y, clamp(r + 5 * (k.clientY - e.clientY), 72, 200)]
            : [
                clamp((k.clientX - field.x) / field.width, 0.1, 0.9),
                clamp((k.clientY - field.y) / field.height, 0.18, 0.82),
                r,
              ];
          preview();
        };
      };
    });
  }
  preview();
  $("#defaultJoy").onclick = () => {
    moved = false;
    joys = [
      [0.2, 0.68, 120],
      [0.8, 0.68, 120],
    ];
    preview();
  };
  $("#wind").value = prefs.wind;
  $("#mapping").hidden = !prefs.pad;
  $("#padOn").onchange = (e) => {
    $("#mapping").hidden = !e.target.checked;
  };
  $("#motion").hidden = !prefs.gyro;
  const gyro = $("#gyro"),
    info = $("#gyroInfo");
  async function calibrate() {
    $("#motion").hidden = !gyro.checked;
    if (!gyro.checked) return listen(false);
    try {
      if (!window.DeviceOrientationEvent) throw Error();
      const permission = DeviceOrientationEvent.requestPermission;
      if (
        permission &&
        (await DeviceOrientationEvent.requestPermission()) !== "granted"
      )
        throw Error();
      if (!gyro.isConnected || !gyro.checked) return;
      center = null;
      orientation = null;
      listen(true);
      info.textContent = "Держите телефон ровно. Ждём данные датчика…";
    } catch {
      if (!gyro.isConnected) return;
      gyro.checked = false;
      info.textContent =
        "Датчик недоступен. Проверьте разрешение и защищённое соединение HTTPS.";
      listen(false);
    }
  }
  gyro.onchange = calibrate;
  $("#zeroTilt").onclick = () => {
    gyro.checked = true;
    calibrate();
  };
  const tuning = () =>
    Object.fromEntries(tuned.map((id) => [id, +$("#" + id).value]));
  for (const id of tuned) {
    const slider = $("#" + id);
    slider.oninput = () => ($("#" + id + "Value").value = slider.value + "%");
  }
  function stopWizard(message = "") {
    manual = false;
    automatic = null;
    $("#wizardStep").textContent = message;
    $("#wizard").textContent = "Мастер калибровки";
  }
  function updateRows(pad) {
    const count = pad?.axes.length || 12;
    for (const [i, [axis, invert]] of cfg.entries()) {
      const select = $("#ax" + i);
      select.innerHTML = Array.from(
        { length: count },
        (_, k) => `<option value="${k}">Ось ${k + 1}</option>`,
      ).join("");
      select.value = axis;
      $("#inv" + i).checked = invert;
      select.onchange = () => {
        stopWizard();
        cfg[i] = [+select.value, cfg[i][1], 0, -1, 1];
        $("#layout").value = "custom";
      };
      $("#inv" + i).onchange = (e) => {
        stopWizard();
        cfg[i][1] = e.target.checked;
        $("#layout").value = "custom";
      };
    }
  }
  function load(pad) {
    active = pad?.id || "";
    const settings = profile(pad);
    cfg = structuredClone(settings.channels);
    $("#layout").value = settings.layout ?? "custom";
    samples = [];
    lastPoll = 0;
    for (const id of tuned) {
      $("#" + id).value = settings[id];
      $("#" + id).oninput();
    }
    stopWizard();
    updateRows(pad);
  }
  function refresh() {
    const available = pads();
    const key = JSON.stringify(available.map((p) => p.id));
    const pad = available.find((p) => p.id === device) || available[0];
    if (key !== listKey) {
      listKey = key;
      $("#deviceRow").hidden = available.length === 0;
      $("#device").innerHTML = available
        .map((p) => `<option>${escape(p.id)}</option>`)
        .join("");
      $("#pad").textContent = pad
        ? "Профиль сохраняется по имени устройства."
        : "Включите USB Joystick или нажмите кнопку геймпада. Нужны четыре оси Gamepad API.";
    }
    if (active !== (pad?.id || "")) load(pad);
    $("#device").value = active;
    if (gyro.checked) {
      const data = tilt();
      info.textContent =
        orientation && performance.now() - orientationAt < 1000
          ? "Крен " +
            Math.round(data[0] * 100) +
            "% · Тангаж " +
            Math.round(data[1] * 100) +
            "%"
          : "Ждём датчик. Если значения не меняются, проверьте разрешение и HTTPS.";
    }
    if (!pad) {
      $("#poll").textContent = "";
      $("#drift").textContent = "";
      for (const i of names.keys()) $("#ch" + i).value = "—";
      return;
    }
    if (automatic) {
      const result = automatic(pad.axes);
      $("#wizardStep").textContent = result.message;
      if (result.channels) {
        cfg = result.channels;
        $("#layout").value = "custom";
        stopWizard(result.message);
        updateRows(pad);
      }
    }
    if (manual)
      for (const ch of cfg) {
        const v = pad.axes[ch[0]] ?? 0;
        ch[3] = Math.min(ch[3], v);
        ch[4] = Math.max(ch[4], v);
      }
    const config = tuning();
    const now = performance.now();
    const raw = cfg.map(([axis, , mid, lo, hi]) => {
      const d = (pad.axes[axis] ?? mid) - mid;
      return d / Math.max(0.1, d < 0 ? mid - lo : hi - mid);
    });
    samples.push({ now, raw });
    if (samples.length > 30) samples.shift();
    if (lastPoll && now > samples[0].now)
      $("#poll").textContent =
        "Опрос браузером · " +
        Math.round(((samples.length - 1) * 1000) / (now - samples[0].now)) +
        " Гц · интервал " +
        Math.round(now - lastPoll) +
        " мс";
    lastPoll = now;
    let drifting = false;
    const dead = config.dead / 100;
    axes(pad.axes, cfg, dead).forEach((v, i) => {
      const values = samples.map((s) => s.raw[i]),
        peak = Math.max(...values.map(Math.abs));
      $("#raw" + i).value = peak;
      $("#clean" + i).value = Math.max(0, (peak - dead) / (1 - dead));
      if (
        samples.length === 30 &&
        peak > 0.035 &&
        peak < 0.23 &&
        Math.max(...values) - Math.min(...values) < 0.035
      )
        drifting = true;
      let output = curve(v, config, i);
      if ($("#useKnots").checked)
        try {
          output = shapeStick(
            Math.sign(v) * Math.abs(v) ** (1 / 1.45),
            knots(),
          );
        } catch {}
      $("#ch" + i).value = Math.round(output * 100) + "%";
    });
    $("#drift").textContent =
      drifting && !automatic && !manual
        ? "Возможен дрейф центра. Отпустите стики и повторите калибровку."
        : "";
  }
  $("#device").onchange = (e) => {
    device = e.target.value;
    refresh();
  };
  $("#layout").onchange = (e) => {
    stopWizard();
    if (e.target.value === "custom") return;
    cfg = layout(e.target.value);
    updateRows(getPad(device));
  };
  $("#wizard").onclick = () => {
    if (automatic) return stopWizard("Калибровка отменена.");
    const pad = getPad(device);
    if (!pad) return stopWizard("Пульт не обнаружен");
    manual = false;
    automatic = wizard(pad.axes);
    $("#wizard").textContent = "Отменить калибровку";
    refresh();
  };
  $("#center").onclick = () => {
    const pad = getPad(device);
    if (!pad) return stopWizard("Пульт не обнаружен");
    stopWizard("Теперь пройдите весь диапазон четырёх осей.");
    for (const ch of cfg) ch[2] = ch[3] = ch[4] = pad.axes[ch[0]] ?? 0;
    manual = true;
  };
  $("#vibrate").onclick = async () => {
    const output = $("#vibrateState");
    output.textContent = (await vibrate(getPad(device)))
      ? "Импульс отправлен."
      : "Вибрация недоступна на этом устройстве.";
  };
  $("#save").onclick = () => {
    const use = $("#padOn").checked,
      pad = getPad(device);
    if (use && automatic)
      return ($("#issue").textContent =
        "Завершите мастер или отмените калибровку.");
    if (
      use &&
      (new Set(cfg.map((c) => c[0])).size !== 4 ||
        cfg.some(
          ([i, , m, l, h]) =>
            m - l < 0.1 || h - m < 0.1 || i >= (pad?.axes.length ?? 12),
        ))
    )
      return ($("#issue").textContent =
        "Назначьте четыре разные оси и отклоните стики в обе стороны.");
    try {
      prefs.knots = $("#useKnots").checked ? knots() : null;
    } catch (e) {
      $("#issue").textContent = e.message;
      return;
    }
    if (use) {
      const profile = {
        ...tuning(),
        layout: $("#layout").value,
        channels: cfg,
      };
      if (pad) {
        prefs.device = pad.id;
        prefs.profiles["id:" + pad.id] = profile;
      }
      Object.assign(prefs, profile);
    }
    Object.assign(prefs, {
      ...tuning(),
      mode: $("#mode").value,
      wind: +$("#wind").value,
      touch: $("#touch").checked,
      joys: moved ? joys : null,
      grid: $("#grid").checked,
      noHints: $("#noHints").checked,
      pad: use,
      ghost: $("#ghost").checked,
      gyro: gyro.checked,
      rumble: $("#rumble").checked,
    });
    if (!write("coach", $("#coach").checked) || !write("controls", prefs)) {
      edited = true;
      return;
    }
    arrange();
    close();
  };
  refresh();
}
