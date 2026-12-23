// Routes use stable identifiers, independently of the selected UI language.
const studios = [
  ["Home", "LayoutGrid", "Главная", "Home"],
  ["Library", "Library", "Библиотека", "Library"],
  ["Devices", "Usb", "Устройства", "Devices"],
  ["Flow", "CircuitBoard", "Электроника", "Electronics"],
  ["FPV", "Plane", "Дроны FPV", "FPV drones"],
  ["Robot", "Bot", "Робототехника", "Robotics"],
  ["Design", "Boxes", "3D-мастерская", "3D workshop"],
  ["Lab", "PanelsTopLeft", "Лаборатория", "Laboratory"],
  ["Retro", "Gamepad2", "Ретро", "Retro"],
  ["RC", "Car", "Радиоуправление", "Remote control"],
  ["KVM", "Monitor", "IP-KVM", "IP-KVM"],
  ["MQTT", "Network", "IoT и MQTT", "IoT & MQTT"],
  ["Quick", "Lightbulb", "Быстрая схема", "Quick circuit"],
  ["Assistant", "Sparkles", "AI-помощник", "AI assistant"],
  ["Settings", "Settings", "Настройки", "Settings"],
];
const navLabel = (k) => {
  const item = studios.find(([id]) => id === k);
  if (item && get("prefs07", {}).dual) return item[2] + " / " + item[3];
  return item ? tr(item[2], item[3]) : k;
};
const studioPages = {
  Home: renderHome,
  Library: renderLibrary,
  Devices: renderDevices,
  Design: renderDesign,
  Assistant: renderAssistant,
  Settings: renderSettings,
  FPV: renderFlight,
};
function decoratePrefs() {
  qs("#find").insertAdjacentHTML(
    "beforeend",
    `<span>${tr("Поиск по студии", "Search studio")}</span><kbd>Ctrl K</kbd>`,
  );
  qs("#profile").setAttribute(
    "aria-label",
    tr("Профиль · ", "Profile · ") + profile,
  );
  qs("#profile").insertAdjacentHTML(
    "afterbegin",
    `<i>${esc(profile[0].toUpperCase())}</i>`,
  );
  qs("#profile").insertAdjacentHTML("beforeend", sym("ChevronDown", 14));
  qs("#prefs").insertAdjacentHTML(
    "afterbegin",
    cmd("openMenu", "Menu", "", tr("Меню", "Menu")),
  );
  qs("nav").id = "studioNav";
  const trigger = qs("#openMenu");
  trigger.setAttribute("aria-controls", "studioNav");
  trigger.setAttribute(
    "aria-expanded",
    String(document.body.classList.contains("nav-open")),
  );
  trigger.onclick = () =>
    toggleStudioMenu(!document.body.classList.contains("nav-open"));
}
function toggleStudioMenu(open) {
  document.body.classList.toggle("nav-open", open);
  qs("#openMenu")?.setAttribute("aria-expanded", String(open));
  if (open)
    (
      qs('nav button[aria-current="page"]:not([hidden])') ||
      qs("nav button:not([hidden])")
    )?.focus();
  else qs("#openMenu")?.focus();
}
function layoutStudio() {
  const nav = qs("nav");
  nav.setAttribute("aria-label", tr("Разделы", "Workspace"));
  nav.innerHTML =
    studios
      .map(([k, i]) => {
        const label = {
          Flow: tr("Мастерская", "Workshop"),
          RC: tr("Инструменты", "Tools"),
        }[k];
        return (
          (label ? `<small>${label}</small>` : "") +
          `<button id="tab${k}" title="${navLabel(k)}">${sym(i, 19)}<span>${navLabel(k)}</span></button>`
        );
      })
      .join("") +
    `<div class="sideVersion"><i></i>Studio /*VERSION*/ <b>Preview</b></div>`;
  for (const [k] of studios)
    bind("#tab" + k, () => {
      if (document.body.classList.contains("nav-open")) toggleStudioMenu(false);
      if (location.hash === "#" + k) return;
      location.hash = k;
    });
  const logo = qs(".logo");
  logo.onclick = () => (location.hash = "Home");
  logo.tabIndex = 0;
  logo.setAttribute("role", "link");
  logo.onkeydown = (e) => {
    if (e.key === "Enter") logo.click();
  };
  if (!qs("#veil")) {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<button id="veil" aria-label="Close"></button>',
    );
    bind("#veil", () => toggleStudioMenu(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && document.body.classList.contains("nav-open"))
        toggleStudioMenu(false);
    });
  }
}
function recordVisit(name) {
  if (["Home", "Settings", "Library"].includes(name)) return;
  save("recent", [name, ...recent().filter((n) => n !== name)].slice(0, 5));
}
function recent() {
  const r = get("recent", []);
  return Array.isArray(r)
    ? r.filter((n) => studios.some(([k]) => n === k))
    : [];
}
function selectRoute(i) {
  const n = LabKit.courses.length + i;
  location.hash = "FPV/track-" + n;
}
const navLink = (to, icon, label, kind = "", id = "") =>
  `<a class="button ${kind}" href="#${to}" ${id ? 'id="' + id + '"' : ""}>${sym(icon)}${label}</a>`;
const lead = (title, sub, buttons = "") =>
  `<div class="hubHead"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div><div class="wrap">${buttons}</div></div>`;
const tile = (to, icon, title, desc, tone = "green") =>
  `<a class="studioTile ${tone}" href="#${to}"><i>${sym(icon, 22)}</i>${sym("ArrowUpRight", 17)}<b>${title}</b><small>${desc}</small></a>`;
const row = (icon, label, hint, opts, tone = "green") =>
  `<button class="studioRow ${tone}" ${opts}><i>${sym(icon, 19)}</i><span><b>${esc(label)}</b><small>${esc(hint)}</small></span>${sym("ChevronRight")}</button>`;
const frameLabel = (m) =>
  `${Math.round(LabKit.vehicle(m).kg * 1000)} ${tr("г", "g")} · ${m.capacity} ${tr("мА·ч", "mAh")}`;
function currentDraft() {
  return (
    readFlowProject(get("draft", null)) ??
    readFlowProject(get("previous", null)) ?? {
      name: tr(tmpl[0][1], tmpl[0][2]),
      p: Graph.make(),
    }
  );
}
function projectRows(draft, model) {
  return (
    row(
      "CircuitBoard",
      draft.name,
      "Flow · " + Graph.boards[draft.p.board].label,
      'data-to="Flow"',
    ) +
    row(
      "Plane",
      model.name,
      "FPV · " + frameLabel(model),
      'data-to="FPV/hangar"',
      "orange",
    )
  );
}
function connectRows() {
  for (const el of all("main [data-to]"))
    el.onclick = () => (location.hash = el.dataset.to);
}
function renderHome() {
  const draft = currentDraft(),
    model = currentModel(),
    routes = customRoutes(),
    saved = projectList("gallery");
  const tools = recent();
  const track =
    [...LabKit.courses, ...routes][fpvGet("selected", 0)] || LabKit.courses[0];
  main.innerHTML = `<div id="studioHome" class="hub">
   ${lead(tr("Моя мастерская", "My workspace"), "", cmd("newProject", "Plus", tr("Новый проект", "New project"), tr("Новый проект", "New project"), "accent"))}
   <section class="flightFeature"><div class="orbits"></div><div class="blueprint"></div><div class="craft"></div>
    <div class="featureCopy"><div class="overline"><i></i>MANGO FPV</div>
    <h2>${tr("Симулятор дронов", "Drone simulator")}</h2>
    <p>${tr("Соберите дрон, выберите трассу и отработайте полёт в 3D.", "Build a drone, choose a course and practice flying in 3D.")}</p>
    <div class="featureActions">${navLink("FPV", "Play", tr("К полёту", "Open simulator"), "flyBtn", "startFlight")}${navLink("FPV/hangar", "Wrench", tr("Ангар", "Hangar"), "hangarBtn")}</div></div>
    <div class="featureTrail">${sym("Route", 16)}${esc(track.name)}</div>
   </section>
   <div class="hubTitle"><h2>${tr("Быстрый старт", "Quick start")}</h2></div>
   <div class="tileSet">
   ${tile("Flow", "CircuitBoard", tr("Электроника", "Electronics"), tr("Схемы и прошивки", "Circuits and firmware"))}
   ${tile("Robot", "Bot", tr("Робототехника", "Robotics"), tr("Маршруты и управление", "Routes and controls"), "blue")}
   ${tile("Design", "Boxes", tr("3D-мастерская", "3D workshop"), tr("Корпуса и трассы", "Enclosures and tracks"), "purple")}
   ${tile("Assistant", "Sparkles", tr("AI-помощник", "AI assistant"), tr("Создание схемы", "Circuit design"), "orange")}
   </div>
   <div class="columns"><div><div class="hubTitle"><h2>${tr("Мои проекты", "My projects")}</h2><a href="#Library">${tr("Все проекты", "See all")} ${sym("ArrowRight", 15)}</a></div>
   <div class="rowSet">${projectRows(draft, model)}${saved.length ? row("Folder", saved[0].name, "Flow", 'id="lastProject"', "blue") : ""}</div></div>
   <div><div class="hubTitle"><h2>${tools.length ? tr("Недавние разделы", "Recent sections") : tr("Начало работы", "Getting started")}</h2></div>
   <div class="rowSet">${
     tools.length
       ? tools
           .slice(0, 3)
           .map((n) =>
             row(
               studios.find(([k]) => n === k)[1],
               navLabel(n),
               n,
               'data-to="' + n + '"',
               "blue",
             ),
           )
           .join("")
       : row(
           "BookOpen",
           tr("Лётная школа", "Flight school"),
           tr("7 практических уроков", "7 practice lessons"),
           'data-to="FPV/school"',
           "blue",
         ) +
         row(
           "Usb",
           tr("Подключить плату", "Connect a board"),
           "ESP32 · USB",
           'data-to="Devices"',
           "purple",
         )
   }</div>
   </div></div></div>`;
  connectRows();
  bind("#lastProject", () => openProject(saved[0].p, saved[0].name));
  bind("#newProject", () => {
    popup(
      tr("Новый проект", "New project"),
      `<div class="rowSet">${row("CircuitBoard", tr("Схема Flow", "Flow circuit"), tr("Выбрать шаблон", "Choose a template"), 'id="newFlow"')}${row("Plane", tr("Сборка дрона", "Drone build"), tr("Открыть ангар", "Open hangar"), 'id="newDrone"', "orange")}${row("Route", tr("Создать трассу", "Design course"), "2D / 3D", 'id="newTrack"', "purple")}</div>`,
    );
    bind("#newFlow", () => {
      dismiss();
      gallery();
    });
    bind("#newDrone", () => (location.hash = "FPV/hangar"));
    bind("#newTrack", () => (location.hash = "FPV/new"));
  });
}
function renderLibrary() {
  const draft = currentDraft(),
    model = currentModel(),
    routes = customRoutes(),
    saved = projectList("gallery"),
    fleet = (Array.isArray(get("fleet", [])) ? get("fleet", []) : [])
      .filter(Boolean)
      .map(Catalog.savedBuild);
  main.innerHTML = `<div class="hub">${lead(navLabel("Library"), esc(profile), cmd("keepDrone", "Plus", tr("Сохранить сборку дрона", "Save drone build")) + cmd("templates", "Folder", tr("Шаблоны Flow", "Flow templates")))}
  <div class="columns"><section><h2>${tr("Проекты", "Projects")}</h2><div class="rowSet">${projectRows(draft, model)}
  ${saved.map((e, i) => row("Folder", e.name, "Flow · " + Graph.boards[e.p.board].label, `data-open="${i}"`)).join("")}
  ${fleet.map((m, i) => `<div class="fleetItem">${row("Plane", m.alias ?? m.name, frameLabel(m), `data-drone="${i}"`, "orange")}${cmd("removeBuild" + i, "Trash2", "", tr("Удалить сборку", "Delete build"))}</div>`).join("")}</div></section>
  <section><h2>${tr("Полёты", "Flights")}</h2><div class="rowSet">
  ${row("History", tr("Журнал и повторы", "Log and replays"), "FPV", 'data-to="FPV/journal"', "blue")}
  ${row("Route", tr("Все трассы", "Course library"), tr("Выбор и обмен", "Browse and share"), 'data-to="FPV/library"', "purple")}
  ${routes.map((r, i) => row("Route", r.name, `FPV · ${r.points.length} ${tr("ворот", "gates")}`, `data-track-id="${i}"`, "purple")).join("")}
  </div></section></div></div>`;
  bind("#templates", gallery);
  fleet.forEach((m, i) =>
    bind("#removeBuild" + i, () => {
      if (
        !confirm(
          tr("Удалить сборку из библиотеки?", "Remove this saved build?"),
        )
      )
        return;
      if (!Catalog.trash("fleet", m)) return;
      save(
        "fleet",
        fleet.filter((_, j) => j !== i),
      );
      navigate("Library");
    }),
  );
  bind("#keepDrone", () => {
    const list = [
      model,
      ...fleet.filter((m) => JSON.stringify(m) !== JSON.stringify(model)),
    ];
    if (list.length > 40)
      return toast(
        tr("В профиле уже 40 сборок", "Profile already has 40 builds"),
      );
    save("fleet", list);
    navigate("Library");
  });
  for (const [i, b] of all("[data-open]").entries())
    b.onclick = () => openProject(saved[i].p, saved[i].name);
  for (const [i, b] of all("[data-drone]").entries())
    b.onclick = () => {
      if (
        !confirm(
          tr(
            "Установить эту сборку вместо текущего дрона?",
            "Replace the current drone with this build?",
          ),
        )
      )
        return;
      fpvSet("model", fleet[i]);
      location.hash = "FPV/hangar";
    };
  for (const b of all("[data-track-id]"))
    b.onclick = () => selectRoute(+b.dataset.trackId);
  connectRows();
}

function renderDesign() {
  main.innerHTML = `<div class="hub">${lead(navLabel("Design"), tr("Редактор трасс и проектирование корпусов", "Course builder and enclosure design"))}
  <div class="columns"><div class="cardBox"><h2>${tr("Мир FPV", "FPV world")}</h2>
  <p>${tr("Расставьте ворота, постройте мосты и проверьте маршрут. Доступен импорт GLB, glTF и GeoJSON.", "Place gates, build bridges and check the route. Import GLB, glTF or GeoJSON.")}</p>
  <div class="wrap">${navLink("FPV/world", "Boxes", tr("Открыть в 3D", "Open in 3D"), "accent")}${navLink("FPV/edit", "Route", tr("Редактор 2D", "2D editor"))}</div></div>
  <div class="cardBox"><h2>${tr("Корпус для платы", "Board enclosure")}</h2>
  <p>${tr("Открытый корпус, внешние размеры в миллиметрах.", "Open tray, exterior dimensions in millimetres.")}</p>
  ${[
    ["W", 90, "Ширина", "Width"],
    ["D", 56, "Глубина", "Depth"],
    ["H", 28, "Высота", "Height"],
    ["T", 2, "Стенка", "Wall"],
  ]
    .map(
      ([k, v, ru, en]) =>
        `<label>${tr(ru, en)}<input type="number" id="dim${k}" min="1" max="300" step="0.1" value="${v}"></label>`,
    )
    .join("")}
  ${cmd("exportCase", "Download", tr("Скачать STL", "Download STL"))}</div></div></div>`;
  bind("#exportCase", () => {
    try {
      const dims = all(".cardBox input").map((el) =>
        el.checkValidity() ? el.valueAsNumber : NaN,
      );
      download("Mango.stl", caseSTL(...dims));
    } catch (e) {
      toast(e.message);
    }
  });
}
function renderAssistant() {
  const draft = currentDraft(),
    model = currentModel(),
    stats = LabKit.vehicle(model);
  let diagnosis;
  try {
    Graph.compile(draft.p);
    diagnosis = tr("Схема проверена", "Circuit validated");
  } catch (e) {
    diagnosis = e.message;
  }
  main.innerHTML = `<div class="hub">${lead(navLabel("Assistant"), tr("Проверка проектов и подсказки", "Project checks and guidance"))}
  <div class="columns"><div class="cardBox"><h2>${esc(draft.name)}</h2><p>${esc(diagnosis)}</p>
  <p>${tr("Собирайте цепочки локально. Для анализа с Gemini нужен ключ на локальном сервере.", "Build circuits locally. Gemini analysis requires an API key on the local server.")}</p>
  ${cmd("askFlow", "Sparkles", tr("Помощник Flow", "Flow assistant"))}</div>
  <div class="cardBox"><h2>${esc(model.name)}</h2><p>${esc(frameLabel(model))}</p><p>${esc(stats.errors.join(" · ") || tr("Проверка перед вылетом пройдена", "Preflight check passed"))}</p>
  <div class="wrap">${navLink("FPV/hangar", "Wrench", tr("Настроить", "Configure"))}${navLink("FPV", "Plane", tr("Симулятор", "Simulator"))}</div></div></div></div>`;
  bind("#askFlow", () => assistant(draft.p, draft.name));
}
function renderDevices() {
  main.innerHTML = `<div class="hub">${lead(navLabel("Devices"), tr("Подключение плат и периферии", "Boards and peripherals"))}
  <div class="cardBox"><div class="hubTitle"><h2>Web Serial</h2><div class="wrap">${cmd("scanUsb", "RefreshCw", "", tr("Обновить", "Refresh"))}${cmd("addPort", "Plus", tr("Добавить порт", "Add port"))}</div></div>
  <p id="ports" role="status"></p><div class="wrap">${navLink("Flow/usb", "Usb", tr("Сборка, USB и монитор UART", "Build, flash and serial monitor"), "primary")}${navLink("Flow/pins", "CircuitBoard", tr("Подключение", "Wiring"))}</div></div>
  <div class="columns">
  ${[
    [
      "MangoTelemetry",
      "Экран телеметрии",
      "Telemetry display",
      "telemetry",
      "SSD1306 · I²C",
    ],
    ["MangoGate", "Таймер кругов", "Lap timer", "timing", "GPIO 27 · 3.3 V"],
  ]
    .map(
      ([
        key,
        ru,
        en,
        target,
        pin,
      ]) => `<div class="cardBox"><h2>${tr(ru, en)}</h2><p>ESP32 DevKit · ${pin}</p>
  <div class="wrap">${cmd(key, "Download", "Arduino .ino")}${localService() && document.body.hasAttribute("data-arena") ? cmd("build" + key, "Cpu", tr("Собрать", "Build")) : ""}${navLink("FPV/" + target, "Plane", tr("Подключить в FPV", "Connect in FPV"))}</div><div id="result${key}" class="wrap"></div><p role="status" id="log${key}"></p></div>`,
    )
    .join("")}
  </div><p>${tr("Прошивки FPV предназначены для экрана и таймера симулятора. Они не управляют моторами дрона.", "FPV sketches support the simulator display and timer only. They do not drive drone motors.")}</p>
  <div class="tileSet">${tile("Lab", "Gamepad2", navLabel("Lab"), tr("Проверка пульта", "Controller test"))}${tile("RC", "Car", navLabel("RC"), "ESP32-CAM", "blue")}${tile("KVM", "Monitor", "IP-KVM", "XIAO ESP32-S3", "purple")}${tile("MQTT", "Network", "IoT", "MQTT", "orange")}</div></div>`;
  const output = qs("#ports"),
    serial = navigator.serial;
  for (const k of ["MangoTelemetry", "MangoGate"]) {
    bind("#" + k, () =>
      download(k + ".ino", JSON.parse(qs("#kitSource").textContent)[k]),
    );
    const build = qs("#build" + k);
    if (!build) continue;
    const result = qs("#result" + k),
      status = qs("#log" + k);
    const report = (s) => (status.textContent = s);
    build.onclick = async () => {
      build.disabled = true;
      result.replaceChildren();
      report(tr("Сборка…", "Compiling…"));
      try {
        const bin = await callLab("/accessory", { name: k });
        if (!build.isConnected) return;
        const image = Uint8Array.from(atob(bin.data), (c) => c.charCodeAt(0));
        result.innerHTML =
          cmd("save" + k, "Download", ".bin") +
          (serial
            ? cmd("flash" + k, "Usb", tr("Прошить USB", "Flash USB"))
            : "");
        report(bin.log);
        bind("#save" + k, () => download(bin.file, image));
        bind("#flash" + k, async () => {
          result.inert = build.disabled = true;
          try {
            await flash("dev", image, report);
          } catch (e) {
            report(e.message);
          } finally {
            result.inert = build.disabled = false;
          }
        });
      } catch (e) {
        report(diagnosis(e.message));
      } finally {
        build.disabled = false;
      }
    };
  }
  if (!serial) {
    output.textContent = tr(
      "Web Serial недоступен. Для USB используйте Chrome или Edge на компьютере через localhost или HTTPS.",
      "For Web Serial use desktop Chrome or Edge on localhost or HTTPS.",
    );
    qs("#addPort").disabled = qs("#scanUsb").disabled = true;
    return;
  }
  const scan = async () => {
    try {
      const ports = await serial.getPorts();
      output.textContent =
        ports
          .map((p, i) => {
            const info = p.getInfo();
            return (
              "#" +
              (i + 1) +
              "   " +
              [info.usbVendorId, info.usbProductId]
                .map((v) => (v == null ? "—" : v.toString(16).padStart(4, "0")))
                .join(" : ")
            );
          })
          .join("   ·   ") ||
        tr("Доступ к портам ещё не предоставлен.", "No ports authorised yet.");
    } catch (e) {
      output.textContent = e.message;
    }
  };
  bind("#scanUsb", scan);
  bind("#addPort", async () => {
    try {
      await serial.requestPort();
      await scan();
    } catch (e) {
      if (e.name !== "NotFoundError") output.textContent = e.message;
    }
  });
  for (const e of ["connect", "disconnect"]) serial.addEventListener(e, scan);
  finish = () => {
    for (const e of ["connect", "disconnect"])
      serial.removeEventListener(e, scan);
  };
  scan();
}
function renderSettings() {
  main.innerHTML = `<div class="hub">${lead(navLabel("Settings"), "Mango Studio · /*VERSION*/ Preview")}
  <div class="columns"><div class="cardBox">
  <h2>${tr("Профиль", "Profile")} · ${esc(profile)}</h2>
  <p>${tr("Проекты хранятся в этом браузере. При импорте создаётся отдельный профиль. Пароли, ключи и разрешения USB в файл не входят.", "Projects are local to this browser. Import creates a separate profile. Passwords, keys and USB permissions are excluded.")}</p>
  <div class="wrap">${cmd("profiles", "UserRound", tr("Профили", "Profiles"))}${cmd("exportProfile", "Download", tr("Скачать копию", "Export backup"))}${cmd("chooseProfile", "FileUp", tr("Восстановить", "Restore"))}<input hidden type=file id="importProfile" accept=".json,.zip"></div>
  <div id="restoreState" role="status"></div></div>
  <div class="cardBox"><h2>${tr("Внешний вид", "Appearance")}</h2>
  <p>${tr("Интерфейс Studio и Flow доступен на русском и английском. Часть инструментов и заданий FPV остаётся на русском.", "Studio and Flow are available in English and Russian. Some tools and FPV missions remain in Russian.")}</p>
  <div class="wrap">${cmd("toggleTheme", "Moon", tr("Сменить тему", "Change theme"))}${cmd("toggleLang", "Workflow", tr("English", "Русский"))}</div></div>
  <div class="cardBox"><h2>Mango FPV</h2><div class="wrap">${navLink("FPV/settings", "Gamepad2", tr("Управление", "Controls"))}${navLink("FPV/cinema", "SlidersHorizontal", tr("Графика", "Graphics"))}</div></div>
  <div class="cardBox"><h2>${tr("Приложение", "Application")}</h2><p id="pwaState"></p><div class="wrap">${installStudio ? cmd("installStudio", "Download", tr("Установить", "Install")) : ""}${navLink("Devices", "Usb", navLabel("Devices"))}</div></div>
  </div></div>`;
  bind("#profiles", () => qs("#profile").click());
  bind("#toggleTheme", () => qs("#theme").click());
  bind("#toggleLang", () => qs("#locale").click());
  bind("#exportProfile", exportProfile);
  bind("#chooseProfile", () => qs("#importProfile").click());
  qs("#importProfile").onchange = async (e) => {
    const file = e.target.files[0],
      status = qs("#restoreState");
    e.target.value = "";
    if (!file) return;
    const ticket = (status.ticket = Symbol());
    status.textContent = tr("Проверка…", "Checking…");
    try {
      if (/\.zip$/i.test(file.name))
        return await Recovery07.inspect(file, status, ticket);
      if (file.size > 12000000)
        throw Error(tr("Файл больше 12 МБ", "File exceeds 12 MB"));
      const raw = await file.text();
      if (status.isConnected && ticket === status.ticket)
        Vault.preview(raw, status);
    } catch (err) {
      if (ticket === status.ticket) status.textContent = err.message;
    }
  };
  qs("#pwaState").textContent = !document.querySelector('link[rel="manifest"]')
    ? tr(
        "Автономный HTML. Для установки PWA запустите npm start.",
        "Standalone HTML. Run npm start to install as a PWA.",
      )
    : tr(
        "Для установки используйте меню браузера. Кэш загружается при первом открытии.",
        "Install from your browser menu. Offline files load on first visit.",
      );
  bind("#installStudio", async () => {
    await installStudio.prompt();
    installStudio = null;
    navigate("Settings");
  });
}
let installStudio;
window.addEventListener("beforeinstallprompt", (e) => {
  if (studioShell) {
    e.preventDefault();
    installStudio = e;
    if (current === "Settings") navigate("Settings");
  }
});
function renderFlight(action) {
  main.innerHTML = `<div id="flightBar">${cmd("leaveFlight", "ArrowLeft", "Mango Studio")}<span>FPV</span>
  <div class="wrap">${navLink("Library", "Library", navLabel("Library"))}${navLink("Devices", "Usb", navLabel("Devices"))}</div></div>
  <iframe id="flightFrame" title="Mango FPV" allow="fullscreen; gamepad; serial; accelerometer; gyroscope; xr-spatial-tracking"></iframe>`;
  const f = qs("#flightFrame");
  const owner = profile,
    session = guestStore;
  f.workspace = {
    locale,
    action,
    download,
    a11y: { ...StudioAccess.options(), gentle: !!get("prefs07", {}).gentle },
    reviewRemoval: (course) => {
      if (!f.isConnected || profile !== owner || guestStore !== session)
        return false;
      const title = removalInfo07(course);
      if (!confirm(title + "\nПродолжить удаление?")) return false;
      if (
        confirm(
          "Скачать копию профиля с трассой, уроками и повторами перед удалением?",
        )
      )
        exportProfile();
      return true;
    },
    openTelemetry: (r) => {
      if (f.isConnected && profile === owner && session === guestStore)
        Connect07.select(r);
    },
    claimPort: claimStudioPort,
    arena: document.body.hasAttribute("data-arena"),
    location: window.location,
    sessionKey: "mango.race.resume." + encodeURIComponent(owner),
    get: (k, d) => readShared(storageKey("fpv", k, owner), d),
    put: (k, v) => {
      if (!f.isConnected || profile !== owner || session !== guestStore)
        return false;
      // A failed save must keep the editor open, without inserting a phantom track.
      const key = storageKey("fpv", k, owner);
      try {
        const raw = JSON.stringify(v);
        if (guestStore) {
          guestStore.set(key, raw);
          return true;
        }
        if (k === "records") return Vault.storeRecords(key, raw);
        localStorage.setItem(key, raw);
        if (k === "custom" && Array.isArray(v)) Catalog.stamp(k, v);
        memoryStore.delete(key);
        return true;
      } catch {
        return false;
      }
    },
  };
  const source = JSON.parse(qs("#flightSource").textContent);
  const request = new AbortController();
  if (source) f.srcdoc = source;
  else
    fetch("/fpv.html", {
      signal: request.signal,
      redirect: "error",
      integrity: "sha256-/*FPV_SRI*/",
    })
      .then((r) => {
        if (!r.ok) throw Error(r.status);
        return r.text();
      })
      .then((doc) => {
        if (f.isConnected && profile === owner && session === guestStore)
          f.srcdoc = doc;
      })
      .catch((e) => {
        if (!request.signal.aborted && f.isConnected)
          toast(
            tr(
              "Не удалось открыть FPV. Обновите Studio целиком.",
              "Cannot load FPV. Refresh the Studio application.",
            ),
          );
      });

  bind("#leaveFlight", () => (location.hash = "Home"));
  finish = () => {
    try {
      request.abort();
      f.contentWindow?.releaseStudio?.();
    } finally {
      f.remove();
    }
  };
}

// Match the saved course itself. Two different routes may have the same title.
function removalInfo07(course) {
  const saved = LabKit.validateTrack(course);
  const layout = JSON.stringify(saved);
  const key = Catalog.id("custom", saved);
  const refs = Catalog.state();
  const linked = Array.isArray(refs.course) && refs.course.includes(key);
  let exact = 0,
    other = 0;
  for (const rec of fpvGet("records", [])) {
    if (rec?.course?.name !== saved.name) continue;
    try {
      if (JSON.stringify(LabKit.validateTrack(rec.course)) === layout) {
        exact++;
        continue;
      }
    } catch {}
    other++;
  }
  return [
    "Трасса «" + saved.name + "»",
    "Повторы этой версии · " + exact,
    "Другие записи с таким названием · " + other,
    "Связанный курс · " + (linked ? refs.courseName || "✓" : "—"),
  ].join("\n");
}
