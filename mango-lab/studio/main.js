"use strict";
const qs = (q, base = document) => base.querySelector(q),
  all = (q, base = document) => [...base.querySelectorAll(q)];
const paths = {
  Flow: "M3 3h7v6H3z M14 15h7v6h-7z M10 6h7v9 M7 15v5 M4 18h6",
  Retro:
    "M7 5H17Q20 5 21 11L22 18Q22 21 19 19L15 15H9L5 19Q2 21 2 18L3 11Q4 5 7 5 M6 10H10 M8 8V12 M16 9h.5 M18 12h.5",
  Robot: "M5 7h14v13H5z M12 7V3 M10 2h4 M9 12v2 M15 12v2 M2 11v5 M22 11v5",
  RC: "M3 11l3-6h12l3 6v7H3z M3 11h18 M6 18v2 M18 18v2 M6 14h2 M16 14h2",
  KVM: "M2 4h20v13H2z M12 17v3 M8 21h8 M14 8l3 2-3 3 M17 10l2 3",
  MQTT: "M4 3h16v7H4z M4 14h16v7H4z M7 7h.2 M7 17h.2 M16 7h1 M16 17h1",
  Save: "M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5",
  Open: "M3 19V5h7l2 3h9v11z M4 19l3-8h15l-3 8",
  Led: "M8 17v-2Q4 12 6 7Q8 2 13 3Q19 4 19 10Q19 13 16 15v2z M9 20h6",
  Switch:
    "M7 6h10a6 6 0 0 1 0 12H7A6 6 0 0 1 7 6 M7 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  Code: "M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16",
};
const icon = (n) =>
  '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="' +
  paths[n] +
  '"/></svg>';
const main = qs("main");
let toastTimer;
function toast(s) {
  const el = qs("#toast");
  el.textContent = s;
  el.hidden = false;
  clearTimeout(toastTimer);
  const delay = studioShell ? Studio07.notice(s, el) : 4200;
  if (delay) toastTimer = setTimeout(() => (el.hidden = true), delay);
}
function download(name, data) {
  const a = document.createElement("a"),
    url = URL.createObjectURL(
      new Blob([data], { type: "application/octet-stream" }),
    );
  a.download = name;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function popup(title, html) {
  qs("#modal div").innerHTML =
    '<h2 id="dialogHeading">' + title + "</h2>" + html;
  qs("#modal").setAttribute("aria-labelledby", "dialogHeading");
  qs("#modal").showModal();
}
const hero = (name, description, buttons = "") =>
  '<div class="hero"><div><h1>Mango <span>' +
  name +
  "</span></h1><p>" +
  description +
  '</p></div><div class="actions">' +
  buttons +
  "</div></div>";
const button = (id, label, cls = "", sym = "") =>
  '<button id="' +
  id +
  '" class="' +
  cls +
  '">' +
  (sym ? icon(sym) : "") +
  label +
  "</button>";
function choices(what, list, value) {
  return (
    '<select aria-label="' +
    what +
    '">' +
    Object.entries(list)
      .map(
        ([k, v]) =>
          '<option value="' +
          k +
          '" ' +
          (String(value) === k ? "selected" : "") +
          ">" +
          v +
          "</option>",
      )
      .join("") +
    "</select>"
  );
}
const boardArt = (
  s3,
) => `<svg class="pcb" viewBox="0 0 280 187" aria-hidden="true">
<defs><linearGradient id="silver" x1="0%" x2="90%" y1="0%" y2="80%"><stop stop-color="#fcf6e6"/><stop offset=".45" stop-color="#9caaae"/><stop offset=".7" stop-color="#dce2de"/><stop offset="1" stop-color="#a0aab0"/></linearGradient></defs>
<g transform="translate(20 46) rotate(-10 119 48)">
<rect x="2" y="9" width="232" height="113" rx="10" fill="#081c29"/>
<rect width="232" height="112" rx="9" fill="${s3 ? "#2861a6" : "#0d7c6b"}" stroke="#61b9a7"/>
<g fill="none" stroke="#83cbc0" stroke-width="1.4" opacity=".53"><path d="M20 40h28l22 26h78l25-26h44M32 50l42 40h76l30-40h48M16 65l26 30h143M12 25h180M32 30l30 45h98l27-20h32"/>${[0, 1, 2, 3].map((i) => '<path d="M' + (129 + i * 7) + ' 13v24l33 22v39"/>').join("")}</g>
<g fill="#141c27"><rect x="11" y="4" width="211" height="12" rx="3"/><rect x="11" y="96" width="211" height="12" rx="3"/></g>
${[10, 102].map((y) => Array.from({ length: 18 }, (_, i) => '<circle cx="' + (18 + i * 11.6) + '" cy="' + y + '" r="3.55" fill="#e9c671" stroke="#141e23"/><circle cx="' + (18 + i * 11.6) + '" cy="' + y + '" r="1.5" fill="#302c26"/>').join("")).join("")}
<rect x="24" y="21" width="103" height="69" rx="4" fill="#1b2831"/>
<path d="M40 26h-9v12h9v12h-9v12h9v12H30v10h18" fill="none" stroke="#e2c37e" stroke-width="3"/>
<rect x="51" y="24" width="72" height="63" rx="4" fill="url(#silver)" stroke="#f5f5ee"/>
<text x="87" y="53" text-anchor="middle" fill="#233842" font-size="12" font-weight="700">${s3 ? "ESP32-S3" : "ESP32"}</text><text x="87" y="66" text-anchor="middle" fill="#233842" font-size="8">MANGO LAB</text>
<rect x="146" y="40" width="28" height="30" rx="3" fill="#10242f" transform="rotate(45 160 55)"/>
<rect x="192" y="39" width="44" height="33" fill="url(#silver)" rx="4"/><rect x="227" y="44" width="10" height="23" rx="3" fill="#3a4445"/>
${[25, 78].map((y) => '<rect x="181" y="' + y + '" width="17" height="11" rx="2" fill="#d3d4d4"/><circle cx="190" cy="' + (y + 5) + '" r="5" fill="#101e2a"/>').join("")}
<rect x="134" y="25" width="10" height="6" fill="#f2dcbc"/><circle id="pcbLight" cx="139" cy="28" r="4" fill="#a83d21"/>
</g></svg>`;
const sources = {
    button: "Кнопка",
    timer: "Таймер",
    analog: "Аналоговый вход",
  },
  ops = { follow: "Напрямую", not: "Инверсия", toggle: "Переключатель" };
let project = Flow.make(),
  memories = [],
  origin = 0,
  pane = "scheme",
  dirty = "",
  current = "Flow",
  finish = () => {};
const fresh = () => ({ pressed: false, level: 0, latch: false, was: false });
const saveQuick = () => writeShared(storageKey("quick"), project);
project = readQuick();
function branch(r, k) {
  const b = Flow.boards[project.board],
    pins = (arr) => Object.fromEntries(arr.map((i) => [i, "GPIO " + i]));
  const field = (n, options, desc) =>
    "<label>" +
    desc +
    choices(desc, options, r[n]).replace(
      "<select",
      '<select data-key="' + n + '"',
    ) +
    "</label>";
  const head = (i, n) =>
    '<div class="nTitle"><i>' + icon(i) + "</i>" + n + "</div>";
  return `<div data-idx="${k}"><div class="step">ЦЕПОЧКА 0${k + 1}${project.rules.length > 1 ? '<button class="quiet" data-delete="' + k + '">Удалить</button>' : ""}</div>
 <div class="flow"><div class="node">${head("Switch", "Вход")}${field("source", sources, "Источник")}
 ${r.source === "timer" ? "" : field("input", pins(r.source === "analog" ? b.adc : b.pins), "Контакт")}
 ${r.source === "button" ? '<button class="test" aria-pressed="false">Нажать</button>' : "<label>" + (r.source === "timer" ? "Полупериод, мс" : "Порог АЦП") + '<input type="number" data-key="value" min="' + (r.source === "timer" ? 100 : 0) + '" max="' + (r.source === "timer" ? 30000 : 4095) + '" value="' + r.value + '"></label>'}
 ${r.source === "analog" ? '<label>Сигнал <output>0</output><input type="range" min="0" max="4095" value="0"></label>' : ""}
 </div><div class="node">${head("Flow", "Условие")}${field("op", ops, "Логика")}<small>${{ follow: "Повторяет состояние входа.", not: "Меняет высокий уровень на низкий и наоборот.", toggle: "Каждый переход от 0 к 1 меняет состояние выхода." }[r.op]}</small></div>
 <div class="node">${head("Led", "Выход")}${field("output", pins(b.pins), "Светодиод")}<small>Через резистор 330 Ом к GND.</small><div class="lamp">Выключен</div></div>
 </div></div>`;
}
function renderFlow() {
  main.innerHTML =
    hero(
      "Quick",
      "Соедините блоки, проверьте логику и скачайте скетч для платы.",
      button("open", "Открыть", "", "Open") +
        button("save", "Проект", "", "Save") +
        button("compile", "Скачать .ino", "accent", "Code"),
    ) +
    `<div class="grid"><section class="sheet"><div class="tools"><div class="tabs">${button("scheme", "Схема", pane === "scheme" ? "active" : "")}${button("code", "Код", pane === "code" ? "active" : "")}</div>
 ${choices("Плата", Object.fromEntries(Object.entries(Flow.boards).map(([k, v]) => [k, v.label])), project.board)}</div>
 <div id="work"></div><div class="row between bottom"><span id="valid"></span><button class="quiet" id="reset">Сбросить симуляцию</button></div></section>
 <aside><section class="info board"><div class="row between"><h2>Моя плата</h2><span class="chip">3,3 В</span></div>${boardArt(project.board === "s3")}<b>${Flow.boards[project.board].label}</b><p>Условное изображение платы. Номера контактов указаны в таблице.</p></section>
 <section class="info"><h2>Подключение</h2><div id="pins"></div><button id="guide" class="full">Как прошить плату</button></section></aside></div>`;
  qs("#guide").onclick = () =>
    popup(
      "Из браузера на плату",
      "<ol><li>Скачайте .ino и откройте его в Arduino IDE с пакетом esp32 3.0.7.</li><li>Выберите " +
        (project.board === "s3" ? "ESP32S3 Dev Module" : "ESP32 Dev Module") +
        " и порт. Загрузка заменит текущую программу. Используйте учебную плату.</li><li>Соберите скетч. При отключённом питании подключите низковольтные компоненты по таблице.</li><li>Подключите USB и нажмите «Загрузить». Тестируйте только на светодиодах.</li></ol>",
    );
  qs("#scheme").onclick = () => {
    pane = "scheme";
    renderFlow();
  };
  qs("#code").onclick = () => {
    pane = "code";
    renderFlow();
  };
  qs(".tools select").onchange = (e) => {
    const b = e.target.value;
    if (!confirm("Перейти на другую плату и начать с одной цепочки?")) {
      e.target.value = project.board;
      return;
    }
    project = Flow.make(b);
    saveQuick();
    renderFlow();
  };
  qs("#open").onclick = (event) => {
    const trigger = event.currentTarget;
    const pick = document.createElement("input");
    pick.type = "file";
    pick.accept = ".json";
    pick.onchange = async () => {
      try {
        const f = pick.files[0];
        if (!f || f.size > 16000) throw Error();
        const p = JSON.parse(await f.text());
        if (!trigger.isConnected) return;
        Flow.check(p);
        project = p;
        saveQuick();
        pane = "scheme";
        renderFlow();
      } catch {
        toast("Не удалось открыть проект Mango Flow. Проверьте JSON и GPIO.");
      }
    };
    pick.click();
  };
  qs("#save").onclick = () =>
    download("MangoFlow.json", JSON.stringify(project, null, 2));
  qs("#compile").onclick = () => {
    try {
      download("MangoFlow.ino", Flow.compile(project));
    } catch (e) {
      toast(e.message);
    }
  };
  qs("#reset").onclick = draw;
  draw();
}
function draw() {
  origin = performance.now();
  memories = project.rules.map(fresh);
  const w = qs("#work");
  dirty = "";
  try {
    Flow.check(project);
    saveQuick();
  } catch (e) {
    dirty = e.message;
  }
  qs("#save").disabled = qs("#compile").disabled = !!dirty;
  qs("#valid").innerHTML = dirty
    ? '<b class="danger">' + dirty + "</b>"
    : '<span class="tag">GPIO проверены · ' +
      project.rules.length +
      " из 4</span>";
  qs("#pins").innerHTML = project.rules
    .map(
      (r) =>
        (r.source === "timer"
          ? ""
          : '<div class="pair"><span>' +
            (r.source === "button" ? "Кнопка → GND" : "АЦП · до 3,3 В") +
            "</span><b>GPIO " +
            r.input +
            "</b></div>") +
        '<div class="pair"><span>LED → 330 Ом → GND</span><b>GPIO ' +
        r.output +
        "</b></div>",
    )
    .join("");
  if (pane === "code") {
    w.innerHTML = "<pre></pre>";
    qs("pre").textContent = dirty || Flow.compile(project);
    return;
  }
  w.innerHTML =
    '<div class="workspace">' +
    project.rules.map(branch).join("") +
    (project.rules.length < 4
      ? button("add", "＋ Добавить цепочку", "add")
      : "") +
    "</div>";
  if (qs("#add"))
    qs("#add").onclick = () => {
      const pins = Flow.boards[project.board].pins.filter(
        (p) =>
          !project.rules.some(
            (r) => (r.source !== "timer" && r.input === p) || r.output === p,
          ),
      );
      project.rules.push({
        source: "timer",
        input: pins[0],
        output: pins[1],
        op: "follow",
        value: 750,
      });
      draw();
    };
  all("[data-idx]").forEach((el, i) => {
    const r = project.rules[i],
      m = memories[i];
    all("[data-key]", el).forEach(
      (e) =>
        (e.onchange = () => {
          const k = e.dataset.key;
          r[k] = ["input", "output", "value"].includes(k)
            ? Number(e.value)
            : e.value;
          if (k === "source") {
            r.value = r.source === "analog" ? 2048 : 1000;
            if (
              r.source === "analog" &&
              !Flow.boards[project.board].adc.includes(r.input)
            )
              r.input = Flow.boards[project.board].adc[0];
          }
          draw();
        }),
    );
    let key = qs(".test", el);
    if (key)
      key.onclick = () => {
        m.pressed = !m.pressed;
        key.textContent = m.pressed ? "Отпустить" : "Нажать";
        key.classList.toggle("on", m.pressed);
        key.setAttribute("aria-pressed", String(m.pressed));
        simulate();
      };
    let range = qs("input[type=range]", el);
    if (range)
      range.oninput = () => {
        m.level = Number(range.value);
        qs("output", el).textContent = range.value;
        simulate();
      };
    if (qs("[data-delete]", el))
      qs("[data-delete]", el).onclick = () => {
        project.rules.splice(i, 1);
        draw();
      };
  });
  simulate();
}
function simulate() {
  if (current !== "Quick" || pane !== "scheme") return;
  let any = false;
  all(".lamp").forEach((e, i) => {
    const on =
      !dirty &&
      Flow.update(project.rules[i], memories[i], performance.now() - origin);
    any ||= on;
    if (e.classList.contains("on") !== on) {
      e.classList.toggle("on", on);
      e.textContent = on ? "Горит" : "Выключен";
    }
  });
  qs("#pcbLight").setAttribute("fill", any ? "#ffdc52" : "#8b4033");
}
setInterval(simulate, 45);
function renderRetro() {
  main.innerHTML =
    hero(
      "Retro",
      "Солнечный рейс · Соберите манго и уворачивайтесь от красных мин.",
    ) +
    `<div class="grid"><div class="screen"><div class="badges"><strong id="score"></strong><span id="life"></span></div>
 <canvas id="orbit" width="160" height="120" aria-label="Солнечный рейс"></canvas><div class="buttons"><button id="left" aria-label="Влево">←</button><button class="accent" id="play">Старт</button><button id="right" aria-label="Вправо">→</button></div></div>
 <aside><section class="info"><h2>Правила полёта</h2><p>Ведите корабль под фрукты стрелками. Чем больше соберёте подряд, тем выше бонус. Пропустили манго — серия сброшена.</p><p>Пробел ставит игру на паузу или начинает новый рейс после проигрыша.</p></section>
 <section class="info"><h2>ESP32-P4 Nano</h2><p>Экран ST7789 · 320 × 240</p><div class="pair">Влево / вправо<b>23 / 32</b></div><div class="pair">Старт и пауза<b>46</b></div><p class="hint">Кнопки замыкаются на GND. Игра и устройство используют одно ядро на C.</p></section></aside></div>`;
  const makeGame = () =>
    new WebAssembly.Instance(
      new WebAssembly.Module(
        Uint8Array.from(atob(wasm), (c) => c.charCodeAt(0)),
      ),
    ).exports;
  let retro = makeGame();
  const arcade = enhanceRetro((reset = true) => {
    if (reset) {
      retro = makeGame();
      retro.tick(0);
    }
    return retro;
  }, paint);
  const ctx = qs("#orbit").getContext("2d"),
    img = ctx.createImageData(160, 120);
  let keys = 0,
    frame = 0,
    time = 0;
  const action = () => {
    arcade.tick(retro, keys | 4);
    arcade.tick(retro, keys);
    paint();
  };
  const down = (e) => {
    if (qs("#modal").open) return;
    if (e.repeat && e.code === "Space") return;
    if (["Space", "ArrowLeft", "ArrowRight"].includes(e.code))
      e.preventDefault();
    if (e.code === "Space") action();
    if (e.code === "ArrowLeft") keys |= 1;
    if (e.code === "ArrowRight") keys |= 2;
  };
  const up = (e) => {
    if (e.code === "ArrowLeft") keys &= ~1;
    if (e.code === "ArrowRight") keys &= ~2;
  };
  const blurred = () => {
    keys = 0;
    if (retro.mode() === 1) action();
  };
  for (const [id, flag] of [
    ["#left", 1],
    ["#right", 2],
  ]) {
    const b = qs(id);
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      keys |= flag;
    };
    b.onlostpointercapture =
      b.onpointercancel =
      b.onpointerup =
        () => (keys &= ~flag);
    b.oncontextmenu = (e) => e.preventDefault();
  }
  qs("#play").onclick = action;
  function paint() {
    const view = new Uint16Array(
      retro.memory.buffer,
      retro.pixels(),
      160 * 120,
    );
    for (let i = 0; i < view.length; i++) {
      const v = view[i],
        n = i * 4;
      img.data[n] = (v >> 11) << 3;
      img.data[n + 1] = ((v >> 5) & 63) << 2;
      img.data[n + 2] = (v & 31) << 3;
      img.data[n + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    qs("#score").textContent = "Счёт " + retro.points();
    qs("#life").textContent = "Жизни " + retro.health() + " / 3";
    qs("#play").textContent = ["Старт", "Пауза", "Продолжить", "Заново"][
      retro.mode()
    ];
  }
  function loop(t) {
    if (!time || t - time > 180) time = t - 34;
    if (t >= time) {
      do {
        arcade.tick(retro, keys | arcade.poll());
        time += 1000 / 30;
      } while (time <= t);
      paint();
    }
    frame = requestAnimationFrame(loop);
  }
  retro.tick(0);
  paint();
  frame = requestAnimationFrame(loop);
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blurred);
  finish = () => {
    arcade.close();
    cancelAnimationFrame(frame);
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", blurred);
  };
}
const validProgram = (s) => typeof s === "string" && /^[FBLRW]{0,16}$/.test(s);
const arrows = { F: "↑", B: "↓", L: "↶", R: "↷", W: "Ⅱ" };
function renderRobot() {
  const stored = get("program", null);
  let program = validProgram(stored) ? stored : "FFRFF";
  let displayed = program;
  main.innerHTML =
    hero(
      "Robot",
      "Составьте маршрут и отправьте его на учебное шасси.",
      button("world3d", "3D") +
        button("file", "Маршрут .txt", "", "Save") +
        button("serial", "Загрузить по USB", "accent"),
    ) +
    `<div class="grid"><div class="screen"><canvas id="track" width="620" height="430" aria-label="Условная траектория движения"></canvas><div class="buttons"><button id="run" class="accent">Проверить</button><button id="brake">Стоп</button></div><span id="progress"></span></div>
 <aside><section class="info"><h2>Команды</h2><p>До 16 шагов. Нажмите на шаг в маршруте для удаления.</p><div class="route" id="commands">${Object.entries(
   arrows,
 )
   .map(
     ([k, a]) =>
       '<button data-action="' +
       k +
       '" title="' +
       { F: "Вперёд", B: "Назад", L: "Влево", R: "Вправо", W: "Пауза" }[k] +
       '">' +
       a +
       "</button>",
   )
   .join("")}</div>
 <div class="step">МАРШРУТ <span id="length"></span></div><div class="route" id="route"></div><div class="row">${button("clear", "Очистить")}${button("example", "Пример")}</div></section>
 <section class="info"><h2>На настоящей плате</h2><p>Каждый шаг длится 0,6 с. Угол зависит от колёс и батареи. USB сохраняет маршрут до перезагрузки.</p><p>DRV8833 · входы 25, 26, 18, 19. nSLEEP → 33 с подтяжкой 10 кОм к GND. Для запуска удерживайте кнопку на GPIO32. Отпускание или разрыв цепи бампера GPIO27 останавливает движение.</p></section></aside></div>`;
  bind("#world3d", () => robotWorld(program));
  const ctx = qs("#track").getContext("2d");
  let timer,
    steps = 0;
  function trace() {
    let pos = [[0, 0, 0]];
    for (const op of program) {
      let [x, y, a] = pos.at(-1);
      const m = op === "F" ? 1 : op === "B" ? -1 : 0;
      x += m * [0, 1, 0, -1][a];
      y += m * [-1, 0, 1, 0][a];
      a = (4 + a + (op === "L" ? -1 : op === "R" ? 1 : 0)) % 4;
      pos.push([x, y, a]);
    }
    const xx = pos.map((p) => p[0]),
      yy = pos.map((p) => p[1]);
    const w = Math.max(...xx) - Math.min(...xx),
      h = Math.max(...yy) - Math.min(...yy),
      scale = Math.min(72, 505 / (w || 1), 335 / (h || 1));
    ctx.fillStyle = "#0d1b2c";
    ctx.fillRect(0, 0, 620, 430);
    for (let x = 12; x < 620; x += 22)
      for (let y = 12; y < 430; y += 22) {
        ctx.fillStyle = "#254457";
        ctx.fillRect(x, y, 2, 2);
      }
    const coords = pos.map(([x, y, a]) => [
      310 + (x - Math.min(...xx) - w / 2) * scale,
      215 + (y - Math.min(...yy) - h / 2) * scale,
      a,
    ]);
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    coords.forEach(([x, y], i) => {
      if (i) {
        ctx.beginPath();
        ctx.moveTo(...coords[i - 1].slice(0, 2));
        ctx.lineTo(x, y);
        ctx.strokeStyle = i <= steps ? "#62dfba" : "#516479";
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, 2 * Math.PI);
      ctx.fillStyle = i === coords.length - 1 ? "#ffc257" : "#b8d5e0";
      ctx.fill();
    });
    let [x, y, a] = coords[steps];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((a * Math.PI) / 2);
    ctx.fillStyle = "#57d4bb";
    ctx.fillRect(-17, -22, 34, 44);
    ctx.fillStyle = "#6c8699";
    for (let i of [-23, 15]) for (let j of [-18, 4]) ctx.fillRect(i, j, 8, 15);
    ctx.fillStyle = "#122238";
    ctx.fillRect(-10, -7, 20, 23);
    ctx.fillStyle = "#ffd275";
    ctx.fillRect(-10, -20, 6, 7);
    ctx.fillRect(4, -20, 6, 7);
    ctx.restore();
    qs("#progress").textContent =
      "Шаг " + steps + " из " + program.length + " · условная сетка";
    all("#route button").forEach((el, i) =>
      el.classList.toggle("go", i < steps),
    );
  }
  function drawRoute() {
    clearInterval(timer);
    steps = 0;
    if (displayed !== program) {
      cancelTransfer();
      save("program", program);
      displayed = program;
    }
    qs("#length").textContent = program.length + " / 16";
    qs("#route").innerHTML = [...program]
      .map(
        (c, i) =>
          '<button aria-label="Убрать шаг ' +
          (i + 1) +
          '" data-n="' +
          i +
          '">' +
          arrows[c] +
          "</button>",
      )
      .join("");
    all("#route button").forEach(
      (el, i) =>
        (el.onclick = () => {
          program = program.slice(0, i) + program.slice(i + 1);
          drawRoute();
        }),
    );
    for (let id of ["#run", "#file"]) qs(id).disabled = !program;
    sendButton.disabled = !program || !!transfer;
    trace();
  }
  all("[data-action]").forEach(
    (e) =>
      (e.onclick = () => {
        if (program.length < 16) {
          program += e.dataset.action;
          drawRoute();
        } else toast("Маршрут заполнен");
      }),
  );
  qs("#clear").onclick = () => {
    program = "";
    drawRoute();
  };
  qs("#example").onclick = () => {
    program = "FFRFF";
    drawRoute();
  };
  qs("#run").onclick = () => {
    drawRoute();
    timer = setInterval(() => {
      steps++;
      trace();
      if (steps >= program.length) clearInterval(timer);
    }, 600);
  };
  qs("#brake").onclick = () => {
    clearInterval(timer);
    toast("Симуляция остановлена. На плате отпустите кнопку.");
  };
  qs("#file").onclick = () => download("Robot.txt", program + "\n");
  const sendButton = qs("#serial");
  let transfer;
  function cancelTransfer() {
    if (!transfer) return;
    transfer.cancelled = true;
    transfer.reader?.cancel().catch(() => {});
  }
  sendButton.onclick = async () => {
    if (transfer || !program) return;
    if (!navigator.serial)
      return toast(
        "Нужен Chrome или Edge с Web Serial. Можно отправить маршрут через терминал.",
      );
    const route = program,
      job = (transfer = { cancelled: false });
    let port,
      releasePort,
      writer,
      reader,
      timeout,
      opened = false;
    sendButton.disabled = true;
    const active = () => !job.cancelled && sendButton.isConnected;
    async function readLine(allowed) {
      const decoder = new TextDecoder();
      let data = "",
        size = 0;
      while (active()) {
        const { value, done } = await reader.read();
        if (done || !active()) break;
        size += value.byteLength;
        if (size > 8192) throw Error("Проверьте модель платы.");
        const lines = (data + decoder.decode(value, { stream: true })).split(
          "\n",
        );
        data = lines.pop();
        for (const line of lines)
          if (allowed.includes(line.trim())) return line.trim();
      }
      return null;
    }
    try {
      port = await navigator.serial.requestPort();
      if (!active()) return;
      releasePort = claimStudioPort(port);
      await port.open({ baudRate: 115200 });
      opened = true;
      if (!active()) return;
      reader = job.reader = port.readable.getReader();
      timeout = setTimeout(() => reader.cancel().catch(() => {}), 6200);
      const ready = await readLine(["MANGO ROBOT 1"]);
      if (!active()) return;
      if (!ready)
        throw Error("Плата не опознана. Нажмите EN после открытия порта.");
      writer = port.writable.getWriter();
      await writer.write(new TextEncoder().encode(route + "\n"));
      const reply = await readLine(["OK", "REJECT"]);
      if (!active()) return;
      if (!reply) throw Error("Нет подтверждения платы.");
      toast(
        reply === "OK"
          ? "Плата приняла " + route
          : "Отпустите кнопку и повторите передачу.",
      );
    } catch (e) {
      if (active()) toast(e.message);
    } finally {
      clearTimeout(timeout);
      writer?.releaseLock();
      reader?.releaseLock();
      job.reader = null;
      if (opened) await port.close().catch(() => {});
      releasePort?.();
      transfer = null;
      sendButton.disabled = !program;
    }
  };
  drawRoute();
  experimentRoutes(
    () => program,
    (p) => {
      if (validProgram(p)) {
        program = p;
        drawRoute();
      }
    },
  );
  finish = () => {
    clearInterval(timer);
    cancelTransfer();
  };
}
function renderDevice(kvm) {
  const name = kvm ? "KVM" : "RC";
  const board = kvm ? "XIAO ESP32S3 Sense" : "AI Thinker ESP32-CAM";
  main.innerHTML =
    hero(
      name,
      kvm
        ? "Экран через камеру · физическое разрешение на ввод по USB"
        : "Видеосвязь и управление с телефона по локальной сети Wi-Fi",
      '<a class="button accent" href="http://192.168.4.1/" target="_blank" rel="noopener noreferrer">Открыть панель платы ↗</a>',
    ) +
    `<div class="docgrid">
 <article class="info board"><div class="step" style="color:#acd2cc">ПОДКЛЮЧЕНИЕ</div><h2>${board}</h2>
 <p>Сначала запишите прошивку Mango ${name} на выделенную плату. Веб-панель хранится на устройстве, для открытия нужен его Wi-Fi.</p>
 <svg viewBox="0 0 420 142" width="100%" aria-hidden="true"><path d="M95 65H337" stroke="#86cdb8" stroke-dasharray="6 4" stroke-width="3"/>
 <g fill="#194958" stroke="#8adac5" stroke-width="2"><rect x="26" y="20" width="72" height="96" rx="9"/><rect x="173" y="34" width="74" height="64" rx="10"/><rect x="321" y="20" width="72" height="96" rx="9"/></g>
 <g fill="#fdb455"><rect x="36" y="31" width="52" height="65" rx="4"/><circle cx="62" cy="106" r="4"/><circle cx="210" cy="66" r="21"/><rect x="331" y="43" width="52" height="43" rx="4"/><rect x="343" y="91" width="28" height="4"/></g><circle cx="210" cy="66" r="13" fill="#142f3d"/>
 <g fill="white" font-size="12" text-anchor="middle"><text x="62" y="136">Телефон</text><text x="210" y="136">${name}</text><text x="357" y="136">${kvm ? "Ваш ПК" : "Шасси"}</text></g></svg>
 <p>SSID · Mango-${name}<br>Адрес · 192.168.4.1<br>Скорость UART · 115200 бит/с</p></article>
 <article class="info"><h2>Первый запуск</h2><ol>
 <li>${kvm ? "Подключите приёмник UART 3,3 В к TX (GPIO43) и GND. Установите переключатель между GPIO2 и GND, оставьте его разомкнутым." : "Снимите microSD. Поднимите колёса над столом. Отключите питание моторов. Подключите UART 3,3 В к TX и GND."}</li>
 <li>После сброса прочитайте одноразовый пароль Wi-Fi в последовательном терминале. При каждом старте он меняется.</li>
 <li>${kvm ? "Подключите плату к собственному компьютеру по USB. Направьте камеру на монитор, замкните переключатель." : "Подключите драйвер DRV8833 с отключённым питанием. При включении используйте отдельный выключатель двигателей."}</li>
 <li>Подключите телефон к Mango-${name}. Только в этой сети откройте панель платы.</li>
 </ol></article>
 <article class="info"><h2>${kvm ? "Управление" : "Драйвер DRV8833"}</h2>
 ${kvm ? "<p>Панель показывает снимки с камеры, передаёт движения по сенсорной площадке, клики, прокрутку и отдельные клавиши. Согласуйте раскладку EN или RU с компьютером. Задержка зависит от освещения и скорости Wi-Fi.</p>" : '<div class="pair">Левый мотор · AIN1 / AIN2<b>13 / 14</b></div><div class="pair">Правый мотор · BIN1 / BIN2<b>2 / 15</b></div><p>nSLEEP → GPIO12 с внешней подтяжкой 10 кОм к GND. Общий GND, отдельное питание моторов, выключатель на VM. Без подтяжек к питанию на GPIO12. Не питайте моторы от GPIO.</p>'}</article>
 <article class="info"><h2>Остановка</h2><p>${kvm ? "Разомкните GPIO2. Это блокирует ввод и выдачу новых кадров. При повторном включении обновите сеанс. После работы отключите USB." : "Отпустите стрелку. Если несколько команд подряд пропали, плата отключит привод через 400 мс после последней принятой команды. Удержание ограничено 8 секундами. Для аварийной остановки разомкните питание моторов."}</p><p>Локальный HTTP внутри отдельной сети WPA2. Не открывайте панель в интернет.</p></article></div>`;
}
function renderMQTT() {
  main.innerHTML =
    hero(
      "MQTT",
      "Локальный брокер сообщений и панель устройств",
      '<a href="http://127.0.0.1:8787/" class="button accent" target="_blank" rel="noopener noreferrer">Открыть панель на ПК ↗</a>',
    ) +
    `<div class="docgrid"><div class="info"><h2>1 · Запустите сервер</h2><p>Распакуйте комплект для своей системы. Откройте терминал в каталоге с исполняемым файлом. Инициализация нужна один раз.</p><div class="tabs" style="margin:16px 0"><button id="win" class="active">Windows</button><button id="linux">Linux</button></div><pre id="start"></pre>
 <p>Имя оператора — admin. Возьмите AdminPassword из локального mango.json. Для входа в панель используйте этот же компьютер.</p></div>
 <div class="info"><h2>2 · Подключите устройство</h2><p>В комплекте есть пример на Python 3. В другом терминале из той же папки выполните команды.</p><br>
 <pre>python -m pip install paho-mqtt==2.1.0
python device.py --id desk</pre><p>Откройте панель и выберите «Проверить». При подключённом клиенте в телеметрии появится pong.</p></div>
 <div class="info"><h2>Темы клиента desk</h2><div class="pair">Состояние<b>mango/desk/state</b></div><div class="pair">Показания<b>mango/desk/telemetry</b></div><div class="pair">Подписка<b>mango/desk/command</b></div></div>
 <div class="info"><h2>Изоляция</h2><p>По умолчанию MQTT доступен только на 127.0.0.1:1883. Для устройства в сети понадобится TLS. Панель остаётся локальной. У каждого устройства свой пароль, Client ID совпадает с логином.</p></div></div>`;
  function choose(win) {
    const exe = win ? ".\\mango-mqtt.exe" : "./mango-mqtt";
    qs("#start").textContent = exe + " -init\n" + exe;
    qs("#win").classList.toggle("active", win);
    qs("#linux").classList.toggle("active", !win);
  }
  qs("#win").onclick = () => choose(true);
  qs("#linux").onclick = () => choose(false);
  choose(!navigator.platform.includes("Linux"));
}
paths.Lab = paths.Open;
paths.Quick = paths.Led;
const pages = {
  ...(studioShell ? studioPages : {}),
  Flow: renderGraph,
  Lab: renderLab,
  Quick: renderFlow,
  Retro: renderRetro,
  Robot: renderRobot,
  RC: () => renderDevice(false),
  KVM: () => renderDevice(true),
  MQTT: renderMQTT,
};
function leavePage() {
  const cleanup = finish;
  finish = () => {};
  cleanup();
}
function navigate(name, action = "", changeRoute = false) {
  if (!Vault.canNavigate(name)) return;
  if (
    studioShell &&
    Studio07.safe &&
    ![
      "Home",
      "Library",
      "Settings",
      "Flow",
      "Quick",
      "Lab",
      "Assistant",
    ].includes(name)
  ) {
    name = "Library";
    action = "";
    toast(tr("3D отключено · облегчённый режим", "3D off · safe mode"));
  }
  if (changeRoute) {
    if (qs("#modal").open) dismiss();
    if (studioShell) layoutStudio();
  }
  leavePage();
  current = name;
  document.body.classList.toggle("in-flight", name === "FPV");
  document.body.classList.remove("nav-open");
  qs("#openMenu")?.setAttribute("aria-expanded", "false");
  all("nav button").forEach((b) => {
    const active = b.id === "tab" + name;
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", String(active));
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  if (studioShell) recordVisit(name);
  Vault.begin(name);
  pages[name](action);
  enhanceExperiments(name);
  if (studioShell) {
    Catalog.enter(name);
    StudioAccess.enter(name);
    Studio07.enter(name, action);
  }
  document.title = "Mango Studio · " + (studioShell ? navLabel(name) : name);
  window.scrollTo(0, 0);
  if (studioShell) {
    main.tabIndex = -1;
    main.setAttribute("aria-label", navLabel(name));
    if (!qs("#modal").open) main.focus({ preventScroll: true });
  }
}
function route() {
  const raw = location.hash.slice(1);
  const [name, action] = raw.split("/");
  if (studioShell) {
    if (/^race=[A-F0-9]{6}$/.test(raw)) return navigate("FPV", "online", true);
  }
  navigate(
    Object.hasOwn(pages, name) ? name : studioShell ? "Home" : "Flow",
    action,
    true,
  );
}
if (studioShell) Studio07.boot();
setupLab();
if (!studioShell) {
  qs("nav").innerHTML = Object.keys(pages)
    .map((k) => button("tab" + k, k, "", k))
    .join("");
  for (const n of Object.keys(pages))
    qs("#tab" + n).onclick = () => (location.hash = n);
}
window.onhashchange = route;
Vault.boot(route);
