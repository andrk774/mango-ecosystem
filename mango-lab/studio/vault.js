// Workspace storage, verified replay migration, backup preview and recovery.
const Vault = (() => {
  const json = JSON.stringify,
    size = (v) => new Blob([v]).size,
    rawKey = () => storageKey("lab", "draft");
  const dbKeys = new Map(),
    marker = "@mango-replays-v1";
  let last,
    pending,
    prior,
    timer,
    dirtyKey,
    editing = false,
    db,
    quotaWarned = false;
  const raw = (key) => {
    const v = localStorage.getItem(key);
    return v === marker ? (dbKeys.get(key) ?? null) : v;
  };
  const transaction = (op) =>
    new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      const request = op(tx.objectStore("records"));
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(request.result);
    });
  function storageError() {
    toast(
      tr(
        "Не удалось прочитать архив полётов. Сохраните локальную копию.",
        "Replay store unavailable. Make a local backup.",
      ),
    );
  }
  async function migrate(key, data) {
    if (!db || data.length < 65536) return;
    try {
      const records = JSON.parse(data);
      if (!Array.isArray(records) || !records.every(LabKit.validRecord)) return;
    } catch {
      return;
    }
    // Keep the local copy authoritative until a committed write passes read-back.
    try {
      if (localStorage.getItem(key) !== data) return;
      await transaction((s) => s.put(data, key));
      const back = await transaction((s) => s.get(key));
      if (back === data && localStorage.getItem(key) === data) {
        dbKeys.set(key, data);
        localStorage.setItem(key, marker);
      }
    } catch {
      storageError();
    }
  }
  function storeRecords(key, data) {
    if (localStorage.getItem(key) === marker && !dbKeys.has(key)) return false;
    localStorage.setItem(key, data);
    memoryStore.delete(key);
    if (data.length >= 65536) migrate(key, data);
    else if (db) transaction((s) => s.delete(key)).catch(storageError);
    return true;
  }
  async function initDb() {
    const request = indexedDB.open("MangoStudio", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("records");
    db = await new Promise((ok, no) => {
      request.onsuccess = () => ok(request.result);
      request.onerror = request.onblocked = no;
    });
    db.onversionchange = () => {
      db.close();
      db = null;
    };
    for (const name of listProfiles()) {
      const k = storageKey("fpv", "records", name),
        v = localStorage.getItem(k);
      if (v === marker) {
        const data = await transaction((s) => s.get(k));
        if (
          !Array.isArray(JSON.parse(data)) ||
          !JSON.parse(data).every(LabKit.validRecord)
        )
          throw Error("records");
        dbKeys.set(k, data);
      } else if (v) await migrate(k, v);
    }
  }
  function storageBytes(p) {
    const prefix = storageKey("lab", "", p);
    return Object.keys(localStorage).reduce(
      (sum, k) =>
        sum +
        (!p ||
        k.startsWith(prefix) ||
        (p === "Studio" && (k.startsWith("fpv1.") || k === "mango.flow.v1"))
          ? size(raw(k) ?? "")
          : 0),
      0,
    );
  }
  function beforeSave(k, v) {
    if (guestStore || quotaWarned) return;
    try {
      if (
        v.length > 50000 ||
        localStorage.length > 20 ||
        ["draft", "gallery", "fleet"].includes(k)
      ) {
        const n = Object.keys(localStorage).reduce(
          (s, k) => s + k.length + localStorage.getItem(k).length,
          0,
        );
        if (n + v.length > 4300000) {
          quotaWarned = true;
          toast(
            tr(
              "Мало места. Экспортируйте профиль перед сохранением.",
              "Low storage. Export the workspace before saving.",
            ),
          );
        }
      }
    } catch {}
  }
  function conflict() {
    if (qs("#conflictWarning")) return;
    main.insertAdjacentHTML(
      "afterbegin",
      `<div class="conflict" role="alert" id="conflictWarning">${tr("Схему изменила другая вкладка. Здесь автосохранение остановлено.", "Changed in another tab. Autosave paused.")} ${button("conflictCopy", tr("Сохранить отдельно", "Save a copy"))} ${button("conflictReload", tr("Принять изменения", "Use other version"))}</div>`,
    );
    const reload = () => {
      pending = null;
      renderAgain();
    };
    bind("#conflictReload", reload);
    bind("#conflictCopy", () => {
      const list = projectList("gallery");
      if (!pending || list.length >= 80) {
        toast(tr("Скачайте JSON проекта", "Download project JSON"));
        return;
      }
      if (save("gallery", [pending, ...list])) reload();
    });
  }
  function save(n, x) {
    beforeSave(n, json(x) ?? "");
    if (studioShell && ["draft", "weather", "cases", "program"].includes(n))
      Connect07.event(n);
    if (n !== "draft") {
      const ok = write(
        localKey(n),
        n === "journal06" ? Recovery07.compact(x) : x,
      );
      if (
        ok &&
        studioShell &&
        ["fleet", "cases", "gallery"].includes(n) &&
        Array.isArray(x)
      )
        Catalog.stamp(n, x);
      return ok;
    }
    const old = get(n, null);
    if (editing && !guestStore && last !== json(old)) {
      pending = structuredClone(x);
      conflict();
      return false;
    }
    if (json(old) !== json(x)) {
      if (readFlowProject(old))
        write(
          localKey("revisions"),
          [{ ...old, at: Date.now() }, ...get("revisions", [])].slice(0, 5),
        );
      if (!guestStore)
        try {
          dirtyKey = storageKey("lab", "recovery");
          localStorage.setItem(
            dirtyKey,
            json({ name: x.name, at: Date.now() }),
          );
        } catch {}
    }
    last = json(x);
    return write(localKey(n), x);
  }
  const finishEditing = () => {
    if (dirtyKey)
      try {
        localStorage.removeItem(dirtyKey);
      } catch {}
    dirtyKey = null;
    editing = false;
  };
  function begin(name) {
    if (name !== "Flow") finishEditing();
    editing = name === "Flow";
    pending = null;
    last = json(get("draft", null));
  }
  function dirtyEditor() {
    return (
      !!pending ||
      !!qs("#flightFrame")?.contentWindow?.studioDirty?.() ||
      !!qs('main [data-unsaved="true"],#modal[open] [data-unsaved="true"]')
    );
  }
  function canNavigate() {
    if (
      !dirtyEditor() ||
      confirm(
        tr(
          "Есть несохранённые изменения. Покинуть редактор?",
          "Unsaved edits. Leave this editor?",
        ),
      )
    )
      return true;
    history.replaceState(null, "", "#" + current);
    return false;
  }
  function boot(route) {
    const modal = qs("#modal");
    const guard = (event) => {
      if (
        qs('[data-unsaved="true"]', modal) &&
        !confirm(
          tr("Закрыть без сохранения изменений?", "Discard unsaved edits?"),
        )
      )
        event.preventDefault();
    };
    modal.addEventListener("cancel", guard);
    modal.addEventListener("submit", guard);
    window.addEventListener("beforeunload", (e) => {
      if (guestStore || memoryStore.size || dirtyEditor()) {
        e.preventDefault();
        e.returnValue = true;
      }
    });
    window.addEventListener("pagehide", finishEditing);
    window.addEventListener("pageshow", (e) => {
      if (e.persisted && current === "Flow") {
        editing = true;
        if (last !== json(get("draft", null))) conflict();
      }
    });
    window.addEventListener("storage", (e) => {
      if (guestStore) return;
      if (editing && e.key === rawKey() && last !== json(get("draft", null))) {
        pending ??= last ? JSON.parse(last) : currentDraft();
        conflict();
      }
      if (db && e.key?.endsWith("fpv1.records") && e.newValue === marker)
        transaction((s) => s.get(e.key))
          .then((v) => dbKeys.set(e.key, v))
          .catch(storageError);
    });
    if (!studioShell) return route();
    let deferred = false;
    try {
      deferred = listProfiles().some(
        (n) => localStorage.getItem(storageKey("fpv", "records", n)) === marker,
      );
    } catch {}
    const loaded = initDb().catch(() => {
      if (deferred) storageError();
    });
    if (deferred) loaded.then(route);
    else route();
  }
  function checkExtra(lab, fpv, check, obj) {
    check(validExperimentBackup(lab));
    for (const box of lab.cases ?? []) {
      check(
        typeof box?.name === "string" &&
          Array.isArray(box.dims) &&
          box.dims.length === 4 &&
          box.dims.every(Number.isFinite),
      );
      caseSTL(...box.dims);
    }
    for (const [key, v] of Object.entries({
      cases: 80,
      revisions: 5,
      bin: 50,
      routes06: 500,
      levels06: 500,
      journal06: 10000,
    })) {
      const a = lab[key];
      if (a !== undefined)
        check(Array.isArray(a) && a.length <= v && a.every(obj));
    }
    for (const r of lab.revisions ?? [])
      check(readFlowProject(r) && Number.isFinite(r.at));
    for (const r of lab.bin ?? [])
      check(
        Number.isFinite(r.at) &&
          (r.key === "gallery"
            ? readFlowProject(r.doc)
            : r.key === "fleet" && obj(r.doc)),
      );
    for (const [k, limit] of Object.entries({
      logbook: 250,
      builds: 32,
      groups: 8,
    })) {
      if (fpv[k] !== undefined)
        check(Array.isArray(fpv[k]) && fpv[k].length <= limit);
    }
    if (fpv.draft != null) check(obj(fpv.draft));
    for (const k of ["logbook", "builds"])
      if (fpv[k] != null) check(fpv[k].every(obj));
    for (const k of ["large", "left", "contrast", "captions"])
      if (lab.prefs06?.[k] !== undefined)
        check(typeof lab.prefs06[k] === "boolean");
    if (lab.prefs06?.speechRate != null)
      check(
        Number.isFinite(lab.prefs06.speechRate) &&
          lab.prefs06.speechRate >= 0.5 &&
          lab.prefs06.speechRate <= 2,
      );
    for (const k of [
      "catalog",
      "desk",
      "prefs06",
      "engineering",
      "weatherPrefs06",
    ])
      if (lab[k] !== undefined) check(obj(lab[k]));
    const d = lab.desk ?? {};
    for (const k of ["box", "courseName"])
      if (d[k] !== undefined) check(typeof d[k] === "string");
    for (const k of ["hidden", "pins", "history", "parts", "queries", "course"])
      if (d[k] !== undefined)
        check(Array.isArray(d[k]) && d[k].every((s) => typeof s === "string"));
    for (const v of Object.values(lab.catalog ?? {}))
      check(
        obj(v) &&
          Object.values(v).every(
            (x) => typeof x === "string" || Number.isFinite(x),
          ),
      );
  }
  function stopSchedule() {
    clearInterval(timer);
    timer = null;
  }
  function guest() {
    if (
      guestStore &&
      !confirm(
        tr(
          "Завершить гостевой сеанс и удалить временные проекты?",
          "Discard temporary workspace?",
        ),
      )
    )
      return;
    leavePage();
    finishEditing();
    stopSchedule();
    if (guestStore) {
      guestStore = null;
      profile = prior;
      locale = read("locale", "ru");
    } else {
      prior = profile;
      guestStore = new Map();
      profile = tr("Гость", "Guest");
    }
    project = readQuick();
    prefs();
    route();
  }
  async function schedule() {
    if (timer) {
      stopSchedule();
      return renderAgain();
    }
    try {
      const folder = await showDirectoryPicker({ mode: "readwrite" }),
        owner = profile;
      if (guestStore || profile !== owner) return;
      const every = Math.min(
        1440,
        Math.max(1, +qs("#scheduleMinutes").value || 15),
      );
      let busy = false;
      const backup = async () => {
        if (guestStore || owner !== profile || busy) return;
        busy = true;
        try {
          const data = json(backupData()),
            f = await folder.getFileHandle("Studio-" + Date.now() + ".json", {
              create: true,
            });
          const out = await f.createWritable();
          await out.write(data);
          await out.close();
          if ((await (await f.getFile()).text()) !== data)
            throw Error("Check failed");
          toast(tr("Копия проверена", "Backup verified"));
        } catch (e) {
          stopSchedule();
          toast(e.message);
        } finally {
          busy = false;
        }
      };
      timer = setInterval(backup, every * 60000);
      renderAgain();
      await backup();
    } catch (e) {
      toast(e.message);
    }
  }
  const docs = (b) => [
    ...(b.lab.cases ?? []).map((v) => ["cases", v]),
    ...(b.lab.gallery ?? []).map((v) => ["gallery", v]),
    ...(b.lab.fleet ?? []).map((v) => ["fleet", v]),
    ...(b.fpv.custom ?? []).map((v) => ["custom", v]),
  ];
  const title = (key, v) =>
    key + " · " + String(v.alias ?? v.name ?? v.title ?? "FPV");
  function describe(b) {
    return docs(b)
      .map(
        ([key, v]) =>
          `<li>${esc(title(key, v))} · ${size(json(v))} B · ${StudioAccess.date(b.lab.catalog?.[Catalog.id(key, v)]?.at || b.savedAt)}</li>`,
      )
      .join("");
  }
  function preview(text, status) {
    const source = validBackup(JSON.parse(text)),
      current = JSON.parse(json(backupData()));
    const list = docs(source),
      missing = [
        "lab.draft",
        "lab.gallery",
        "lab.fleet",
        "fpv.records",
        "fpv.custom",
        "quick",
      ].filter((k) => k.split(".").reduce((a, k) => a?.[k], source) == null);
    status.innerHTML = `<div id="restorePreview" class="restoreBox"><b>${esc(source.profile || "Studio")} · ${size(text)} B</b>
 <p>${esc(source.appVersion ?? "v1")} → /*VERSION*/ · ${tr("Формат 1 сохранён. Схемы откроются через Graph.migrate. Дата без изменений проекта относится к копии.", "Format 1 retained. Graph.migrate runs on open. Dates default to backup time.")}</p>
 <p>${tr("Отсутствуют", "Absent")} · ${esc(missing.join(", ") || "—")}</p>${esc(source.lab.draft?.name || "")}<ul>${describe(source)}</ul>
 <details><summary>${tr("Сравнить с текущим профилем или второй копией", "Compare with workspace or another file")}</summary>
 <input id="compareBackup" type="file" accept=".json"><ul id="otherDocs">${describe(current)}</ul></details>
 <select id="restoreMode"><option value="full">${tr("Весь профиль", "Full workspace")}</option><option value="merge">${tr("Объединить с текущим", "Merge into a new copy")}</option>${list.map(([k, v], i) => `<option value="${i}">${esc(title(k, v))}</option>`).join("")}</select>
 <div id="mergeOptions"></div><div class="wrap">${button("testRestore", tr("Проба", "Test"))}${button("applyRestore", tr("Восстановить в новый профиль", "Restore as new workspace"), "accent")}</div><p id="restoreFeedback" role="status"></p></div>`;
    const feedback = qs("#restoreFeedback"),
      mode = qs("#restoreMode"),
      options = qs("#mergeOptions");
    qs("#compareBackup").onchange = async (e) => {
      try {
        const f = e.target.files[0];
        if (!f || f.size > 12000000) throw Error("Max 12 MB");
        qs("#otherDocs").innerHTML = describe(
          validBackup(JSON.parse(await f.text())),
        );
      } catch (e) {
        feedback.textContent = e.message;
      }
    };
    const choices = [];
    function combine(a, b, path = []) {
      if (a === undefined || json(a) === json(b)) return b;
      if (b === undefined) return a;
      const key = path.at(-1);
      if (["lab", "fpv", undefined].includes(key))
        return Object.fromEntries(
          [...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [
            k,
            combine(a[k], b[k], [...path, k]),
          ]),
        );
      if (["gallery", "fleet", "custom", "cases"].includes(key)) {
        const values = [...a];
        const seen = new Set();
        for (const x of b) {
          const i = a.findIndex(
            (y, j) => !seen.has(j) && title(key, y) === title(key, x),
          );
          if (i < 0) values.push(x);
          else {
            seen.add(i);
            values[i] = combine(a[i], x, [...path, title(key, x)]);
          }
        }
        return values;
      }
      const i = choices.length;
      choices.push(path.join(" / "));
      return options.querySelector(`[data-choice="${i}"]`)?.value === "b"
        ? b
        : a;
    }
    mode.onchange = () => {
      options.innerHTML = "";
      feedback.textContent = "";
      if (mode.value === "merge") {
        choices.length = 0;
        combine(current, source);
        options.innerHTML = choices
          .map(
            (x, i) =>
              `<label>${esc(x)}<select data-choice="${i}"><option value="a">${tr("Текущий", "Current")}</option><option value="b">${tr("Из копии", "Backup")}</option></select></label>`,
          )
          .join("");
      }
    };
    function run(apply) {
      try {
        let data = source;
        if (mode.value === "merge") {
          choices.length = 0;
          data = combine(current, source);
        } else if (mode.value !== "full") {
          const [key, doc] = list[+mode.value];
          data = { format: source.format, version: 1, lab: {}, fpv: {} };
          data[key === "custom" ? "fpv" : "lab"][key] = [doc];
        }
        const scratch = new Map();
        const roundtrip = JSON.parse(json(data));
        for (const area of ["lab", "fpv"])
          for (const [k, v] of Object.entries(roundtrip[area])) {
            const storage = storageKey(area, k, "sandbox");
            scratch.set(storage, json(v));
            roundtrip[area][k] = JSON.parse(scratch.get(storage));
          }
        validBackup(roundtrip);
        if (json(roundtrip) !== json(data)) throw Error("Roundtrip failed");
        feedback.textContent =
          "OK · " + scratch.size + " · " + size(json(data)) + " B";
        if (apply) restoreWorkspace(json(roundtrip));
      } catch (e) {
        feedback.textContent = e.message;
      }
    }
    bind("#testRestore", () => run(false));
    bind("#applyRestore", () => run(true));
  }
  // ZIP32, method STORE. Numeric names keep arbitrary project titles out of paths.
  async function zip(stage = () => {}) {
    stage(tr("Снимок профиля", "Snapshot"));
    const b = backupData(),
      files = new Map([["workspace.json", json(b)]]);
    docs(b).forEach(([k, d], i) =>
      files.set(k + "/" + (i + 1) + ".json", json(d)),
    );
    return pack("Mango-Studio.zip", files, stage);
  }
  async function pack(filename, files, stage = () => {}) {
    stage("SHA-256");
    const encoder = new TextEncoder(),
      sums = {};
    for (const [path, text] of files) {
      const hash = await crypto.subtle.digest("SHA-256", encoder.encode(text));
      sums[path] = Array.from(new Uint8Array(hash), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
    }
    stage(tr("Создание архива", "Creating archive"));
    files.set("SHA256.json", json(sums));
    const u16 = (n) => [n & 255, (n >> 8) & 255],
      u32 = (n) => [...u16(n), ...u16(n >>> 16)];
    const data = [],
      directory = [];
    let offset = 0,
      length = 0;
    for (const [path, str] of files) {
      const name = encoder.encode(path),
        v = encoder.encode(str);
      let crc = -1;
      for (const byte of v) {
        crc ^= byte;
        for (let j = 0; j < 8; j++)
          crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      const header = [
        ...u16(20),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(33),
        ...u32(~crc),
        ...u32(v.length),
        ...u32(v.length),
        ...u16(name.length),
        ...u16(0),
      ];
      const local = new Uint8Array([...u32(0x04034b50), ...header, ...name]);
      const entry = new Uint8Array([
        ...u32(0x02014b50),
        ...u16(20),
        ...header,
        ...Array(10).fill(0),
        ...u32(offset),
        ...name,
      ]);
      directory.push(entry);
      length += entry.length;
      offset += local.length + v.length;
      data.push(local, v);
    }
    const end = new Uint8Array([
      ...u32(0x06054b50),
      ...u32(0),
      ...u16(files.size),
      ...u16(files.size),
      ...u32(length),
      ...u32(offset),
      ...u16(0),
    ]);
    download(filename, new Blob([...data, ...directory, end]));
  }
  function settings() {
    let sizes = "";
    try {
      sizes = guestStore
        ? tr("В памяти вкладки", "In tab memory")
        : listProfiles()
            .map(
              (p) =>
                esc(p) +
                " · " +
                StudioAccess.number(storageBytes(p) / 1024) +
                " KiB",
            )
            .join("<br>");
    } catch {
      sizes = "—";
    }
    qs("main .hub").insertAdjacentHTML(
      "beforeend",
      `<div class="columns vCenter"><section class="cardBox">
 <h2>${tr("Хранилище", "Storage")}</h2><p id="profileSizes">${sizes}</p>
 <div class="wrap">${button("revisionHistory", tr("Версии схемы", "Circuit revisions"))}${button("zipProfile", "ZIP + SHA-256")}${guestStore ? button("leaveGuest", tr("Завершить сеанс", "Exit guest mode")) : button("guestProfile", tr("Гостевой режим", "Guest session"))}</div>
 <p>${tr("Гостевые проекты существуют до выхода или закрытия вкладки. Скачайте копию, чтобы их сохранить.", "Guest projects live in this tab. Download to keep.")}</p></section>
 <section class="cardBox"><h2>${tr("Автокопии", "Scheduled backups")}</h2>
 <p>${tr("Для активного профиля, пока открыта вкладка. Для записи нужен доступ к каталогу в Chromium.", "Active workspace, while this tab is open. Requires directory access in Chromium.")}</p>
 <div class="wrap"><input type="number" min="1" max="1440" value="15" aria-label="Minutes" id="scheduleMinutes"> ${tr("мин", "min")} ${button("schedule", timer ? tr("Остановить", "Stop") : tr("Выбрать папку", "Select folder"))}</div></section></div>`,
    );
    qs("#schedule").disabled = !!guestStore || !window.showDirectoryPicker;
    qs("#scheduleMinutes").disabled = !!timer;
    qs("#zipProfile").disabled = !crypto?.subtle;
    bind("#schedule", schedule);
    bind(guestStore ? "#leaveGuest" : "#guestProfile", guest);
    bind("#zipProfile", () =>
      Studio07.job("ZIP · SHA-256", zip).catch((e) => toast(e.message)),
    );
    bind("#revisionHistory", () => {
      const list = get("revisions", []);
      popup(
        "Flow · " + list.length + "/5",
        list
          .map(
            (r, i) =>
              `<p><button data-revision="${i}">${esc(r.name)} · ${StudioAccess.date(r.at)}</button></p>`,
          )
          .join("") || tr("Нет изменений", "No edits"),
      );
      for (const el of all("[data-revision]"))
        el.onclick = () => {
          const r = list[+el.dataset.revision];
          dismiss();
          openProject(r.p, r.name);
        };
    });
  }
  function recovery() {
    const r = get("recovery", null);
    if (!r) return;
    qs("#studioHome").insertAdjacentHTML(
      "afterbegin",
      `<aside class="conflict">${tr("Обнаружен незакрытый черновик", "Unclosed draft detected")} · ${esc(r.name)} ${button("recoverDraft", tr("Продолжить", "Resume"))}${button("ignoreDraft", "×")}</aside>`,
    );
    bind("#recoverDraft", () => {
      dirtyKey = storageKey("lab", "recovery");
      location.hash = "Flow";
    });
    bind("#ignoreDraft", () => {
      write(localKey("recovery"), null);
      renderAgain();
    });
  }
  return {
    checkExtra,
    docs,
    pack,
    save,
    begin,
    boot,
    canNavigate,
    raw,
    storeRecords,
    stopSchedule,
    guest,
    leaveGuest: guest,
    preview,
    settings,
    recovery,
  };
})();
