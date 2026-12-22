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
function read(key, initial, invalid = initial) {
  try {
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
const get = (n, init) => read(localKey(n), init),
  save = (n, x) => write(localKey(n), x);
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
      // Flush checkpoints into their owner's namespace before selecting another one.
      leavePage();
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
      if (s && !list.includes(s)) {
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
      ].filter(([s]) => s.toLowerCase().includes(search.value.toLowerCase()));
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
  const last = readFlowProject(get("draft", null));
  if (last) save("previous", last);
  save("draft", { p: next, name });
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
  all("[data-open]").forEach(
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
      cmd("gallery", "Folder", tr("Проекты", "Projects")) +
        cmd("import", "FileUp", "", tr("Открыть JSON", "Open JSON")) +
        cmd("export", "Download", "JSON") +
        cmd("assist", "Sparkles", tr("Помощник", "Assistant")) +
        cmd(
          "addBlock",
          "Plus",
          tr("Добавить блок", "Add block"),
          "Add block",
          "accent",
        ),
    ) +
    `<div class="bench"><div class="rail"><input id="projectName" maxlength="48" aria-label="Project" value="${esc(name)}">${cmd("pinProject", "Folder", "", tr("Сохранить копию в проектах", "Save a copy"))}<span class="spacer"></span>${cmd("undo", "Undo2", "", tr("Отменить", "Undo"))}${cmd("redo", "Redo2", "", tr("Вернуть", "Redo"))}<div class="seg">${[
      ["canvas", "Workflow", tr("Блоки", "Blocks")],
      ["pins", "Cable", tr("Схема", "Wiring")],
      ["source", "FileCode2", "C++"],
      ["usb", "Usb", "USB"],
    ]
      .map(([id, ic, l]) => cmd(id, ic, l))
      .join(
        "",
      )}</div></div><div class="desk"><div id="viewport"></div><div id="inspect"></div></div>
 <div class="rail"><strong id="status"></strong><span class="spacer"></span><small id="counts"></small>${cmd("readme", "Download", "MD")}${cmd("exportCpp", "FileCode2", ".ino", "Arduino", "primary")}</div></div>`;
  const persist = () => save("draft", { name, p });
  const find = (id) => p.nodes.find((n) => n.id === id);
  function commit(change) {
    const old = structuredClone(p);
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
    wire = null;
    mem = {};
    started = performance.now();
    drawBench();
  }
  function step(a, b) {
    if (!a.length) return;
    b.push(p);
    p = a.pop();
    persist();
    reset();
  }
  bind("#undo", () => step(prev, next));
  bind("#redo", () => step(next, prev));
  bind("#gallery", gallery);
  qs("#projectName").oninput = (e) => {
    name = e.target.value;
    persist();
  };
  bind("#pinProject", () => {
    const entries = projectList("gallery");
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
              n.value = a.value;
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
  bind("#addBlock", palette);
  const viewport = qs("#viewport");
  for (const k of ["canvas", "pins", "source", "usb"])
    bind("#" + k, () => {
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
  function move() {
    if (!qs("#world")) return;
    qs("#world").style.transform = `translate(${ox}px,${oy}px) scale(${zoom})`;
    qs("#scale").textContent = Math.round(zoom * 100) + "%";
    qs("#space").style.backgroundPosition = ox + "px " + oy + "px";
  }
  function links() {
    qs("#wires").innerHTML = p.edges
      .map(([a, b, k], i) => {
        const l = find(a),
          r = find(b),
          x = l.x + 196,
          y = l.y + 62,
          ex = r.x,
          ey = r.y + 62 + (Graph.def[r.type][0] === 2 ? (k ? 20 : -20) : 0);
        let mid = Math.max(32, (ex - x) / 2);
        const d =
          l.x === r.x && r.y > l.y
            ? `M${x},${y} Q${x + 40},${y} ${x + 40},${y + 30} V${(ey + y) / 2 - 12} Q${x + 40},${(ey + y) / 2} ${x + 26},${(ey + y) / 2} H${ex - 26} Q${ex - 40},${(ey + y) / 2} ${ex - 40},${(ey + y) / 2 + 12} V${ey - 30} Q${ex - 40},${ey} ${ex},${ey}`
            : ex > x
              ? `M${x},${y} C${x + mid} ${y} ${ex - mid} ${ey} ${ex} ${ey}`
              : `M${x} ${y} C${x + 70} ${y} ${x + 70} ${y + 86} ${x} ${y + 86} L${ex} ${y + 86} C${ex - 60} ${y + 86} ${ex - 60} ${ey} ${ex} ${ey}`;
        return `<path d="${d}" data-wire="${i}"/><path d="${d}" class="hit" data-cut="${i}"><title>${tr("Разъединить", "Disconnect")}</title></path>`;
      })
      .join("");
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
        return `<div class="brick tone${g}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px"><div>${sym(blockIcon(n.type), 20)} ${groupName(g)} <small>#${n.id}</small></div><b>${blockName(n.type)}</b><div><span>${n.pins.length ? "GPIO " + n.pins.join(" · ") : d[4] ? n.value + " " + d[4] : "IN " + d[0]}</span><output id="value${n.id}">–</output></div>${g !== 2 ? `<button class="socket out" data-out="${n.id}" title="OUT #${n.id}"></button>` : ""}${Array.from({ length: d[0] }, (_, k) => `<button class="socket in" style="top:${d[0] === 2 ? (k ? 82 : 42) : 62}px" data-in="${n.id}" data-slot="${k}" title="IN #${n.id} / ${k + 1}"></button>`).join("")}</div>`;
      })
      .join(
        "",
      )}</div></div><div class="floating">${cmd("minus", "ZoomOut", "", "−")}<small id="scale"></small>${cmd("plus", "ZoomIn", "", "+")}${cmd("fit", "Scan", "", tr("Вписать", "Fit"))}</div><div class="hintline"></div>`;
    links();
    move();
    bind("#fit", () => fit(true));
    bind("#plus", () => setZoom(zoom * 1.2));
    bind("#minus", () => setZoom(zoom / 1.2));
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
          if (wire !== null)
            commit(() =>
              Graph.connect(p, wire, +b.dataset.in, +b.dataset.slot),
            );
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
      if (n) {
        selected = n.id;
        inspect();
      } else wire = null;
      mark();
      space.setPointerCapture(e.pointerId);
      drag = {
        el,
        n,
        x: e.clientX,
        y: e.clientY,
        ox,
        oy,
        ix: n?.x,
        iy: n?.y,
        id: e.pointerId,
      };
    };
    space.onpointermove = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { n, x, y, ix, iy, el } = drag,
        dx = e.clientX - x,
        dy = e.clientY - y;
      if (!n) {
        ox = drag.ox + dx;
        oy = drag.oy + dy;
        move();
        return;
      }
      el.style.left = ix + dx / zoom + "px";
      el.style.top = iy + dy / zoom + "px";
      n.x = Math.round(ix + dx / zoom);
      n.y = Math.round(iy + dy / zoom);
      links();
    };
    space.onlostpointercapture =
      space.onpointercancel =
      space.onpointerup =
        (e) => {
          if (!drag || drag.id !== e.pointerId) return;
          const { n, ix, iy } = drag;
          drag = null;
          if (n && (n.x !== ix || n.y !== iy)) {
            const { x, y } = n;
            n.x = ix;
            n.y = iy;
            commit(() => Object.assign(n, { x, y }));
          }
        };
    mark();
  }
  function mark() {
    if (!qs("#world")) return;
    all("[data-id]").forEach((b) =>
      b.classList.toggle("chosen", +b.dataset.id === selected),
    );
    all(".socket").forEach((b) =>
      b.classList.toggle(
        "ready",
        !!wire && (!b.dataset.out || +b.dataset.out === wire),
      ),
    );
    qs(".hintline").textContent = wire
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
   ${n.pins.map((v, i) => `<label>${n.type === "motor" ? ["STEP", "DIR"][i] : n.type === "tft" ? ["CS", "DC", "RST"][i] : "GPIO"}${choices("Pin" + i, Object.fromEntries(Graph.options(b, n.type).map((k) => [k, k])), v)}</label>`).join("")}
   ${d[4] ? `<label>${d[4]} · ${d[5]}–${d[6]}<input type="number" min="${d[5]}" max="${d[6]}" value="${n.value}" id="param"></label>` : ""}<p>${spec(n, p)}</p>`
       : tr("Выберите блок", "Select a block")
   }
   <div class="cap">${sym("Activity")} ${tr("Симуляция", "Simulation")}</div>
   ${p.nodes.map((a) => (["button", "touch"].includes(a.type) ? `<button class="trial" data-test="${a.id}">${sym("Play")} #${a.id} · ${tr("Нажать", "Press")}</button>` : ["analog", "dht", "pressure", "humidity"].includes(a.type) ? `<label>#${a.id} · ${blockName(a.type)} <input type="range" data-level="${a.id}" min="0" max="${a.type === "analog" ? b.max : a.type === "pressure" ? 1200 : 100}" value="${mem[a.id]?.level ?? mem[a.id]?.y ?? 0}"></label>` : "")).join("")}<p id="readings"></p>`;
    qs("select", side).onchange = (e) =>
      commit(() => {
        const key = e.target.value,
          base = Graph.bare(key);
        for (const a of p.nodes) a.pins = Graph.node(base, a.type, 0, 0).pins;
        p.board = key;
      });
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
    Graph.run(p, mem, performance.now() - started);
    for (const n of p.nodes) {
      const el = qs("#value" + n.id);
      if (el) {
        el.textContent = mem[n.id].y;
        el.classList.toggle("lit", !!mem[n.id].y);
      }
    }
    all("[data-wire]").forEach((el, i) =>
      el.classList.toggle("lit", !!mem[p.edges[i][0]].y),
    );
    qs("#readings").textContent = p.nodes
      .filter((a) => Graph.def[a.type][1] === 2)
      .map((n) => "#" + n.id + " " + blockName(n.type) + " = " + mem[n.id].y)
      .join(" · ");
  }
  function drawBench() {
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
    else if (view === "source")
      sourceEditor(viewport, liveCode, (code) =>
        commit(() => {
          p = Graph.sync(p, code);
        }),
      );
    else usbPanel(viewport, p);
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
    window.removeEventListener("blur", releaseInputs);
    running = false;
    clearInterval(timer);
    window.removeEventListener("resize", resize);
  };
  drawBench();
  fit();
  if (action === "usb" || action === "pins") qs("#" + action).click();
}
function spec(n, p) {
  const b = Graph.boards[p.board];
  return (
    {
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
    .map(
      ([pin, t], i) =>
        `<div class="circuit tone${i % 3}"><b>GPIO ${pin}</b><i></i><strong>${t}</strong></div>`,
    )
    .join(
      "",
    )}${p.nodes.map((n) => "<p>#" + n.id + " · " + blockName(n.type) + " — " + spec(n, p) + "</p>").join("")}</section>`;
}
function sourceEditor(place, code, apply) {
  place.innerHTML = `<div class="rail">${tr("Меняйте только числа P (GPIO) и K (параметр).", "Edit numbers in P (pin) and K (parameter) only.")}${button("applyCode", tr("В блоки", "Apply"), "primary")}</div><div class="editor"><pre aria-hidden="true"></pre><textarea spellcheck="false" aria-label="Arduino"></textarea></div>`;
  const edit = qs("textarea", place),
    pre = qs("pre", place);
  edit.value = code;
  edit.oninput = () => {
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
