#pragma once
static const char SCREEN[] = R"page(<!doctype html>
<html lang="ru">
  <meta charset="utf-8" /><meta
    name="viewport"
    content="width=device-width,initial-scale=1"
  />
  <title>Mango / KVM</title
  ><style>
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0 auto;
      max-width: 600px;
      background: #111b2a;
      color: #ecf4ff;
      font: 16px system-ui;
      padding: 16px;
    }
    b {
      color: #ffbc57;
    }
    header,
    footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    header {
      margin: 6px 0 16px;
    }
    header span {
      font-size: 13px;
      color: #86e3c2;
    }
    img {
      display: block;
      object-fit: contain;
      width: 100%;
      max-height: 44vh;
      aspect-ratio: 4/3;
      border: 1px solid #41506a;
      border-radius: 18px;
      background: #08101e;
    }
    p {
      font-size: 14px;
      color: #c3d4e9;
      min-height: 2.5em;
    }
    button,
    #pad {
      background: #24374b;
      color: white;
      border: 1px solid #526379;
      border-radius: 15px;
      padding: 16px 10px;
      font: inherit;
      flex: 1;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    button:active,
    .on {
      color: #152333;
      background: #ffbc57;
    }
    #pad {
      text-align: center;
      line-height: 78px;
      margin-bottom: 8px;
      touch-action: none;
    }
    #drive {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 7px;
    }
    #drive button {
      font-size: 22px;
      padding: 20px 4px;
    }
    #stop {
      color: #ffb7ae;
      border-color: #c65a5b;
    }
    #stop:active {
      color: black;
    }
    input {
      margin: 10px 0;
      background: #101927;
      color: white;
      border: 1px solid #526379;
      border-radius: 12px;
      padding: 14px;
      font: inherit;
      width: 100%;
    }
    small {
      display: block;
      margin-top: 16px;
      color: #a2b7cd;
    }
    a {
      color: #fbd298;
    }
    #letters {
      display: grid;
      grid-template-columns: repeat(8, 1fr);
      gap: 3px;
      margin-top: 8px;
    }
    #letters button {
      padding: 10px 1px;
    }
    #stick {
      margin: 12px auto;
      touch-action: none;
      display: block;
      width: 140px;
      height: 140px;
      border-radius: 50%;
      background: radial-gradient(#4e9e92 0 15%, #25495b 16% 55%, #132333 56%);
    }
    #stick[hidden] {
      display: none;
    }
    #frameBox {
      position: relative;
      overflow: auto;
    }
    #frameBox.guides:after {
      position: absolute;
      inset: 0;
      pointer-events: none;
      content: "";
      background:
        linear-gradient(to right, #fdb8 1px, transparent 1px),
        linear-gradient(#fdb8 1px, transparent 1px);
      background-size: 12.5% 12.5%;
    }
    details {
      margin-top: 15px;
    }
    output {
      display: block;
      margin-block: 6px;
      font-size: 14px;
    }
    #sessions {
      white-space: pre-wrap;
    }
    select {
      padding: 6px;
      border-radius: 6px;
    }
  </style>
  <header>
    <strong><b>●</b> Mango KVM</strong
    ><span id="status">Ожидание камеры</span>
  </header>
  <div id="frameBox"><img id="view" alt="Камера" /></div>
  <footer>
    <small id="delay"></small
    ><select id="quality" aria-label="Качество JPEG">
      <option value="1">Эконом</option>
      <option selected value="2">Обычно</option>
      <option value="3">Чётче</option></select
    ><button id="zoom">1×</button>
  </footer>
  <output id="signal"></output
  ><output id="ack"></output>
  <section id="lease" hidden>
    <output id="role"></output>
    <footer>
      <select id="lifetime" aria-label="Срок ввода">
        <option value="15">15 с</option>
        <option value="60" selected>1 мин</option>
        <option value="300">5 мин</option>
      </select>
      <button id="claim">Разрешить ввод</button>
      <button id="yield" hidden>Стоп и передать</button>
    </footer>
  </section>
  <p id="note"></p>
  <div id="drive" hidden>
    <i></i><button data-op="F">↑</button><i></i><button data-op="L">←</button
    ><button id="stop">Стоп</button><button data-op="R">→</button><i></i
    ><button data-op="B">↓</button>
  </div>
  <button id="stick" hidden>Джойстик</button>
  <section id="keyboard" hidden>
    <output id="heldKeys">На панели · —</output>
    <footer>
      <button id="release">Отпустить все</button>
      <button id="switchWindow">Alt + Tab…</button>
    </footer>
    <details>
      <summary>Скорость и ускорение</summary>
      <label
        >Множитель<input
          type="range"
          id="speed"
          min="0.5"
          step=".25"
          max="3"
          value="2"
      /></label>
      <label
        >Ускорение<input
          type="range"
          id="accel"
          min="0"
          max="2"
          step=".1"
          value="0"
      /></label>
    </details>
    <div id="pad">Сенсорная панель</div>
    <footer>
      <button data-c="left">Левая</button><button data-c="right">Правая</button
      ><button data-c="scrollup">↑</button
      ><button data-c="scrolldown">↓</button>
    </footer>
    <input
      id="type"
      placeholder="Ввод с клавиатуры · EN"
      autocorrect="off"
      autocapitalize="off"
      autocomplete="off"
    />
    <footer>
      <button data-c="k,8">Стереть</button><button data-c="k,13">Enter</button>
    </footer>
    <button id="layout">EN</button>
    <div id="letters"></div>
  </section>
  <small
    >Просмотр истекает через 5 минут без кадров · Локальная сеть ·
    <a href="/">Обновить сеанс</a></small
  >
  <details>
    <summary>Калибровка по таблице 8 × 8</summary>
    <p>
      Откройте таблицу Studio на другом экране. При 1× совместите центр и
      границы, затем подберите наклон изображения.
    </p>
    <button id="guides">Сетка</button>
    <label
      >Наклон, °
      <input id="roll" type="range" value="0" min="-15" max="15" step=".5"
    /></label>
    <label
      >Питание 5 В · показание мультиметра, В
      <input type="number" step=".01" id="voltage" min="0" max="10" /></label
    ><output id="supply"></output>
  </details>
  <details>
    <summary>Качество видеосвязи</summary>
    <output id="diagnostics"></output>
    <small
      >Отброшены повторы JPEG, ошибки декодирования и пропуски запросов.
      Пропуски между снимками на камере неизвестны.</small
    >
  </details>
  <details id="trial">
    <summary>Проверка раскладки без отправки</summary>
    <input id="testKey" placeholder="Нажмите клавишу" /><output
      id="position"
    ></output>
  </details>
  <details>
    <summary>Локальные сеансы</summary>
    <small id="sessions"></small>
  </details>
  <script>
    const el = (x) => document.getElementById(x),
      rc = "KVM" === "RC",
      headers = { "X-Mango": "__SESSION__" };
    const sessionKey = "mango-camera-v1";
    function logSession(event) {
      try {
        const items = JSON.parse(localStorage.getItem(sessionKey) || "[]");
        items.unshift(new Date().toISOString() + " KVM " + event);
        items.splice(30);
        localStorage.setItem(sessionKey, JSON.stringify(items));
        el("sessions").textContent = items.join("\n");
      } catch {
        el("sessions").textContent = "Память недоступна";
      }
    }
    logSession("открыта панель");
    window.addEventListener("pagehide", () => logSession("выход"));
    el("guides").onclick = () => el("frameBox").classList.toggle("guides");
    el("roll").oninput = (e) =>
      (el("view").style.transform = "rotate(" + e.target.value + "deg)");
    el("voltage").oninput = (e) => {
      const v = e.target.valueAsNumber;
      el("supply").textContent = Number.isFinite(v)
        ? v +
          " V " +
          (v < 4.75 ? "⚠ Просадка" : v > 5.25 ? "⚠ Выше 5.25 В" : "")
        : "—";
    };
    el("drive").style.display = rc ? "grid" : "none";
    el("keyboard").hidden = rc;
    const help = rc
      ? "Удерживайте стрелку для движения. После 8 с отпустите её и нажмите заново."
      : "Разрешите доступ переключателем на плате. Выберите на компьютере такую же раскладку, как на панели. Два пальца для прокрутки.";
    el("note").textContent = help;
    let stickId = null;
    let seq = 0,
      frame = -1e6,
      url,
      op = "",
      held = 0,
      active = false,
      busy = false;
    const fresh = () => performance.now() - frame < 950 && !document.hidden;
    let managed = false,
      permission = "",
      deadline = 0,
      generation = 0,
      received = "—",
      decodeMS = 0,
      dropped = 0;
    const frames = [];
    const operator = () =>
      !managed || (!!permission && performance.now() < deadline);
    const auth = () =>
      permission ? { ...headers, "X-Mango-Input": permission } : headers;
    function controls(on) {
      el("drive").style.display = on && rc ? "grid" : "none";
      el("keyboard").hidden = !on || rc;
      el("stick").hidden = !on || !rc;
      el("quality").disabled = !on;
      el("claim").hidden = el("lifetime").hidden = on;
      el("yield").hidden = !on;
    }
    function clearControl() {
      generation++;
      halt();
      if (permission)
        fetch("/release", {
          method: "POST",
          headers: auth(),
          keepalive: true,
        }).catch(() => {});
      permission = "";
      keysDown.clear();
      showKeys();
      touches.clear();
      el("type").value = "";
      if (managed) {
        controls(false);
        el("claim").disabled = true;
        el("role").textContent = "Наблюдатель · ввод закрыт";
      }
    }
    function updateRole(role) {
      if (!role && !managed) return; // panel connected to older firmware
      managed = true;
      el("lease").hidden = false;
      if (permission && (role !== "owner" || !operator())) clearControl();
      const on = operator();
      controls(on);
      el("claim").disabled = role !== "ready";
      el("role").textContent = on
        ? "Управление · " +
          Math.ceil((deadline - performance.now()) / 1000) +
          " с"
        : "Наблюдатель · " +
          (role === "ready" ? "ввод свободен" : "ввод занят");
    }
    el("claim").onclick = async () => {
      if (!fresh() || !managed || permission) return;
      const seconds = el("lifetime").value,
        begin = performance.now(),
        attempt = ++generation;
      el("claim").disabled = true;
      try {
        const r = await fetch("/claim", {
          method: "POST",
          headers,
          body: seconds,
        });
        const value = await r.text();
        if (!r.ok || !/^[0-9a-f]{24}$/.test(value)) throw Error();
        if (generation !== attempt || !fresh()) {
          await fetch("/release", {
            method: "POST",
            headers: { ...headers, "X-Mango-Input": value },
          });
          return;
        }
        permission = value;
        deadline = begin + Number(seconds) * 1000;
        logSession("ввод " + seconds + " с");
        updateRole("owner");
      } catch {
        el("role").textContent = "Ввод недоступен. Проверьте сеанс.";
      }
    };
    el("yield").onclick = clearControl;
    el("trial").hidden = rc;
    el("testKey").onkeydown = (e) => {
      e.preventDefault();
      const k = e.key.toLowerCase();
      const index =
        k.length === 1 ? Math.max(en.indexOf(k), ru.indexOf(k)) : -1;
      el("position").textContent =
        e.code +
        " · " +
        e.key +
        (index < 0 ? "" : " · " + en[index] + " / " + ru[index]);
    };
    async function send(code) {
      if (!operator()) return false;
      const abort = new AbortController(),
        timer = setTimeout(() => abort.abort(), 340);
      try {
        return (
          await fetch("/input", {
            method: "POST",
            headers: auth(),
            signal: abort.signal,
            body: ++seq + ":" + code,
          })
        ).ok;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    }
    function halt() {
      stickId = null;
      if (!op) return;
      op = "";
      active = false;
      held++;
      document.querySelectorAll(".on").forEach((b) => b.classList.remove("on"));
      send("S");
    }
    let delay = 65,
      stamp = "",
      permit = "—";
    async function camera() {
      const ac = new AbortController(),
        timer = setTimeout(() => ac.abort(), 1400);
      try {
        if (document.hidden) throw Error();
        const begin = performance.now();
        const attempt = generation;
        const r = await fetch("/frame", { headers, signal: ac.signal });
        permit = r.ok
          ? "GPIO2 замкнут"
          : r.status === 423
            ? "GPIO2 разомкнут"
            : "Сеанс недействителен";
        if (!r.ok) throw Error();
        const ts = r.headers.get("X-Mango-Frame");
        if (ts && ts === stamp) throw Error();
        stamp = ts;
        const data = await r.blob();
        if (!data.size || data.type !== "image/jpeg") throw Error();
        const next = URL.createObjectURL(data);
        el("view").src = next;
        if (url) URL.revokeObjectURL(url);
        url = next;
        const decodeStart = performance.now();
        received = new Date().toLocaleTimeString();
        await el("view").decode();
        decodeMS = performance.now() - decodeStart;
        frames.push(performance.now());
        if (generation === attempt) updateRole(r.headers.get("X-Mango-Role"));
        frame = performance.now();
        delay =
          frame - begin > 220
            ? Math.min(320, delay + 50)
            : Math.max(65, delay - 20);
        el("delay").textContent =
          "JPEG " + Math.round(frame - begin) + " мс · Δ " + delay + " мс";
        el("status").textContent = "Камера подключена";
      } catch {
        if (!document.hidden) dropped++;
        frame = -1e6;
        clearControl();
        el("view").removeAttribute("src");
        el("status").textContent = rc
          ? "Связь потеряна"
          : "Проверьте доступ и сеанс";
      } finally {
        clearTimeout(timer);
        setTimeout(camera, fresh() ? delay : 700);
      }
    }
    camera();
    setInterval(() => {
      const age = performance.now() - frame;
      if (permission && (!fresh() || !operator())) clearControl();
      while (frames.length && performance.now() - frames[0] > 5000)
        frames.shift();
      el("diagnostics").textContent =
        "Последний JPEG " +
        received +
        " · декодирование " +
        decodeMS.toFixed(1) +
        " мс · " +
        (frames.length / 5).toFixed(1) +
        " кадр/с за 5 с · отброшено " +
        dropped;
      el("signal").textContent =
        (rc
          ? ""
          : (age < 950 || permit === "GPIO2 разомкнут" ? permit : "GPIO2 ?") +
            " · ") +
        (age < 950 ? "Кадр " + Math.round(age) + " мс" : "Нет свежего кадра");
    }, 200);
    for (const b of document.querySelectorAll("[data-op]")) {
      b.oncontextmenu = (e) => e.preventDefault();
      b.onpointerdown = async (e) => {
        if (!e.isPrimary || op || !fresh()) return;
        b.setPointerCapture(e.pointerId);
        op = b.dataset.op;
        b.classList.add("on");
        const n = ++held,
          ok = await send("A");
        if (held === n) {
          if (ok) active = true;
          else halt();
        }
      };
      b.onlostpointercapture = b.onpointercancel = b.onpointerup = halt;
    }
    el("stop").onpointerdown = () => {
      halt();
      send("S");
    };
    window.addEventListener("blur", clearControl);
    window.addEventListener("pagehide", clearControl);
    document.addEventListener("freeze", clearControl);
    document.addEventListener("visibilitychange", clearControl);
    setInterval(async () => {
      if (!fresh()) halt();
      if (!active || busy) return;
      const n = held;
      busy = true;
      const ok = await send(op);
      busy = false;
      if (!ok && n === held) halt();
    }, 105);
    let prev = 0;
    async function key(code) {
      if (!fresh() || busy || rc) return;
      busy = true;
      const start = performance.now(),
        ok = await send(code);
      el("ack").textContent = ok
        ? "ACK " + Math.round(performance.now() - start) + " мс"
        : "Нет ACK";
      busy = false;
      el("note").textContent = ok
        ? help
        : "Команда не подтверждена. Проверьте переключатель и обновите сеанс.";
    }
    for (const b of document.querySelectorAll("[data-c]"))
      b.onclick = () => key(b.dataset.c);
    // No persistent key-down commands are supported by the board.
    const keysDown = new Set();
    function showKeys() {
      el("heldKeys").textContent =
        "На панели · " + ([...keysDown].join(" + ") || "—");
    }
    el("type").onkeyup = (e) => {
      keysDown.delete(e.code);
      showKeys();
    };
    el("type").onblur = () => {
      keysDown.clear();
      showKeys();
    };
    el("release").onclick = () => {
      keysDown.clear();
      showKeys();
      key("release");
    };
    el("switchWindow").onclick = () => {
      if (
        fresh() &&
        confirm("Переключить окно на подключённом ПК (Alt + Tab)?")
      )
        key("switch-window");
    };
    const touches = new Map();
    const pad = el("pad");
    pad.onpointerdown = (e) => {
      pad.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, [e.clientX, e.clientY]);
    };
    pad.onlostpointercapture =
      pad.onpointerup =
      pad.onpointercancel =
        (e) => touches.delete(e.pointerId);
    pad.onpointermove = (e) => {
      if (!touches.has(e.pointerId) || performance.now() - prev < 40 || busy)
        return;
      const [x, y] = touches.get(e.pointerId),
        dy = e.clientY - y;
      const delta = (n) =>
        Math.max(
          -75,
          Math.min(
            75,
            Math.round(
              +el("speed").value *
                n *
                (1 + el("accel").value * Math.min(1, Math.abs(n) / 24)),
            ),
          ),
        );
      if (touches.size === 1)
        key("m," + delta(e.clientX - x) + "," + delta(dy));
      else if (Math.abs(dy) > 8) key(dy > 0 ? "scrolldown" : "scrollup");
      else return;
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      prev = performance.now();
    };
    const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,./`",
      ru = "йцукенгшщзхъфывапролджэячсмитьбю.ё";
    let russian = false;
    function keys() {
      el("letters").replaceChildren();
      el("layout").textContent = russian ? "RU" : "EN";
      for (const c of (russian ? ru : en) + " ") {
        const b = document.createElement("button");
        b.textContent = c === " " ? "␣" : c;
        b.onclick = () => type(c);
        el("letters").append(b);
      }
    }
    function type(c) {
      if (russian && ru.includes(c)) c = en[ru.indexOf(c)];
      if (/^[ -~]$/.test(c)) key("k," + c.charCodeAt(0));
    }
    el("layout").onclick = () => {
      russian = !russian;
      keys();
    };
    keys();
    el("type").oninput = (e) => {
      type(e.target.value);
      e.target.value = "";
    };
    let mag = 1;
    el("zoom").onclick = () => {
      mag = mag === 3 ? 1 : mag + 1;
      el("view").style.width = mag * 100 + "%";
      el("view").style.maxHeight = mag * 44 + "vh";
      el("frameBox").style.maxHeight = "44vh";
      el("zoom").textContent = mag + "×";
    };
    el("quality").onchange = async (e) => {
      halt();
      if (!fresh() || !(await send("quality" + e.target.value)))
        el("note").textContent = "Изменение качества не подтверждено";
    };
    const stick = el("stick");
    stick.hidden = !rc;
    function direction(e) {
      const r = stick.getBoundingClientRect(),
        dx = e.clientX - r.left - r.width / 2,
        dy = e.clientY - r.top - r.height / 2;
      if (Math.hypot(dx, dy) < 20) return "";
      return Math.abs(dx) > Math.abs(dy)
        ? dx > 0
          ? "R"
          : "L"
        : dy > 0
          ? "B"
          : "F";
    }

    stick.onpointerdown = (e) => {
      if (!e.isPrimary || op || !fresh() || !rc) return;
      if (direction(e)) {
        el("note").textContent = "Начните с центра джойстика";
        return;
      }
      el("note").textContent = help;
      stickId = e.pointerId;
      stick.setPointerCapture(stickId);
      stick.onpointermove(e);
    };
    stick.onpointermove = async (e) => {
      if (e.pointerId !== stickId || !fresh()) return;
      const next = direction(e);
      if (!next) {
        if (op) halt();
        return;
      }
      if (op) {
        op = next;
        return;
      }
      op = next;
      const id = ++held,
        ok = await send("A");
      if (id === held) {
        if (ok) active = true;
        else halt();
      }
    };
    stick.onlostpointercapture =
      stick.onpointerup =
      stick.onpointercancel =
        () => {
          stickId = null;
          halt();
        };
    el("type").onkeydown = (e) => {
      if (e.repeat && !keysDown.has(e.code)) {
        e.preventDefault();
        return;
      }
      keysDown.add(e.code);
      showKeys();
      if (e.key === "Enter" || e.key === "Backspace") {
        e.preventDefault();
        key(e.key === "Enter" ? "k,13" : "k,8");
      }
    };
  </script>
</html>
)page";
