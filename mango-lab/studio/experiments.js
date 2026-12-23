// Weather CSV stores absolute times. Old workspaces only contained manual readings.
const weatherHeader = "UTC,C,RH,hPa,source,event,channel";
function validWeatherRow(r) {
  return (
    Array.isArray(r) &&
    [4, 7].includes(r.length) &&
    typeof r[0] === "string" &&
    /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(r[0]) &&
    Number.isFinite(Date.parse(r[0])) &&
    r.slice(1, 4).every(Number.isFinite) &&
    r[1] >= -60 &&
    r[1] <= 90 &&
    r[2] >= 0 &&
    r[2] <= 100 &&
    r[3] >= 600 &&
    r[3] <= 1200 &&
    (r.length === 4 ||
      (["manual", "simulation", "instrument"].includes(r[4]) &&
        typeof r[5] === "string" &&
        /^[\p{L}\d_]{0,24}$/u.test(r[5]) &&
        ["A", "B"].includes(r[6])))
  );
}
function parseReadings(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (
    ![weatherHeader, "UTC,C,RH,hPa"].includes(header) ||
    !lines.length ||
    lines.length > 1000
  )
    throw Error(weatherHeader + " · 1…1000");
  return lines.map((s, i) => {
    const cols = s.split(","),
      stamp = cols[0],
      day = stamp.slice(0, 10);
    const fail = () => {
      throw Error("CSV #" + (i + 2) + " · ISO 8601 ±hh:mm / Z · " + header);
    };
    if (
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(
        stamp,
      ) ||
      /[+-]14:(?!00)/.test(stamp) ||
      !Number.isFinite(Date.parse(stamp)) ||
      new Date(day).toISOString().slice(0, 10) !== day ||
      cols.length !== header.split(",").length ||
      cols.slice(1, 4).some((v) => !v.trim())
    )
      fail();
    const row = [
      new Date(stamp).toISOString(),
      ...cols.slice(1, 4).map(Number),
      ...(cols.length === 4 ? ["manual", "", "A"] : cols.slice(4)),
    ];
    if (!validWeatherRow(row)) fail();
    return row;
  });
}
function dewPoint(c, rh) {
  const g = Math.log(rh / 100) + (17.62 * c) / (243.12 + c);
  return rh > 0 ? (243.12 * g) / (17.62 - g) : NaN;
}
function calibrated(n, table) {
  const points = table
    .trim()
    .split(/\s+/)
    .map((p) => p.split(":").map((v) => (v ? Number(v) : NaN)));
  if (
    points.length < 2 ||
    points.some(
      ([x, y, ...tail], i) =>
        tail.length ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        (i && x <= points[i - 1][0]),
    )
  )
    return NaN;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i];
    if (a <= n && n <= c) return b + ((d - b) * (n - a)) / (c - a);
  }
  return NaN;
}
function weatherStation() {
  const read = (id) => qs("#" + id).valueAsNumber;
  const place = qs("#last").parentElement;
  place.classList.add("experiment");
  for (const k of ["temp", "rh", "hp"]) qs("#" + k).step = "any";
  qs("#measure").parentElement.insertAdjacentHTML(
    "beforebegin",
    `
    <div class="wrap"><select aria-label="Channel" id="channel06"><option>A</option><option>B</option></select>
    <input id="tag06" maxlength="24" placeholder="${tr("Метка события", "Event tag")}">
    <select aria-label="Source" id="origin06"><option value="manual">${tr("Вручную", "Manual")}</option><option value="simulation">${tr("Симуляция", "Simulation")}</option></select></div>`,
  );
  const labels = {
    manual: tr("Вручную", "Manual"),
    simulation: tr("Симуляция", "Simulation"),
    instrument: tr("Прибор", "Instrument"),
  };
  place.insertAdjacentHTML(
    "beforeend",
    `
  <details><summary>${tr("Измерения и анализ", "Measurements and analysis")}</summary>
  <label>CSV · UTC ±hh:mm / Z <input id="csv06" type="file" accept=".csv"></label><small>${weatherHeader} · manual / simulation / instrument</small>
  <div class="dual"><label>${tr("От №", "First #")}<input id="first06" type="number" value="1" min="1"></label><label>${tr("До №", "Last #")}<input id="last06" type="number" min="1"></label>
  <label>${tr("Разрыв, с", "Gap, s")}<input id="gap06" type="number" min="1" value="60"></label><label>${tr("Свести A/B", "Align A/B")}<input id="sync06" placeholder="${tr("Метка", "Event")}"></label></div>
  <canvas width="440" height="260" id="series06"></canvas><output id="stats06"></output>
  <label>°C ≥ <input id="high06" type="number" value="30" step="any"></label>
  <label>${tr("Гистерезис", "Hysteresis")} °C <input id="band06" type="number" min="0" step="any" value="2"></label>
  <output id="alarm06"></output>
  <small>Magnus · γ = ln(RH/100) + 17.62T/(243.12+T) · Td = 243.12γ/(17.62−γ)</small>
  <pre id="readings06"></pre></details>
  <details><summary>${tr("Серия измерений", "Timed series")}</summary>
  <select aria-label="Series" id="feed06"><option value="sim">${tr("Симуляция", "Simulation")}</option><option value="usb">USB · UART 115200</option></select>
  <small>${tr("С прибора читаем последнюю новую строку C,RH,hPa за интервал. Без отправки команд.", "Read the latest new C,RH,hPa line per interval. No commands sent.")}</small>
  <label>Δt, s <input type="number" min="1" max="3600" value="2" id="period06"></label>${button("start06", "▶")}<output id="seriesCount"></output></details>
  <details><summary>${tr("Калибровка АЦП", "ADC calibration")}</summary>
  <label>ADC → °C <input id="adc06" type="number" value="2048"></label>
  <label>${tr("До", "Before")} <input id="prior06" aria-label="ADC:°C" value="0:-20 4095:65"></label>
  <label>${tr("После", "After")} <input id="table06" aria-label="ADC:°C" value="0:-20 2048:20 4095:60"></label><output id="cal06"></output></details>
  <details><summary>${tr("Дневник опыта", "Experiment log")}</summary><textarea id="note06" maxlength="300" placeholder="${tr("Условия опыта", "Conditions")}"></textarea>
  <input type="file" id="photo06" accept="image/png,image/jpeg">${button("add06", tr("Добавить", "Add"))}<div id="journal06"></div></details>`,
  );
  let rows = get("weather", [])
    .filter(validWeatherRow)
    .map((r) => (r.length === 4 ? [...r, "manual", "", "A"] : r));
  const pref = get("weatherPrefs06", {});
  const journal = get("journal06", []);
  const prefs = ["high06", "band06", "period06", "gap06", "table06", "prior06"];
  prefs.forEach((k) => {
    if (pref[k] != null) qs("#" + k).value = pref[k];
  });
  const units = ["°C", "%", tr("гПа", "hPa")],
    fmt = (n) => StudioAccess.number(n);
  function age() {
    const last = qs("#last");
    last.style.whiteSpace = "pre-line";
    last.textContent =
      ["A", "B"]
        .map((ch) => {
          const r = rows.findLast((r) => r[6] === ch);
          return r
            ? `${labels[r[4]]} · ${r[6]} · ${StudioAccess.date(Date.parse(r[0]))} (${Math.floor((Date.now() - Date.parse(r[0])) / 1000)} ${tr("с", "s")}) · ${fmt(r[1])}°C · ${fmt(r[2])}% · ${StudioAccess.unit(r[3], "hPa")} · Td ${fmt(dewPoint(r[1], r[2]))}°C`
            : "";
        })
        .filter(Boolean)
        .join("\n") || "—";
  }
  function draw() {
    age();
    const adc = calibrated(read("adc06"), qs("#table06").value);
    const before = calibrated(read("adc06"), qs("#prior06").value);
    qs("#cal06").textContent =
      `${fmt(before)}°C → ${fmt(adc)}°C · Δ ${fmt(adc - before)}°C`;
    const hi = read("high06"),
      band = read("band06");
    qs("#alarm06").textContent = ["A", "B"]
      .map((c) => {
        const values = rows.filter((r) => r[6] === c);
        const hot = values.reduce(
          (on, r) => (on && band > 0 ? r[1] > hi - band : r[1] >= hi),
          false,
        );
        return (
          c +
          " " +
          (!values.length || !Number.isFinite(hi + band) || band < 0
            ? "—"
            : hot
              ? "⚠ " + tr("Перегрев", "High")
              : "✓")
        );
      })
      .join(" · ");
    qs("#readings06").textContent = rows
      .map((r, i) => [i + 1, r[0], ...r.slice(1)].join(" "))
      .reverse()
      .join("\n");
    const chosen = rows.slice(
      Math.max(0, read("first06") - 1),
      read("last06") || rows.length,
    );
    const tag = qs("#sync06").value;
    const ctx = qs("#series06").getContext("2d");
    ctx.fillStyle = "#102937";
    ctx.fillRect(0, 0, 440, 260);
    ctx.font = "14px monospace";
    const groups = ["A", "B"].map((c) => {
      const list = chosen.filter((r) => r[6] === c);
      const origin = tag ? Date.parse(list.find((r) => r[5] === tag)?.[0]) : 0;
      return list.map((r) => [Date.parse(r[0]) - origin, ...r.slice(1, 4)]);
    });
    if (tag && groups.some((a) => !Number.isFinite(a[0]?.[0]))) {
      qs("#stats06").textContent = tr(
        "Нужна метка на обоих каналах",
        "Both channels need this tag",
      );
      return;
    }
    const allRows = groups.flat(),
      t = allRows.map((a) => a[0]),
      left = Math.min(...t),
      right = Math.max(...t);
    const gaps = groups.reduce(
      (sum, a) =>
        sum +
        a.filter((row, i) => i && row[0] - a[i - 1][0] > 1000 * read("gap06"))
          .length,
      0,
    );
    const stats = [tr("Разрывы ", "Gaps ") + gaps];
    units.forEach((unit, j) => {
      const v = allRows.map((a) => a[j + 1]),
        lo = Math.min(...v),
        hi = Math.max(...v);
      groups.forEach((group, k) => {
        const color = k ? "#ffc156" : "#6ceecb",
          top = j * 80 + 12;
        ctx.fillStyle = ctx.strokeStyle = color;
        ctx.fillText((k ? "B " : "A ") + unit, 4, top + 14 + 20 * k);
        if (!group.length) return;
        const arr = group.map((a) => a[j + 1]);
        stats.push(
          `${k ? "B" : "A"} ${unit} · ${fmt(Math.min(...arr))} / ${fmt(arr.reduce((a, b) => a + b) / arr.length)} / ${fmt(Math.max(...arr))}`,
        );
        ctx.beginPath();
        let prev = -Infinity;
        group.forEach((a) => {
          const x = 64 + (369 * (a[0] - left)) / (right - left || 1),
            y = top + 56 - (55 * (a[j + 1] - lo)) / (hi - lo || 1);
          if (a[0] - prev <= 1000 * read("gap06")) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          ctx.fillRect(x - 2, y - 2, 4, 4);
          prev = a[0];
        });
        ctx.stroke();
      });
    });
    ctx.fillText("Δt " + fmt((right - left) / 1000) + " s", 64, 253);
    qs("#stats06").textContent =
      "min / μ / max · n=" + chosen.length + "\n" + stats.join("\n");
  }
  function append(data) {
    if (!place.isConnected) return;
    if (!data.every(validWeatherRow))
      return toast(
        tr("Проверьте диапазон и метку", "Check range and event tag"),
      );
    rows = rows
      .concat(data)
      .sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]))
      .slice(-1000);
    save("weather", rows);
    draw();
  }
  function sample(sim) {
    const v = sim
      ? [
          20 + Math.random() * 12,
          40 + Math.random() * 12,
          1010 + Math.random() * 8,
        ].map((value) => Number(value.toFixed(2)))
      : ["temp", "rh", "hp"].map(read);
    append([
      [
        new Date().toISOString(),
        ...v,
        sim ? "simulation" : "manual",
        qs("#tag06").value,
        qs("#channel06").value,
      ],
    ]);
  }
  bind("#measure", () => sample(qs("#origin06").value === "simulation"));
  bind("#csv", () =>
    download(
      "weather.csv",
      [weatherHeader, ...rows.map((r) => r.join(","))].join("\n"),
    ),
  );
  qs("#csv06").onchange = async (e) => {
    try {
      const f = e.target.files[0];
      if (!f || f.size > 150000) throw Error("CSV ≤ 150 kB");
      append(parseReadings(await f.text()));
    } catch (err) {
      toast(err.message);
    }
    e.target.value = "";
  };
  const series = qs("#seriesCount"),
    start = qs("#start06"),
    period = qs("#period06");
  let job;
  function stopSeries() {
    if (!job) return;
    const current = job;
    job = null;
    clearInterval(current.timer);
    current.reader?.cancel().catch(() => {});
    period.disabled = false;
    qs("#feed06").disabled = false;
    start.textContent = "▶";
    series.textContent = "■";
  }
  bind("#start06", async () => {
    if (job) return stopSeries();
    if (!period.value || !period.checkValidity()) return;
    const step = period.valueAsNumber * 1000;
    const feed = qs("#feed06");
    const isUSB = feed.value === "usb";
    if (isUSB && !navigator.serial)
      return toast(tr("Web Serial недоступен", "No Web Serial"));
    const current = (job = {});
    start.textContent = "■";
    period.disabled = feed.disabled = true;
    let count = 0,
      latest,
      missed = 0;
    const tick = () => {
      if (job !== current) return;
      if (isUSB) {
        if (latest) {
          append([latest]);
          count++;
          latest = null;
        } else missed++;
      } else {
        sample(true);
        count++;
      }
      series.textContent =
        "▶ " + count + " · " + tr("пропуски ", "skipped ") + missed;
    };
    if (!isUSB) {
      tick();
      current.timer = setInterval(tick, step);
      return;
    }
    let port,
      release,
      opened = false;
    series.textContent = "USB…";
    try {
      port = await navigator.serial.requestPort();
      if (job !== current) return;
      release = claimStudioPort(port);
      await port.open({ baudRate: 115200 });
      opened = true;
      if (job !== current) return;
      current.reader = port.readable.getReader();
      current.timer = setInterval(tick, step);
      const decoder = new TextDecoder();
      let partial = "";
      while (job === current) {
        const { value, done } = await current.reader.read();
        if (done || job !== current) break;
        const lines = (partial + decoder.decode(value, { stream: true })).split(
          "\n",
        );
        partial = lines.pop();
        if (partial.length > 256) partial = "invalid";
        for (const line of lines) {
          const fields = line.trim().split(",");
          if (fields.length !== 3 || fields.some((v) => !v.trim())) continue;
          const row = [
            new Date().toISOString(),
            ...fields.map(Number),
            "instrument",
            qs("#tag06").value,
            qs("#channel06").value,
          ];
          if (validWeatherRow(row)) latest = row;
        }
      }
    } catch (err) {
      if (job === current) toast(portHelp(err));
    } finally {
      current.reader?.releaseLock();
      current.reader = null;
      if (job === current) stopSeries();
      if (opened) await port.close().catch(() => {});
      release?.();
    }
  });
  function notes() {
    const list = qs("#journal06");
    list.replaceChildren();
    for (const n of journal) {
      const entry = document.createElement("p");
      entry.textContent = n?.note ?? "";
      list.append(entry);
      if (/^data:image\/jpeg;base64,/.test(n?.photo)) {
        const img = new Image();
        img.src = n.photo;
        img.alt = "";
        list.append(img);
      }
    }
  }
  bind("#add06", async () => {
    const f = qs("#photo06").files[0],
      note = qs("#note06").value;
    if (!f && !note.trim()) return;
    let photo = "";
    try {
      if (f) {
        if (f.size > 5000000 || !["image/png", "image/jpeg"].includes(f.type))
          throw Error();
        const img = await createImageBitmap(f),
          c = document.createElement("canvas"),
          s = 320 / Math.max(img.width, img.height);
        c.width = Math.max(1, img.width * s);
        c.height = Math.max(1, img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        img.close();
        photo = c.toDataURL("image/jpeg", 0.65);
      }
      if (!place.isConnected) return;
      journal.unshift({ note: new Date().toISOString() + " · " + note, photo });
      journal.splice(20);
      save("journal06", journal);
      notes();
    } catch {
      toast("PNG / JPEG ≤ 5 MB");
    }
  });
  notes();
  draw();
  place.oninput = (e) => {
    if (prefs.includes(e.target.id)) {
      pref[e.target.id] = e.target.value;
      save("weatherPrefs06", pref);
    }
    draw();
  };
  const clock = setInterval(age, 1000);
  return () => {
    stopSeries();
    clearInterval(clock);
  };
}

// Read-only import. A route goes to the board only through the regular serial button.
function experimentRoutes(readRoute, loadRoute) {
  const route = qs("#route");
  route.parentNode.insertAdjacentHTML(
    "beforeend",
    `<div class="experiment">
  <details><summary>${tr("Коллекция маршрутов и TXT", "Routes and TXT")}</summary>
  <input id="routeName" maxlength="40" placeholder="${tr("Название", "Name")}">
  <div class="wrap">${button("keepRoute", tr("Сохранить", "Save"))}
  <select aria-label="Routes" id="savedRoutes"></select>${button("loadRoute", tr("Открыть", "Load"))}</div>
  <label>TXT · F B L R W <input type="file" id="routeFile" accept=".txt"></label>
  <output id="routeIssue"></output>
  <p>${tr("Перетащите команды в маршруте для перестановки. Для отладки и журнала платы откройте 3D.", "Drag commands to reorder. Open 3D for debugging and board replay.")}</p></details></div>`,
  );
  const routes = get("routes06", []).filter(
    (r) => r?.name && validProgram(r.p),
  );
  const list = qs("#savedRoutes");
  const show = () =>
    list.replaceChildren(
      ...routes.map((r, i) => new Option(r.name + " · " + r.p, i)),
    );
  show();
  bind("#keepRoute", () => {
    const name = qs("#routeName").value.trim(),
      p = readRoute();
    if (!name || !p)
      return toast(tr("Нужны имя и маршрут", "Need a name and route"));
    const i = routes.findIndex((r) => r.name === name);
    if (i >= 0) routes.splice(i, 1);
    routes.unshift({ name, p });
    routes.splice(500);
    save("routes06", routes);
    show();
  });
  bind("#loadRoute", () => {
    if (list.value) loadRoute(routes[list.value].p);
  });
  qs("#routeFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const issue = qs("#routeIssue");
    try {
      if (file.size > 4096) throw Error("TXT ≤ 4 kB");
      const p = (await file.text()).replace(/\s/g, "").toUpperCase();
      if (!route.isConnected) return;
      if (!p || !validProgram(p)) {
        const bad = p.search(/[^FBLRW]/);
        throw Error(
          tr("Ошибка команды №", "Invalid command #") +
            (p ? Math.min(17, bad < 0 ? 17 : bad + 1) : 1),
        );
      }
      issue.textContent = p;
      issue.dataset.fault = false;
      loadRoute(p);
    } catch (err) {
      issue.textContent = err.message;
      issue.dataset.fault = true;
    }
  };
  let index;
  const draggable = () =>
    all("button", route).forEach((b) => (b.draggable = true));
  draggable();
  new MutationObserver(draggable).observe(route, { childList: true });
  route.ondragstart = (e) => {
    index = +e.target.dataset.n;
    e.dataTransfer.setData("text/plain", String(index));
  };
  route.ondragend = () => (index = undefined);
  route.ondragover = (e) => e.preventDefault();
  route.ondrop = (e) => {
    e.preventDefault();
    const to = +e.target.dataset.n,
      letters = [...readRoute()];
    if (letters[index] && letters[to]) {
      letters.splice(to, 0, ...letters.splice(index, 1));
      index = undefined;
      loadRoute(letters.join(""));
    }
  };
}

// Queue/stack snapshots are deliberately kept small by the 9 × 9 map.
function robotSearch(start, goal, possible, depthFirst = false) {
  const todo = [[start]],
    seen = new Set([start]),
    frames = [];
  while (todo.length) {
    const path = depthFirst ? todo.pop() : todo.shift(),
      v = path.at(-1);
    frames.push({ v, front: todo.map((p) => p.at(-1)) });
    if (v === goal) return { frames, path };
    for (const k of [-9, 1, 9, -1]) {
      const j = v + k;
      if (possible(v, j) && !seen.has(j)) {
        seen.add(j);
        todo.push([...path, j]);
      }
    }
  }
  return { frames, path: [] };
}
function drivingLessons(rc) {
  main.insertAdjacentHTML(
    "beforeend",
    `
  <section class="info experiment">
  <h2>${tr("Безопасная смена стенда", "Switching stations")}</h2>
  <p>${tr("Стоп на A → отключите VM и разомкните GPIO2 → закройте панель и Wi-Fi → сверьте метку и пароль B → подключите B без питания моторов и с разомкнутым GPIO2 → проверьте видео после разрешения. Подключайте только один стенд.", "Stop A → disconnect VM and open GPIO2 → close panel and disconnect Wi-Fi → verify B's label and password → connect B with motors off and GPIO2 open → check video after enabling. Use one station at a time.")}</p>
  <details><summary>${tr("Питание камеры · USB-вольтметр", "Camera supply · USB voltmeter")}</summary>
  <p>${tr("Для линии 5 В. Только чтение. Ожидается строка 4.98 V с LF.", "5 V supply. Read-only. Send 4.98 V followed by LF.")}</p>
  <select aria-label="baud" id="voltageRate"><option>9600</option><option>115200</option></select>${button("voltageUSB", "USB")}<output id="voltageStatus" aria-live="polite"></output></details>
  <details><summary>${tr("Таблица камеры", "Camera chart")}</summary>
  <canvas id="cameraGrid" width="640" height="480"></canvas></details>
  ${
    rc
      ? `<details><summary>${tr("Площадка RC · без передачи команд", "RC practice · no commands transmitted")}</summary>
  <label>${tr("Лимит скорости", "Speed limit")} <input type="range" id="rcLimit" min="1" max="6" value="3"></label>
  <canvas id="rcCourse" width="480" height="264"></canvas>
  <div class="wrap">${["←", "↑", "↓", "→"].map((v, i) => button("rcPad" + i, v)).join("")}${button("rcStart", "↺")}</div>
  <output id="rcResult"></output></details>`
      : ""
  }</section>`,
  );
  const cam = qs("#cameraGrid").getContext("2d");
  for (let i = 0; i < 64; i++) {
    cam.fillStyle = (i + Math.floor(i / 8)) % 2 ? "#fff" : "#111";
    cam.fillRect((i % 8) * 80, Math.floor(i / 8) * 60, 80, 60);
  }
  cam.fillStyle = "#f04";
  cam.fillRect(310, 230, 20, 20);
  if (!rc) return;
  const ctx = qs("#rcCourse").getContext("2d");
  let x,
    y,
    heading,
    op = -1;
  function draw() {
    ctx.fillStyle = "#182f43";
    ctx.fillRect(0, 0, 480, 264);
    ctx.strokeStyle = "#ecac54";
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, 452, 236);
    ctx.strokeStyle = "#91d7ed";
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(65, 65, 350, 134);
    ctx.setLineDash([]);
    ctx.fillStyle = "#318178";
    ctx.fillRect(114, 114, 252, 36);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.fillStyle = "#f8c772";
    ctx.fillRect(-11, -7, 22, 14);
    ctx.fillStyle = "#fff";
    ctx.fillRect(6, -6, 4, 12);
    ctx.restore();
  }
  bind("#rcStart", () => {
    op = -1;
    x = 64;
    y = 65;
    heading = 0;
    draw();
  });
  qs("#rcStart").click();
  for (let i = 0; i < 4; i++) {
    const b = qs("#rcPad" + i);
    b.style.touchAction = "none";
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      op = i;
    };
    b.onlostpointercapture =
      b.onpointercancel =
      b.onpointerup =
        () => (op = -1);
  }
  const stop = () => (op = -1);
  window.addEventListener("blur", stop);
  const timer = setInterval(() => {
    if (op < 0) return;
    const v = +qs("#rcLimit").value * [0, 1, -1, 0][op];
    heading += [-0.1, 0, 0, 0.1][op];
    const a = x + v * Math.cos(heading),
      b = y + v * Math.sin(heading);
    if (
      a < 27 ||
      a > 453 ||
      b < 27 ||
      b > 237 ||
      (a > 101 && a < 379 && b > 101 && b < 163)
    ) {
      stop();
      qs("#rcResult").textContent = "STOP";
      return;
    }
    x = a;
    y = b;
    qs("#rcResult").textContent = Math.abs(v) + " px / 40 ms";
    draw();
  }, 40);
  finish = () => {
    clearInterval(timer);
    window.removeEventListener("blur", stop);
  };
}
function validExperimentBackup(lab) {
  return (
    (lab.routes06 ?? []).every(
      (r) =>
        typeof r.name === "string" && r.name.length <= 40 && validProgram(r.p),
    ) &&
    (lab.journal06 ?? []).every(
      (r) =>
        typeof r.note === "string" &&
        r.note.length <= 360 &&
        typeof r.photo === "string" &&
        (!r.photo ||
          /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(r.photo)),
    ) &&
    (lab.levels06 ?? []).every(
      (r) =>
        typeof r.name === "string" && r.name.length <= 40 && validMaze(r.walls),
    ) &&
    Object.values(lab.weatherPrefs06 ?? {}).every((v) => typeof v === "string")
  );
}

function mqttProject() {
  const project = currentDraft().p;
  const types = {
    dht: "temperature",
    ds: "temperature",
    humidity: "humidity",
    pressure: "pressure",
    analog: "analog",
    ads: "adc",
    lux: "light",
    encoder: "encoder",
    button: "button",
    touch: "touch",
    expander: "expander",
    hour: "hour",
  };
  const sensors = project.nodes.filter((n) => Object.hasOwn(types, n.type));
  const rows = sensors.map((n) => {
    const k = types[n.type];
    const field =
      sensors.find((s) => types[s.type] === k) === n ? k : k + "_" + n.id;
    const threshold = project.edges
      .filter(([from]) => from === n.id)
      .map(([, to]) => project.nodes.find((m) => m.id === to))
      .find((m) => m.type === "threshold");
    return { field, level: threshold?.value };
  });
  const conditions = flowConditions(
    project,
    new Map(sensors.map((n, i) => [n.id, rows[i].field])),
  );
  main.insertAdjacentHTML(
    "beforeend",
    `<section class="info experiment"><h2>Flow → MQTT</h2>
  <p>${tr("Телеметрия текущей схемы. Экспортируйте шаблон для панели и Home Assistant. Публикация остаётся на устройстве.", "Current Flow telemetry. Export panel and Home Assistant templates. Publish from the device.")}</p>
  <output id="flowFields"></output><label>Device ID<input id="flowDevice" value="desk" maxlength="31"></label>
  <label>${tr("Событие 0 → 1 на выходе блока", "Rising edge at node")} <select id="flowTrigger"></select></label>
  <div class="wrap">${button("exportRule", "Flow JSON")}${button("exportDiscovery", "HA Discovery")}</div></section>`,
  );
  qs("#flowTrigger").replaceChildren(
    ...conditions.map((c, i) => new Option("#" + c.id + " · " + c.type, i)),
  );
  qs("#flowFields").textContent =
    rows
      .map((r) => r.field + (r.level == null ? "" : " ≥ " + r.level))
      .join(" · ") || tr("Добавьте датчик в Flow", "Add a Flow sensor");
  function serialize(ha) {
    const id = qs("#flowDevice").value;
    if (!rows.length || !/^[a-z][a-z0-9_-]{0,30}$/.test(id))
      return toast("Device ID / Flow");
    const data = ha
      ? rows.map(({ field }) => {
          const key = "mango_" + id + "_" + field;
          return {
            topic: "homeassistant/sensor/" + key + "/config",
            payload: {
              unique_id: key,
              name: id + " " + field,
              state_topic: "mango/" + id + "/telemetry",
              value_template: "{{ value_json." + field + " }}",
            },
          };
        })
      : { id, rows, condition: conditions[qs("#flowTrigger").value]?.expr };
    download(
      ha ? "discovery.json" : "rule.json",
      JSON.stringify(data, null, 2),
    );
  }
  bind("#exportRule", () => serialize(false));
  bind("#exportDiscovery", () => serialize(true));
}
function mqttIndicator() {
  const status = document.createElement("button");
  qs("#studioHome .hubHead .wrap").prepend(status);
  status.textContent = "MQTT · " + tr("Проверить", "Check");
  const prior = finish;
  let timer, controller;
  async function ping() {
    if (location.origin !== "http://127.0.0.1:8790")
      return toast(
        tr(
          "Откройте Studio на http://127.0.0.1:8790",
          "Open Studio at http://127.0.0.1:8790",
        ),
      );
    clearTimeout(timer);
    status.disabled = true;
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);
    try {
      const r = await fetch("http://127.0.0.1:8787/health", {
        credentials: "omit",
        signal: controller.signal,
        cache: "no-store",
      });
      if (r.status !== 204) throw Error();
      status.textContent = "MQTT ● " + tr("В сети", "Online");
    } catch {
      status.textContent = "MQTT ○ " + tr("Нет связи", "Offline");
    }
    clearTimeout(timeout);
    status.disabled = false;
    if (status.isConnected) timer = setTimeout(ping, 10000);
  }
  status.onclick = ping;
  finish = () => {
    prior();
    clearTimeout(timer);
    controller?.abort();
  };
}

function enhanceExperiments(name) {
  if (name === "Robot") {
    qs("#world3d").insertAdjacentHTML(
      "afterend",
      button("mechanics07", tr("Линия и механика", "Line and mechanics")),
    );
    bind("#mechanics07", Practicum07.robot);
    qs("#mechanics07").insertAdjacentHTML(
      "afterend",
      button("mazeBot07", tr("Карта Retro", "Retro map")),
    );
    bind("#mazeBot07", () => {
      const walls = get("walls", [3, 9, 10, 16, 23, 24, 25, 32, 38, 39, 40]);
      if (!validMaze(walls))
        return toast(
          tr(
            "Откройте проходимую карту в Retro",
            "Select a playable map in Retro",
          ),
        );
      robotWorld("", walls);
    });
  }
  if (name === "Home") mqttIndicator();
  if (name === "MQTT") mqttProject();
  if (name === "RC" || name === "KVM") {
    drivingLessons(name === "RC");
    voltmeter();
    qs("#cameraGrid").parentElement.insertAdjacentHTML(
      "beforebegin",
      button(
        "trainingCamera07",
        tr(
          "Учебная камера · кнопки и маска",
          "Practice camera · switches and mask",
        ),
      ),
    );
    bind("#trainingCamera07", trainingCamera07);
  }
  if (name === "Design" || name === "Lab") fabrication(name);
}
function fabrication(name) {
  const el = qs(name === "Design" ? "#exportCase" : "#stl");
  el.insertAdjacentHTML(
    "afterend",
    button("caseEditor", tr("Конструктор корпуса", "Enclosure editor")),
  );
  bind("#caseEditor", () => caseDesigner(name));
}

// Coordinates are millimetres. Each constructive solid is [x0,y0,z0,x1,y1,z1].
// Global cutting planes keep both sides of every shared mesh edge identical.
function cutMesh(part) {
  const boxes = [...part.add, ...part.cut].map((b) => b.map(Math.fround));
  const axes = [0, 1, 2].map((k) =>
    Array.from(new Set(boxes.flatMap((b) => [b[k], b[k + 3]]))).sort(
      (x, y) => x - y,
    ),
  );
  const solid = new Set();
  const code = ([x, y, z]) => (x * 1024 + y) * 1024 + z;
  const cells = [];
  boxes.forEach((box, n) => {
    const [x, y, z, u, v, w] = box.map((k, i) => axes[i % 3].indexOf(k));
    for (let a = x; a < u; a++)
      for (let b = y; b < v; b++)
        for (let c = z; c < w; c++) {
          const p = [a, b, c],
            i = code(p);
          if (n >= part.add.length) solid.delete(i);
          else if (!solid.has(i)) {
            solid.add(i);
            cells.push(p);
          }
        }
  });
  const triangles = [];
  for (const p of cells) {
    if (!solid.has(code(p))) continue;
    for (let i = 0; i < 3; i++)
      for (const sign of [-1, 1]) {
        const next = p.slice();
        next[i] += sign;
        if (solid.has(code(next))) continue;
        const corners = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ].map(([j, k]) => {
          const v = p.slice();
          if (sign > 0) v[i]++;
          v[(i + 1) % 3] += j;
          v[(i + 2) % 3] += k;
          return v.map((x, n) => axes[n][x]);
        });
        if (sign < 0) corners.reverse();
        const [a, b, c, d] = corners;
        triangles.push([a, b, c], [a, c, d]);
      }
  }
  return triangles;
}
function enclosure(o) {
  const {
    w,
    d,
    h,
    t,
    nozzle,
    board,
    lid,
    vent,
    ports,
    windowW,
    windowD,
    gap,
    height,
  } = o;
  const guard = (ok, ru, en) => {
    if (!ok) throw Error(tr(ru, en));
  };
  const min = 2 * nozzle;
  guard(
    [w, d, h, t, nozzle, windowW, windowD, height, gap].every(
      Number.isFinite,
    ) &&
      Math.max(w, d, h) <= 300 &&
      Math.min(w, d) > 2 * t + 20 &&
      h > t + 12 &&
      gap >= 0 &&
      gap <= 2 &&
      height >= 1 &&
      nozzle >= 0.2 &&
      nozzle <= 0.8 &&
      t >= 1 &&
      t >= min,
    "Проверьте габариты и толщину",
    "Check dimensions and thickness",
  );
  const [bw, bd, dx, dy] =
    board === "pico" ? [51, 21, 47, 11.4] : [65, 30, 58, 23];
  const cx = w / 2,
    cy = d / 2,
    z = t + (o.postHeight ?? 5);
  const view = [
    cx - bw / 2,
    cy - bd / 2,
    z,
    cx + bw / 2,
    cy + bd / 2,
    z + height,
  ];
  const base = {
    add: [
      [0, 0, 0, w, d, t],
      [0, 0, t, w, t, h],
      [0, d - t, t, w, d, h],
      [0, t, t, t, d - t, h],
      [w - t, t, t, w, d - t, h],
    ],
    cut: [],
  };
  const cover = { add: [[0, 0, 0, w, d, t]], cut: [] };
  const posts = [],
    vents = [],
    faces = [];
  const inside = (b) =>
    b[0] >= t + gap &&
    b[1] >= t + gap &&
    b[3] <= w - t - gap &&
    b[4] <= d - t - gap;
  const overlap = (a, b, margin = 0) =>
    a[0] < b[3] + margin &&
    b[0] < a[3] + margin &&
    a[1] < b[4] + margin &&
    b[1] < a[4] + margin;
  guard(
    inside(view) && view[5] + gap <= h,
    "Плата или компоненты не помещаются",
    "Board or components do not fit",
  );
  for (const x of [cx - dx / 2, cx + dx / 2])
    for (const y of [cy - dy / 2, cy + dy / 2]) {
      const post = [x - 2.5, y - 2.5, t, x + 2.5, y + 2.5, z];
      guard(inside(post), "Стойка у стенки", "Post too close to wall");
      posts.push(post);
      base.add.push(post);
      base.cut.push([x - 0.85, y - 0.85, t, x + 0.85, y + 0.85, z]);
    }
  const mounting = [];
  if (lid === "screw") {
    for (const x of [t + 3, w - t - 3])
      for (const y of [t + 3, d - t - 3]) {
        const post = [x - 3, y - 3, t, x + 3, y + 3, h];
        guard(
          !overlap(post, view, gap) &&
            !posts.some((p) => overlap(post, p, min)),
          "Крепление пересекает плату",
          "Lid post intersects board",
        );
        posts.push(post);
        base.add.push(post);
        base.cut.push([x - 1, y - 1, h - 10, x + 1, y + 1, h]);
        mounting.push([x - 1.35, y - 1.35, 0, x + 1.35, y + 1.35, t]);
      }
    cover.cut.push(...mounting);
  } else {
    const clip = Math.max(min, 1.2),
      flex = 0.3;
    for (const right of [false, true]) {
      const side = (a, b, z0, z1) => [
        right ? w - b : a,
        cy - 5,
        z0,
        right ? w - a : b,
        cy + 5,
        z1,
      ];
      // Two spring tabs with a 0.3 mm running gap and a 0.7 mm hook.
      cover.add.push(
        side(-clip - flex, 0, 0, t),
        side(-clip - flex, -flex, -10, 0),
        side(-flex, 0.4, -10, -8),
      );
      base.cut.push(side(0, 0.6, h - 10.3, h - 7.7));
    }
    guard(
      t - 0.6 >= min,
      "Увеличьте стенку под защёлки",
      "Increase wall for clips",
    );
  }
  if (windowW || windowD) {
    guard(windowW > 0 && windowD > 0, "Размер окна", "Window dimensions");
    const aperture = [
      cx - windowW / 2 - gap,
      cy - windowD / 2 - gap,
      0,
      cx + windowW / 2 + gap,
      cy + windowD / 2 + gap,
      t,
    ];
    guard(
      inside(aperture) && !mounting.some((p) => overlap(p, aperture, min)),
      "Окно за пределами крышки или у винта",
      "Window outside lid or near a screw",
    );
    cover.cut.push(aperture);
  }
  for (const [offset, width, depth] of ports) {
    const x = cx + offset,
      v = z + 2;
    const rect = [
      x - width / 2 - gap,
      0,
      v - depth / 2 - gap,
      x + width / 2 + gap,
      t,
      v + depth / 2 + gap,
    ];
    guard(
      Number.isFinite(offset) &&
        rect[0] >= t + min &&
        rect[3] <= w - t - min &&
        rect[2] >= t + min &&
        rect[5] <= h - min &&
        !faces.some((p) => overlap(p, rect, min)) &&
        !posts.some((p) => overlap(p, rect, min)),
      "Вырез у стойки, края или другого разъёма",
      "Cutout near post, edge or another port",
    );
    faces.push(rect);
    base.cut.push(rect);
  }
  if (vent != null) {
    guard(
      Number.isFinite(vent) && Math.abs(vent) <= 90,
      "Сдвиг вентиляции",
      "Vent offset",
    );
    for (let i = -3; i <= 3; i++)
      for (const j of [-1, 1]) {
        const x = cx + 6 * i + vent,
          y = cy + 4 * j;
        const slot = [x - 1.5, y - 2.5, 0, x + 1.5, y + 2.5, t];
        guard(
          inside(slot) && !posts.some((p) => overlap(slot, p, min)),
          "Вентиляция пересекает стойку или стенку",
          "Vent crosses a post or wall",
        );
        vents.push(slot);
        base.cut.push(slot);
      }
  }
  return { base, cover, view, vents, faces, posts };
}
function frontPanelSVG(o, model) {
  const { w, h } = o;
  const fmt = (x) => +x.toFixed(2);
  const shapes = model.faces
    .map(
      ([a, , z, x, , top]) =>
        `<rect x="${fmt(a)}" y="${fmt(h - top)}" width="${fmt(x - a)}" height="${fmt(top - z)}"/>`,
    )
    .join("");
  const labels = model.faces
    .map(
      ([a, , z, x, , top], i) =>
        `<text x="0" y="${h + 8 + i * 4}">#${i + 1} · X ${fmt(a)} Y ${fmt(h - top)} · ${fmt(x - a)} × ${fmt(top - z)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -8 ${w + 8} ${h + 32}" width="${w + 8}mm" height="${h + 32}mm"><g stroke="#101e27" stroke-width=".12" fill="none"><rect width="${w}" height="${h}"/>${shapes}</g><g font-size="2.6" font-family="sans-serif"><text y="-3">${w} × ${h} mm · 1:1</text>${labels}</g></svg>`;
}
function casePreview(canvas, model, o) {
  const ctx = canvas.getContext("2d");
  const angle = (o.yaw * Math.PI) / 180;
  const s = Math.min(
    460 / Math.hypot(o.w, o.d),
    215 / (Math.hypot(o.w, o.d) * 0.56 + o.h + o.t + o.lift),
  );
  const project = ([x, y, z]) => {
    x -= o.w / 2;
    y -= o.d / 2;
    z -= (o.h + o.t + o.lift) / 2;
    const b = x * Math.sin(angle) + y * Math.cos(angle);
    return [
      260 + s * (x * Math.cos(angle) - y * Math.sin(angle)),
      131 - s * (0.56 * b + 0.83 * z),
      0.83 * b - 0.56 * z,
    ];
  };
  ctx.fillStyle = "#0d283b";
  ctx.fillRect(0, 0, 520, 260);
  const shapes = [];
  function box(b, color) {
    const vertices = Array.from({ length: 8 }, (_, i) =>
      project([b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]]),
    );
    for (const ids of [
      [0, 1, 3, 2],
      [4, 5, 7, 6],
      [0, 4, 5, 1],
      [1, 5, 7, 3],
      [2, 6, 7, 3],
      [0, 4, 6, 2],
    ]) {
      const pts = ids.map((i) => vertices[i]);
      shapes.push({ pts, color, z: pts.reduce((n, p) => n + p[2], 0) });
    }
  }
  model.base.add.forEach((b, i) =>
    box(
      b,
      i < 5 ? "#6995b94a" : model.blocked?.[i - 5] ? "#ff4242" : "#f7b145ca",
    ),
  );
  if (o.stage >= 1) box(model.view, "#36b99779");
  if (o.stage >= 2)
    for (const [x, y, , , , z] of model.posts.slice(0, 4))
      box([x + 1, y + 1, z + o.pcb, x + 4, y + 4, z + o.pcb + 1], "#ceecf9");
  if (o.stage >= 3 && o.windowW)
    box(
      [
        (o.w - o.windowW) / 2,
        (o.d - o.windowD) / 2,
        o.h - 1,
        (o.w + o.windowW) / 2,
        (o.d + o.windowD) / 2,
        o.h,
      ],
      "#34e3ff",
    );
  [...model.faces, ...model.vents].forEach((b) => box(b, "#0d243dcc"));
  function raise(b) {
    return b.map((k, i) => (i % 3 === 2 ? k + o.h + o.lift : k));
  }
  if (o.stage === 4) model.cover.add.forEach((b) => box(raise(b), "#daf9ff21"));
  if (o.stage === 4) model.cover.cut.forEach((b) => box(raise(b), "#10192753"));
  shapes
    .sort((a, b) => b.z - a.z)
    .forEach(({ pts, color }) => {
      ctx.beginPath();
      for (const [x, y] of pts) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = "#bedbe182";
      ctx.stroke();
    });
}
function caseDesigner(name) {
  const prefix = name === "Lab" ? "case" : "dim";
  const dims = ["W", "D", "H", "T"].map(
    (k) => qs("#" + prefix + k).valueAsNumber,
  );
  const field = (label, id, v) =>
    `<label>${label}<input type="number" step="0.1" id="mk${id}" value="${v}"></label>`;
  const ports = [
    ["USB", -20, 11, 6],
    ["DC", 0, 10, 10],
    ["SD", 20, 15, 4],
  ];
  popup(
    tr("Корпус · мм", "Enclosure · mm"),
    `<div class="experiment" id="fabricator">
  <canvas id="caseView" width="520" height="260"></canvas>
  <output aria-live="polite" id="caseFit"></output>
  <div class="dual"><label>↻<input type="range" min="-180" max="180" value="32" id="mkYaw"></label>
  <label>↕<input type="range" min="0" max="60" value="15" id="mkLift"></label></div>
  <div class="dual">${["W", "D", "H", "T"].map((k, i) => field(k, k, dims[i])).join("")}
  ${field(tr("Сопло", "Nozzle"), "Nozzle", 0.4)}${field(tr("Допуск на сторону", "Clearance per edge"), "Gap", 0.3)}
  ${field(tr("Высота с платой", "Assembly height"), "Height", 10)}
  <label>PCB<select id="mkBoard"><option value="pico">Pico 51×21</option><option value="zero">Pi Zero 65×30</option></select></label>
  <label>${tr("Крышка", "Lid")}<select id="mkLid"><option value="screw">${tr("Винты", "Screws")}</option><option value="clip">${tr("Защёлки", "Clips")}</option></select></label></div>
  <details><summary>${tr("Окно и вырезы", "Window and openings")}</summary>
  <label>${tr("Экран", "Display")}<select id="mkDisplay"><option value="0">—</option><option value="1">SSD1306</option><option value="2">ST7789</option></select></label>
  <div class="dual">${field("W", "ScreenW", 0)}${field("D", "ScreenD", 0)}</div>
  <p>${tr("Фасад. X от центра. Разъёмы подключаются через кабель.", "Front. X relative to centre. Cable-mounted connectors.")}</p>
  ${ports.map(([k, x, w, h]) => `<div class="dual"><label><input id="enable${k}" type="checkbox">${k} · ${w}×${h}</label>${field("X", k, x)}</div>`).join("")}
  <div class="dual"><label><input id="mkVents" type="checkbox">${tr("Вентиляция", "Vents")}</label>${field("X", "Vent", 0)}</div>
  </details>
  ${Print07.html(field)}
  <p>${tr("Проверяйте шаблон по плате. Квадратные пилотные отверстия. Уточните посадку и упругость тестовой печатью.", "Verify template against your PCB. Square pilot holes. Test fit and clip flexibility with a trial print.")}</p>
  <div class="wrap">${button("baseSTL", tr("Лоток", "Tray") + " STL")}${button("lidSTL", tr("Крышка", "Lid") + " STL")}${button("panelSVG", tr("Фасад", "Front") + " SVG")}</div></div>`,
  );
  const value = (k) => qs("#mk" + k).valueAsNumber;
  const message = qs("#caseFit");
  const exports = ["baseSTL", "lidSTL", "panelSVG"];
  const printOutput = Print07.init(refresh);
  if (studioShell) {
    const flow = currentDraft().p,
      board = Graph.boards[flow.board];
    const screen = flow.nodes.some((n) => n.type === "oled")
      ? 1
      : flow.nodes.some((n) => n.type === "tft")
        ? 2
        : 0;
    const canFit = flow.board === "pico";
    message.insertAdjacentHTML(
      "afterend",
      `<details><summary>Flow · ${esc(board.label)}</summary>
    <p>${canFit ? "Pico 51 × 21 мм · стойки по прямоугольнику 47 × 11,4 мм. Проверьте USB и вырез дисплея." : "У платы нет проверенного шаблона стоек. Снимите размеры перед проектированием."} ${["", "SSD1306", "ST7789"][screen]}</p>
    ${canFit ? button("matchPCB07", "Применить Pico и выбор дисплея") : ""}</details>`,
    );
    bind("#matchPCB07", () => {
      qs("#mkBoard").value = "pico";
      qs("#mkDisplay").value = screen;
      qs("#mkDisplay").dispatchEvent(new Event("change", { bubbles: true }));
      refresh();
    });
  }
  function refresh() {
    const o = {
      w: value("W"),
      d: value("D"),
      h: value("H"),
      t: value("T"),
      nozzle: value("Nozzle"),
      gap: value("Gap"),
      height: value("Height"),
      postHeight: value("Post"),
      pcb: value("PCB"),
      tool: value("Tool"),
      cable: value("Cable"),
      radius: value("Radius"),
      labels: qs("#mark07").checked,
      stroke: value("Stroke"),
      stage: qs("#stage07").selectedIndex,
      portNames: ports
        .filter(([k]) => qs("#enable" + k).checked)
        .map(([k]) => k),
      board: qs("#mkBoard").value,
      lid: qs("#mkLid").value,
      yaw: value("Yaw"),
      lift: value("Lift"),
      windowW: value("ScreenW"),
      windowD: value("ScreenD"),
      vent: qs("#mkVents").checked ? value("Vent") : null,
      ports: ports
        .filter(([k]) => qs("#enable" + k).checked)
        .map(([k, , w, h]) => [value(k), w, h]),
    };
    const minimum = " · T ≥ " + StudioAccess.unit(2 * o.nozzle, "mm", 2);
    try {
      if (!Number.isFinite(o.cable)) throw Error("Ø");
      if (o.cable) o.ports.push([value("Entry"), o.cable, o.cable]);
      const model = Print07.features(o, enclosure(o));
      Print07.section(o, model);
      qs("#mass07").disabled = false;
      qs("#mass07").onclick = printOutput(model.base);
      casePreview(qs("#caseView"), model, o);
      message.textContent =
        "✓ " +
        tr("Внутри", "Interior") +
        " · " +
        [o.w - 2 * o.t, o.d - 2 * o.t, o.h - o.t]
          .map((x) => StudioAccess.number(x))
          .join(" × ") +
        minimum;
      message.dataset.fault = false;
      exports.forEach((id, i) => {
        const el = qs("#" + id);
        el.disabled = false;
        el.onclick = () =>
          i === 2
            ? download("panel.svg", frontPanelSVG(o, model))
            : printOutput(
                i ? model.cover : model.base,
                i ? "cover.stl" : "tray.stl",
              )();
      });
    } catch (err) {
      message.dataset.fault = true;
      message.textContent = "× " + err.message + minimum;
      qs("#mass07").disabled = true;
      exports.forEach((id) => (qs("#" + id).disabled = true));
    }
  }
  qs("#mkDisplay").onchange = (e) => {
    const [w, d] = [
      [0, 0],
      [22, 11],
      [49, 37],
    ][e.target.selectedIndex];
    qs("#mkScreenW").value = w;
    qs("#mkScreenD").value = d;
    refresh();
  };
  qs("#fabricator").oninput = () => {
    message.dataset.unsaved = "true";
    refresh();
  };
  refresh();
}
// Serialize only pure predicates, without project code, actions or device credentials.
function flowConditions(project, fields) {
  const result = [];
  for (const root of project.nodes) {
    if (
      !["both", "either", "not", "threshold", "pass"].includes(root.type) &&
      !fields.has(root.id)
    )
      continue;
    let budget = 64;
    function tree(n) {
      if (!n || --budget < 0) throw Error();
      if (fields.has(n.id)) return ["field", fields.get(n.id)];
      const child = (i) =>
        tree(
          project.nodes.find(
            (m) =>
              m.id ===
              project.edges.find(([, to, p]) => to === n.id && p === i)?.[0],
          ),
        );
      if (n.type === "threshold") return ["gte", child(0), n.value];
      if (n.type === "both" || n.type === "either")
        return [n.type, child(0), child(1)];
      if (n.type === "not") return ["not", child(0)];
      if (n.type === "pass") return child(0);
      throw Error();
    }
    try {
      result.push({ id: root.id, type: root.type, expr: tree(root) });
    } catch {
      // Stateful or incomplete branches cannot be evaluated from one event.
    }
  }
  return result.reverse();
}

function voltmeter() {
  const status = qs("#voltageStatus"),
    toggle = qs("#voltageUSB");
  let job, lastReading;
  const prior = finish;
  function stop() {
    const old = job;
    job = null;
    old?.reader?.cancel().catch(() => {});
    clearTimeout(lastReading);
    toggle.textContent = "USB";
    status.textContent = "—";
  }
  finish = () => {
    stop();
    prior();
  };
  toggle.onclick = async () => {
    if (job) return stop();
    if (!navigator.serial)
      return toast(tr("Web Serial недоступен", "No Web Serial"));
    let port,
      release,
      opened = false;
    const active = (job = {});
    toggle.textContent = "■";
    status.textContent = "…";
    const baudRate = +qs("#voltageRate").value;
    try {
      port = await navigator.serial.requestPort();
      if (job !== active) return;
      release = claimStudioPort(port);
      await port.open({ baudRate });
      opened = true;
      if (job !== active) return;
      const reader = (active.reader = port.readable.getReader());
      let partial = "";
      const decoder = new TextDecoder();
      while (active === job) {
        const { value, done } = await reader.read();
        if (done || active !== job) break;
        const lines = (partial + decoder.decode(value, { stream: true })).split(
          "\n",
        );
        partial = lines.pop();
        if (partial.length > 64) partial = "INVALID";
        for (const line of lines) {
          const match = /^(?:V\s*=\s*)?(\d{1,2}(?:[.,]\d{1,5})?)\s*V?$/i.exec(
            line.trim(),
          );
          if (!match) continue;
          const v = Number(match[1].replace(",", "."));
          status.textContent =
            v.toFixed(3) +
            " V · " +
            (v < 4.75
              ? tr("⚠ Просадка", "⚠ Voltage sag")
              : v > 5.25
                ? tr("⚠ Выше 5,25 В", "⚠ Above 5.25 V")
                : "✓");
          clearTimeout(lastReading);
          lastReading = setTimeout(
            () =>
              (status.textContent = tr("Нет новых показаний", "Stale reading")),
            5000,
          );
        }
      }
    } catch (err) {
      if (active === job) toast(portHelp(err));
    } finally {
      active.reader?.releaseLock();
      active.reader = null;
      if (active === job) stop();
      if (opened) await port.close().catch(() => {});
      release?.();
    }
  };
}
