// Temporary lab views keep their source in memory, scoped to this visit.
const Connect07 = (() => {
  let selected;
  function select(record) {
    if (!LabKit.validRecord(record)) return toast("FPV · повреждённая запись");
    selected = {
      record: structuredClone(record),
      owner: profile,
      guest: guestStore,
    };
    location.hash = "Lab/flight";
  }
  const events = () =>
    get("events07", []).filter(
      (x) => Number.isFinite(x?.at) && typeof x.text === "string",
    );
  function event(type, note = "") {
    const list = events(),
      at = Math.max(Date.now(), (list[0]?.at ?? 0) + 1);
    if (type !== "note" && list[0]?.type === type && at - list[0].at < 1200)
      return;
    const text = {
      draft: "Правка Flow",
      weather: "Измерение",
      cases: "Корпус",
      program: "Маршрут",
      flight: "Запись FPV",
      sim: "Симуляция",
      note: "Заметка",
    }[type];
    if (text)
      write(
        localKey("events07"),
        [{ type, text: text + (note ? " · " + note : ""), at }, ...list].slice(
          0,
          160,
        ),
      );
  }
  const fmt = (n) => StudioAccess.number(n, 2);
  function signal(p, value, t = 0) {
    const m = { [p.nodes[0].id]: { pressed: !!value, level: value } };
    Graph.run(p, m, t);
    return m[p.nodes.at(-1).id].y;
  }
  function graph(rows, labels) {
    const panel = qs("#plots07"),
      last = rows.length - 1,
      span = rows[last][0] || 1;
    const fields = labels.map(([name, unit], i) => {
      const values = rows.map((r) => r[i + 1]),
        min = Math.min(...values),
        max = Math.max(...values);
      const points = rows
        .map(
          (r, j) =>
            ((r[0] / span) * 800).toFixed(1) +
            "," +
            (66 - (62 * (values[j] - min)) / (max - min || 1)).toFixed(1),
        )
        .join(" ");
      return { name, unit, min, max, points };
    });
    panel.innerHTML = `<div class="channels07">${fields
      .map(
        (
          { name, unit, min, max, points },
          i,
        ) => `<div><label><input type=checkbox checked data-oled07="${i}">${name} · ${unit}</label><b id="read07${i}"></b><small>${fmt(min)} … ${fmt(max)}</small>
 <svg viewBox="0 0 800 70" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/><line y2="70" stroke="currentColor" stroke-width="3"/></svg></div>`,
      )
      .join("")}</div>
 <label>Время <input id="time07" type=range min=0 max="${last}" value="0"></label>
 <label>Начало диапазона <input id="from07" type=range min=0 max="${last}" value="0"></label>
 <output id="stats07" aria-live=polite></output><div class="wrap"><canvas width="128" height="64" id="display07" aria-label="OLED 128×64"></canvas>
 ${button("plotCSV", "CSV")}${button("panel07", "Сохранить экран PNG")}</div>`;
    const led = Graph.make("dev", ["button", "led"]);
    function update() {
      const a = +qs("#from07").value,
        b = +qs("#time07").value,
        start = Math.min(a, b),
        end = Math.max(a, b),
        r = rows[b],
        slice = rows.slice(start, end + 1);
      const canvas = qs("#display07"),
        g = canvas.getContext("2d");
      g.fillStyle = "#102735";
      g.fillRect(0, 0, 128, 64);
      g.fillStyle = "#99f5d2";
      g.font = "10px monospace";
      let y = 10;
      const summaries = fields.map(({ name, unit, min, max }, i) => {
        const v = r[i + 1],
          peak = slice.reduce((x, y) => (x[i + 1] >= y[i + 1] ? x : y));
        qs("#read07" + i).textContent = fmt(v) + " " + unit;
        const line = all("#plots07 line")[i];
        for (const k of ["x1", "x2"]) line.setAttribute(k, (800 * r[0]) / span);
        if (all("[data-oled07]")[i].checked) {
          g.fillText(name + " " + fmt(v) + " " + unit, 1, y, 125);
          g.fillRect(1, y + 3, (126 * (v - min)) / (max - min || 1), 3);
          y += 21;
        }
        const direction = Math.sign(slice.at(-1)[i + 1] - slice[0][i + 1]);
        return (
          name +
          " · пик " +
          fmt(peak[i + 1]) +
          " " +
          unit +
          " на " +
          fmt(peak[0]) +
          " с · " +
          ["снижение", "без изменения", "рост"][direction + 1]
        );
      });
      const gaps = slice.filter(
        (x, i) => i && x[0] - slice[i - 1][0] > 0.151,
      ).length;
      const on = signal(led, +(b > 0 && r[4] > rows[b - 1][4]), r[0] * 1000);
      qs("#stats07").textContent =
        fmt(r[0]) +
        " с · ворота " +
        r[4] +
        " · Flow LED " +
        (on ? "● ON" : "○ OFF") +
        " · интервалов > 150 мс в диапазоне · " +
        gaps +
        "\n" +
        summaries.join("\n");
    }
    panel.oninput = update;
    update();
    bind("#plotCSV", () =>
      download(
        "flight.csv",
        "s,height_m,speed_m_s,battery_pct,gate\n" +
          rows.map((r) => r.join(",")).join("\n"),
      ),
    );
    bind("#panel07", () =>
      qs("#display07").toBlob((blob) => download("display.png", blob)),
    );
  }
  function lab(action) {
    const records = fpvGet("records", []).filter(LabKit.validRecord);
    if (
      action === "flight" &&
      selected?.owner === profile &&
      selected.guest === guestStore
    )
      records.unshift(selected.record);
    selected = null;
    qs(".tiles").insertAdjacentHTML(
      "beforebegin",
      `<section id="bridge07" class="studio07 cardBox">
 <div class="wrap"><h2>${tr("Совместные опыты", "Linked experiments")}</h2><select id="pickFlight07" aria-label="FPV"></select>${button("room07", "Flow · Комната")}${button("log07", "Журнал")}${button("weather07", "Климат CSV")}</div>
 <div id="plots07"></div></section>`,
    );
    const pick = qs("#pickFlight07");
    pick.add(new Option(tr("Телеметрия FPV", "FPV telemetry"), ""));
    records.forEach((r, i) =>
      pick.add(
        new Option(
          i + 1 + " · " + r.course.name + " · " + fmt(r.time) + " s",
          String(i),
        ),
      ),
    );
    pick.onchange = () => {
      if (!pick.value) {
        qs("#plots07").replaceChildren();
        return;
      }
      const r = records[+pick.value];
      event("flight", String(r.course.name).slice(0, 64));
      graph(
        r.frames.map((f) => [f[0], f[2], f[8], 100 * f[9], f[10]]),
        [
          ["Высота", "м"],
          ["Скорость", "м/с"],
          ["Заряд", "%"],
        ],
      );
    };
    if (action === "flight" && records.length) {
      pick.value = "0";
      pick.onchange();
    }
    bind("#room07", room);
    bind("#log07", log);
    bind("#weather07", climate);
  }
  function room() {
    popup(
      "Flow · Виртуальная комната",
      `<p>Датчик света → порог 500 → инвертор → LED. Виртуальная схема без подключения платы.</p><div id="scene07"><div>◒</div><b>☀</b></div><label>Датчик ADC<input id="light07" type=range min=0 max=1023 value=200></label><output id="lightReading" aria-live=polite></output>${button("roomEdit", "Открыть схему в Flow")}`,
    );
    const p = Graph.make("dev", ["analog", "threshold", "not", "led"]);
    const input = qs("#light07");
    input.oninput = () => {
      const n = +input.value,
        on = signal(p, n);
      qs("#scene07").style.background = "hsl(205 40% " + (20 + n / 20) + "%)";
      qs("#scene07 b").style.opacity = on ? "1" : "0.12";
      qs("#lightReading").textContent = n + " · LED " + (on ? "ON" : "OFF");
    };
    input.oninput();
    event("sim", "ADC → LED");
    bind("#roomEdit", () => {
      dismiss();
      openProject(p, "Комната");
    });
  }
  function log(at) {
    popup(
      "Журнал проекта",
      `<div class="wrap"><input id="note07" maxlength=180 placeholder="Заметка к последнему событию">${button("write07", "Добавить")}</div><ol id="list07"></ol>`,
    );
    const render = () =>
      (qs("#list07").innerHTML = events()
        .map(
          (e) =>
            "<li>" +
            (e.at === at ? '<mark tabindex="-1" id="targetEvent07">' : "") +
            esc(new Date(e.at).toLocaleString() + " · " + e.text) +
            (e.at === at ? "</mark>" : "") +
            "</li>",
        )
        .join(""));
    bind("#write07", () => {
      const n = qs("#note07");
      if (n.value.trim()) {
        event("note", n.value.trim());
        n.value = "";
        render();
      }
    });
    render();
    if (typeof at === "number") {
      const target = qs("#targetEvent07");
      if (target) target.focus();
      else
        qs("#list07").insertAdjacentHTML(
          "beforebegin",
          "<p>" +
            tr(
              "Запись удалена или отсутствует в этом профиле.",
              "Event unavailable in this profile.",
            ) +
            "</p>",
        );
    }
  }
  function climate() {
    popup(
      "Климат · лабораторная запись",
      `<p>CSV с заголовком s,C,wind_m_s. Шкала в секундах, температура °C, ветер м/с. Пустая ячейка означает пропуск.</p><input type=file id="climateCSV" accept=".csv"><input id="climateTime" type=range min=0 max=0 value=0 aria-label="Время"><output id="climateReading" aria-live=polite></output>${button("playWeather", "Пуск / пауза")}`,
    );
    let data = [],
      timer,
      idx = 0;
    const out = qs("#climateReading"),
      slider = qs("#climateTime"),
      stop = () => {
        clearTimeout(timer);
        timer = undefined;
      };
    function draw() {
      const [s, t, w] = data[idx];
      slider.value = idx;
      out.textContent =
        s + " с · " + (t || "пропуск") + " °C · " + (w || "пропуск") + " м/с";
      out.style.borderLeft =
        4 + Math.max(0, Math.min(120, +w)) + "px solid var(--teal)";
    }
    slider.oninput = () => {
      stop();
      idx = +slider.value;
      if (data.length) draw();
    };
    function play() {
      draw();
      if (idx + 1 < data.length)
        timer = setTimeout(
          () => {
            idx++;
            play();
          },
          1000 * (data[idx + 1][0] - data[idx][0]),
        );
      else stop();
    }
    bind("#playWeather", () => {
      if (timer) stop();
      else if (data.length) {
        if (idx === data.length - 1) idx = 0;
        play();
      }
    });
    qs("#modal").addEventListener("close", stop, { once: true });
    qs("#climateCSV").onchange = async (e) => {
      stop();
      data = [];
      const file = e.target.files[0];
      if (!file || file.size > 1e6) {
        out.textContent = "CSV ≤ 1 MB";
        return;
      }
      const [header, ...lines] = (await file.text()).trim().split(/\r?\n/),
        rows = lines.map((x) => x.split(","));
      if (
        header !== "s,C,wind_m_s" ||
        !rows.length ||
        rows.some(
          (a, i) =>
            a.length !== 3 ||
            !a[0] ||
            a.some((x) => !Number.isFinite(+x)) ||
            +a[0] < 0 ||
            +a[0] > 86400 ||
            (i && +a[0] <= +rows[i - 1][0]),
        )
      ) {
        out.textContent = "Проверьте CSV и порядок времени";
        return;
      }
      data = rows;
      slider.max = rows.length - 1;
      idx = 0;
      draw();
    };
  }
  return { select, lab, event, events, signal, log };
})();
