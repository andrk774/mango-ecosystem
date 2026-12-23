import qrcode from "qrcode-generator";
import {
  $,
  all,
  panel,
  close,
  escape,
  read,
  write,
  note,
  icon,
} from "./ui.mjs";
import { courses, fmt, stick } from "./course.mjs";
import {
  formats,
  classes,
  ranks,
  qualification,
  phases,
  teams,
  canStart,
  validName,
  place,
} from "./arena-rules.mjs";

const classList = Object.keys(classes)
  .map((k) => "<option>" + k + "</option>")
  .join("");
const arenaLocation = window.studioHost?.location ?? window.location;
const channel = () =>
  new WebSocket(
    (arenaLocation.protocol === "https:" ? "wss://" : "ws://") +
      arenaLocation.host +
      "/race",
  );
const send = (socket, data) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(data));
};
const launchHelp = `<p>Распакуйте комплект и запустите сервер из папки с каталогом dist.</p><pre>node dist/race.cjs</pre>
<p>Для проверки откройте http://127.0.0.1:8791/ в двух окнах. Для телефона или других компьютеров задайте в FPV_HOST локальный IPv4 компьютера перед запуском и откройте напечатанный адрес на обоих устройствах.</p>
<p class="alert">Только для доверенной сети Wi-Fi. По умолчанию HTTP. Для HTTPS задайте пути FPV_TLS_CERT и FPV_TLS_KEY и имя сервера FPV_TLS_NAME. Все клиенты должны доверять сертификату.</p>`;
function qr(url, label) {
  const box = document.createElement("div");
  box.innerHTML =
    '<p role="status"></p><div class="rack"></div><button type="button"></button>';
  const [status, target, retry] = box.children;
  const en = document.documentElement.lang === "en";
  retry.textContent = en ? "Check again" : "Проверить снова";
  async function check() {
    retry.disabled = true;
    target.replaceChildren();
    status.textContent = en ? "Checking address…" : "Проверяю адрес…";
    let state = "error";
    try {
      const response = await fetch(
        new URL("/invite-check.json", arenaLocation.origin),
        {
          cache: "no-store",
          signal: AbortSignal.timeout(3500),
        },
      );
      if (response.ok) state = (await response.json()).status;
    } catch {}
    if (!box.isConnected) return;
    retry.disabled = false;
    const loopback =
      state === "loopback" ||
      /^(127\.|localhost$|\[::1\]$)/.test(arenaLocation.hostname);
    const confirmed = !loopback && state === "peer";
    status.className = confirmed ? "" : "alert";
    status.textContent = loopback
      ? en
        ? "Local only. Use FPV_HOST with your LAN IP for a phone."
        : "Только этот компьютер. Для телефона укажите IP локальной сети в FPV_HOST."
      : confirmed
        ? en
          ? "An external client is connected. Other devices may differ."
          : "Есть подключение с другого IP. Доступ с вашего телефона может отличаться."
        : en
          ? "Access from another device is unconfirmed. Join a room on that device and check again."
          : "Доступ с другого устройства не подтверждён. Войдите на нём в комнату и повторите проверку.";
    if (state === "error" && !loopback) return;
    const code = qrcode(0, "M");
    code.addData(url);
    code.make();
    target.innerHTML =
      code.createSvgTag(4, 16, null, label) +
      "<small style='overflow-wrap:anywhere'>" +
      escape(url) +
      "</small>";
  }
  retry.onclick = check;
  document.querySelector("#inviteCheck").replaceWith(box);
  check();
}

let receiver,
  paired = false,
  axes,
  seen = -Infinity;
export function phoneInput(local) {
  if (!paired || performance.now() - seen > 250) return local;
  return local.map((value, i) => value || axes[i]);
}
function unpair() {
  if (receiver) {
    receiver.onclose = receiver.onmessage = null;
    receiver.close();
    receiver = null;
  }
  paired = false;
  seen = -Infinity;
}
export function phonePanel() {
  const title = "Телефон как пульт";
  if (!window.mangoRace) return panel(title, launchHelp);
  if (paired) {
    panel(
      title,
      `<p id="paired">Пульт подключён. Закройте окно и начните полёт. Наклоняйте стики на телефоне, держа страницу открытой.</p>
      <div class="rack"><button id="keepPhone" class="orange">Готово</button><button id="unpair">Отключить пульт</button></div>`,
    );
    $("#keepPhone").onclick = close;
    $("#unpair").onclick = () => {
      unpair();
      close();
    };
    return;
  }
  panel(
    title,
    `<p>Подключите телефон к той же сети и отсканируйте QR-код камерой. Или на телефоне откройте ${escape(arenaLocation.origin)}/pad и введите код в течение 2 минут.</p><div id="pair">Получаем код…</div>`,
    () => {
      if (!paired) unpair();
    },
  );
  const socket = (receiver = channel());
  socket.onopen = () => send(socket, { type: "receiver" });
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.type === "pair") {
      $("#pair").innerHTML =
        `<h3>Код · <b id="pairCode">${m.code}</b></h3>` +
        '<div id="inviteCheck"></div>';
      qr(arenaLocation.origin + "/pad#" + m.code, "Подключить пульт");
    } else if (m.type === "paired") {
      paired = true;
      phonePanel();
    } else if (m.type === "input") {
      axes = m.sticks.map(stick);
      seen = performance.now();
    }
  };
  socket.onclose = () => {
    unpair();
    if ($("#pair") || $("#paired")) {
      panel(
        title,
        `<p>Нет связи или срок кода истёк.</p><button id="newPair">Получить новый код</button>`,
      );
      $("#newPair").onclick = phonePanel;
    } else {
      note("Телефон отключён");
      window.dispatchEvent(new Event("phoneLost"));
    }
  };
}

async function boards(back) {
  panel("Лидеры сервера", '<p id="scoreBox">Загрузка…</p>', null, back);
  const box = $("#scoreBox");
  let data;
  try {
    data = await (await fetch("/scores.json", { cache: "no-store" })).json();
  } catch {
    box.textContent = "Не удалось получить результаты.";
    return;
  }
  if (!box.isConnected) return;
  const { pilots, saved } = data;
  panel(
    "Лидеры сервера",
    `
    ${saved ? "" : '<p class="alert">Не удалось записать файл. Результаты хранятся в памяти до перезапуска.</p>'}
    <label>Класс<select id="ratingClass">${classList}</select></label><label>Сезон<select id="season"><option value="-1">${escape(data.season)} · сейчас</option>${(data.archive || []).map((v, i) => `<option value="${i}">${escape(v.season)}</option>`).join("")}</select></label>
    <label>Таблица<select id="board"><option value="-1">Рейтинг пилотов</option>${courses.map((c, i) => `<option value="${i}">${escape(c.name)}</option>`).join("")}</select></label>
    <div id="ranking"></div>
    <details class="study"><summary>Турнирная сетка</summary>${(data.tournaments || []).map((b) => `<h3>${escape(b.category || "Scout")} · ${escape(b.course)} · ${new Date(b.date).toLocaleDateString("ru")}</h3>${["qualification", "final"].map((phase) => `<b>${phases[phase]}</b><p>${b[phase]?.map((v, i) => `${v.place ?? i + 1}. ${escape(v.name)} · ${v.end === "finish" ? fmt(v.time) : escape(v.end)}`).join("<br>") || "Ожидание результатов"}</p>`).join("")}`).join("") || "Нет турниров"}</details><div class="rack"><button id="back">Вернуться в лобби</button></div>`,
    null,
    back,
  );
  $("#back").onclick = back;
  const draw = () => {
    const track = +$("#board").value,
      rating = track < 0;
    const ranked = (
      data.archive?.[+$("#season").value]?.pilots ?? pilots
    ).filter((p) => (p.category || "Scout") === $("#ratingClass").value);
    const list = rating
      ? ranked
      : ranked
          .filter((p) => p.best[track] != null)
          .sort((a, b) => a.best[track] - b.best[track]);
    const positions = rating
      ? list.map((p, i) => i + 1)
      : ranks(list.map((p) => ({ time: p.best[track], end: "finish" })));
    $("#ranking").innerHTML =
      (rating
        ? "<p>За первые три места начисляем 5, 3 и 2 очка, за остальные финиши — по 1. Сход приносит 0 очков. Очки суммируются по имени пилота.</p>"
        : "<p>Личные рекорды в гонках, квалификации и финале. Штиль. При разнице меньше 1/120 с место общее.</p>") +
      (list
        .map(
          (p, i) =>
            `<div class="row line"><span><b>${positions[i]}. ${escape(p.name)}</b>${rating ? `<br><small>Побед ${p.wins} · Финишей ${p.finishes} / ${p.starts}</small>` : ""}</span><b>${rating ? p.points + " очк." : fmt(p.best[track])}</b></div>`,
        )
        .join("") || "<p>Пока нет результатов.</p>");
  };
  $("#ratingClass").onchange =
    $("#season").onchange =
    $("#board").onchange =
      draw;
  draw();
}

const formatTips = {
  race: "От 2 до 6 пилотов. После общего старта побеждает лучший по времени прохождения.",
  tournament:
    "От 3 до 6 пилотов. Два лучших в квалификации подтверждают готовность перед финалом. Остальные смотрят финал.",
  squads:
    "4 или 6 пилотов. Сумма двух лучших времён в каждой команде. Составы чередуются по порядку входа.",
  relay:
    "4 или 6 пилотов. Две команды по порядку входа через одного. На границе этапа следующий пилот получает свежую модель в точке передачи. Нужно не меньше ворот, чем пилотов в команде.",
};
const resumeKey = window.studioHost?.sessionKey ?? "mango.race.resume";
function storedSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(resumeKey));
    if (
      saved &&
      /^[0-9A-F]{6}$/.test(saved.code) &&
      /^[0-9A-F]{32}$/.test(saved.token)
    )
      return saved;
  } catch {}
}
export function online(hooks) {
  if (!window.mangoRace) return panel("Гонка по сети", launchHelp);
  const invite = arenaLocation.hash.match(/^#race=([0-9A-F]{6})$/)?.[1] || "";
  let socket,
    id,
    track,
    phase,
    course,
    autoFollow = true,
    leader,
    finishers = new Set(),
    credentials,
    retry,
    deadline = 0,
    last = -Infinity,
    following = 0,
    active = false;

  const room = {
    leave() {
      clearTimeout(retry);
      if (credentials) {
        try {
          sessionStorage.removeItem(resumeKey);
        } catch {}
      }
      credentials = null;
      if (socket) {
        socket.onopen = socket.onclose = socket.onmessage = null;
        send(socket, { type: "leave" });
        socket.close();
        socket = null;
      }
      $("#switchPilot")?.remove();
      $("#project")?.remove();
      $("#hud").classList.remove("projection");
      $("#linkStats").hidden = true;
    },
    send(sticks) {
      if (!active || socket?.readyState !== 1 || performance.now() - last < 24)
        return;
      last = performance.now();
      send(socket, { type: "input", sticks });
    },
  };
  if (window.studioHost) window.exitStudioRoom = room.leave;
  const exit = () => {
    room.leave();
    hooks.exit();
  };
  function menu() {
    const saved = storedSession();
    panel(
      "Гонка по сети",
      `
      <div class="rack"><button id="scores">${icon("Trophy")}Лидеры</button>
      <button id="phone">${icon("Joystick")}Телефон как пульт${paired ? " ✓" : ""}</button></div>
      ${saved ? `<button class="choice" id="resumeRoom">Вернуться в комнату ${saved.code}</button>` : ""}
      <label>Имя пилота<input id="nick" maxlength="16" value="${escape(read("nick", "Пилот"))}"></label>
      <label>Класс дрона<select id="raceClass">${classList}</select></label>
      <label>Пароль комнаты<input id="password" type="password" maxlength="32" autocomplete="off" placeholder="Без пароля"></label>
      <small>Только для доверенной сети. Не используйте личные пароли.</small>
      <div class="rack"><input placeholder="Код комнаты" aria-label="Код комнаты" id="code" maxlength="6" size="10" value="${invite}">
      <button id="join" class="${invite ? "orange" : ""}">Войти</button><button id="watch">Смотреть</button></div>
      <p class="alert" id="err" role="status"></p>
      <div class="line"><label>Трасса<select id="course">${courses.map((c, i) => `<option value="${i}" ${hooks.selected === i ? "selected" : ""}>${escape(c.name)}</option>`).join("")}</select></label>
      <label>Формат<select id="format">${Object.entries(formats)
        .map(([id, name]) => `<option value="${id}">${name}</option>`)
        .join("")}</select></label>
      <p id="formatTip">${formatTips.race}</p>
      <button id="create" class="orange">Создать комнату</button></div>
      <div class="row line"><b>Комнаты сервера</b><button id="refresh">Обновить</button></div>
      <div id="rooms" aria-live="polite"></div>
      <details class="study"><summary>Расписание квалификации</summary>
      <label>Имена через запятую<input id="heatNames" value="Аня, Борис, Вера, Глеб, Дина, Егор, Женя"></label>
      <label>Стартовых мест<input id="seats" type="number" min="2" max="6" value="3"></label>
      <button id="heats">Распределить</button><p id="schedule" style="white-space:pre-line"></p></details>
      <details class="study"><summary>Протоколы судьи на устройстве</summary><div id="verdicts"></div></details>`,
      null,
      exit,
    );
    $("#format").onchange = (e) =>
      ($("#formatTip").textContent = formatTips[e.target.value]);
    $("#heats").onclick = () => {
      try {
        const list = qualification(
          $("#heatNames")
            .value.split(",")
            .map((s) => s.trim()),
          +$("#seats").value,
        );
        $("#schedule").textContent = list
          .map((heat, i) => "Заезд " + (i + 1) + " · " + heat.join(" / "))
          .join("\n");
      } catch (e) {
        $("#schedule").textContent = e.message;
      }
    };
    $("#verdicts").textContent =
      reviews()
        .map((entry) => entry.description)
        .join("\n") || "Нет решений";
    $("#verdicts").style.whiteSpace = "pre-line";
    $("#scores").onclick = () => boards(menu);
    $("#phone").onclick = phonePanel;
    if (saved)
      $("#resumeRoom").onclick = () => {
        credentials = saved;
        connect({ type: "resume", ...saved });
      };
    for (const type of ["create", "join", "watch"])
      $("#" + type).onclick = () => {
        const name = $("#nick").value.trim(),
          code = $("#code").value.trim().toUpperCase();
        if (
          !validName(name) ||
          (type !== "create" && !/^[A-F0-9]{6}$/.test(code))
        )
          return ($("#err").textContent =
            "Введите имя и код из шести символов для входа.");
        write("nick", name);
        connect({
          type,
          name,
          code,
          sync: true,
          category: $("#raceClass").value,
          track: $("#course").value.startsWith("shared-")
            ? $("#course").value.slice(7)
            : +$("#course").value,
          format: $("#format").value,
          password: $("#password").value,
        });
      };
    const loadTracks = async () => {
      const el = $("#course");
      try {
        const list = await (
          await fetch("/tracks.json", { cache: "no-store" })
        ).json();
        if (!el.isConnected) return;
        const old = el.value;
        el.querySelectorAll("[data-shared]").forEach((o) => o.remove());
        for (const c of list) {
          const o = new Option(
            "Сервер · " + c.name + " · " + c.id.slice(0, 6),
            "shared-" + c.id,
          );
          o.dataset.shared = "";
          el.add(o);
        }
        if (Array.from(el.options).some((o) => o.value === old)) el.value = old;
      } catch {}
    };
    $("#refresh").onclick = () => {
      loadTracks();
      refresh();
    };
    loadTracks();
    refresh();
  }
  async function refresh() {
    const list = $("#rooms");
    list.textContent = "Поиск комнат…";
    try {
      const rooms = await (
        await fetch("/rooms.json", { cache: "no-store" })
      ).json();
      if (!list.isConnected) return;
      list.innerHTML =
        rooms
          .map(
            (
              r,
            ) => `<button class="choice" data-code="${r.code}"><span>${r.code}</span>
        <span>${r.category || "Scout"} · ${formats[r.format]} · ${escape(r.courseName ?? courses[r.track]?.name)}
        <small>${r.phase ? phases[r.phase] + " идёт" : "Ожидание"} · ${r.pilots} / 6 · Зрителей ${r.viewers}${r.locked ? " · Пароль" : ""}</small></span></button>`,
          )
          .join("") || "<p>Пока нет комнат. Создайте первую.</p>";
      all("[data-code]").forEach(
        (el, i) =>
          (el.onclick = () => {
            const r = rooms[i];
            $("#code").value = r.code;
            $("#raceClass").value = r.category || "Scout";
            const target = r.locked
              ? $("#password")
              : r.phase || r.pilots >= 6
                ? $("#watch")
                : $("#join");
            target.focus();
            $("#code").scrollIntoView({ block: "center" });
          }),
      );
    } catch {
      list.textContent = "Не удалось получить список комнат.";
    }
  }
  function lobby(m) {
    id = m.you;
    room.category = m.category || "Scout";
    track = m.track;
    course = m.course || courses[track];
    credentials = { code: m.code, token: m.token };
    try {
      sessionStorage.setItem(resumeKey, JSON.stringify(credentials));
    } catch {}
    if (m.phase) return;
    const relay = m.format === "relay",
      size = m.players.length / 2,
      gates = course.points.length;
    const ready =
      (!relay || gates >= size) &&
      canStart(m.format, m.players.length) &&
      m.players.every((p) => !p.away);
    panel(
      "Комната " + m.code,
      `
      <p>${formats[m.format]} · ${escape(course.name)}${m.locked ? " · По паролю" : ""}<br>${room.category} · Помощь · Штиль</p>
      <small>${formatTips[m.format]}</small>
      <div class="tiny">Пилоты ${m.players.length} / 6 · Зрители ${m.viewers}</div>
      ${m.players
        .map((p, i) => {
          const leg = Math.floor(i / 2);
          const range =
            ready && relay
              ? ` · Ворота ${Math.ceil((gates * leg) / size) + 1}–${Math.ceil((gates * (leg + 1)) / size)}`
              : "";
          return `<div class="row line"><b>${escape(p.name)}${p.id === id ? " (вы)" : ""}${p.id === m.owner ? " · ведущий" : ""}</b><small>${p.away ? "Восстанавливает связь" : relay || m.format === "squads" ? teams[i % 2] + range : ""}</small></div>`;
        })
        .join("")}
      ${id === m.owner ? `<button id="go" class="orange" ${ready ? "" : "disabled"}>Общий старт</button>` : `<p>${m.viewer ? "Вы зритель. " : ""}Ждём старта ведущего</p>`}
      <h3>Пригласить по QR-коду</h3><div id="inviteCheck"></div>`,
      null,
      exit,
    );
    qr(arenaLocation.origin + "/#race=" + m.code, "Приглашение в гонку");
    if ($("#go")) $("#go").onclick = () => send(socket, { type: "start" });
  }
  function launch(m) {
    // A resume resends the current start. Only a new phase needs a new flight.
    const confirmReady = () => {
      if (!m.loading || !m.needsReady) return;
      const transport = socket;
      const ready = () => {
        send(transport, { type: "ready", phase: m.phase });
        $("#count").textContent = "…";
      };
      $("#count").textContent = "…";
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (transport !== socket || phase !== m.phase) return;
          if (m.phase !== "final") {
            ready();
            return;
          }
          panel(
            "Готовность к финалу",
            `<p>${escape(m.finalists.join(" · "))}</p><p>Отсчёт начнётся после готовности обоих пилотов. Лимит ожидания 90 секунд.</p><button id="finalReady" class="orange">Готов к старту</button>`,
            null,
            exit,
          );
          $("#finalReady").onclick = () => {
            close();
            ready();
          };
        }),
      );
    };
    if (phase === m.phase) {
      confirmReady();
      return;
    }
    leader = null;
    finishers.clear();
    phase = m.phase;
    following = 0;
    active = false;
    $("#switchPilot")?.remove();
    hooks.launch(course, room);
    confirmReady();
    if (m.qualifiers && !m.loading) {
      const delay = Math.ceil(m.delay / 1000);
      note(
        (delay > 0 ? "Финал через " + delay + " с" : "Финал") +
          " · " +
          m.finalists.join(", "),
      );
    }
  }
  function state(m) {
    let me = m.players.find((p) => p.ids.includes(id));
    const watching = !me;
    const order = [...m.players].sort(place);
    if (watching) {
      if (autoFollow) {
        const finish = m.players.find(
          (p) => p.end === "finish" && !finishers.has(p.id),
        );
        if (finish) finishers.add(finish.id);
        if (finish || leader !== order[0].id) {
          leader = order[0].id;
          following = m.players.indexOf(finish || order[0]);
          note((finish ? "Финиш · " : "Лидер · ") + (finish || order[0]).name);
        }
      }
      me = m.players[following % m.players.length];
      if (!$("#switchPilot")) {
        const btn = document.createElement("button");
        btn.id = "switchPilot";
        btn.className = "glass";
        btn.style.cssText =
          "pointer-events:auto;position:absolute;top:42%;left:12px;max-width:46vw";
        btn.onclick = () => {
          if (!autoFollow && following === m.players.length - 1) {
            autoFollow = true;
            leader = null;
          } else {
            autoFollow = false;
            following = (following + 1) % m.players.length;
          }
        };
        const project = document.createElement("button");
        project.id = "project";
        project.className = "glass";
        project.textContent = "Проектор";
        project.onclick = () => $("#hud").classList.toggle("projection");
        $("#hud").append(project);
        $("#hud").append(btn);
        for (const joy of all(".joy")) joy.hidden = true;
      }
      $("#switchPilot").textContent =
        (autoFollow ? "Авто · " : "") + me.name + " →";
    }
    const links = $("#linkStats");
    links.hidden = false;
    links.textContent = (m.connections || [])
      .map(
        (p) =>
          p.name +
          " · " +
          (p.last == null
            ? "…"
            : p.ms +
              " мс · потери " +
              p.loss +
              "% · " +
              new Date(p.last).toLocaleTimeString("ru")),
      )
      .join("\n");
    const positions = ranks(order);
    $("#projectList").textContent = order
      .map(
        (p, i) =>
          positions[i] +
          ". " +
          p.name +
          "  " +
          (p.end
            ? p.end === "finish"
              ? fmt(p.time)
              : p.end
            : p.pose[9] + "/" + course.points.length),
      )
      .join("\n");
    $("#projectTimer").textContent = fmt(Math.max(...order.map((p) => p.time)));
    active = me.driver === id;
    const name = me.names[me.ids.indexOf(me.driver)];
    $("#pilotTag").textContent = watching
      ? "Зритель"
      : phase === "relay"
        ? me.name
        : phases[phase];
    hooks.state(
      me,
      m.players.filter((p) => p !== me),
      m.delay,
    );
    if (phase === "relay" || watching) {
      const info = $("#posInfo");
      info.textContent =
        (active ? "Ваш этап" : "Пилот · " + name) + "\n" + info.textContent;
    }
  }
  function fail(message) {
    room.leave();
    if ($("#err")) {
      $("#err").textContent = message;
      if (!storedSession()) $("#resumeRoom")?.remove();
      for (const el of all("#content button")) el.disabled = false;
      $("#err").scrollIntoView({ block: "nearest" });
      return;
    }
    hooks.exit();
    panel(
      "Гонка по сети",
      `<p>${escape(message)}</p><button data-act="online">Попробовать снова</button>`,
    );
  }
  function connect(payload) {
    if ($("#err")) {
      $("#err").textContent = "Подключение…";
      for (const el of all("#content button:not(#dismiss)")) el.disabled = true;
    }
    const ws = (socket = channel());
    ws.onopen = () => send(ws, payload);
    ws.onclose = (event) => {
      active = false;
      if (event.code === 4001) return fail("Полёт продолжен в другой вкладке.");
      if (!credentials) return fail("Связь с сервером прервана.");
      if (!deadline) deadline = performance.now() + 20000;
      if (performance.now() >= deadline)
        return fail("Время восстановления связи истекло.");
      note("Восстанавливаем связь…");
      if ($("#go")) $("#go").disabled = true;
      retry = setTimeout(
        () => connect({ type: "resume", ...credentials }),
        700,
      );
    };
    ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.type === "error") return fail(m.message);
      deadline = 0;
      if (m.type === "lobby") lobby(m);
      if (m.type === "start") launch(m);
      if (m.type === "countdown") $("#count").textContent = "3";
      if (m.type === "state") state(m);
      if (m.type === "results") {
        room.leave();
        hooks.results(
          m.players.map((p) =>
            p.names.length > 1
              ? { ...p, name: p.name + " · " + p.names.join(", ") }
              : p,
          ),
          { ...m, course: m.course ?? courses[m.track], host: id === m.owner },
        );
      }
    };
  }
  menu();
}
function reviews() {
  const saved = read("reviews07", []);
  return Array.isArray(saved)
    ? saved.filter((x) => typeof x?.description === "string").slice(0, 100)
    : [];
}
export function judge(players, summary, back) {
  panel(
    "Разбор результата",
    '<p>Решения сохраняются в местном журнале судьи. Серверный рейтинг остаётся прежним.</p><label>Исходный результат<select id="disputed">' +
      players
        .map(
          (p, i) =>
            '<option value="' +
            i +
            '">' +
            escape(p.name) +
            " · " +
            fmt(p.time) +
            " · " +
            escape(p.end) +
            "</option>",
        )
        .join("") +
      '</select></label><label>Момент, с<input id="incident" type="number" value="0" min="0" step="0.01"></label><label>Решение<select id="ruling"><option>На рассмотрении</option><option>Подтверждено</option><option>Назначен повтор</option><option>Отклонено</option></select></label><label>Пояснение<input id="reason" maxlength="180"></label><button id="addDecision">Приложить решение</button><p id="history" style="white-space:pre-line"></p><button id="back">Вернуться</button>',
    null,
    back,
  );
  $("#back").onclick = back;
  const update = () =>
    ($("#history").textContent = reviews()
      .filter((e) => e.event === summary.event)
      .map((e) => e.description)
      .join("\n"));
  update();
  $("#addDecision").onclick = () => {
    const p = players[+$("#disputed").value],
      t = $("#incident").valueAsNumber,
      text = $("#reason").value.trim();
    if (!(t >= 0 && t <= p.time) || !text)
      return ($("#history").textContent =
        "Укажите момент в пределах заезда и пояснение.");
    const description =
      summary.course.name +
      " · " +
      p.name +
      " · " +
      fmt(p.time) +
      " · " +
      p.end +
      " → " +
      fmt(t) +
      " · " +
      $("#ruling").value +
      " · " +
      text;
    if (
      write(
        "reviews07",
        [{ event: summary.event, description }, ...reviews()].slice(0, 100),
      )
    )
      update();
  };
}
