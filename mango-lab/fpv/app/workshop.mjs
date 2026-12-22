import { workshop } from "./construction.mjs";
import { checkedProps, directPath, randomRoute } from "./maps.mjs";
import {
  start,
  routeLength,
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
function plan(c) {
  const line = [start, ...c.points];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 122 142" width="732" height="852"><rect width="122" height="142" fill="white"/><text x="5" y="8" font-size="4">${escape(c.name)} · ${Math.round(routeLength(c))} м</text>
    <g transform="translate(61 68)">
    ${Array.from({ length: 11 }, (_, i) => `<path stroke="#ccc" stroke-width=".15" d="M-55 ${i * 10 - 50}h110 M${i * 10 - 50} -55v110"/>`).join("")}
    ${c.objects.map(([, x, z, w, d]) => `<rect x="${x - w / 2}" y="${z - d / 2}" width="${w}" height="${d}" fill="#acb3b6"/>`).join("")}
    <polyline stroke="#21766e" stroke-width=".7" points="${line.map(([x, , z]) => x + "," + z).join(" ")}" fill="none"/>
    ${line.map(([x, y, z], i) => `<g transform="translate(${x} ${z})"><circle r="3" fill="${i ? "#f99567" : "#64d5bd"}"/><text font-size="3.2" text-anchor="middle" y="1">${i || "С"}</text><text font-size="2.5" y="-3.5" text-anchor="middle">${y} м</text></g>`).join("")}</g>
    <path d="M6 126h10" stroke="black"/><text x="6" y="132" font-size="3">10 м · С — старт · над номером указана высота</text></svg>`;
}
export function editor(course, custom, commit, original = course.points) {
  const previous = read("draft", null);
  const spec = vehicle(read("model", presets[0]));
  const radius = Math.max(
    0.26,
    spec.arm + spec.config.diameter * 0.0127 * (spec.config.guard ? 1.12 : 1),
  );
  let dirty = false;
  let objects = course.objects || [],
    points = structuredClone(course.points),
    i = 0,
    drag = null;
  panel(
    "Мастер трасс",
    `<label>Название<input id="trackName" maxlength="36" value="${escape(custom || course.objects ? course.name : "Мой маршрут")}"></label>
 <label>Рельеф<select id="map"><option value="0">Йосемити</option><option value="1">Лаутербруннен</option></select></label>
 <div class="rack"><button id="world">3D-редактор</button><button id="random">Случайная трасса</button></div><p>Нажмите на поле, чтобы добавить ворота. Перетащите номер, чтобы переместить их. Мятная точка — старт. Шаг сетки 10 м.</p>
 <label>Проём всех ворот<select id="gateType"><option value="3.05">Учебный · 5,76 м</option><option value="2">Спорт · 3,66 м</option><option value="1.15">Точный · 1,96 м</option></select></label>
 <canvas id="editor" width="784" height="784"></canvas><label><b id="gateNum"></b><input type="range" id="height" min="3" max="16" step=".5"><output id="hm"></output></label>
 <div class="rack"><button id="remove">Убрать ворота</button><button id="clear">Очистить</button><button id="import">Из JSON</button><button id="export">В JSON</button><input hidden id="file" type="file" accept=".json"></div>
 <div class="rack"><button id="reverse">Обратный порядок</button><button id="compareMap">Сравнить правки</button><button id="paper">План SVG</button>${previous ? '<button id="restoreMap">Открыть черновик</button>' : ""}</div>
 <p id="compareText"></p><p class="alert" id="error"></p><div class="rack"><button id="save" class="orange">${custom ? "Обновить" : "Сохранить трассу"}</button>${custom ? '<button id="drop">Удалить трассу</button>' : ""}</div>`,
  );
  const el = $("#editor");
  $("#map").value = course.map;
  $("#gateType").value = course.gateSize ?? 3.05;
  const state = () => ({
    name: $("#trackName").value,
    map: +$("#map").value,
    points,
    objects,
    gateSize: +$("#gateType").value,
  });
  const save = () => {
    dirty = true;
    write("draft", state());
  };
  window.studioDirty = () => el.isConnected && dirty;
  for (const id of ["trackName", "map", "gateType"]) $("#" + id).oninput = save;
  if ($("#restoreMap"))
    $("#restoreMap").onclick = () => {
      try {
        const { points, objects, ...other } = previous;
        if (
          typeof other.name !== "string" ||
          other.name.length > 36 ||
          ![0, 1].includes(other.map) ||
          !Array.isArray(points) ||
          points.length > 24 ||
          points.some(
            (p) =>
              !Array.isArray(p) ||
              p.length !== 3 ||
              !p.every(Number.isFinite) ||
              p[1] < 3 ||
              p[1] > 16 ||
              Math.abs(p[0]) > 46 ||
              Math.abs(p[2]) > 46,
          )
        )
          throw Error();
        editor(
          {
            ...other,
            points,
            objects: checkedProps(objects),
            gateSize: [1.15, 2, 3.05].includes(other.gateSize)
              ? other.gateSize
              : 3.05,
          },
          custom,
          commit,
          original,
        );
      } catch {
        $("#error").textContent = "Черновик повреждён";
      }
    };
  $("#compareMap").onclick = () => {
    update(false);
    const ctx = el.getContext("2d");
    function diff(before, after, color) {
      const list = after.filter(
        (p) => !before.some((q) => q.every((n, k) => p[k] === n)),
      );
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.9;
      for (const [x, , z] of list) {
        ctx.beginPath();
        ctx.arc(x, z, 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      return list.length;
    }
    $("#compareText").textContent =
      "Мятным добавлено " +
      diff(original, points, "#63ffd4") +
      " · красным удалено " +
      diff(points, original, "#ff6459");
  };
  $("#reverse").onclick = () => {
    try {
      const next = validateTrack({
        ...state(),
        points: points.slice().reverse(),
      });
      const issue = directPath(next.points, objects, radius);
      if (issue) throw Error(issue);
      points = next.points;
      i = 0;
      update();
      $("#compareText").textContent = "Подход от старта свободен";
    } catch (e) {
      $("#error").textContent = e.message;
    }
  };
  $("#world").onclick = () => {
    const draft = state();
    workshop(draft, (c) => editor(c, custom, commit, original));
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
  function update(changed = true) {
    if (changed) save();
    $("#compareText").textContent = "";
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
      const issue = directPath(points, objects, radius);
      if (issue) throw Error(issue);
      fn(validateTrack(state()));
    } catch (e) {
      $("#error").textContent = e.message;
    }
  };
  function persist(track) {
    if (commit(track)) {
      write("draft", null);
      close();
    } else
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
  $("#paper").onclick = () =>
    apply((c) => download("Mango-route.svg", plan(c)));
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
      $("#gateType").value = c.gateSize ?? 3.05;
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
  update(false);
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
    let port,
      release,
      opened = false;
    button.disabled = true;
    try {
      port = await navigator.serial.requestPort();
      if (stopped) return;
      release = window.studioHost?.claimPort?.(port);
      await port.open({ baudRate: 115200 });
      opened = true;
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
      if (opened) await port.close().catch(() => {});
      release?.();
      button.disabled = false;
    }
  };
  render();
}
