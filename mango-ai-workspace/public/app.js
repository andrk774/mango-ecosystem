"use strict";
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  modal = $("#modal");
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
Object.assign(shapes, {
  Spark:
    '<path d="M10 3l2.3 6.7L19 12l-6.7 2.3L10 21l-2.3-6.7L1 12l6.7-2.3Z"/><path d="M19 2v6m-3-3h6M20 17v4m-2-2h4"/>',
  Terminal: '<path d="m4 6 6 6-6 6m9 0h7"/>',
  Send: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  Branch:
    '<circle cx="6" cy="5" r="3"/><circle cx="18" cy="7" r="3"/><circle cx="6" cy="19" r="3"/><path d="M6 8v8m0-1q12 0 12-5"/>',
});
const ico = (id, cls = "") =>
  `<svg aria-hidden="true" class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${shapes[id] || shapes.File}</svg>`;
const btn = (a, label, icon, id = "", cls = "") =>
  `<button type="button" data-a="${a}" data-id="${esc(id)}" class="${cls}">${icon ? ico(icon) : ""}${esc(label)}</button>`;
const mini = (a, label, icon, id = "", cls = "flat") =>
  `<button type="button" data-a="${a}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}" class="${cls}">${ico(icon)}</button>`;
const stamp = (t) =>
  new Date(t * 1000).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const brand =
  '<div class="brand"><img src="/static/mango.svg" alt=""><div>Mango AI<em>Workspace</em></div></div>';
const roles = { owner: "Владелец", read: "Только чтение", edit: "Редактор" };
let me,
  project,
  path,
  historyRows = [],
  tab = "source",
  timer,
  watch,
  epoch = 0,
  selected = "local",
  toolResult,
  askPending = false,
  modalAction;
const url = (suffix = "") => "/api/projects/" + project.id + suffix;
const writable = () => project.role !== "read";
const owner = () => project.role === "owner";
const active = () =>
  historyRows.some((j) => ["running", "queued"].includes(j.status));
const dirty = () =>
  project &&
  $("#code") &&
  $("#code").value !== project.files[path].replace(/\r\n?/g, "\n");
const lose = () =>
  !dirty() || confirm("Есть несохранённые изменения. Закрыть без сохранения?");
function notice(t) {
  if (modal.open && $("#modal [role=alert]")) {
    $("#modal [role=alert]").textContent = t;
    return;
  }
  const box = $("#notice");
  box.textContent = t;
  box.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (box.hidden = true), 4800);
}
async function api(u, data, method = data === undefined ? "GET" : "POST") {
  const file = data instanceof File;
  const r = await fetch(u, {
    method,
    headers: {
      "X-Mango": "1",
      "Content-Type": file ? "application/zip" : "application/json",
    },
    body: file ? data : JSON.stringify(data),
    cache: "no-store",
  });
  const val = await r
    .json()
    .catch(() => ({ detail: "Проверьте связь с сервером" }));
  if (!r.ok) {
    if (r.status === 401 && me) {
      signIn();
      throw Error("Сеанс завершён");
    }
    if (r.status === 404 && project && u.split("?")[0] === url("/jobs")) {
      modal.close();
      project = null;
      historyRows = [];
      app.replaceChildren();
      await reload(null);
      throw Error("Доступ к проекту закрыт");
    }
    throw Error(val.detail || "Не удалось выполнить операцию");
  }
  return val;
}
function dialog(title, html, submit = "", fn = null, wide = false) {
  modalAction = fn;
  modal.className = wide ? "wide" : "";
  modal.innerHTML = `<div class="bar spread"><h2>${esc(title)}</h2>${mini("close", "Закрыть", "X")}</div><form id="dialogForm" class="inner stack">${html}<div role="alert"></div>${submit ? `<button class="primary" type="submit">${esc(submit)}</button>` : ""}</form>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function signIn() {
  epoch++;
  clearInterval(watch);
  me = project = null;
  historyRows = [];
  modalAction = null;
  modal.close();
  modal.replaceChildren();
  app.innerHTML = `<div class="authwrap"><form class="auth stack" id="login">${brand}<h1>Вход в мастерскую</h1><p class="muted">Файлы, терминал и помощники ваших проектов</p><label>Логин<input required autocomplete="username" name="name" autofocus></label><label>Пароль<input required type="password" name="password" autocomplete="current-password"></label><div role="alert"></div><button class="primary">Войти ${ico("ChevronRight")}</button></form></div>`;
  api("/api/identity")
    .then((v) => {
      if (v.enabled)
        $("#login")?.insertAdjacentHTML(
          "beforeend",
          '<a class="btn" href="/auth/start">Войти через Mango ID</a>',
        );
    })
    .catch(() => {});
}
function sidebar() {
  return `<div class="shade" data-a="menu"></div><aside>${brand}${btn("new", "Новый проект", "Plus", "", "new")}<div><div class="hint">Проекты · ${me.projects.length}</div>${me.projects.map((p) => `<button data-a="open" data-id="${p.id}" class="${p.id === project?.id ? "picked" : ""}">${ico(p.id === project?.id ? "FolderOpen" : "Folder")}<span class="cut">${esc(p.title)}</span></button>`).join("")}</div>
 <div class="block">${btn("import", "Импорт ZIP", "ArrowUpFromLine")}${btn("github", "Из GitHub", "Branch")}</div>
 ${project ? `<div class="block"><div class="hint">Управление</div>${btn("versions", "История версий", "History")}${btn("members", "Участники", "Users")}${btn("plugins", "Расширения", "Boxes")}${btn("usage", "Использование", "Activity")}${btn("events", "Журнал", "List")}${btn("settings", "О проекте", "Settings")}</div>` : ""}
 <div class="row me"><div class="avatar">${esc(me.user[0].toUpperCase())}</div><div class="grow cut">${esc(me.user)}<br><small>Mango Workspace</small></div>${mini("logout", "Выйти", "LogOut")}</div></aside>`;
}
function editor() {
  return `<div class="card editor"><div class="tabs">${Object.keys(
    project.files,
  )
    .map(
      (k) =>
        `<button data-a="file" data-id="${esc(k)}" class="${path === k ? "selected" : ""}">${ico(k.endsWith(".py") ? "CodeXml" : "FileText")}${esc(k)}</button>`,
    )
    .join(
      "",
    )}${writable() ? mini("add", "Создать файл", "Plus", "", "add") : ""}</div>
 <div class="code"><div class="nums"></div><textarea id="code" aria-label="Редактор файла" spellcheck="false" autocapitalize="off" autocomplete="off" ${writable() ? "" : "readonly"}></textarea></div>
 <div class="foot"><div class="row"><span id="line"></span><span class="muted">UTF-8</span></div><div class="row">${writable() ? mini("deleteFile", "Удалить файл", "Trash2") + btn("save", "Сохранить", "Check", "", "soft") : ""}${mini("plugins", "Инструменты файла", "Boxes")}</div></div></div>`;
}
function term() {
  return `<section class="card terminal"><div class="spread top"><h3 class="row">${ico("Terminal")} Терминал</h3><div class="row"><small>${me.online ? "Docker · без сети" : "Исполнитель отключён"}</small>${mini("runner", "Как запустить", "Info")}</div></div><pre id="console"></pre>
 ${writable() && me.online ? `<form class="row" id="run"><b>❯</b><input name="command" aria-label="Команда" placeholder="python main.py" maxlength="4000" required autocomplete="off"><button title="Выполнить">${ico("Play")}</button></form>` : ""}</section>`;
}
function assistant() {
  return `<section class="card ai"><div class="top spread"><div class="row"><div class="symbol">${ico("Spark")}</div><div><h2>Помощник</h2><small>Контекст одного файла</small></div></div>${mini("models", "Подключение моделей", "SlidersHorizontal")}</div><div class="body" id="chat"></div>
 ${
   writable()
     ? `<form class="ask stack" id="ask"><div class="context">${ico("File")}<span class="cut">${esc(path)} · v${project.rev}</span></div><textarea name="question" maxlength="4000" placeholder="Задайте вопрос о файле…" aria-label="Вопрос" required></textarea><div class="spread"><select name="provider" aria-label="Модель">${Object.keys(
         me.providers,
       )
         .filter((k) => owner() || ["local", "ollama"].includes(k))
         .map(
           (k) =>
             `<option value="${k}" ${selected === k ? "selected" : ""}>${esc(me.names[k])}</option>`,
         )
         .join(
           "",
         )}</select><button title="Отправить" class="primary">${ico("Send")}</button></div></form>`
     : '<div class="foot">Режим чтения</div>'
 }</section>`;
}
function render() {
  if (!project) {
    app.innerHTML = `<div class="frame">${sidebar()}<div class="center"><header>${mini("menu", "Меню", "Menu", "", "mobile flat")}</header><section class="empty stack">${ico("Spark", "stars")}<h1>Начните с рабочей копии</h1><p>Создайте проект или импортируйте тексты из ZIP и GitHub. Файлы на компьютере останутся без изменений.</p><div class="row wrap">${btn("new", "Новый проект", "Plus", "", "primary") + btn("import", "Из архива", "FileArchive") + btn("github", "Из GitHub", "Branch")}</div></section></div></div>`;
    return;
  }
  app.innerHTML = `<div class="frame">${sidebar()}<div class="center"><header><div class="row tools">${mini("menu", "Меню", "Menu", "", "flat mobile")}<div class="title"><h1 class="cut">${esc(project.title)}</h1><div class="minor">${ico("Branch")} Версия ${project.rev} · ${roles[project.role]}</div></div></div>
 <div class="row"><span class="capsule narrowhide">${ico("ShieldCheck")} Рабочая копия</span>${mini("reload", "Обновить", "RefreshCw")}${mini("members", "Доступ", "UserPlus")}${btn("export", "Экспорт", "Download", "", "primary")}</div></header>
 <div class="grid ${tab}"><div class="column">${editor()}${term()}</div>${assistant()}</div>
 <div class="status spread"><div class="row">${ico("Lock")} Исходная папка не подключена</div><div class="row">${ico("Clock3")} Сохранено ${stamp(project.updated)}</div></div>
 <div class="mobiletabs">${[
   ["source", "Файлы", "CodeXml"],
   ["shell", "Терминал", "Terminal"],
   ["chat", "Помощник", "Spark"],
 ]
   .map(([id, label, ic]) =>
     btn("tab", label, ic, id, "flat " + (id === tab ? "active" : "")),
   )
   .join("")}</div></div></div>`;
  $("#code").value = project.files[path];
  sync();
  $("#code").onscroll = (e) => ($(".nums").scrollTop = e.target.scrollTop);
  $(".tabs .selected")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  renderJobs();
}
function sync() {
  const code = $("#code");
  if (!code) return;
  const lines = code.value.split("\n").length;
  if ($(".nums").dataset.n != lines) {
    $(".nums").textContent = Array.from(
      { length: Math.min(lines, 20000) },
      (_, i) => i + 1,
    ).join("\n");
    $(".nums").dataset.n = lines;
  }
  $("#line").textContent =
    "Стр. " +
    code.value.slice(0, code.selectionStart).split("\n").length +
    (dirty() ? " · Изменено" : "");
  const save = $("[data-a=save]");
  if (save) save.disabled = !dirty();
}
const statusText = {
  queued: "В очереди",
  running: "Выполняется",
  done: "Завершено",
  failed: "Ошибка",
  expired: "Истекло время",
  cancelled: "Отменено",
};
const codeBlock = (text) =>
  text.match(
    /(?:^|\n)\x60\x60\x60[^\n]*\n([\s\S]*?)\n\x60\x60\x60(?:\s|$)/,
  )?.[1];
function renderJobs() {
  if (!project) return;
  const visible = [...historyRows].reverse();
  const stop = (j) =>
    ["queued", "running"].includes(j.status) &&
    (j.author === me.user || owner())
      ? btn("cancel", "Отменить", "Square", j.id)
      : "";
  const terms = visible.filter((j) => j.kind === "shell").slice(-8);
  $("#console").innerHTML = terms.length
    ? terms
        .map(
          (j) =>
            `<b>❯ ${esc(j.prompt)}</b>  <small>v${j.rev}</small>\n${esc(j.answer || statusText[j.status])} ${stop(j)}`,
        )
        .join("\n")
    : me.online
      ? "Каждая команда запускается в новой копии.\nФайлы после завершения не сохраняются."
      : "Подключите исполнитель на сервере.\nИнструкция доступна по кнопке ⓘ.";
  $("#console").scrollTop = $("#console").scrollHeight;
  const messages = visible.filter((j) => j.kind === "chat" && j.path === path);
  const quick = Object.entries(me.plugins)
    .filter(([k]) => JSON.parse(project.tools).includes(k))
    .map(([k, v]) =>
      btn("tool", v, k === "review" ? "ShieldCheck" : "CodeXml", k),
    )
    .join("");
  $("#chat").innerHTML = messages.length
    ? messages
        .map(
          (j) =>
            `<div class="bubble mine multiline"><small>${esc(j.author)} · v${j.rev}</small>${esc(j.prompt)}</div><div class="bubble multiline"><small>${esc(me.names[j.provider])} · ${stamp(j.created)}</small>${esc(j.answer || statusText[j.status])}${stop(j)}${writable() && j.rev === project.rev && codeBlock(j.answer) !== undefined ? btn("proposal", "Сравнить с файлом", "Branch", j.id) : ""}</div>`,
        )
        .join("")
    : `<div class="intro">${ico("Spark", "stars")}<h2>Разберём файл?</h2><p>Локальная проверка находит функции, ошибки синтаксиса Python и заметки TODO без отправки кода в сеть.</p></div><div class="suggestions">${quick}${btn("plugins", "Все расширения", "Boxes")}</div>`;
  $("#chat").scrollTop = messages.length ? $("#chat").scrollHeight : 0;
}
async function reload(id = project?.id, next = path) {
  let tick = ++epoch;
  clearInterval(watch);
  const state = await api("/api/me");
  if (epoch !== tick) return;
  if (!state.projects.some((p) => p.id === id)) id = state.projects[0]?.id;
  const [data, jobs] = id
    ? await Promise.all([
        api("/api/projects/" + id),
        api("/api/projects/" + id + "/jobs"),
      ])
    : [null, []];
  if (epoch !== tick) return;
  if (id !== project?.id) {
    tab = "source";
    selected = "local";
    next = null;
  }
  me = state;
  project = data;
  historyRows = jobs;
  path =
    data &&
    (Object.hasOwn(data.files, next)
      ? next
      : Object.hasOwn(data.files, "main.py")
        ? "main.py"
        : Object.keys(data.files)[0]);
  render();
  watch = setInterval(
    () =>
      refreshJobs(tick).catch((e) => {
        if (me) notice(e.message);
      }),
    active() ? 2200 : 9000,
  );
}
let pollSequence = 0;
async function refreshJobs(tick = epoch) {
  if (!project || tick !== epoch) return;
  const head = historyRows[0],
    seq = ++pollSequence;
  const known = head ? head.id + "." + head.status : "empty";
  const jobs = await api(url("/jobs?known=" + encodeURIComponent(known)));
  if (tick !== epoch || seq !== pollSequence || !jobs) return;
  historyRows = jobs;
  renderJobs();
}
async function compare(args, text, label, onApply) {
  const tick = epoch,
    original = path;
  const diff = await api(url("/compare"), { rev: project.rev, ...args });
  if (tick !== epoch || original !== path) return;
  const html = diff.diff
    .split("\n")
    .map(
      (line) =>
        `<span class="${line.startsWith("+") ? "plus" : line.startsWith("-") ? "minus" : ""}">${esc(line)}</span>`,
    )
    .join("\n");
  dialog(
    label,
    `<p class="muted">${esc(text)}</p>${diff.partial ? '<p class="warn">Просмотр сокращён. Проверьте весь файл перед заменой.</p>' : ""}<pre class="diff">${html || "Нет изменений"}</pre>` +
      (diff.partial && typeof args.text === "string"
        ? `<details><summary>Полный новый текст</summary><pre>${esc(args.text)}</pre></details>`
        : ""),
    diff.diff && onApply ? "Применить к копии" : "",
    onApply,
    true,
  );
}
async function change(name, text) {
  const id = project.id;
  await api(url("/files"), { path: name, text, rev: project.rev }, "PUT");
  modal.close();
  await reload(id, name);
  notice("Рабочая копия сохранена");
}
function newProject(a) {
  const title =
    '<label>Название<input required maxlength="64" name="title" placeholder="Мой проект"></label>';
  let fields =
    a === "new"
      ? '<label>Шаблон<select name="template"><option value="python">Python · начало работы</option><option value="blank">Только README</option></select></label>'
      : a === "import"
        ? '<label>Архив проекта<input name="file" type="file" accept=".zip" required></label>'
        : '<label>Публичный репозиторий<input required name="repo" placeholder="owner/repo"></label><label>Ветка<input name="branch" value="main" required></label>';
  dialog(
    {
      new: "Новый проект",
      github: "Импорт из GitHub",
      import: "Загрузить ZIP",
    }[a],
    title +
      fields +
      (a === "new"
        ? ""
        : '<p class="warn">Проверьте отсутствие секретов. Только текст UTF-8, до 300 файлов, 256 КиБ на файл и 2 МиБ в сумме. Размер ZIP до 4 МиБ.</p>'),
    "Создать копию",
    async (d) => {
      const result =
        a === "import"
          ? await api(
              "/api/import?title=" + encodeURIComponent(d.title),
              d.file,
            )
          : await api(a === "new" ? "/api/projects" : "/api/github", d);
      modal.close();
      await reload(result.id);
    },
  );
}
function versions() {
  dialog(
    "История версий",
    `<p class="muted">Первая копия и последние 30 версий. Восстановление создаёт новую версию.</p>${project.versions.map((v) => `<div class="spread entry"><div><b>v${v.rev} · ${esc(v.note)}</b><small>${stamp(v.ts)} · ${esc(v.author)}</small></div>${v.rev !== project.rev ? btn("compare", "Сравнить", "Branch", v.rev) : '<span class="capsule">Сейчас</span>'}</div>`).join("")}`,
  );
}
function members() {
  dialog(
    "Участники",
    `<p class="muted">Чтение включает экспорт, ответы и журнал. Редакторы могут выполнять команды, передавать файл настроенному серверу Ollama и тратить общий лимит.</p>
 <div class="entry">${esc(project.owner)} · Владелец</div>${project.members.map((m) => `<div class="entry spread"><div>${esc(m.name)} · ${roles[m.role]}</div>${owner() ? btn("remove", "Отозвать", "X", m.name) : ""}</div>`).join("")}
 ${owner() ? '<label>Существующий логин<input name="name" required maxlength="40"></label><label>Права<select name="role"><option value="read">Только чтение</option><option value="edit">Редактор</option></select></label>' : ""}`,
    owner() ? "Сохранить доступ" : "",
    (d) => access(d),
  );
}
async function access(d) {
  await api(url("/members"), d);
  modal.close();
  await reload();
  members();
}
function plugins() {
  const enabled = JSON.parse(project.tools);
  dialog(
    "Расширения",
    `<p class="muted">Встроенные инструменты работают на сервере без внешних запросов. Владелец выбирает набор для всего проекта.</p>${Object.entries(
      me.plugins,
    )
      .map(
        ([k, v]) =>
          `<div class="entry spread"><h3>${esc(v)}</h3><div class="row">${enabled.includes(k) ? btn("tool", "Запуск", "Play", k, "soft") : ""}${owner() ? btn("toggle", enabled.includes(k) ? "Выключить" : "Включить", "", k) : ""}</div></div>`,
      )
      .join("")}`,
  );
}
function usage() {
  dialog(
    "Использование за сутки",
    `<p>${owner() ? `${project.today} из ${me.limit} задач владельца по всем проектам. Облачные запросы · ${project.cloudToday} из ${me.cloudLimit}.` : ""} Обновление в 00:00 UTC.</p>
 ${project.usage.map((u) => `<div class="entry"><h3>${esc(me.names[u.provider] || "Терминал")} · ${esc(u.model)}</h3><p>Задач: ${u.requests} · Вход: ${u.input ?? "—"} · Выход: ${u.output ?? "—"}</p><small>${u.priced ? `По ${u.priced} из ${u.requests} запросов: $${Number(u.cost).toFixed(5)}` : "Стоимость не сообщена"}</small></div>`).join("") || "В этом проекте пока нет задач."}
 <p class="muted">Показаны известные токены и расходы модели в долларах США. Учитываются также попытки, отмены и локальные команды. Электричество и сервер не включены.</p>`,
  );
}
function modelInfo() {
  dialog(
    "Подключение моделей",
    `<p class="muted">Рабочие профили задаёт администратор. Внешние провайдеры могут требовать оплату. Доступ к Claude не нужен для работы с другими моделями.</p>${Object.entries(
      me.names,
    )
      .map(
        ([k, v]) =>
          `<div class="entry spread"><b>${esc(v)}</b><small>${esc(me.providers[k] || "Не настроено")}</small></div>`,
      )
      .join(
        "",
      )}<p>Для локальной модели настройте OLLAMA_URL и OLLAMA_MODEL на сервере. Для CLI нужны отдельные образы и ключи исполнителя. Список обновляется при перезагрузке проекта.</p>`,
  );
}
async function act(a, id) {
  if (a === "menu") return $(".frame").classList.toggle("open");
  if (a === "close") return modal.close();
  $(".frame")?.classList.remove("open");
  if (
    [
      "open",
      "reload",
      "file",
      "new",
      "import",
      "github",
      "add",
      "deleteFile",
      "logout",
      "versions",
      "toggle",
      "members",
      "settings",
      "proposal",
    ].includes(a) &&
    !lose()
  )
    return;
  if (a === "logout") {
    await api("/api/logout", {});
    signIn();
    return;
  }
  if (a === "reload") return reload();
  if (a === "open") return reload(id);
  if (["new", "import", "github"].includes(a)) return newProject(a);
  if (a === "tab") {
    tab = id;
    $(".grid").className = "grid " + id;
    document
      .querySelectorAll(".mobiletabs button")
      .forEach((b) => b.classList.toggle("active", b.dataset.id === id));
    return;
  }
  if (a === "file") {
    path = id;
    toolResult = null;
    render();
    return;
  }
  if (a === "save") return change(path, $("#code").value);
  if (a === "deleteFile") {
    if (Object.keys(project.files).length === 1)
      throw Error("В проекте должен остаться хотя бы один файл");
    return compare({ path, text: null }, path, "Удалить файл", () =>
      change(path, null),
    );
  }
  if (a === "add")
    return dialog(
      "Создать файл",
      '<label>Путь внутри копии<input required name="name" maxlength="240" placeholder="src/example.py"></label>',
      "Создать",
      (d) => {
        if (Object.hasOwn(project.files, d.name))
          throw Error("Файл уже существует");
        return change(d.name, "");
      },
    );
  if (a === "export") {
    if (dirty()) throw Error("Сначала сохраните файл");
    location.assign(url("/export"));
    return;
  }
  if (a === "versions") return versions();
  if (a === "compare")
    return compare(
      { target: +id },
      `v${project.rev} → v${id}. Будут восстановлены файлы проекта.`,
      "Сравнение версий",
      owner()
        ? async () => {
            await api(url("/restore"), { rev: project.rev, target: +id });
            modal.close();
            await reload();
            notice("Версия восстановлена");
          }
        : null,
    );
  if (a === "members") return members();
  if (a === "remove") return access({ name: id, role: "remove" });
  if (a === "plugins") return plugins();
  if (a === "toggle") {
    await api(url("/plugins"), {
      key: id,
      enabled: !JSON.parse(project.tools).includes(id),
    });
    await reload();
    return plugins();
  }
  if (a === "tool") {
    if (dirty()) throw Error("Сначала сохраните файл");
    const tick = epoch,
      original = path;
    const t = await api(url("/tool"), { key: id, path, rev: project.rev });
    if (tick !== epoch || original !== path) return;
    if (t.proposal && writable()) return proposal(t.proposal);
    return dialog(me.plugins[id], `<pre>${esc(t.answer)}</pre>`);
  }
  if (a === "proposal")
    return proposal(codeBlock(historyRows.find((j) => j.id === id).answer));
  if (a === "usage" || a === "events") {
    const tick = epoch;
    const stats = await api(url());
    if (tick !== epoch) return;
    for (const key of ["usage", "today", "cloudToday", "events"])
      project[key] = stats[key];
    if (a === "usage") return usage();
  }
  if (a === "events")
    return dialog(
      "Журнал проекта",
      project.events
        .map(
          (e) =>
            `<div class="entry">${esc(e.note)}<small>${esc(e.author)} · ${stamp(e.ts)}</small></div>`,
        )
        .join(""),
    );
  if (a === "models") return modelInfo();
  if (a === "runner")
    return dialog(
      "Исполнитель Docker",
      "<p>Терминал запускает команду в отдельном контейнере без сети. Он получает только текущую версию проекта. Рабочий каталог уничтожается после завершения команды.</p><p>Попросите администратора запустить worker.py на сервере и обновите проект. Веб-приложению не нужен доступ к Docker.</p>",
    );
  if (a === "cancel") {
    await api(url("/jobs/" + id + "/cancel"), {});
    return refreshJobs();
  }
  if (a === "settings")
    return dialog(
      "О проекте",
      `<h2>${esc(project.title)}</h2><p class="muted">Источник · ${esc(project.source)}<br>Файлов · ${Object.keys(project.files).length}</p><p>Экспортируйте копию в новую папку для Mango IDE. В архив входят только файлы текущей версии. Для сравнения с исходниками используйте bridge.py из комплекта.</p>${btn("export", "Скачать ZIP", "Download")}${owner() ? btn("destroy", "Удалить проект", "Trash2", "", "danger") : ""}`,
    );
  if (a === "destroy")
    return dialog(
      "Удалить проект",
      `<p class="warn">Будут удалены файлы, история и доступ участников. Предыдущие резервные копии сохраняются до ротации.</p><label>Введите название «${esc(project.title)}»<input name="title" required></label>`,
      "Удалить",
      async (d) => {
        await api(url("/delete"), { rev: project.rev, title: d.title });
        modal.close();
        await reload(null);
      },
    );
}
async function proposal(text) {
  if (dirty()) return notice("Сохраните файл перед сравнением");
  const original = path,
    version = project.rev,
    pid = project.id;
  return compare({ path, text }, path, "Предложенные изменения", async () => {
    if (project.id !== pid || version !== project.rev || original !== path)
      throw Error("Проект изменился");
    await change(original, text);
  });
}
async function task(form, d) {
  if (dirty()) throw Error("Сначала сохраните файл");
  if (active() || askPending)
    throw Error("Дождитесь ответа или отмените текущее задание");
  const shell = form.id === "run";
  const provider = shell ? "shell" : d.provider,
    question = shell ? d.command : d.question;
  if (!question.trim()) throw Error("Введите текст");
  const proceed =
    provider === "local" ||
    confirm(
      shell
        ? `Выполнить в одноразовом контейнере без сети?\n${question}\nВывод видят участники проекта.`
        : `Передать файл ${path} и вопрос в ${me.names[provider]} (${me.providers[provider]})? Участники проекта увидят ответ. Провайдер может учитывать расходы.`,
    );
  if (!proceed) return;
  askPending = true;
  const tick = epoch;
  const data = { provider, question, path, rev: project.rev, confirm: true };
  try {
    const op = api(url("/ask"), data);
    const poll = setInterval(() => {
      if (tick === epoch) refreshJobs(tick).catch(() => {});
    }, 1500);
    try {
      await op;
    } finally {
      clearInterval(poll);
    }
    if (tick !== epoch) return;
    form.querySelector("input,textarea").value = "";
  } finally {
    askPending = false;
    if (tick === epoch) {
      await refreshJobs(tick);
      clearInterval(watch);
      watch = setInterval(
        () => refreshJobs(tick).catch(() => {}),
        active() ? 2000 : 9000,
      );
    }
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  e.preventDefault();
  b.disabled = true;
  act(b.dataset.a, b.dataset.id)
    .catch((err) => notice(err.message))
    .finally(() => {
      b.disabled = false;
      if (b.dataset.a === "save") sync();
    });
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    button = f.querySelector("button:not([type=button])");
  if (!button || button.disabled) return;
  const d = Object.fromEntries(new FormData(f));
  button.disabled = true;
  try {
    if (f.id === "login") {
      await api("/api/login", d);
      await reload();
    } else if (f.id === "dialogForm") await modalAction?.(d);
    else await task(f, d);
  } catch (err) {
    const issue = f.querySelector("[role=alert]");
    if (issue) issue.textContent = err.message;
    else notice(err.message);
  } finally {
    button.disabled = false;
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "code") sync();
});
document.addEventListener("selectionchange", () => {
  if (document.activeElement === $("#code")) sync();
});
document.addEventListener("change", (e) => {
  if (e.target.name === "provider") selected = e.target.value;
});
document.addEventListener("keydown", (e) => {
  if (!project || modal.open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    if (writable() && dirty()) $("[data-a=save]").click();
  }
  if (e.target.id === "code" && e.key === "Tab" && writable()) {
    e.preventDefault();
    e.target.setRangeText(
      "    ",
      e.target.selectionStart,
      e.target.selectionEnd,
      "end",
    );
    sync();
  }
});
window.addEventListener("beforeunload", (e) => {
  if (dirty()) {
    e.preventDefault();
    e.returnValue = true;
  }
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
reload().catch((err) => {
  signIn();
  if (err.message !== "Войдите в рабочую область") notice(err.message);
});
