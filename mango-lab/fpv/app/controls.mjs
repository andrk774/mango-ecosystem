import { axes, stick, clamp } from "./course.mjs";
import { $, all, panel, close, read, write, sheet, escape } from "./ui.mjs";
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
  for (const key of ["pad", "touch", "ghost", "rumble", "gyro", "device"])
    if (typeof raw[key] === typeof defaults[key]) result[key] = raw[key];
  if (typeof raw.mode === "string" && Object.hasOwn(modes, raw.mode))
    result.mode = raw.mode;
  if ([0, 0.65, 1.7].includes(raw.wind)) result.wind = raw.wind;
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
    layout: name,
    channels: layout(name),
    expo: prefs.expo,
    sensitivity: prefs.sensitivity,
  };
}
const curve = (value, config) =>
  clamp(
    (value *
      (1 + ((value * value - 1) * config.expo) / 100) *
      config.sensitivity) /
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
export function bind(cmd) {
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
    cmd("lost");
  });
  window.addEventListener("gamepaddisconnected", () => {
    if (prefs.pad) cmd("lost");
  });
}
export function input() {
  const k = (p, n) => Number(keys.has(p)) - Number(keys.has(n));
  const pad = prefs.pad && getPad(),
    config = profile(pad);
  const physical = pad ? axes(pad.axes, config.channels) : fingers;
  const motion = prefs.gyro ? tilt() : null;
  return [
    k("KeyD", "KeyA"),
    k("KeyW", "KeyS"),
    k("ArrowRight", "ArrowLeft"),
    k("ArrowUp", "ArrowDown"),
  ].map((v, i) =>
    curve(v || fingers[i] || motion?.[i - 2] || physical[i], config),
  );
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
  const tick = setInterval(refresh, 70);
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
    <div id="motion"><button id="zeroTilt">Принять наклон за центр</button><p id="gyroInfo" role="status"></p></div>
    ${slider("sensitivity", "Чувствительность", 25, 150)}${slider("expo", "Экспонента", 0, 100)}
    <small>Экспонента смягчает движения стика около центра. Чувствительность меняет силу команды.</small>
    ${switcher("padOn", "Управление с USB-пульта или геймпада", prefs.pad)}
    <div id="mapping">
      <p id="pad"></p>
      <label id="deviceRow">Профиль<select id="device"></select></label>
      <label>Раскладка<select id="layout">${Object.entries(layouts)
        .map(([k, v]) => `<option value="${k}">${v}</option>`)
        .join("")}</select></label>
      <small>Для RadioMaster включите USB Joystick, отключите передающий модуль и сверьте порядок каналов в микшере.</small>
      ${switcher("rumble", "Вибрация при ударе")}<button id="vibrate">Проверить вибрацию</button><p id="vibrateState" role="status"></p>
      <h3>Калибровка стиков</h3><p>Поставьте все стики в центр. Запустите мастер и двигайте одну ось за раз.</p>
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
      clearInterval(tick);
      listen(prefs.gyro);
    },
  );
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
  const tuning = () => ({
    expo: +$("#expo").value,
    sensitivity: +$("#sensitivity").value,
  });
  for (const id of ["expo", "sensitivity"]) {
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
    for (const id of ["expo", "sensitivity"]) {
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
    axes(pad.axes, cfg).forEach(
      (v, i) => ($("#ch" + i).value = Math.round(curve(v, config) * 100) + "%"),
    );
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
      pad: use,
      ghost: $("#ghost").checked,
      gyro: gyro.checked,
      rumble: $("#rumble").checked,
    });
    write("coach", $("#coach").checked);
    write("controls", prefs);
    close();
  };
  refresh();
}
