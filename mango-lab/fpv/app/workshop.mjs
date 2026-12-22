import { workshop } from "./construction.mjs";
import { directPath, randomRoute } from "./maps.mjs";
import {
  GateTimer,
  fmt,
  clamp,
  vehicle,
  presets,
  validateTrack,
} from "./course.mjs";
import {
  $,
  all,
  panel,
  close,
  download,
  escape,
  mapCanvas,
  read,
  write,
} from "./ui.mjs";
export function editor(course, custom, commit) {
  let objects = course.objects || [],
    points = structuredClone(course.points),
    i = 0,
    drag = null;
  panel(
    "Мастер трасс",
    `<label>Название<input id="trackName" maxlength="36" value="${escape(custom || course.objects ? course.name : "Мой маршрут")}"></label>
 <label>Рельеф<select id="map"><option value="0">Йосемити</option><option value="1">Лаутербруннен</option></select></label>
 <div class="rack"><button id="world">3D-редактор</button><button id="random">Случайная трасса</button></div><p>Нажмите на поле, чтобы добавить ворота. Перетащите номер, чтобы переместить их. Мятная точка — старт. Шаг сетки 10 м.</p>
 <canvas id="editor" width="784" height="784"></canvas><label><b id="gateNum"></b><input type="range" id="height" min="3" max="16" step=".5"><output id="hm"></output></label>
 <div class="rack"><button id="remove">Убрать ворота</button><button id="clear">Очистить</button><button id="import">Из JSON</button><button id="export">В JSON</button><input hidden id="file" type="file" accept=".json"></div>
 <p class="alert" id="error"></p><div class="rack"><button id="save" class="orange">${custom ? "Обновить" : "Сохранить трассу"}</button>${custom ? '<button id="drop">Удалить трассу</button>' : ""}</div>`,
  );
  const el = $("#editor");
  $("#map").value = course.map;
  $("#world").onclick = () => {
    const draft = {
      name: $("#trackName").value,
      map: +$("#map").value,
      points,
      objects,
    };
    workshop(draft, (c) => editor(c, custom, commit));
  };
  $("#random").onclick = () => {
    const next = randomRoute(objects);
    if (!next) {
      $("#error").textContent =
        "Не удалось подобрать свободный маршрут. Передвиньте препятствия или расставьте ворота вручную.";
      return;
    }
    points = next;
    i = 0;
    update();
  };
  function update() {
    mapCanvas(el, points, i);
    if (objects.length) {
      const context = el.getContext("2d");
      context.fillStyle = "#ff985966";
      for (const [k, x, z, w, d] of objects)
        context.fillRect(x - w / 2, z - d / 2, w, d);
    }
    $("#gateNum").textContent = points.length
      ? "Высота ворот №" + (i + 1)
      : "Нет ворот";
    $("#height").disabled = $("#remove").disabled = !points.length;
    $("#height").value = points[i]?.[1] ?? 3;
    $("#hm").value = points.length ? points[i][1] + " м" : "";
    $("#error").textContent = "";
  }
  const pos = (e) => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.x, e.clientY - r.y].map((v) =>
      clamp(Math.round((v / r.width) * 112 - 56), -46, 46),
    );
  };
  el.onpointerdown = (e) => {
    const [x, z] = pos(e);
    let j = points.findIndex((p) => Math.hypot(x - p[0], z - p[2]) < 4);
    if (j < 0) {
      if (points.length >= 24)
        return ($("#error").textContent = "Максимум 24 ворот");
      j = points.push([x, 3.5, z]) - 1;
    }
    i = j;
    el.setPointerCapture(e.pointerId);
    drag = e.pointerId;
    update();
  };
  el.onpointermove = (e) => {
    if (drag !== e.pointerId) return;
    const [x, z] = pos(e);
    points[i] = [x, points[i][1], z];
    update();
  };
  el.onpointerup = el.onlostpointercapture = () => (drag = null);
  $("#height").oninput = (e) => {
    points[i][1] = +e.target.value;
    update();
  };
  $("#remove").onclick = () => {
    points.splice(i, 1);
    i = Math.max(0, i - 1);
    update();
  };
  $("#clear").onclick = () => {
    objects = [];
    points = [];
    i = 0;
    update();
  };
  const apply = (fn) => {
    try {
      const issue = directPath(points, objects);
      if (issue) throw Error(issue);
      fn(
        validateTrack({
          name: $("#trackName").value,
          map: +$("#map").value,
          points,
          objects,
        }),
      );
    } catch (e) {
      $("#error").textContent = e.message;
    }
  };
  function persist(track) {
    if (commit(track)) close();
    else
      $("#error").textContent =
        "Изменения не сохранены. Освободите место или скачайте трассу через «В JSON».";
  }
  $("#save").onclick = () => apply(persist);
  if (custom)
    $("#drop").onclick = () => {
      if (confirm("Удалить трассу из списка?")) {
        persist(null);
      }
    };
  $("#export").onclick = () =>
    apply((c) => download("mango-track.json", JSON.stringify(c)));
  $("#import").onclick = () => $("#file").click();
  $("#file").onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      e.target.value = "";
      // Older, indented exports with 36,000 mesh coordinates exceed 600 KB.
      if (file.size > 2_000_000) throw Error();
      const text = await file.text();
      if (!el.isConnected) return;
      const c = validateTrack(JSON.parse(text));
      $("#trackName").value = c.name;
      $("#map").value = c.map;
      objects = c.objects || [];
      points = c.points;
      i = 0;
      update();
    } catch {
      if (!el.isConnected) return;
      $("#error").textContent =
        "Нужен файл Mango FPV до 2 МБ с корректными воротами";
    }
  };
  update();
}
let timer = new GateTimer();
const laps = read("laps", []);
if (Array.isArray(laps))
  timer.laps = laps
    .filter((t) => Number.isFinite(t) && t >= 0.8 && t <= 3600)
    .slice(-500);
export function timing() {
  let stopped = false,
    reader;
  panel(
    "Таймер ESP32",
    `<p>Подключите Mango Gate по USB. Первый проход запускает отсчёт. Следующие замыкают круг. Порт работает на 115200 бод.</p>
 <div class="rack"><button id="usb" class="orange">Подключить</button><button id="csv">Скачать CSV</button><button id="reset">Сброс</button></div>
 <p id="state" class="alert"></p><div id="results"></div>`,
    () => {
      stopped = true;
      reader?.cancel().catch(() => {});
    },
  );
  const state = $("#state"),
    button = $("#usb");
  const render = () => {
    $("#csv").disabled = !timer.laps.length;
    $("#results").innerHTML = timer.laps.length
      ? `<h3>Лучший круг · ${fmt(Math.min(...timer.laps))}</h3>` +
        timer.laps
          .map(
            (s, i) =>
              `<div class="row line"><span>Круг ${i + 1}</span><b>${fmt(s)}</b></div>`,
          )
          .reverse()
          .join("")
      : "<p>Завершённых кругов пока нет</p>";
  };
  $("#csv").onclick = () =>
    download(
      "mango-gate.csv",
      "lap,seconds\n" +
        timer.laps.map((s, i) => [i + 1, s.toFixed(3)].join(",")).join("\n"),
    );
  $("#reset").onclick = () => {
    timer = new GateTimer();
    write("laps", []);
    render();
    state.textContent = "Отсчёт сброшен";
  };
  if (!navigator.serial) {
    button.disabled = true;
    state.textContent =
      "Для подключения нужен Web Serial в Chrome или Edge на localhost либо по HTTPS.";
  }
  button.onclick = async () => {
    let port;
    button.disabled = true;
    try {
      port = await navigator.serial.requestPort();
      if (stopped) return;
      await port.open({ baudRate: 115200 });
      if (stopped) return;
      reader = port.readable.getReader();
      timer.last = null;
      state.textContent = "Жду первый проход";
      let buf = "";
      const decoder = new TextDecoder();
      while (!stopped) {
        const { value, done } = await reader.read();
        if (done || stopped) break;
        const lines = (buf + decoder.decode(value, { stream: true })).split(
          "\n",
        );
        buf = lines.pop().slice(-90);
        for (const line of lines) {
          const event = timer.read(line.trim());
          if (!event) continue;
          state.textContent = {
            ready: "Плата готова",
            start: "Круг начался",
            gap: "Пропуск или ошибка сигнала. Начат новый круг",
            lap: "Круг засчитан",
          }[event];
          if (event === "lap") {
            timer.laps = timer.laps.slice(-500);
            write("laps", timer.laps);
            render();
          }
        }
      }
      state.textContent = "Порт закрыт";
    } catch (e) {
      state.textContent =
        e.name === "NotFoundError"
          ? "Порт не выбран"
          : "Проверьте USB и закройте другие программы, занимающие порт";
    } finally {
      reader?.releaseLock();
      reader = null;
      await port?.close().catch(() => {});
      button.disabled = false;
    }
  };
  render();
}
