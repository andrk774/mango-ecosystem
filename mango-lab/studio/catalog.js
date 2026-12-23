// Metadata is separate from portable project formats. Keys survive filtering and reordering.
const Catalog = (() => {
  const state = () => get("desk", {}),
    patch = (d) => save("desk", { ...state(), ...d }),
    meta = () => get("catalog", {});
  function id(key, value) {
    let a = 2166136261,
      b = 5381;
    for (const c of JSON.stringify(value)) {
      a = Math.imul(a ^ c.codePointAt(0), 16777619);
      b = Math.imul(b, 33) ^ c.codePointAt(0);
    }
    return key + "-" + (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
  }
  const aliases = [
    "fpv дрон дроны квадрокоптер коптер полёт полет летать drone",
    "flow электроника схема цепь circuit arduino",
    "robot манипулятор рука робот",
    "mqtt брокер iot",
    "design stl корпус 3d",
    "устройства прошивка usb serial",
    "retro игры игра game",
    "настройки параметры settings",
  ];
  function matches(label, input) {
    const s = label.toLowerCase();
    return input
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every(
        (w) =>
          s.includes(w) ||
          aliases.some(
            (line) =>
              line.includes(w) && line.split(" ").some((x) => s.includes(x)),
          ),
      );
  }
  function trash(key, doc) {
    return save(
      "bin",
      [{ key, doc, at: Date.now() }, ...get("bin", [])].slice(0, 50),
    );
  }
  // The physics preset is identified by name. A library title must not change it.
  function savedBuild(value) {
    const model = LabKit.normalizeModel(value);
    const alias =
      typeof value?.alias === "string" ? value.alias.trim().slice(0, 32) : "";
    return alias && alias !== model.name ? { ...model, alias } : model;
  }
  function entries() {
    const allDocs = [],
      data = meta();
    const lists = {
      gallery: projectList("gallery"),
      fleet: get("fleet", []).filter(Boolean).map(savedBuild),
      custom: customRoutes(),
      cases: get("cases", []),
    };
    for (const [key, list] of Object.entries(lists))
      list.forEach((doc, i) => {
        const uuid = id(key, doc),
          info = data[uuid] ?? {},
          board = doc.p ? Graph.boards[doc.p.board].label : "";
        allDocs.push({
          doc,
          key,
          i,
          uuid,
          info,
          board,
          list,
          name: doc.alias ?? doc.name,
        });
      });
    return allDocs;
  }
  const type = (k) =>
    ({
      gallery: "Flow",
      fleet: tr("Сборка", "Build"),
      custom: tr("Трасса", "Course"),
      cases: tr("Корпус", "Enclosure"),
    })[k];
  const pinned = () => state().pins ?? [];
  function log(v) {
    const history = state().history ?? [];
    patch({
      history: [v.uuid, ...history.filter((k) => k !== v.uuid)].slice(0, 24),
    });
  }
  function open(v) {
    log(v);
    if (v.key === "gallery") openProject(v.doc.p, v.name);
    if (v.key === "custom") selectRoute(v.i);
    if (
      v.key === "fleet" &&
      confirm(tr("Заменить текущую сборку?", "Replace current build?"))
    ) {
      fpvSet("model", v.doc);
      location.hash = "FPV/hangar";
    }
    if (v.key === "cases") {
      patch({ box: v.uuid });
      location.hash = "Design";
    }
  }
  function thumb(v) {
    const d = v.doc;
    let art = "";
    if (v.key === "gallery" && d.p.nodes.length) {
      const xs = d.p.nodes.map((n) => n.x),
        ys = d.p.nodes.map((n) => n.y);
      const scale = (x, xs, w) =>
        10 +
        ((x - Math.min(...xs)) * w) /
          Math.max(1, Math.max(...xs) - Math.min(...xs));
      const coords = new Map(
        d.p.nodes.map((n) => [n.id, [scale(n.x, xs, 144), scale(n.y, ys, 50)]]),
      );
      art =
        d.p.edges
          .map(([a, b]) => `<path d="M${coords.get(a)} L${coords.get(b)}"/>`)
          .join("") +
        Array.from(
          coords.values(),
          ([x, y]) =>
            `<rect rx="2" x="${x - 7}" y="${y - 5}" width="14" height="10" fill="currentColor"/>`,
        ).join("");
    } else if (v.key === "custom") {
      const points = d.points.map(([x, , z]) => [82 + x * 1.55, 35 + z * 0.6]);
      art =
        `<polyline points="${points.join(" ")}"/>` +
        points
          .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5"/>`)
          .join("");
    } else if (v.key === "cases") {
      const f = 52 / Math.max(...d.dims),
        [w, z, h, t] = d.dims.map((n) => n * f);
      art = `<g transform="translate(${82 - w / 2} ${35 - z / 2})"><rect width="${w}" height="${z}" stroke-width="${t}"/><rect x="${w + 6}" width="9" height="${h}"/></g>`;
    } else return sym("Plane", 40);
    return `<svg class="docThumb" viewBox="0 0 164 70" aria-hidden="true" stroke="currentColor" stroke-width="2" fill="none">${art}</svg>`;
  }
  function card(v) {
    const { info, doc } = v;
    return `<div class="docArt">${thumb(v)}</div><b>${esc(v.name)}</b><small>${esc([type(v.key), v.board, doc.dims?.join(" × "), info.folder, info.tags, info.at ? StudioAccess.date(info.at) : ""].filter(Boolean).join(" · "))}</small>`;
  }
  function edit(v) {
    const { info, doc, key } = v;
    popup(
      esc(v.name),
      `<div class="vForm">${key === "fleet" ? `<label>${tr("Название", "Name")}<input id="docName" maxlength="32" value="${esc(v.name)}"></label>` : ""}
 <label>${tr("Теги", "Tags")}<input id="docTags" maxlength="120" value="${esc(info.tags ?? "")}"></label>
 <label>${tr("Папка", "Folder")}<input id="docFolder" maxlength="80" value="${esc(info.folder ?? "")}"></label>
 <label>${tr("Заметки и инструкция", "Notes and instructions")}<textarea id="docMemo" rows="6" maxlength="8000">${esc(info.memo ?? "")}</textarea></label>
 ${button("saveMeta", tr("Сохранить", "Save"), "primary")}</div>`,
    );
    const fields = all("#modal .vForm input,#modal .vForm textarea");
    const saved = fields.map((el) => el.value);
    for (const el of fields)
      el.oninput = () => {
        qs("#saveMeta").dataset.unsaved = String(
          fields.some((f, i) => f.value !== saved[i]),
        );
      };
    bind("#saveMeta", () => {
      const m = meta(),
        name = qs("#docName")?.value?.trim();
      let uuid = v.uuid;
      if (key === "fleet" && name && name !== v.name) {
        const list = v.list;
        list[v.i] = savedBuild({ ...doc, alias: name });
        uuid = id(key, list[v.i]);
        if (list.some((d, i) => i !== v.i && id(key, d) === uuid))
          return toast(tr("Такая сборка уже есть", "Already saved"));
        save(key, list);
        delete m[v.uuid];
        const changed = {};
        for (const k of ["pins", "history", "course"])
          changed[k] = (state()[k] ?? []).map((x) => (x === v.uuid ? uuid : x));
        patch(changed);
      }
      m[uuid] = {
        tags: qs("#docTags").value,
        folder: qs("#docFolder").value,
        memo: qs("#docMemo").value,
        at: Date.now(),
      };
      if (!save("catalog", m)) return;
      dismiss();
      refresh();
    });
  }
  function bin() {
    const list = get("bin", []);
    popup(
      tr("Корзина · 50 последних", "Trash · last 50"),
      list
        .map(
          (r, i) =>
            `<p>${esc(r.doc.alias ?? r.doc.name)} · ${StudioAccess.date(r.at)} <button data-restore-doc="${i}">${tr("Вернуть", "Restore")}</button></p>`,
        )
        .join("") || "—",
    );
    all("[data-restore-doc]").forEach(
      (b, i) =>
        (b.onclick = () => {
          const { key, doc } = list[i],
            values = get(key, []);
          if (values.length >= (key === "gallery" ? 80 : 40))
            return toast(tr("Нет места", "Full"));
          if (!save(key, [doc, ...values])) return;
          save(
            "bin",
            list.filter((_, j) => j !== i),
          );
          dismiss();
          refresh();
        }),
    );
  }
  function refresh() {
    const term = qs("#docSearch")?.value;
    renderAgain();
    manage(term);
  }
  function manage(term = "") {
    const docs = entries(),
      d = state(),
      hub = qs("main .hub"),
      queries = d.queries ?? [];
    const opts = [...new Set(docs.map((v) => v.board).filter(Boolean))];
    hub.innerHTML =
      lead(
        tr("Каталог проектов", "Project catalog"),
        tr("Фильтр по дате изменения карточки", "Filter by metadata edit date"),
        button("docBin", tr("Корзина", "Trash")) +
          button("closeDocs", "← " + navLabel("Library")),
      ) +
      `<div class="cardBox vForm">
 <div class="wrap"><input id="docSearch" type="search" value="${esc(term)}" placeholder="${tr("Поиск, тег, папка", "Search, tag, folder")}">
 <select id="docType" aria-label="Type"><option value="">${tr("Все типы", "All types")}</option>${["gallery", "custom", "fleet", "cases"].map((k) => `<option value="${k}">${type(k)}</option>`).join("")}</select>
 <select id="docBoard" aria-label="Board"><option value="">${tr("Все платы", "All boards")}</option>${opts.map((o) => `<option>${esc(o)}</option>`).join("")}</select>
 <label>${tr("С", "Since")} <input id="docDate" type="date"></label>${button("saveQuery", tr("Запомнить поиск", "Save search"))}</div>
 <div class="wrap">${queries.map((q, i) => `<button data-query="${i}">${esc(q)}</button>`).join("")}</div>
 <div class="wrap">${button("compareDocs", tr("Сравнить два", "Compare two"))}${button("createCourse", tr("Курс из выбранных", "Course from selection"))}${button("inventory", tr("Мои детали", "My parts"))}</div></div>
 <div class="docGrid">${docs
   .map(
     (
       v,
       i,
     ) => `<article data-doc="${i}" class="cardBox">${card(v)}<div class="wrap">
 <input aria-label="${esc(v.name)}" type="checkbox" data-compare><button data-launch>↗</button><button data-pin aria-label="Favorite">${pinned().includes(v.uuid) ? "★" : "☆"}</button><button data-meta>${tr("Правка", "Edit")}</button>
 ${["gallery", "fleet"].includes(v.key) ? `<button data-trash aria-label="Trash">${sym("Trash2")}</button>` : ""}</div></article>`,
   )
   .join("")}</div>`;
    const q = qs("#docSearch");
    function filter() {
      const date = qs("#docDate").valueAsNumber,
        board = qs("#docBoard").value,
        type = qs("#docType").value;
      all("[data-doc]").forEach((el, i) => {
        const v = docs[i];
        el.hidden = !!(
          (type && v.key !== type) ||
          (board && v.board !== board) ||
          (date && !(v.info.at >= date)) ||
          !matches(
            [v.name, v.board, v.info.tags, v.info.folder, v.info.memo].join(
              " ",
            ),
            q.value,
          )
        );
      });
    }
    for (const el of all("#docSearch,#docType,#docBoard,#docDate"))
      el.oninput = filter;
    filter();
    bind("#closeDocs", renderAgain);
    bind("#docBin", bin);
    bind("#inventory", inventory);
    bind("#saveQuery", () => {
      if (q.value.trim()) {
        patch({
          queries: [q.value, ...queries.filter((x) => x !== q.value)].slice(
            0,
            12,
          ),
        });
        refresh();
      }
    });
    all("[data-query]").forEach(
      (b, i) =>
        (b.onclick = () => {
          q.value = queries[i];
          filter();
        }),
    );
    all("[data-doc]").forEach((el, i) => {
      const v = docs[i];
      qs("[data-launch]", el).onclick = () => open(v);
      qs("[data-meta]", el).onclick = () => edit(v);
      qs("[data-pin]", el).onclick = (e) => {
        const a = pinned(),
          on = !a.includes(v.uuid);
        patch({ pins: on ? [...a, v.uuid] : a.filter((x) => x !== v.uuid) });
        e.currentTarget.textContent = on ? "★" : "☆";
      };
      const remove = qs("[data-trash]", el);
      if (remove)
        remove.onclick = () => {
          if (
            confirm(tr("Переместить в корзину?", "Move to trash?")) &&
            trash(v.key, v.doc)
          ) {
            save(
              v.key,
              v.list.filter((_, j) => j !== v.i),
            );
            refresh();
          }
        };
    });
    const selected = () =>
      all("[data-compare]:checked").map(
        (b) => docs[+b.closest("[data-doc]").dataset.doc],
      );
    bind("#compareDocs", () => {
      const list = selected();
      if (list.length !== 2)
        return toast(tr("Выберите два проекта", "Select two projects"));
      popup(
        tr("Сравнение", "Compare"),
        `<div class="docPair">${list.map((v) => `<section>${card(v)}<p>${esc(v.info.memo ?? "")}</p><pre>${esc(JSON.stringify(v.doc, null, 2))}</pre></section>`).join("")}</div>`,
      );
    });
    bind("#createCourse", () => {
      const title = prompt(
        tr("Заголовок курса (пусто — убрать)", "Course title (empty clears)"),
        d.courseName ?? "",
      );
      if (title === null) return;
      const course = selected().map((x) => x.uuid);
      if (title && !course.length)
        return toast(tr("Выберите проекты", "Select projects"));
      patch({ courseName: title, course: title ? course : [] });
      location.hash = "Home";
    });
  }
  function inventory() {
    popup(
      tr("Набор деталей", "Parts kit"),
      `<div class="wrap">${[...new Set(tmpl.flatMap((t) => t[0]))].map((k) => `<label><input type="checkbox" data-part="${k}" ${(state().parts ?? []).includes(k) ? "checked" : ""}> ${esc(blockName(k))}</label>`).join("")}</div><div class="wrap" id="availableTemplates"></div>`,
    );
    const show = () => {
      const parts = all("[data-part]:checked").map((b) => b.dataset.part);
      const box = qs("#availableTemplates");
      box.innerHTML = "";
      for (const [seq, r, e] of tmpl.filter(([seq]) =>
        seq.every((k) => parts.includes(k)),
      )) {
        const b = document.createElement("button");
        b.textContent = tr(r, e);
        b.onclick = () => {
          dismiss();
          openProject(Graph.make("dev", seq), tr(r, e));
        };
        box.append(b);
      }
      if (!box.childNodes.length)
        box.textContent = tr(
          "Отметьте все блоки шаблона",
          "Select all template blocks",
        );
      return parts;
    };
    show();
    for (const el of all("[data-part]"))
      el.onchange = () => patch({ parts: show() });
  }
  function home() {
    const data = state(),
      lookup = new Map(entries().map((x) => [x.uuid, x]));
    const area = qs("#studioHome .hubTitle");
    for (const [k, title] of [
      ["course", data.courseName],
      ["pins", tr("Закреплено", "Pinned")],
      ["history", tr("Открытые проекты", "Opened projects")],
    ]) {
      const projects = (data[k] ?? [])
        .map((x) => lookup.get(x))
        .filter(Boolean);
      if (!projects.length) continue;
      area.insertAdjacentHTML(
        "beforebegin",
        `<section id="${k === "pins" ? "starredDocs" : k + "Docs"}" class="cardBox"><h2>${esc(title)}</h2><div class="wrap">${projects.map((v, i) => `<div class="wrap"><button data-jump>${esc(v.name)}</button>${k === "pins" && i ? '<button data-left aria-label="Move up">←</button>' : ""}</div>`).join("")}</div></section>`,
      );
      const group = area.previousElementSibling;
      all("[data-jump]", group).forEach(
        (el, i) => (el.onclick = () => open(projects[i])),
      );
      all("[data-left]", group).forEach(
        (el, i) =>
          (el.onclick = () => {
            const pins = projects.map((v) => v.uuid);
            [pins[i], pins[i + 1]] = [pins[i + 1], pins[i]];
            patch({ pins });
            renderAgain();
          }),
      );
    }
    Vault.recovery();
  }
  function enter(name) {
    const hidden = state().hidden ?? [];
    for (const [k] of studios)
      if (!["Home", "Settings"].includes(k))
        qs("#tab" + k).hidden = hidden.includes(k);
    if (name === "Home") home();
    if (name === "Settings") Vault.settings();
    if (name === "Library") {
      qs(".hubHead .wrap").insertAdjacentHTML(
        "afterbegin",
        button("manageProjects", tr("Каталог", "Catalog"), "accent"),
      );
      bind("#manageProjects", () => manage());
      const docs = entries();
      for (const el of all(
        "main [data-open],main [data-drone],main [data-track-id]",
      )) {
        const key =
          "open" in el.dataset
            ? "gallery"
            : "drone" in el.dataset
              ? "fleet"
              : "custom";
        const i = Number(
          el.dataset.open ?? el.dataset.drone ?? el.dataset.trackId,
        );
        el.addEventListener(
          "click",
          () => {
            const v = docs.find((v) => v.key === key && v.i === i);
            if (v) log(v);
          },
          { capture: true },
        );
      }
    }
    if (name === "Design") {
      const dims = all("[id^=dim]").filter((el) => el.tagName === "INPUT");
      const box = entries().find((v) => v.uuid === state().box);
      if (box) dims.forEach((el, i) => (el.value = box.doc.dims[i]));
      qs("#exportCase").insertAdjacentHTML(
        "afterend",
        button("keepCase", tr("Сохранить корпус", "Save tray")),
      );
      for (const el of dims)
        el.oninput = () => (qs("#keepCase").dataset.unsaved = "true");
      bind("#keepCase", () => {
        const sizes = dims.map((el) => el.valueAsNumber);
        try {
          caseSTL(...sizes);
        } catch (e) {
          return toast(e.message);
        }
        const name = prompt(tr("Название", "Name"), box?.name ?? "Tray");
        if (!name) return;
        const cases = get("cases", []);
        if (cases.length >= 80) return toast("Max 80");
        const doc = { name, dims: sizes };
        if (save("cases", [doc, ...cases])) {
          patch({ box: id("cases", doc) });
          qs("#keepCase").dataset.unsaved = "false";
          toast("OK");
        }
      });
    }
  }
  function stamp(k, list) {
    const data = meta();
    let changed = false;
    for (const doc of list) {
      const uuid = id(k, doc);
      if (!Object.hasOwn(data, uuid)) {
        data[uuid] = { at: Date.now() };
        changed = true;
      }
    }
    if (changed) save("catalog", data);
  }
  return {
    entries,
    open,
    savedBuild,
    id,
    enter,
    matches,
    trash,
    patch,
    state,
    stamp,
  };
})();
