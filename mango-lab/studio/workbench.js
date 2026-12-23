"use strict";
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const sym = (name, size = 17) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LabKit[
    name
  ][2]
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => k + '="' + esc(v) + '"')
          .join(" ")}/>`,
    )
    .join("")}</svg>`;
const memoryStore = new Map();
let guestStore = null;
function read(key, initial, invalid = initial) {
  try {
    if (guestStore)
      return JSON.parse(guestStore.get("ml2." + key) ?? "null") ?? initial;
    return (
      JSON.parse(memoryStore.get(key) ?? localStorage.getItem("ml2." + key)) ??
      initial
    );
  } catch {
    return invalid;
  }
}
function write(key, val) {
  const raw = JSON.stringify(val);
  try {
    if (guestStore) {
      guestStore.set("ml2." + key, raw);
      return true;
    }
    localStorage.setItem("ml2." + key, raw);
    memoryStore.delete(key);
    return true;
  } catch {
    memoryStore.set(key, raw);
    toast(
      tr(
        "Хранение недоступно. Скачайте JSON до закрытия.",
        "Storage unavailable. Download JSON before leaving.",
      ),
    );
    return false;
  }
}
let locale = read("locale", "ru"),
  profile = read("active", "Studio");
if (typeof profile !== "string" || !profile) profile = "Studio";
const tr = (ru, en) => (locale === "en" ? en : ru);
const localKey = (n) => "space/" + encodeURIComponent(profile) + "/" + n;
const get = (n, init) =>
    n === "journal06"
      ? Recovery07.expand(read(localKey(n), init))
      : read(localKey(n), init),
  save = (n, x) => Vault.save(n, x);
// Partial drawings may have disconnected inputs. Use the structural validator
// so these remain editable while a malformed entry cannot break the gallery.
function readFlowProject(entry) {
  if (typeof entry?.name !== "string" || !entry.p) return null;
  try {
    return { name: entry.name, p: Graph.migrate(entry.p) };
  } catch {
    return null;
  }
}
function projectList(key) {
  const values = get(key, []);
  return Array.isArray(values)
    ? values.map(readFlowProject).filter(Boolean)
    : [];
}
// Scope bilingual labels to fixed commands. User projects and translated
// data strings must stay byte-for-byte unchanged.
const instruction07 = (ru, en) =>
  studioShell && get("prefs07", {}).dual && ru !== en
    ? ru + " / " + en
    : tr(ru, en);
const cmd = (id, ic, label = "", title = label, cls = "") =>
  `<button type="button" id="${id}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${sym(ic)}${esc(label)}</button>`;
const bind = (sel, fn) => {
  const b = qs(sel);
  if (b) b.onclick = fn;
};
const dismiss = () => qs("#modal").close();
const tmpl = [
  [["button", "toggle", "led"], "Настольная лампа", "Desk light"],
  [["analog", "threshold", "led"], "Датчик света", "Light sensor"],
  [["timer", "pixels"], "Пульс ленты", "Pixel pulse"],
  [["dht", "oled"], "Термометр", "Thermometer"],
  [["pressure", "debug"], "Барометр", "Barometer"],
  [["touch", "pulse", "led"], "Сенсорный свет", "Touch light"],
  [["timer", "counter", "tft"], "Счётчик на экране", "TFT counter"],
  [["button", "repeat", "led"], "Три вспышки", "Three flashes"],
  [["humidity", "debug"], "Влажность", "Humidity"],
];
const blockName = (t) => Graph.def[t][locale === "en" ? 3 : 2];
const groupName = (i) =>
  tr(["Сигнал", "Логика", "Выход"][i], ["Input", "Logic", "Output"][i]);
const blockIcon = (t) =>
  ({ led: "Lightbulb", button: "ToggleLeft", timer: "Clock", debug: "Usb" })[
    t
  ] || ["Activity", "Workflow", "Cpu"][Graph.def[t][1]];
function prefs() {
  document.documentElement.lang = locale;
  document.documentElement.classList.toggle("night", read("night", false));
  qs("#modal form button").textContent = tr("Закрыть", "Close") + " ✕";
  qs("footer span:last-child").textContent = tr(
    "Локальная мастерская",
    "Local workshop",
  );
  qs("#prefs").innerHTML =
    cmd("find", "Search", "", tr("Поиск", "Search")) +
    cmd(
      "theme",
      read("night", false) ? "Sun" : "Moon",
      "",
      tr("Тема", "Theme"),
    ) +
    button("locale", tr("EN", "RU")) +
    button("profile", esc(profile.slice(0, 10)));
  bind("#theme", () => {
    write("night", !read("night", false));
    prefs();
  });
  bind("#locale", () => {
    locale = tr("en", "ru");
    write("locale", locale);
    prefs();
    route();
  });
  bind("#profile", () => {
    if (guestStore) return Vault.leaveGuest();
    const saved = listProfiles();
    const list = Array.isArray(saved)
      ? saved.filter((s) => typeof s === "string" && s)
      : [];
    if (!list.includes("Studio")) list.unshift("Studio");
    popup(
      tr("Локальные профили", "Local profiles"),
      `<p>${tr("Проекты разделены по профилям в этом браузере. Без пароля.", "Separate projects in this browser. No password protection.")}</p><div class="wrap">${list.map((s, i) => `<button data-profile="${i}">${esc(s)}</button>`).join("")}</div><input maxlength="32" id="newname" placeholder="Studio 2">${cmd("create", "Plus", tr("Создать", "Create"))}`,
    );
    function activate(s) {
      if (!Vault.canNavigate(current)) return;
      // Flush checkpoints into their owner's namespace before selecting another one.
      leavePage();
      Vault.stopSchedule();
      profile = s;
      project = readQuick();
      write("active", profile);
      dismiss();
      prefs();
      route();
    }
    all("[data-profile]").forEach(
      (b, i) => (b.onclick = () => activate(list[i])),
    );
    bind("#create", () => {
      const s = qs("#newname").value.trim();
      if (s && !list.includes(s) && !/[\p{Cc}\p{Cs}]/u.test(s)) {
        write("profiles", [...list, s]);
        activate(s);
      }
    });
  });
  if (!studioShell) {
    qs("#prefs").insertAdjacentHTML(
      "beforeend",
      cmd("oldExport", "Download", "", tr("Копия для Studio", "Studio backup")),
    );
    bind("#oldExport", exportProfile);
  } else decoratePrefs();
  bind("#find", () => {
    popup(
      tr("Поиск в мастерской", "Search workshop"),
      '<input type="search" id="query" placeholder="Flow, OLED, ESP32…"><div class="wrap" id="found"></div>',
    );
    const search = qs("#query");
    function filter() {
      const items = [
        ...Object.keys(pages).map((n) => [
          studioShell ? navLabel(n) + " · " + n : n,
          () => (location.hash = n),
        ]),
        ...(studioShell
          ? customRoutes().map((r, i) => [r.name, () => selectRoute(i)])
          : []),
        ...tmpl.map(([seq, r, e], i) => [
          tr(r, e) + " · " + seq.join(" → "),
          () => openProject(Graph.make("dev", seq), tr(r, e)),
        ]),
        ...projectList("gallery").map((x) => [
          x.name,
          () => openProject(x.p, x.name),
        ]),
        ...Object.values(Graph.boards).map((b) => [
          b.label,
          () =>
            popup(
              b.label,
              `<p>GPIO · ${b.pins.join(", ")}</p><p>ADC · ${b.adc.join(", ")} · ${b.adcV || b.volts} V max</p>`,
            ),
        ]),
      ].filter(([s]) => Catalog.matches(s, search.value));
      qs("#found").innerHTML =
        items.map(([s]) => "<button>" + esc(s) + "</button>").join("") ||
        tr("Нет совпадений", "No matches");
      all("#found button").forEach(
        (b, i) =>
          (b.onclick = () => {
            dismiss();
            items[i][1]();
          }),
      );
    }
    search.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        dismiss();
      } else if (e.key === "Enter") {
        e.preventDefault();
        qs("#found button")?.click();
      }
    };
    search.oninput = filter;
    filter();
    search.focus();
  });
}
function setupLab() {
  prefs();
  if (
    location.protocol.startsWith("http") &&
    document.querySelector('link[rel="manifest"]') &&
    ["/", "/index.html"].includes(location.pathname) &&
    "serviceWorker" in navigator
  )
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  document.addEventListener("keydown", (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "k" &&
      !qs("#modal").open
    ) {
      e.preventDefault();
      qs("#find").click();
    }
  });
}
function openProject(p, name) {
  const next = Graph.migrate(p);
  if (!Vault.canNavigate("Flow")) return;
  for (const el of all("[data-unsaved=true]")) el.dataset.unsaved = "false";
  const last = readFlowProject(get("draft", null));
  if (last) save("previous", last);
  if (!save("draft", { p: next, name }) && qs("#conflictWarning")) return;
  if (current !== "Flow") location.hash = "Flow";
  else renderAgain();
}
function renderAgain() {
  navigate(current);
}
function gallery() {
  const entries = projectList("gallery"),
    prev = readFlowProject(get("previous", null));
  const list = [
    ...entries,
    ...(prev
      ? [{ ...prev, name: tr("Предыдущий · ", "Previous · ") + prev.name }]
      : []),
    ...tmpl.map(([s, r, e]) => ({ name: tr(r, e), p: Graph.make("dev", s) })),
  ];
  popup(
    tr("Мои проекты и примеры", "Projects & examples"),
    `<div class="shelf">${list
      .map(
        ({ name, p }, i) =>
          `<div><button data-open="${i}"><span>${p.nodes
            .slice(0, 4)
            .map(
              (n) =>
                `<i class="tone${Graph.def[n.type][1]}">${sym(blockIcon(n.type))}</i>`,
            )
            .join(
              "",
            )}</span>${esc(name)}<small>${Graph.boards[p.board].label}</small></button>${i < entries.length ? `<button data-erase="${i}">${sym("Trash2")}</button>` : ""}</div>`,
      )
      .join("")}</div>`,
  );
  all("#modal [data-open]").forEach(
    (b, i) =>
      (b.onclick = () => {
        dismiss();
        openProject(list[i].p, list[i].name);
      }),
  );
  all("[data-erase]").forEach(
    (b, i) =>
      (b.onclick = () => {
        if (confirm(tr("Удалить копию?", "Delete copy?"))) {
          if (!Catalog.trash("gallery", entries[i])) return;
          entries.splice(i, 1);
          save("gallery", entries);
          gallery();
        }
      }),
  );
}
function renderGraph(action) {
  const raw = read(localKey("draft"), null, {});
  let saved = readFlowProject(raw);
  if (raw && !saved) {
    saved = readFlowProject(get("previous", null));
    toast(
      saved
        ? tr(
            "Открыта предыдущая схема. Черновик повреждён.",
            "Draft damaged. Opened the previous circuit.",
          )
        : tr(
            "Черновик повреждён. Открыт пример.",
            "Draft damaged. Opened an example.",
          ),
    );
  }
  const draft = saved ?? {
    name: tr(tmpl[0][1], tmpl[0][2]),
    p: Graph.make(),
  };
  let { p, name } = draft;
  if (!saved && innerWidth < 640)
    p.nodes.forEach((n, i) => {
      n.x = 80;
      n.y = i * 180;
    });
  const E = Engineering,
    muted = new Set();
  let picked = new Set(),
    marquee = false,
    viewSave;
  const prev = [],
    next = [];
  let selected = p.nodes[0]?.id,
    wire = null,
    mem = {},
    started = performance.now(),
    zoom = 1,
    ox = 0,
    oy = 0,
    drag = null;
  let view = "canvas",
    failed = "",
    running = true,
    liveCode = "";
  main.innerHTML =
    hero(
      "Flow",
      tr(
        "Соедините выход блока со входом следующего. Проверьте схему в симуляторе.",
        "Select an output, then an input. Test the circuit in simulation.",
      ),
      cmd("gallery", "Folder", instruction07("Проекты", "Projects")) +
        cmd(
          "lampLesson",
          "Lightbulb",
          instruction07("Виртуальная лампа", "Virtual lamp"),
        ) +
        cmd(
          "measureFlow",
          "Activity",
          instruction07("Измерения", "Measurements"),
        ) +
        cmd(
          "import",
          "FileUp",
          "",
          instruction07("Открыть JSON", "Open JSON"),
        ) +
        cmd("export", "Download", "JSON") +
        cmd("assist", "Sparkles", instruction07("Помощник", "Assistant")) +
        cmd(
          "addBlock",
          "Plus",
          instruction07("Добавить блок", "Add block"),
          "Add block",
          "accent",
        ),
    ) +
    `<div class="bench"><div class="rail"><input id="projectName" maxlength="48" aria-label="Project" value="${esc(name)}">${cmd("pinProject", "Folder", "", instruction07("Сохранить копию в проектах", "Save a copy"))}${button("toolsFlow", instruction07("Правка ▾", "Tools ▾"))}${button("testFlow", instruction07("Тест", "Test"))}${button("wireTable", instruction07("Связи", "Wires"))}<span class="spacer"></span>${cmd("undo", "Undo2", "", instruction07("Отменить", "Undo"))}${cmd("redo", "Redo2", "", instruction07("Вернуть", "Redo"))}<div class="seg">${[
      ["canvas", "Workflow", instruction07("Блоки", "Blocks")],
      ["pins", "Cable", instruction07("Схема", "Wiring")],
      ["source", "FileCode2", "C++"],
      ["usb", "Usb", "USB"],
    ]
      .map(([id, ic, l]) => cmd(id, ic, l))
      .join(
        "",
      )}</div></div><div class="desk"><div id="viewport"></div><div id="inspect"></div></div>
 <div class="rail"><strong id="status"></strong><span class="spacer"></span><small id="counts"></small>${cmd("readme", "Download", "MD")}${cmd("exportCpp", "FileCode2", ".ino", "Arduino", "primary")}</div></div>`;
  let cycle = [],
    sheet = 0;
  const persist = () => save("draft", { name, p });
  const find = (id) => p.nodes.find((n) => n.id === id);
  function leaveSource() {
    if (!qs('.editor [data-unsaved="true"]')) return true;
    return Vault.canNavigate();
  }
  function commit(change, applied = false) {
    if (!applied && !leaveSource()) {
      inspect();
      return;
    }
    const old = structuredClone(p);
    cycle = [];
    try {
      change();
      Graph.validate(p, false);
      prev.push(old);
      if (prev.length > 60) prev.shift();
      next.length = 0;
      persist();
    } catch (e) {
      p = old;
      toast(e.message);
    }
    reset();
  }
  function reset() {
    picked = new Set([...picked].filter(find));
    if (!find(selected)) selected = p.nodes[0]?.id;
    for (const id of muted) if (!find(id)) muted.delete(id);
    wire = null;
    mem = {};
    started = performance.now();
    drawBench();
  }
  function step(a, b) {
    if (!a.length || !leaveSource()) return;
    b.push(p);
    p = a.pop();
    persist();
    reset();
  }
  bind("#undo", () => step(prev, next));
  bind("#redo", () => step(next, prev));
  bind("#gallery", gallery);
  bind("#lampLesson", lampLesson);
  bind("#measureFlow", () => measurementLab(p));
  function connect(a, b, k) {
    try {
      Graph.connect({ ...p }, a, b, k);
      commit(() => Graph.connect(p, a, b, k));
    } catch (e) {
      if (e.convert) {
        const [from, to, slot] = e.convert;
        popup(
          tr("Единицы сигнала", "Signal units"),
          `<section class="eng"><p>${esc(e.message)}</p>${button("convertSignal", tr("Вставить преобразование", "Insert converter"), "primary")}</section>`,
        );
        bind("#convertSignal", () => {
          dismiss();
          commit(() => {
            // An upstream connection can reveal the mismatch through pass/median.
            p.edges = p.edges.filter(
              (edge) => !(edge[1] === to && edge[2] === slot),
            );
            if (b !== to || k !== slot) Graph.connect(p, a, b, k);
            const converter = Graph.node(
              p,
              "milliseconds",
              find(to).x,
              find(to).y + 174,
            );
            Graph.connect(p, from, converter.id, 0);
            Graph.connect(p, converter.id, to, slot);
            selected = converter.id;
            picked.clear();
          });
          fit(true);
        });
      } else if (e.cycle) {
        cycle = e.cycle;
        sheet = 0;
        folded.clear();
        view = "canvas";
        drawBench();
        popup(
          tr("Цикл вычисления", "Computation cycle"),
          `<p>${esc(e.message)}</p><p>${tr("Последний провод отклонён.", "Last wire rejected.")}</p><div class="wrap">${cycle
            .slice(0, -1)
            .map(
              (id) =>
                `<button data-cycle="${id}">#${id} ${blockName(find(id).type)}</button>`,
            )
            .join("")}</div>`,
        );
        for (const el of all("[data-cycle]"))
          el.onclick = () => {
            dismiss();
            focusNode(+el.dataset.cycle);
          };
      } else toast(e.message);
    }
  }
  bind("#wireTable", () => {
    if (!leaveSource()) return;
    if (view === "source") {
      view = "canvas";
      drawBench();
    }
    showFlowConnections(
      p,
      connect,
      (i) => commit(() => p.edges.splice(i, 1)),
      focusNode,
    );
  });
  qs("#projectName").oninput = (e) => {
    name = e.target.value;
    persist();
  };
  bind("#pinProject", () => {
    const entries = projectList("gallery");
    if (entries.length >= 80)
      return toast(tr("Не больше 80 схем", "80 circuits maximum"));
    entries.unshift({ name, p });
    if (save("gallery", entries.slice(0, 80)))
      toast(tr("Копия сохранена", "Copy saved"));
  });
  bind("#export", () => download("MangoFlow.json", JSON.stringify(p, null, 2)));
  bind("#import", () => {
    const f = document.createElement("input");
    f.type = "file";
    f.accept = ".json";
    f.onchange = async () => {
      try {
        const file = f.files[0];
        if (file.size > 100000) throw Error("100 KB max");
        const text = await file.text();
        if (running) openProject(JSON.parse(text), file.name.slice(0, 48));
      } catch (e) {
        toast(e.message);
      }
    };
    f.click();
  });
  bind("#exportCpp", () => download("MangoFlow.ino", Graph.compile(p)));
  bind("#readme", () => download("README.md", describe(p, name)));
  bind("#assist", () => assistant(p, name));
  bind("#testFlow", () => simulationBench(p, muted, commit));
  const selectedIds = () =>
    picked.size ? picked : new Set(selected ? [selected] : []);
  const folded = new Set();
  function focusNode(id) {
    if (sheet) sheet = find(id)?.sheet ?? 1;
    folded.delete(find(id)?.group);
    selected = id;
    picked.clear();
    view = "canvas";
    drawBench();
    const n = find(id);
    if (n) {
      zoom = 1;
      ox = viewport.clientWidth / 2 - n.x - 98;
      oy = viewport.clientHeight / 2 - n.y - 62;
      move();
      qs('[data-id="' + id + '"]').focus({ preventScroll: true });
    }
  }
  qs("#viewport").focusNode07 = focusNode;
  let projector;
  function refreshProjector() {
    if (!projector || projector.closed) return;
    try {
      const doc = projector.document;
      doc.title = "Mango Flow";
      doc.body.innerHTML = E.svg(p);
      const svg = doc.querySelector("svg");
      svg.style.cssText = "width:100%;height:95vh";
      const pointer = doc.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      pointer.setAttribute("r", 13);
      pointer.setAttribute("fill", "#ee5546");
      pointer.id = "pointer";
      svg.append(pointer);
    } catch {
      projector = null;
    }
  }
  function tools() {
    const clip = engineeringData().clipboard,
      issues = E.issues(p);
    popup(
      tr("Инструменты Flow", "Flow tools"),
      `<div class="eng">
    <div class="wrap">${button("nodeLibrary", tr("Шаблоны блоков", "Block templates"))}<label>${tr("Масштаб подписей", "Label size")}<select id="labelZoom">${[100, 125, 150, 175].map((v) => `<option value="${v}" ${v === (engineeringData().labelZoom ?? 100) ? "selected" : ""}>${v}%</option>`).join("")}</select></label>
    <label>${tr("Лист", "Sheet")}<select id="sheetView"><option value="0">${tr("Все", "All")}</option>${[...new Set(p.nodes.map((n) => n.sheet ?? 1))].map((i) => `<option value="${i}" ${i === sheet ? "selected" : ""}>${i}</option>`).join("")}</select></label></div>
    <p>${tr("Shift и рамка или выбор по номерам. Стрелки сдвигают блоки. Отключение действует только в симуляторе.", "Shift and drag a box or select IDs. Arrow keys move blocks. Muting applies to simulation only.")}</p>
    <div class="wrap">${p.nodes.map((n) => `<label><input type="checkbox" data-pick="${n.id}" ${selectedIds().has(n.id) ? "checked" : ""}>#${n.id} ${blockName(n.type)}</label>`).join("")}</div>
    <div class="wrap">${button("groupMove", tr("Выделить", "Select"))}${button("boxPick", tr("Рамка", "Box select"))}${button("copyPart", tr("Копировать", "Copy"))}${clip ? button("pastePart", tr("Вставить", "Paste")) : ""}${button("alignFlow", tr("Выровнять", "Align"))}${button("svgFlow", "SVG")}
    ${button("muteFlow", tr("Отключить ветвь", "Mute branch"))}${button("resumeFlow", tr("Включить всё", "Unmute all"))}</div>
    <div class="wrap">${button("projectFlow", tr("Второй экран с указкой", "Second screen with pointer"))}
    <input id="groupName" maxlength="32" placeholder="${tr("Имя группы", "Group name")}">${button("saveGroup", tr("Сгруппировать", "Group"))}</div>
    ${[...new Set(p.nodes.map((n) => n.group).filter(Boolean))]
      .map(
        (name, i) =>
          `<details><summary>${esc(name)}</summary>${p.nodes
            .filter((n) => n.group === name)
            .map(
              (n) =>
                `<label>#${n.id} · ${blockName(n.type)} ${Graph.def[n.type][4] ? `<input type="number" min="${Graph.def[n.type][5]}" max="${Graph.def[n.type][6]}" value="${n.value}" data-arg="${n.id}" required>` : ""}</label>`,
            )
            .join(
              "",
            )}<button data-apply-group="${i}">${tr("Применить параметры", "Apply parameters")}</button><button data-fold="${esc(name)}">${folded.has(name) ? tr("Развернуть", "Expand") : tr("Свернуть", "Collapse")}</button></details>`,
      )
      .join("")}
    <h3>${tr("Свободные входы, выходы и конфликты", "Open ports and conflicts")}</h3><div class="wrap">${issues.map(([id, msg]) => '<button data-jump="' + id + '">#' + id + " · " + esc(msg) + "</button>").join("") || "—"}</div>
    ${muted.size ? "⏸ #" + [...muted].join(", #") : ""}</div>`,
    );
    bind("#nodeLibrary", () => nodeLibrary(find(selected), p, commit, fit));
    qs("#labelZoom").onchange = (e) => {
      saveEngineering({ labelZoom: +e.target.value });
      qs("#world")?.style.setProperty("--flow-label", +e.target.value / 100);
    };
    qs("#sheetView").onchange = (e) => {
      sheet = +e.target.value;
      folded.clear();
      dismiss();
      const n = p.nodes.find((n) => (n.sheet ?? 1) === sheet);
      if (n) focusNode(n.id);
      else {
        view = "canvas";
        drawBench();
        fit(true);
      }
    };
    function select() {
      picked = new Set(all("[data-pick]:checked").map((x) => +x.dataset.pick));
      selected = [...picked][0];
      dismiss();
      view = "canvas";
      drawBench();
    }
    bind("#projectFlow", () => {
      if (!projector || projector.closed)
        projector = window.open("", "_blank", "popup,width=960,height=600");
      if (!projector)
        return toast(tr("Разрешите всплывающие окна", "Allow popup windows"));
      dismiss();
      view = "canvas";
      drawBench();
      refreshProjector();
    });
    bind("#saveGroup", () => {
      const name = qs("#groupName").value.trim();
      select();
      commit(() => {
        for (const id of picked) find(id).group = name;
      });
    });
    for (const apply of all("[data-apply-group]"))
      apply.onclick = () => {
        const args = all("[data-arg]", apply.parentElement);
        if (!args.every((x) => x.reportValidity())) return;
        dismiss();
        commit(() => {
          for (const x of args) find(+x.dataset.arg).value = x.valueAsNumber;
        });
      };
    for (const b of all("[data-fold]"))
      b.onclick = () => {
        if (!leaveSource()) return;
        const key = b.dataset.fold;
        if (folded.has(key)) folded.delete(key);
        else folded.add(key);
        picked.clear();
        dismiss();
        view = "canvas";
        drawBench();
      };
    bind("#groupMove", select);
    bind("#boxPick", () => {
      marquee = true;
      select();
    });
    bind("#alignFlow", () => {
      select();
      commit(() => E.layout(p));
      fit(true);
    });
    bind("#copyPart", () => {
      select();
      if (picked.size) saveEngineering({ clipboard: E.fragment(p, picked) });
    });
    bind("#pastePart", () => {
      select();
      commit(() => {
        picked = E.paste(p, clip);
        selected = [...picked][0];
      });
      fit(true);
    });
    bind("#muteFlow", () => {
      select();
      for (const id of E.downstream(p, picked)) muted.add(id);
      reset();
    });
    bind("#resumeFlow", () => {
      select();
      muted.clear();
      reset();
    });
    bind("#svgFlow", () => download("Flow.svg", E.svg(p)));
    for (const b of all("[data-jump]"))
      b.onclick = () => {
        dismiss();
        focusNode(+b.dataset.jump);
      };
  }
  bind("#toolsFlow", () => {
    if (leaveSource()) {
      if (view === "source") {
        view = "canvas";
        drawBench();
      }
      tools();
    }
  });
  function palette() {
    const saved = projectList("macros");
    popup(
      tr("Библиотека блоков", "Block library"),
      `<input type="search" id="filter" placeholder="${tr("Поиск блока", "Find a block")}">${[
        0, 1, 2,
      ]
        .map(
          (g) =>
            `<h3>${groupName(g)}</h3><div class="wrap">${Object.keys(Graph.def)
              .filter((t) => Graph.def[t][1] === g)
              .map(
                (t) =>
                  `<button class="tone${g}" data-add="${t}">${sym(blockIcon(t))}${blockName(t)}</button>`,
              )
              .join("")}</div>`,
        )
        .join(
          "",
        )}<h3>${tr("Мои цепочки", "My macros")}</h3><div class="wrap">${saved.map((x, i) => `<button data-macro="${i}">${esc(x.name)}</button>`).join("")}${button("macro", "+ " + tr("Сохранить схему", "Save graph"))}</div>`,
    );
    qs("#filter").oninput = (e) =>
      all("[data-add]").forEach(
        (b) =>
          (b.hidden = !(b.textContent + " " + b.dataset.add)
            .toLowerCase()
            .includes(e.target.value.toLowerCase())),
      );
    bind("#macro", () => {
      save("macros", [{ name, p }, ...saved].slice(0, 16));
      palette();
    });
    all("[data-add],[data-macro]").forEach(
      (b) =>
        (b.onclick = () => {
          const source = b.dataset.add
            ? Graph.make(p.board, [b.dataset.add])
            : saved[b.dataset.macro].p;
          dismiss();
          view = "canvas";
          commit(() => {
            const y = Math.max(0, ...p.nodes.map((n) => n.y + 164)),
              ids = {};
            for (const a of source.nodes) {
              const n = Graph.node(p, a.type, a.x, y + a.y - source.nodes[0].y);
              Engineering.copyParams(n, a);
              if (sheet) n.sheet = sheet;
              if (a.note) n.note = a.note;
              if (a.group) n.group = a.group;
              ids[a.id] = n.id;
              selected = n.id;
            }
            for (const [a, d, k] of source.edges)
              Graph.connect(p, ids[a], ids[d], k);
          });
          fit();
        }),
    );
  }
  bind("#addBlock", () => {
    if (leaveSource()) {
      if (view === "source") {
        view = "canvas";
        drawBench();
      }
      palette();
    }
  });
  const viewport = qs("#viewport");
  for (const k of ["canvas", "pins", "source", "usb"])
    bind("#" + k, () => {
      if (view === k || !leaveSource()) return;
      view = k;
      wire = null;
      drawBench();
    });
  const setZoom = (
    z,
    x = viewport.clientWidth / 2,
    y = viewport.clientHeight / 2,
  ) => {
    const old = zoom;
    zoom = Math.max(0.15, Math.min(2, z));
    ox = x - ((x - ox) * zoom) / old;
    oy = y - ((y - oy) * zoom) / old;
    move();
  };
  function fit(overview = false) {
    const x = Math.min(...p.nodes.map((n) => n.x)),
      y = Math.min(...p.nodes.map((n) => n.y)),
      w = Math.max(...p.nodes.map((n) => n.x + 196)) - x,
      h = Math.max(...p.nodes.map((n) => n.y + 124)) - y;
    if (!p.nodes.length) return;
    zoom = Math.max(
      0.15,
      Math.min(
        1.15,
        (viewport.clientWidth - 52) / w,
        (viewport.clientHeight - (innerWidth < 640 ? 144 : 110)) / h,
      ),
    );
    if (!overview && viewport.clientWidth < 520) zoom = Math.max(0.76, zoom);
    ox = Math.max(25, (viewport.clientWidth - w * zoom) / 2) - x * zoom;
    oy = (viewport.clientHeight - h * zoom) / 2 - y * zoom;
    move();
  }
  function remember() {
    saveEngineering({
      viewport: {
        name,
        zoom,
        ox,
        oy,
        w: viewport.clientWidth,
        h: viewport.clientHeight,
      },
    });
  }
  function move() {
    if (!qs("#world")) return;
    qs("#world").style.transform = `translate(${ox}px,${oy}px) scale(${zoom})`;
    qs("#scale").textContent = Math.round(zoom * 100) + "%";
    qs("#space").style.backgroundPosition = ox + "px " + oy + "px";
    clearTimeout(viewSave);
    viewSave = setTimeout(remember, 300);
    const map = qs("#flowMap");
    const bounds = E.bounds(p);
    map.setAttribute("viewBox", bounds.join(" "));
    map.innerHTML =
      p.nodes
        .map(
          (n) =>
            `<rect x="${n.x}" y="${n.y}" width="196" height="124" fill="${E.color(n)}"/>`,
        )
        .join("") +
      `<rect x="${-ox / zoom}" y="${-oy / zoom}" width="${viewport.clientWidth / zoom}" height="${viewport.clientHeight / zoom}" fill="#69b6d71f" stroke="currentColor" vector-effect="non-scaling-stroke"/>`;
    map.toggleAttribute("hidden", p.nodes.length < 6);
  }
  function links() {
    // Fold just the view. IDs, GPIO, connection indices and simulator stay intact.
    const representatives = new Map();
    for (const n of p.nodes)
      if (folded.has(n.group) && !representatives.has(n.group))
        representatives.set(n.group, n);
    const drawn = folded.size
      ? {
          ...p,
          nodes: p.nodes.map((n) => {
            const top = representatives.get(n.group);
            return top ? { ...n, x: top.x, y: top.y } : n;
          }),
        }
      : p;
    qs("#wires").innerHTML = E.signals(drawn, true);
    if (sheet)
      for (const n of p.nodes)
        qs(`#world .brick[data-id="${n.id}"]`).hidden =
          (n.sheet ?? 1) !== sheet;
    for (const el of all("#wires [data-wire]")) {
      const [a, b] = p.edges[+el.dataset.wire];
      if (sheet && [a, b].some((id) => (find(id).sheet ?? 1) !== sheet)) {
        el.style.display =
          el.nextElementSibling.style.display =
          el.nextElementSibling.nextElementSibling.style.display =
            "none";
      }
      el.classList.toggle(
        "cycleWire",
        cycle.some((x, i) => x === a && cycle[i + 1] === b),
      );
    }
    if (!folded.size) return bindWires();
    all("#world .foldedPart").forEach((el) => el.remove());
    for (const [key, n] of representatives) {
      const members = p.nodes.filter((other) => other.group === key);
      for (const v of members)
        qs(`#world .brick[data-id="${v.id}"]`).hidden = true;
      const tile = document.createElement("button");
      tile.className = "foldedPart";
      tile.style.cssText = `left:${n.x}px;top:${n.y}px`;
      tile.textContent =
        "⊞ " +
        key +
        " · " +
        members.length +
        "\n" +
        members
          .filter((v) => Graph.def[v.type][4])
          .map((v) => "#" + v.id + "=" + v.value)
          .join("  ");
      tile.title = tr("Развернуть группу", "Expand group");
      tile.onclick = () => {
        folded.delete(key);
        drawBench();
      };
      qs("#world").append(tile);
    }
    for (const el of all("#wires [data-wire]")) {
      const [a, b] = p.edges[+el.dataset.wire],
        group = find(a).group;
      if (folded.has(group) && find(b).group === group) {
        const label = el.nextElementSibling;
        el.style.display =
          label.style.display =
          label.nextElementSibling.style.display =
            "none";
      }
    }
    bindWires();
  }
  function bindWires() {
    all("[data-cut]").forEach(
      (el) =>
        (el.onclick = () => commit(() => p.edges.splice(+el.dataset.cut, 1))),
    );
  }
  function canvas() {
    viewport.innerHTML = `<div id="space"><div id="world"><svg id="wires"></svg>${p.nodes
      .map((n) => {
        const d = Graph.def[n.type],
          g = d[1];
        return `<div class="brick tone${g}" tabindex="0" title="${esc(n.note || blockName(n.type))}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px"><div>${sym(blockIcon(n.type), 20)} ${groupName(g)} <small>#${n.id}</small></div><b>${esc(n.note || blockName(n.type))}</b><div><span>${n.pins.length ? "GPIO " + n.pins.join(" · ") : d[4] ? n.value + " " + d[4] : "IN " + d[0]}</span><output id="value${n.id}">–</output></div>${g !== 2 ? `<button class="socket out" data-out="${n.id}" title="OUT #${n.id}"></button>` : ""}${Array.from({ length: d[0] }, (_, k) => `<button class="socket in" style="top:${d[0] === 2 ? (k ? 82 : 42) : 62}px" data-in="${n.id}" data-slot="${k}" title="IN #${n.id} / ${k + 1}"></button>`).join("")}</div>`;
      })
      .join(
        "",
      )}</div></div><div class="floating">${cmd("minus", "ZoomOut", "", "−")}<small id="scale"></small>${cmd("plus", "ZoomIn", "", "+")}${cmd("fit", "Scan", "", tr("Вписать", "Fit"))}</div><div class="hintline"></div><svg id="flowMap" role="img" aria-label="Map"></svg><i id="framePick" hidden></i>`;
    const labelZoom = engineeringData().labelZoom;
    if ([100, 125, 150, 175].includes(labelZoom))
      qs("#world").style.setProperty("--flow-label", labelZoom / 100);
    links();
    move();
    bind("#fit", () => fit(true));
    bind("#plus", () => setZoom(zoom * 1.2));
    bind("#minus", () => setZoom(zoom / 1.2));
    qs("#flowMap").onclick = (e) => {
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        e.currentTarget.getScreenCTM().inverse(),
      );
      ox = viewport.clientWidth / 2 - pt.x * zoom;
      oy = viewport.clientHeight / 2 - pt.y * zoom;
      move();
    };
    for (const brick of all(".brick"))
      brick.onkeydown = (e) => {
        if (e.target !== brick) return;
        const id = +brick.dataset.id;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          focusNode(id);
          return;
        }
        const d = {
          ArrowLeft: [-12, 0],
          ArrowRight: [12, 0],
          ArrowUp: [0, -12],
          ArrowDown: [0, 12],
        }[e.key];
        if (!d) return;
        e.preventDefault();
        if (!picked.has(id)) picked = new Set([id]);
        selected = id;
        commit(() => {
          for (const n of p.nodes)
            if (picked.has(n.id)) {
              n.x += d[0];
              n.y += d[1];
            }
        });
        qs('[data-id="' + id + '"]').focus({ preventScroll: true });
      };
    const space = qs("#space");
    space.onwheel = (e) => {
      e.preventDefault();
      const rect = space.getBoundingClientRect();
      setZoom(
        zoom * (e.deltaY > 0 ? 0.91 : 1.1),
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
    };
    all("[data-out]").forEach(
      (b) =>
        (b.onclick = () => {
          wire = wire === +b.dataset.out ? null : +b.dataset.out;
          mark();
        }),
    );
    all("[data-in]").forEach(
      (b) =>
        (b.onclick = () => {
          if (wire !== null) connect(wire, +b.dataset.in, +b.dataset.slot);
          else
            toast(
              tr("Сначала выберите выход справа", "Select an output first"),
            );
        }),
    );
    space.onpointerdown = (e) => {
      if (e.target.closest("button,[data-cut]") || drag) return;
      const el = e.target.closest(".brick"),
        n = el && find(+el.dataset.id);
      const box = !n && (marquee || e.shiftKey);
      if (n) {
        if (e.shiftKey) picked.add(n.id);
        else if (!picked.has(n.id)) picked = new Set([n.id]);
        selected = n.id;
        inspect();
      } else {
        wire = null;
        picked.clear();
      }
      mark();
      space.setPointerCapture(e.pointerId);
      drag = {
        n,
        box,
        ox,
        oy,
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        points: p.nodes
          .filter((a) => picked.has(a.id))
          .map((a) => [a, a.x, a.y]),
      };
    };
    space.onpointermove = (e) => {
      if (projector && !projector.closed) {
        try {
          const pointer = projector.document.getElementById("pointer"),
            rect = space.getBoundingClientRect();
          pointer?.setAttribute("cx", (e.clientX - rect.left - ox) / zoom);
          pointer?.setAttribute("cy", (e.clientY - rect.top - oy) / zoom);
        } catch {
          projector = null;
        }
      }
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (drag.box) {
        const rect = space.getBoundingClientRect(),
          x = Math.min(e.clientX, drag.x) - rect.left,
          y = Math.min(e.clientY, drag.y) - rect.top;
        const frame = qs("#framePick");
        frame.hidden = false;
        frame.style.cssText = `left:${x}px;top:${y}px;width:${Math.abs(dx)}px;height:${Math.abs(dy)}px`;
        picked = new Set(
          p.nodes
            .filter(
              (a) =>
                ox + a.x * zoom <= x + Math.abs(dx) &&
                oy + a.y * zoom <= y + Math.abs(dy) &&
                ox + (a.x + 196) * zoom >= x &&
                oy + (a.y + 124) * zoom >= y,
            )
            .map((a) => a.id),
        );
        selected = [...picked][0];
        mark();
        return;
      }
      if (!drag.n) {
        ox = drag.ox + dx;
        oy = drag.oy + dy;
        move();
        return;
      }
      for (const [a, x, y] of drag.points) {
        const card = qs('[data-id="' + a.id + '"]');
        a.x = Math.round(x + dx / zoom);
        a.y = Math.round(y + dy / zoom);
        card.style.left = a.x + "px";
        card.style.top = a.y + "px";
      }
      links();
      mark();
    };
    space.onlostpointercapture =
      space.onpointercancel =
      space.onpointerup =
        (e) => {
          if (!drag || drag.id !== e.pointerId) return;
          const { box, n, points } = drag;
          drag = null;
          if (box) {
            qs("#framePick").hidden = true;
            marquee = false;
            inspect();
            mark();
          }
          if (n && points.some(([a, x, y]) => a.x !== x || a.y !== y)) {
            const after = points.map(([a]) => [a, a.x, a.y]);
            for (const [a, x, y] of points) Object.assign(a, { x, y });
            commit(() => {
              for (const [a, x, y] of after) Object.assign(a, { x, y });
            });
          }
        };
    mark();
  }
  function mark() {
    if (!qs("#world")) return;
    const group = selectedIds(),
      chain = E.downstream(p, group);
    all(".brick").forEach((b) => {
      const id = +b.dataset.id;
      b.classList.toggle("chosen", group.has(id));
      b.classList.toggle("linked", chain.has(id) && !group.has(id));
      b.classList.toggle("mutedNode", muted.has(id));
    });
    all("#wires [data-wire]").forEach((el, i) =>
      el.classList.toggle("linked", chain.has(p.edges[i][0])),
    );
    all(".socket").forEach((b) =>
      b.classList.toggle(
        "ready",
        !!wire && (!b.dataset.out || +b.dataset.out === wire),
      ),
    );
    for (const el of all(".socket.in")) {
      let problem = "";
      const id = +el.dataset.in,
        k = +el.dataset.slot;
      if (wire)
        try {
          Graph.connect({ ...p }, wire, id, k);
        } catch (e) {
          problem = e.message;
        }
      el.classList.toggle("incompatible", !!problem);
      el.title =
        problem ||
        "IN #" +
          id +
          " / " +
          (k + 1) +
          (find(id).type === "timed" && !k ? " · ms" : "");
    }
    qs(".hintline").textContent = sheet
      ? tr("Лист ", "Sheet ") + sheet
      : marquee
        ? tr("Протяните рамку", "Drag selection box")
        : muted.size && !wire
          ? tr("Отключено в симуляции · #", "Simulation muted · #") +
            [...muted].join(", #")
          : wire
            ? "#" + wire + " → " + tr("выберите вход", "choose input")
            : tr(
                "Перетаскивайте блоки · Нажмите на связь для удаления",
                "Drag blocks or canvas · Click wire to remove",
              );
  }

  const heldInputs = new Map();
  function releaseInputs() {
    if (!heldInputs.size) return;
    for (const [el, sources] of heldInputs) {
      sources.clear();
      el.classList.remove("held");
      const m = mem[el.dataset.test];
      if (m) m.pressed = false;
    }
    heldInputs.clear();
    tick();
  }
  function bindInput(el) {
    const sources = new Set();
    function press(source, down) {
      if (!el.isConnected || sources.has(source) === down) return;
      if (down) sources.add(source);
      else sources.delete(source);
      if (sources.size) heldInputs.set(el, sources);
      else heldInputs.delete(el);
      const m = (mem[el.dataset.test] ??= {});
      m.pressed = sources.size > 0;
      el.classList.toggle("held", m.pressed);
      tick();
    }
    el.onpointerdown = (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      press(e.pointerId, true);
    };
    el.onpointerup =
      el.onpointercancel =
      el.onlostpointercapture =
        (e) => press(e.pointerId, false);
    el.onkeydown = el.onkeyup = (e) => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      if (!e.repeat) press(e.key, e.type === "keydown");
    };
    el.onblur = () => {
      press(" ", false);
      press("Enter", false);
    };
    // Assistive technologies can send a click without a preceding press.
    el.onclick = (e) => {
      if (e.detail !== 0 || e.pointerType) return;
      press("click", true);
      press("click", false);
    };
  }
  function inspect() {
    releaseInputs();
    const n = find(selected),
      b = Graph.boards[p.board],
      d = n && Graph.def[n.type];
    const side = qs("#inspect");
    side.innerHTML = `<div class="cap">${sym("Cpu")} ${tr("Контроллер", "Controller")} · ${b.volts} V</div>${choices("Board", Object.fromEntries(Object.entries(Graph.boards).map(([id, b]) => [id, b.label])), p.board)}
   ${!b.fqbn ? "<p>" + tr("Экспорт кода", "Code export only") + "</p>" : ""}
   <div class="cap">${sym("SlidersHorizontal")} ${tr("Параметры", "Properties")}</div>
   ${
     n
       ? `<div class="wrap"><strong>#${n.id} · ${blockName(n.type)}</strong>${cmd("remove", "Trash2", "", tr("Удалить блок", "Remove block"))}</div>
   ${n.pins.map((v, i) => `<label>${n.type === "motor" ? ["STEP", "DIR"][i] : n.type === "tft" ? ["CS", "DC", "RST"][i] : "GPIO"}${choices("Pin" + i, Object.fromEntries([...new Set([v, ...Graph.options(b, n.type)])].map((k) => [k, Graph.options(b, n.type).includes(k) ? pinName(p.board, k) : "⚠ " + k + " · " + tr("замените", "replace")])), v)}</label>`).join("")}
   ${d[4] ? `<label>${d[4]} · ${d[5]}–${d[6]}<input type="number" min="${d[5]}" max="${d[6]}" value="${n.value}" id="param"></label>` : ""}<p>${spec(n, p)}</p>`
       : tr("Выберите блок", "Select a block")
   }
   ${n ? `<label>${tr("Заметка", "Note")}<input maxlength="120" id="nodeNote" value="${esc(n.note || "")}"></label>${["threshold", "not", "both", "either", "pass"].includes(n.type) ? button("truth", tr("Таблица CSV", "Truth CSV")) : ""}` : ""}
   ${n && studioShell ? Studio07.nodeLinks(n.note || "") : ""}
   ${n ? flowNodeFields(n, p) : ""}
   ${n && studioShell && ["analog", "ads", "pwm", "ramp", "debug"].includes(n.type) ? Studio07.glossary() : ""}
   <div class="cap">${sym("Activity")} ${tr("Симуляция", "Simulation")}</div>
   ${p.nodes
     .filter((a) => E.limits(p, a))
     .map(
       (a) =>
         `<label><input type="checkbox" data-drop="${a.id}" ${mem[a.id]?.fault ? "checked" : ""}> ${tr("Нет ответа", "No response")} #${a.id}</label>`,
     )
     .join("")}
   ${p.nodes.map((a) => (["button", "touch", "expander"].includes(a.type) ? `<button class="trial" data-test="${a.id}">${sym("Play")} #${a.id} · ${tr("Нажать", "Press")}</button>` : E.limits(p, a) && a.type !== "hour" ? `<label>#${a.id} · ${blockName(a.type)} <input type="range" data-level="${a.id}" min="${E.limits(p, a)[0]}" max="${E.limits(p, a)[1]}" value="${mem[a.id]?.level ?? mem[a.id]?.y ?? 0}"></label>` : "")).join("")}<p id="readings"></p>`;
    if (n) wireNodeFields(n, p, commit, focusNode, fit);
    if (studioShell)
      for (const jump of all("[data-ref07]", side))
        jump.onclick = () => {
          const id = +jump.dataset.ref07;
          if (!find(id))
            return toast(
              tr(
                "Блок удалён или отсутствует в этой схеме · #",
                "Block missing from this circuit · #",
              ) + id,
            );
          if (leaveSource()) focusNode(id);
        };
    for (const el of all("[data-drop]"))
      el.onchange = () => {
        (mem[el.dataset.drop] ??= {}).fault = el.checked;
        tick();
      };
    if (n)
      qs("#nodeNote").onchange = (e) =>
        commit(() => {
          n.note = e.target.value.trim();
        });
    bind("#truth", () => download("Truth.csv", E.truth(n)));
    qs("select", side).onchange = (e) => {
      const key = e.target.value,
        copy = E.reassign(p, key),
        board = Graph.boards[key];
      e.target.value = p.board;
      const changes = p.nodes.flatMap((n, i) =>
        n.pins.length
          ? [
              "#" +
                n.id +
                " " +
                blockName(n.type) +
                " · " +
                n.pins.join(", ") +
                " → " +
                copy.nodes[i].pins.join(", "),
            ]
          : [],
      );
      for (const bus of ["i2c", "spi"])
        if (b[bus] || board[bus])
          changes.push(
            bus.toUpperCase() +
              " · " +
              (b[bus] || "—") +
              " → " +
              (board[bus] || "—"),
          );
      try {
        Graph.plan(copy);
      } catch (e) {
        changes.push("⚠ " + e.message);
      }
      if (
        confirm(
          tr("Переназначить GPIO?", "Reassign GPIO?") +
            "\n" +
            board.label +
            "\n" +
            changes.join("\n"),
        )
      )
        commit(() => {
          p = copy;
        });
    };
    bind("#remove", () =>
      commit(() => {
        p.nodes = p.nodes.filter((a) => a !== n);
        p.edges = p.edges.filter(([a, b]) => a !== n.id && b !== n.id);
        selected = p.nodes[0]?.id;
      }),
    );
    all("label select", side).forEach(
      (s, i) =>
        (s.onchange = () =>
          commit(() => {
            n.pins[i] = +s.value;
          })),
    );
    if (qs("#param"))
      qs("#param").onchange = (e) =>
        commit(() => {
          n.value = +e.target.value;
        });
    all("[data-test]").forEach(bindInput);
    all("[data-level]").forEach(
      (el) =>
        (el.oninput = () => {
          (mem[el.dataset.level] ??= {}).level = +el.value;
          tick();
        }),
    );
  }
  function tick() {
    if (failed || !running) return;
    Graph.run(p, mem, performance.now() - started, { muted });
    for (const n of p.nodes) {
      const el = qs("#value" + n.id);
      if (el) {
        el.textContent = (mem[n.id].stale ? "⚠ " : "") + mem[n.id].y;
        el.classList.toggle("lit", !!mem[n.id].y);
      }
    }
    all("#wires [data-wire]").forEach((el, i) =>
      el.classList.toggle("lit", !!mem[p.edges[i][0]].y),
    );
    qs("#readings").textContent = p.nodes
      .filter((a) => Graph.def[a.type][1] === 2)
      .map((n) => "#" + n.id + " " + blockName(n.type) + " = " + mem[n.id].y)
      .join(" · ");
  }
  function drawBench() {
    refreshProjector();
    drag = null;
    failed = "";
    try {
      liveCode = Graph.compile(p);
    } catch (e) {
      failed = e.message;
    }
    const status = qs("#status");
    status.textContent = failed || tr("● Схема проверена", "● Graph valid");
    status.classList.toggle("bad", !!failed);
    qs("#counts").textContent =
      p.nodes.length +
      tr(" блоков · ", " blocks · ") +
      p.edges.length +
      tr(" связей", " wires");
    qs("#undo").disabled = !prev.length;
    qs("#redo").disabled = !next.length;
    qs("#exportCpp").disabled = qs("#readme").disabled = !!failed;
    all(".seg button").forEach((b) => b.classList.toggle("on", b.id === view));
    if (view === "canvas") canvas();
    else if (failed)
      viewport.innerHTML = '<p class="info">' + esc(failed) + "</p>";
    else if (view === "pins") wiring(viewport, p);
    else if (view === "source") {
      const map = [];
      Graph.compile(p, map);
      sourceEditor(viewport, liveCode, (code) => {
        try {
          const nextGraph = Graph.sync(p, code);
          commit(() => {
            p = nextGraph;
          }, true);
        } catch (e) {
          toast(e.message);
        }
      });
      const edit = qs(".editor textarea", viewport);
      function pointToBlock() {
        const id =
          map[edit.value.slice(0, edit.selectionStart).split("\n").length - 1];
        if (find(id) && id !== selected) {
          selected = id;
          picked.clear();
          inspect();
        }
      }
      edit.onclick = edit.onkeyup = pointToBlock;
      const line = map.indexOf(selected);
      if (line >= 0) {
        const rows = liveCode.split("\n"),
          start = rows.slice(0, line).join("\n").length + 1;
        edit.focus({ preventScroll: true });
        edit.setSelectionRange(start, start + rows[line].length);
        edit.scrollTop = Math.max(0, line * 21 - 70);
        edit.onscroll();
      }
    } else
      usbPanel(viewport, p, (flag) =>
        commit(() => {
          p.reportVersion = flag;
        }),
      );
    inspect();
    tick();
    // A new circuit only receives its simulated sensor readings on the first tick.
    if (!failed)
      for (const control of all("[data-level]"))
        control.value = mem[control.dataset.level].y;
  }
  const timer = setInterval(tick, 80);
  const resize = () => {
    if (view === "canvas") fit();
  };
  window.addEventListener("resize", resize);
  window.addEventListener("blur", releaseInputs);
  finish = () => {
    clearTimeout(viewSave);
    if (projector && !projector.closed) projector.close();
    window.removeEventListener("blur", releaseInputs);
    running = false;
    clearInterval(timer);
    window.removeEventListener("resize", resize);
  };
  const remembered = engineeringData().viewport;
  drawBench();
  if (
    remembered?.name === name &&
    remembered.w === viewport.clientWidth &&
    remembered.h === viewport.clientHeight &&
    [remembered.ox, remembered.oy, remembered.zoom].every(Number.isFinite) &&
    remembered.zoom >= 0.15 &&
    remembered.zoom <= 2
  ) {
    ({ ox, oy, zoom } = remembered);
    move();
  } else fit();
  if (action === "usb" || action === "pins") qs("#" + action).click();
}
function spec(n, p) {
  const b = Graph.boards[p.board];
  return (
    {
      fresh: tr(
        "После порога или кнопки. Укажите интервал больше периода опроса датчика. При сбое действует безопасный выход.",
        "After a threshold or button. Choose a timeout longer than the sensor sampling period. A fault selects the safe output.",
      ),
      timed: tr(
        "IN 1 — длительность в мс, IN 2 — запуск по фронту",
        "IN 1 duration in ms, IN 2 rising trigger",
      ),
      machine: tr(
        "Старт S0. Для трёх ламп подключите три блока «Состояние =» с ID 0, 1 и 2.",
        "Starts at S0. For three lights add State equals blocks 0, 1 and 2.",
      ),
      ramp: "0 → 255 · PWM",
      pwm: "GPIO → 330 Ω → LED → GND · 0…255",
      milliseconds: "IN × K → 0…65535 ms",
      median: tr("Последние пять шагов цикла", "Last five loop iterations"),
      encoder: "A / B · INPUT_PULLUP · −1, 0, +1",
      ds: "DS18B20 · OneWire · 4.7 kΩ → VCC · °C",
      ads: "ADS1115 · 0x48 · 0.125 mV / LSB · 0…VDD",
      expOut:
        "MCP23017 · 0x20 · " +
        (n.value < 8 ? "A" : "B") +
        (n.value % 8) +
        " → 330 Ω → LED → GND",
      expander:
        "MCP23017 · 0x20 · " +
        (n.value < 8 ? "A" : "B") +
        (n.value % 8) +
        " → GND",
      lux: "BH1750 · " + (n.value ? "0x5C" : "0x23") + " · lx",
      hour:
        "DS3231 · 0x68 · 24 h · " + tr("настройте заранее", "set before use"),
      button: "INPUT_PULLUP → GND · 30 ms",
      timer: "LOW ↔ HIGH · ms",
      analog: "0–" + (b.adcV || b.volts) + " V · 0…" + b.max,
      dht: "DHT22 · °C ≥ 0 · 2.2 s",
      humidity: "DHT22 · % RH · 2.2 s",
      pressure: "BME280 · I²C 0x76 · hPa",
      touch: "FT6206 · I²C 0x38",
      led: "GPIO → 330 Ω → LED → GND",
      oled: "SSD1306 · 128×64 · I²C 0x3C",
      tft: "ST7789 · 240×320 · SPI",
      servo: "50 Hz · 1–2 ms · " + tr("Отдельное питание", "External supply"),
      pixels:
        "5 V · " +
        tr(
          "Внешнее питание и согласование уровней",
          "External supply and level shifting",
        ),
      motor: "STEP / DIR · " + tr("Только через драйвер", "Driver required"),
      debug: "USB UART · 115200 · 5 Hz",
      repeat: "250 ms HIGH / 250 ms LOW",
    }[n.type] || groupName(Graph.def[n.type][1])
  );
}
function describe(p, name) {
  return (
    "# " +
    name +
    "\n\n" +
    Graph.boards[p.board].label +
    "\n\n" +
    Graph.validate(p)
      .order.map(
        (n) =>
          " - #" +
          n.id +
          " " +
          blockName(n.type) +
          " " +
          (n.value || "") +
          " · " +
          spec(n, p) +
          " ← " +
          (p.edges
            .filter((e) => e[1] === n.id)
            .map((e) => "#" + e[0])
            .join(", ") || "—"),
      )
      .join("\n") +
    "\n\n" +
    Graph.plan(p)
      .map(([pin, t]) => "- GPIO " + pin + " → " + t)
      .join("\n") +
    "\n\n```cpp\n" +
    Graph.compile(p) +
    "```\n"
  );
}
function wiring(place, p) {
  const b = Graph.boards[p.board];
  place.innerHTML = `<section class="wiring"><h2>${b.label}</h2><p>${tr("Сигнальные контакты. Проверьте питание, уровни и общий GND вручную.", "Signal pins. Verify supply, logic levels and common GND manually.")}</p>${["dev", "s3"].includes(p.board) ? boardArt(p.board === "s3") : ""}${Graph.plan(
    p,
  )
    .map(([pin, t], i) => {
      const data =
        /SDA|SCL|MOSI|MISO|SCK|analog|dht|humidity|ds|pixels|DATA/i.test(t);
      return `<div class="circuit tone${data ? 0 : 1}"><b>GPIO ${pin}</b><i style="background:${data ? "#15947c" : "#915ddb"}"></i><strong>${data ? "DATA" : "CTRL"} · ${esc(t)}</strong></div>`;
    })
    .join(
      "",
    )}${p.nodes.map((n) => "<p>#" + n.id + " · " + blockName(n.type) + " — " + spec(n, p) + "</p>").join("")}</section>`;
  qs(".wiring", place).insertAdjacentHTML(
    "beforeend",
    `<div class="circuit"><b>VCC</b><i style="background:#cc6537"></i><strong>${tr("Питание модулей по паспорту, логика", "Check module supply, logic")} ${b.volts} V</strong></div><div class="circuit"><b>GND</b><i style="background:#6b7780"></i><strong>${tr("Общий провод", "Common ground")}</strong></div>`,
  );
  wiringExtras(qs(".wiring", place), p);
}
function sourceEditor(place, code, apply) {
  place.innerHTML = `<div class="rail">${tr("Меняйте только числа P (GPIO) и K (параметр).", "Edit numbers in P (pin) and K (parameter) only.")}${button("applyCode", tr("В блоки", "Apply"), "primary")}</div><div class="editor"><pre aria-hidden="true"></pre><textarea spellcheck="false" aria-label="Arduino"></textarea></div>`;
  const edit = qs("textarea", place),
    pre = qs("pre", place);
  edit.value = code;
  edit.oninput = () => {
    edit.dataset.unsaved = String(edit.value !== code);
    pre.innerHTML =
      esc(edit.value).replace(
        /(\/\/[^\n]*)|\b(constexpr|long|int|void|bool|uint32_t|if|else|true|false)\b|\b(\d+)\b/g,
        (s, c, k) =>
          '<span style="color:' +
          (c ? "#82c1a1" : k ? "#efb1e5" : "#ffbe64") +
          '">' +
          s +
          "</span>",
      ) + "\n";
  };
  edit.onscroll = () => {
    pre.scrollTop = edit.scrollTop;
    pre.scrollLeft = edit.scrollLeft;
  };
  edit.oninput();
  bind("#applyCode", () => apply(edit.value));
}
