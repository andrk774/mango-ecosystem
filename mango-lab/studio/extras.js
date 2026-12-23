// Closed, orientable tray for dimension checks. Units are mm.
function caseSTL(w, d, h, t) {
  if (
    ![w, d, h, t].every(Number.isFinite) ||
    Math.min(w, d) <= 2 * t ||
    h <= t ||
    t < 1 ||
    Math.max(w, d, h) > 300
  )
    throw Error("1–300 mm");
  const ring = (z, m) => [
    [m, m, z],
    [w - m, m, z],
    [w - m, d - m, z],
    [m, d - m, z],
  ];
  const a = ring(0, 0),
    b = ring(h, 0),
    c = ring(h, t),
    e = ring(t, t);
  const triangles = [];
  function quad(p, q, r, s) {
    triangles.push([p, q, r], [p, r, s]);
  }
  quad(...a.slice().reverse());
  quad(...e);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, e],
    ])
      quad(u[i], u[j], v[j], v[i]);
  }
  return meshSTL(triangles);
}
function meshSTL(triangles) {
  const f = new ArrayBuffer(84 + 50 * triangles.length),
    view = new DataView(f);
  view.setUint32(80, triangles.length, true);
  triangles.forEach(([p, q, r], i) => {
    const v = p.map((x, j) => q[j] - x),
      u = p.map((x, j) => r[j] - x);
    const normal = v.map(
      (_, k) =>
        v[(k + 1) % 3] * u[(k + 2) % 3] - u[(k + 1) % 3] * v[(k + 2) % 3],
    );
    const length = Math.hypot(...normal);
    [...normal.map((x) => x / length), ...p, ...q, ...r].forEach((x, j) =>
      view.setFloat32(84 + 50 * i + j * 4, x, true),
    );
  });
  return f;
}
function displayBitmap(canvas) {
  const data = canvas.getContext("2d").getImageData(0, 0, 128, 64).data;
  const bitmap = Array.from({ length: 1024 }, (_, i) => {
    let n = 0;
    for (let j = 0; j < 8; j++) n = n * 2 + Number(data[4 * (8 * i + j)] > 127);
    return "0x" + n.toString(16).padStart(2, "0");
  });
  return bitmap.map((s, i) => (i % 16 === 0 ? "\n" + s : s)).join(",");
}
function displaySketch(canvas) {
  return `// Mango Display / ESP32 DevKit / SDA 21, SCL 22
#include <Wire.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 oled(128,64,&Wire,-1);
const unsigned char bitmap[] PROGMEM={
${displayBitmap(canvas)}
};
void setup(){
 Wire.begin(21,22);
 if(!oled.begin(SSD1306_SWITCHCAPVCC,0x3c,true,false))return;
 oled.clearDisplay();
 oled.drawBitmap(0,0,bitmap,128,64,SSD1306_WHITE);
 oled.display();
}
void loop(){delay(500);}
`;
}
function renderLab() {
  const cards = [
    [
      "FPV",
      "Gamepad2",
      tr(
        "Mango FPV · Лётная школа · WebGL 2",
        "Mango FPV · Flight school · WebGL 2",
      ),
      `<p>${tr("Откройте Mango FPV. Стрелки управляют наклоном, W/S меняют высоту, A/D поворачивают дрон. На телефоне используйте стики.", "Open Mango FPV. Arrows tilt, W/S change altitude, A/D turn. Touch sticks on mobile.")}</p><div class="wrap"><a class="button primary" id="launchFPV" href="${studioShell ? "#FPV" : "Mango-Studio.html#FPV"}">${tr("В полёт", "Fly now")} →</a>${button("controllerTest", tr("Проверить пульт", "Test controller"))}<a target="_blank" rel="noopener noreferrer" href="https://hoardersam.github.io/hoarder-sams-fpv-drone-simulator/">Hoarder Sam ↗</a></div>`,
    ],
    [
      "Home",
      "House",
      tr("Датчики и правила", "Sensors and rules"),
      `<div class="wrap">${button("home", "Mango MQTT", "primary")}${button("room", "Flow")}</div>`,
    ],
    [
      "Display",
      "Cpu",
      "SSD1306 · 128 × 64",
      `<canvas id="oled" width="128" height="64" style="image-rendering:pixelated;width:100%;touch-action:none"></canvas><input maxlength="24" id="caption" value="MANGO"><div class="wrap">${button("displayCode", ".ino") + button("wipe", tr("Очистить", "Clear"))}</div>`,
    ],
    [
      "Studio 3D",
      "Box",
      tr(
        "Открытый корпус · наружные размеры, мм",
        "Open tray · outer dimensions, mm",
      ),
      [
        ["W", 90],
        ["D", 56],
        ["H", 28],
        ["T", 2],
      ]
        .map(
          ([s, v]) =>
            `<label>${s}<input type="number" id="case${s}" min="1" max="300" value="${v}"></label>`,
        )
        .join("") + button("stl", "STL", "primary"),
    ],
    [
      "Vision",
      "Scan",
      tr(
        "Локальная камера, HDMI USB или микрофон. Поток остаётся на устройстве.",
        "Local camera, USB capture or microphone. Media stays on device.",
      ),
      `<video hidden id="video" autoplay muted playsinline></video><meter id="level" value="0"></meter><div class="wrap">${button("cam", tr("Видео", "Video")) + button("sound", tr("Звук", "Audio")) + button("snapshot", "PNG") + button("stopCam", tr("Стоп", "Stop"))}</div><select hidden id="cameraList"></select>`,
    ],
    [
      "Voice",
      "Mic",
      tr(
        "Голосовые сценарии и помощник Flow",
        "Voice scenarios and Flow assistant",
      ),
      button("voice", tr("Открыть помощник", "Open assistant")),
    ],
    [
      "Weather",
      "Activity",
      tr("Локальный журнал измерений", "Local measurements"),
      `<label>°C<input type="number" id="temp" min="-60" max="90"></label><label>% RH<input type="number" id="rh" min="0" max="100"></label><label>hPa<input type="number" id="hp" min="600" max="1200"></label><div class="wrap">${button("measure", tr("Записать", "Record")) + button("csv", "CSV")}</div><p id="last"></p>`,
    ],
    [
      "Energy",
      "Lightbulb",
      tr("Оценка за 30 дней", "30-day estimate"),
      `<label>W<input type="number" value="18" min="0" max="100000" id="watts"></label><label>h / day<input type="number" value="6" min="0" max="24" id="hours"></label><label>₽ / kWh<input id="cost" type="number" min="0" max="10000" value="6"></label><strong id="sum"></strong>`,
    ],
    [
      "Mesh",
      "Workflow",
      tr(
        "Модель сети. Укажите связи через пробел.",
        "Network model. Enter links separated by spaces.",
      ),
      `<input id="links" value="A-B B-C A-D D-E"><input id="ends" value="A E">${button("path", tr("Найти маршрут", "Find path"))}<p id="hops"></p>`,
    ],
    [
      "Car",
      "Activity",
      tr(
        "Модель остановочного пути на ровной дороге",
        "Stopping distance model on level road",
      ),
      `<label>km/h<input type="number" min="0" max="250" value="50" id="kmh"></label><label>μ<input id="mu" type="number" min="0.05" max="1" step=".05" value=".7"></label><label>t, s<input type="number" value="1" id="reaction" min="0" max="20"></label><strong id="distance"></strong>`,
    ],
  ];
  const hidden = get("hidden", []);
  main.innerHTML =
    hero(
      "Lab",
      tr("Моя мастерская · " + profile, "My workspace · " + profile).replace(
        /[<>&]/g,
        esc,
      ),
      cmd("widgets", "SlidersHorizontal", tr("Виджеты", "Widgets")) +
        cmd("projects", "Folder", tr("Проекты", "Projects")),
    ) +
    `<section class="tiles">${cards.map(([n, i, s, html]) => `<div class="tile" ${hidden.includes(n) ? "hidden" : ""}><h3>${sym(i)} Mango ${n}</h3><p>${s}</p>${html}</div>`).join("")}</section>`;
  bind("#controllerTest", controllerTest);
  bind("#projects", gallery);
  bind("#home", () => (location.hash = "MQTT"));
  bind("#room", () => (location.hash = "Flow"));
  bind("#voice", () => assistant(get("draft", { p: Graph.make() }).p, "Lab"));
  bind("#widgets", () => {
    popup(
      tr("Виджеты", "Widgets"),
      '<div class="wrap">' +
        cards
          .map(
            ([n]) =>
              `<label><input data-hide="${n}" type="checkbox" ${hidden.includes(n) ? "" : "checked"}>${n}</label>`,
          )
          .join("") +
        "</div>",
    );
    all("[data-hide]").forEach(
      (b) =>
        (b.onchange = () => {
          save(
            "hidden",
            all("[data-hide]")
              .filter((c) => !c.checked)
              .map((c) => c.dataset.hide),
          );
          renderAgain();
        }),
    );
  });
  const oled = qs("#oled"),
    ctx = oled.getContext("2d");
  const caption = qs("#caption");
  oled.insertAdjacentHTML("beforebegin", '<div class="pixelStage"></div>');
  oled.previousElementSibling.append(oled);
  caption.insertAdjacentHTML(
    "afterend",
    '<div class="wrap"><label><input type="checkbox" id="pixGrid"> ' +
      tr("Сетка", "Grid") +
      '</label><output id="pixXY">X — Y —</output>' +
      button("pixPNG", "PNG") +
      button("pixC", "C") +
      "</div>",
  );
  qs("#pixGrid").onchange = (e) =>
    oled.parentNode.classList.toggle("gridOn", e.target.checked);
  function pixels() {
    const img = ctx.getImageData(0, 0, 128, 64);
    for (let i = 0; i < img.data.length; i += 4)
      img.data.fill(img.data[i] > 127 ? 255 : 0, i, i + 3);
    return img;
  }
  bind("#pixPNG", () => {
    const p = document.createElement("canvas");
    p.width = 128;
    p.height = 64;
    p.getContext("2d").putImageData(pixels(), 0, 0);
    p.toBlob((blob) => download("Display.png", blob));
  });
  bind("#pixC", () =>
    download(
      "sprite.h",
      "#pragma once\n#include <stdint.h>\n// 128 x 64, row major, MSB first\nstatic const uint8_t sprite[] = {" +
        displayBitmap(oled) +
        "};\n",
    ),
  );

  let dots = get("dots", []);
  caption.value = get("caption", "MANGO");
  function drawOLED() {
    ctx.fillStyle = "#081c2a";
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = "white";
    ctx.font = "bold 16px monospace";
    ctx.fillText(caption.value, 4, 26, 120);
    for (const [x, y] of dots) ctx.fillRect(x, y, 1, 1);
    ctx.putImageData(pixels(), 0, 0);
  }
  caption.oninput = () => {
    save("caption", caption.value);
    drawOLED();
  };
  drawOLED();
  oled.onpointerdown = (e) => {
    oled.setPointerCapture(e.pointerId);
    oled.onpointermove(e);
  };
  oled.onpointermove = (e) => {
    const r = oled.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) * 128) / r.width),
      y = Math.floor(((e.clientY - r.top) * 64) / r.height);
    if (x < 0 || x >= 128 || y < 0 || y >= 64) return;
    qs("#pixXY").textContent = "X " + x + " Y " + y;
    if (!oled.hasPointerCapture(e.pointerId)) return;
    const i = dots.findIndex(([a, b]) => x === a && y === b);
    if (e.type === "pointerdown") oled.erase = i >= 0;
    if (oled.erase && i >= 0) dots.splice(i, 1);
    if (!oled.erase && i < 0 && dots.length < 8192) dots.push([x, y]);
    drawOLED();
  };
  oled.onlostpointercapture = () => save("dots", dots);
  bind("#wipe", () => {
    dots = [];
    save("dots", dots);
    caption.value = "";
    caption.oninput();
  });
  bind("#displayCode", () => download("Display.ino", displaySketch(oled)));
  const num = (id) => {
    const el = qs("#" + id);
    return el.checkValidity() ? el.valueAsNumber : NaN;
  };
  bind("#stl", () => {
    try {
      download(
        "Mango.stl",
        caseSTL(...["W", "D", "H", "T"].map((k) => num("case" + k))),
      );
    } catch (e) {
      toast(e.message);
    }
  });
  const endSeries = weatherStation();
  function calculate() {
    const energy = num("watts") * num("hours") * 0.03,
      speed = num("kmh") / 3.6;
    const dist =
      speed * num("reaction") + (speed * speed) / (19.62 * num("mu"));
    qs("#sum").textContent = Number.isFinite(energy * num("cost"))
      ? StudioAccess.unit(energy, "kWh", 2) +
        " · " +
        StudioAccess.number(energy * num("cost"), 2) +
        " ₽"
      : "—";
    qs("#distance").textContent = Number.isFinite(dist)
      ? StudioAccess.unit(dist, "m", 1)
      : "—";
  }
  for (const k of ["watts", "hours", "cost", "reaction", "kmh", "mu"])
    qs("#" + k).oninput = calculate;
  calculate();
  bind("#path", () => {
    const [from, to] = qs("#ends").value.trim().split(/\s+/),
      edges = qs("#links")
        .value.slice(0, 1024)
        .split(/\s+/)
        .map((e) => e.split("-"))
        .filter((a) => a.length === 2);
    const seen = new Set([from]),
      queue = [[from]];
    for (const path of queue) {
      const v = path.at(-1);
      if (v === to) {
        qs("#hops").textContent = path.join(" → ");
        return;
      }
      for (const pair of edges)
        if (pair.includes(v))
          for (const target of pair)
            if (!seen.has(target)) {
              seen.add(target);
              queue.push([...path, target]);
            }
    }
    qs("#hops").textContent = tr("Нет связи", "Unreachable");
  });
  qs("#path").click();
  const video = qs("#video"),
    meter = qs("#level"),
    list = qs("#cameraList");
  let stream,
    audio,
    raf,
    generation = 0;
  function stop() {
    generation++;
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    video.hidden = true;
    audio?.close().catch(() => {});
    audio = null;
    cancelAnimationFrame(raf);
    meter.value = 0;
  }
  async function startCam(mic = false) {
    stop();
    const id = generation;
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: mic
          ? false
          : list.value
            ? { deviceId: { exact: list.value } }
            : true,
        audio: mic,
      });
      if (id !== generation) {
        feed.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = feed;
      if (mic) {
        audio = new AudioContext();
        const analyser = audio.createAnalyser(),
          samples = new Uint8Array(512);
        audio.createMediaStreamSource(stream).connect(analyser);
        const update = () => {
          analyser.getByteTimeDomainData(samples);
          meter.value =
            Math.max(...samples.map((v) => Math.abs(v - 128))) / 128;
          raf = requestAnimationFrame(update);
        };
        update();
      } else {
        video.srcObject = stream;
        video.hidden = false;
        const devices = (
          await navigator.mediaDevices.enumerateDevices()
        ).filter((x) => x.kind === "videoinput");
        if (id !== generation) return;
        list.replaceChildren(
          ...devices.map((x) => new Option(x.label, x.deviceId)),
        );
        list.value = stream.getVideoTracks()[0].getSettings().deviceId;
        list.hidden = false;
      }
    } catch (e) {
      if (id === generation) {
        stop();
        toast(e.message);
      }
    }
  }
  list.onchange = () => startCam();
  bind("#cam", () => startCam());
  bind("#sound", () => startCam(true));
  bind("#stopCam", stop);
  bind("#snapshot", () => {
    if (video.hidden || !video.videoWidth)
      return toast(tr("Включите видео", "Start video"));
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext("2d").drawImage(video, 0, 0);
    c.toBlob((b) => download("Vision.png", b));
  });
  const hide = () => {
    if (document.hidden) stop();
  };
  document.addEventListener("visibilitychange", hide);
  finish = () => {
    endSeries();
    stop();
    document.removeEventListener("visibilitychange", hide);
  };
}

function controllerTest() {
  popup(
    tr("Проверка пульта", "Controller test"),
    `<p>${tr("Подключите геймпад или пульт в режиме USB Joystick и нажмите кнопку на нём. Тест только читает оси.", "Connect a gamepad or USB joystick transmitter and press a button. Read-only test.")}</p><h3 id="padName"></h3><canvas id="sticks" width="520" height="210"></canvas><pre id="channels"></pre>`,
  );
  const ctx = qs("#sticks").getContext("2d"),
    text = qs("#channels"),
    name = qs("#padName");
  function refresh() {
    if (!navigator.getGamepads) {
      name.textContent = tr(
        "Gamepad API недоступен",
        "Gamepad API unavailable",
      );
      return;
    }
    const pad = Array.from(navigator.getGamepads()).find((x) => x?.connected);
    ctx.fillStyle = "#102837";
    ctx.fillRect(0, 0, 520, 210);
    if (!pad) {
      name.textContent = tr("Ожидание подключения", "Waiting for controller");
      text.textContent = "—";
      return;
    }
    const standard = pad.mapping === "standard",
      a = pad.axes;
    name.textContent = pad.id + " · " + (standard ? "Standard" : "AETR ?");
    const data = standard
      ? [
          [a[0], -a[1]],
          [a[2], -a[3]],
        ]
      : [
          [a[3], a[2]],
          [a[0], a[1]],
        ];
    data.forEach(([x, y], i) => {
      const mx = 130 + 260 * i,
        my = 96;
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#52858d";
      ctx.strokeRect(mx - 76, my - 76, 152, 152);
      ctx.beginPath();
      ctx.moveTo(mx - 76, my);
      ctx.lineTo(mx + 76, my);
      ctx.moveTo(mx, my - 76);
      ctx.lineTo(mx, my + 76);
      ctx.stroke();
      ctx.fillStyle = "#a8efe3";
      ctx.font = "14px monospace";
      ctx.textAlign = "center";
      ctx.fillText(i ? "Roll / Pitch" : "Yaw / Throttle", mx, 193);
      ctx.fillStyle = "#ffaf43";
      if (Number.isFinite(x) && Number.isFinite(y)) {
        ctx.beginPath();
        ctx.arc(mx + 76 * x, my - 76 * y, 9, 0, 2 * Math.PI);
        ctx.fill();
      }
    });
    text.textContent =
      a
        .slice(0, 12)
        .map((v, i) => "CH" + (i + 1) + " " + v.toFixed(2))
        .join("  ") +
      "\n" +
      pad.buttons.flatMap((b, i) => (b.pressed ? ["B" + i] : [])).join(" ");
  }
  refresh();
  const timer = setInterval(refresh, 65);
  qs("#modal").addEventListener("close", () => clearInterval(timer), {
    once: true,
  });
}
