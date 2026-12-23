const localService = () =>
  (!document.body.classList.contains("studio") ||
    document.body.hasAttribute("data-arena")) &&
  location.protocol === "http:" &&
  ["127.0.0.1", "localhost"].includes(location.hostname);
async function callLab(path, input) {
  if (
    studioShell &&
    ["/compile", "/accessory", "/compile-symbols"].includes(path)
  )
    return Studio07.job("Arduino · " + path.slice(1), (stage) =>
      sendToLab(path, input, stage),
    );
  return sendToLab(path, input);
}
async function sendToLab(path, input, stage = () => {}) {
  stage(tr("Проверка сервера", "Checking server"));
  if (!localService())
    throw Error(
      tr(
        "Запустите node tools/serve.cjs и откройте локальную мастерскую",
        "Start node tools/serve.cjs and open localhost",
      ),
    );
  stage(tr("Ожидание сборки", "Waiting for build"));
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  stage(tr("Чтение результата", "Reading result"));
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "HTTP " + r.status);
  return result;
}
function diagnosis(log) {
  return (
    (/No such file|not found|not installed|не найден/i.test(log)
      ? tr(
          "Проверьте arduino-cli, пакет платы и библиотеки.",
          "Check CLI, board core and libraries.",
        )
      : /overflow|too large|not fit/i.test(log)
        ? tr(
            "Не хватает памяти. Уменьшите буферы и число дисплеев.",
            "Reduce buffers and displays.",
          )
        : tr(
            "Проверьте профиль платы и версии библиотек.",
            "Check board and library versions.",
          )) +
    "\n" +
    log
  );
}
const claimedPorts = new WeakSet();
function claimStudioPort(port) {
  if (claimedPorts.has(port))
    throw Error(
      tr(
        "Порт занят. Остановите UART или другое подключение.",
        "Port busy. Stop UART or another connection.",
      ),
    );
  claimedPorts.add(port);
  let released = false;
  return () => {
    if (!released) claimedPorts.delete(port);
    released = true;
  };
}
function portHelp(e) {
  return (
    (/NotFound|Security|NotAllowed/.test(e.name)
      ? tr(
          "Выберите устройство и разрешите доступ в настройках сайта.",
          "Select a device and allow access in site settings.",
        )
      : tr(
          "Проверьте кабель и закройте монитор порта в других программах.",
          "Check the cable and close other serial monitors.",
        )) +
    " " +
    e.message
  );
}
const chipMap = {
  dev: "ESP32",
  s3: "ESP32-S3",
  s2: "ESP32-S2",
  c3: "ESP32-C3",
  c6: "ESP32-C6",
};
async function flash(board, data, report, romChecksum) {
  const owner = profile,
    at = Date.now();
  let result = "cancel";
  try {
    if (await flashPort(board, data, report, romChecksum))
      result = romChecksum ? "verified" : "write complete";
  } catch (e) {
    result = "error · " + e.message;
    throw Error(portHelp(e));
  } finally {
    if (owner === profile) {
      const history = engineeringData().flashes;
      saveEngineering({
        flashes: [
          { board, at, result, ms: Date.now() - at, bytes: data.length },
          ...(Array.isArray(history) ? history : []),
        ].slice(0, 30),
      });
    }
  }
}
async function flashPort(board, data, report, romChecksum) {
  if (!navigator.serial) throw Error("Web Serial · Chrome / Edge (desktop)");
  const port = await navigator.serial.requestPort(),
    transport = new LabKit.Transport(port);
  const loader = new LabKit.ESPLoader({
    transport,
    baudrate: 115200,
    terminal: { clean() {}, write() {}, writeLine: report },
  });
  const release = claimStudioPort(port);
  try {
    if (!(await FlowUSB.identify(port))) return;
    await loader.main();
    if (loader.chip.CHIP_NAME !== chipMap[board])
      throw Error("Chip mismatch · " + loader.chip.CHIP_NAME);
    const size = await loader.detectFlashSize();
    if (!size || loader.flashSizeBytes(size) < data.length)
      throw Error("Flash " + (size || "?") + " · " + data.length + " B");
    if (
      !(await reviewPartitions(
        loader,
        data,
        loader.flashSizeBytes(size),
        report,
      ))
    )
      return;
    if (
      !confirm(
        tr(
          "Записать полную прошивку с адреса 0? Существующие данные могут быть потеряны. Отключите приводы.",
          "Write full firmware at address 0? Existing data may be lost. Disconnect actuators.",
        ) +
          " " +
          loader.chip.CHIP_NAME +
          " · " +
          size +
          " · " +
          data.length +
          " B",
      )
    )
      return;
    await loader.writeFlash({
      fileArray: [{ data, address: 0 }],
      flashMode: "keep",
      flashSize: "keep",
      flashFreq: "keep",
      compress: true,
      eraseAll: false,
      calculateMD5Hash: romChecksum ? () => romChecksum : undefined,
      reportProgress: (_, n, total) => report(n + " / " + total),
    });
    await loader.after();
    report(
      tr("Запись завершена. Проверьте запуск.", "Write finished. Verify boot."),
    );
    return true;
  } finally {
    try {
      await transport.disconnect();
    } finally {
      release();
    }
  }
}
function usbPanel(el, p, versionChange) {
  const b = Graph.boards[p.board];
  el.innerHTML = `<div class="wiring"><h2>${b.label}</h2><p>${!b.fqbn ? tr("Только экспорт .ino", "Export .ino only") : localService() ? b.fqbn : tr("Для сборки запустите node tools/serve.cjs и откройте http://127.0.0.1:8790", "For builds run node tools/serve.cjs and open http://127.0.0.1:8790")}</p><div class="wrap">${b.fqbn && localService() ? button("build", tr("Собрать", "Build"), "primary") : ""}<span id="built"></span>${button("serial", "UART · 115200")}</div><canvas width="640" height="128" id="scope" style="max-width:100%"></canvas><details class="eng"><summary>UART · ${tr("Настройки и журнал", "Settings and log")}</summary>
    <div class="wrap"><select aria-label="Baud" id="baud">${["auto", 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].map((v) => "<option>" + v + "</option>").join("")}</select>
    <input id="serialLabel" maxlength="32" placeholder="${tr("Метка экземпляра", "Device label")}" aria-label="UART ID" list="serialLabels">
    <datalist id="serialLabels">${Object.keys(engineeringData().baud ?? {})
      .filter((k) => k.startsWith(p.board + ":") && k.includes("/"))
      .map(
        (k) => `<option value="${esc(k.slice(k.indexOf("/") + 1))}"></option>`,
      )
      .join("")}</datalist>
    <input type="search" aria-label="Filter" id="uartFilter" placeholder="Filter">
    ${button("uartStart", "[")}${button("uartEnd", "]")}${button("uartSave", "UART.txt")}</div><p id="uartInfo"></p>
    <pre id="flashLog"></pre></details>
    <label><input type="checkbox" id="reportVersion" ${p.reportVersion ? "checked" : ""}> ${tr("Печатать версию при запуске", "Print version at boot")} · ${Graph.programId(p)}</label>
    ${FlowUSB.buttons(!!b.fqbn && localService())}
    ${button("settingsCopy", tr("До обновления", "Before update"))}
    ${button("compareCode", tr("Изменения C++", "C++ diff"))}<div id="sourceIssues"></div><pre role="status" id="log">Web Serial · Chromium Desktop</pre></div>`;
  qs("#reportVersion").onchange = (e) => versionChange(e.target.checked);
  const log = qs("#log"),
    built = qs("#built"),
    btn = qs("#build"),
    monitor = qs("#serial");
  const report = (s) => (log.textContent = String(s));
  const history = () => {
    const rows = engineeringData().flashes;
    if (Array.isArray(rows) && log.isConnected)
      qs("#flashLog").textContent = rows
        .filter(Boolean)
        .map(
          (x) =>
            StudioAccess.date(x.at) +
            " " +
            x.board +
            " " +
            x.result +
            " · " +
            x.ms +
            " ms · " +
            x.bytes +
            " B",
        )
        .join("\n");
  };
  history();
  const linesOfCode = Graph.compile(p).split("\n");
  bind("#compareCode", () => {
    const last = engineeringData().lastBuild;
    if (typeof last !== "string")
      return report(tr("Нет сборок", "No previous build"));
    const before = last.split("\n");
    report(
      Array.from(
        { length: Math.max(before.length, linesOfCode.length) },
        (_, i) =>
          linesOfCode[i] === before[i]
            ? ""
            : i +
              1 +
              " - " +
              (before[i] ?? "") +
              "\n" +
              (i + 1) +
              " + " +
              (linesOfCode[i] ?? ""),
      )
        .filter(Boolean)
        .join("\n") || "✓",
    );
  });
  const issue = qs("#sourceIssues");
  function diagnostics(msg) {
    const rows = [
      ...new Set(
        Array.from(msg.matchAll(/Flow\.ino:(\d+):/g), (m) => Number(m[1])),
      ),
    ];
    issue.innerHTML =
      rows
        .map(
          (i) => '<button data-line="' + i + '">Flow.ino · ' + i + "</button>",
        )
        .join("") +
      button(
        "retryBuild",
        tr("После установки повторить", "Retry after installing"),
      );
    for (const x of all("[data-line]"))
      x.onclick = () => {
        const i = Number(x.dataset.line);
        qs("#source").click();
        const edit = qs(".editor textarea");
        const start =
          linesOfCode.slice(0, i - 1).join("\n").length + (i > 1 ? 1 : 0);
        edit.focus();
        edit.setSelectionRange(
          start,
          start + (linesOfCode[i - 1] || "").length,
        );
        edit.scrollTop = Math.max(0, i * 21 - 120);
      };
    bind("#retryBuild", () => btn.click());
  }
  bind("#build", async () => {
    btn.disabled = true;
    built.innerHTML = "";
    const symbols = qs("#buildSymbols")?.checked;
    issue.replaceChildren();
    report(tr("Сборка…", "Compiling…"));
    try {
      const result = await callLab(
        symbols ? "/compile-symbols" : "/compile",
        p,
      );
      if (!btn.isConnected) return;
      const data = Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0));
      report(
        "Flash " +
          (result.memory.flash ?? "—") +
          " B · RAM " +
          (result.memory.ram ?? "—") +
          " B\n" +
          result.log,
      );
      saveEngineering({ lastBuild: result.manifest.code });
      FlowUSB.remember(p, result);
      refreshBuilds();
      const ota = result.manifest.ota;
      if (ota) {
        log.textContent +=
          "\nOTA · " +
          ota.slots
            .map(
              (x) =>
                x.name +
                " · " +
                (x.free < 0
                  ? tr("превышение ", "excess ") + -x.free
                  : "+" + x.free) +
                " B",
            )
            .join(" · ");
        if (!ota.ok) log.textContent += " · STOP";
      }
      built.innerHTML =
        button("imageFile", (result.ota ? "USB · " : "") + esc(result.file)) +
        button("manifestFile", "Build.json") +
        (result.ota ? button("otaFile", "OTA · app.bin") : "") +
        (chipMap[p.board]
          ? button("flash", tr("Прошить USB", "Flash USB"), "accent")
          : "");
      bind("#manifestFile", () =>
        download(
          "Build.json",
          JSON.stringify({ ...result.manifest, project: p }, null, 2),
        ),
      );
      bind("#otaFile", () =>
        download(
          "Flow.app.bin",
          Uint8Array.from(atob(result.ota), (c) => c.charCodeAt(0)),
        ),
      );
      bind("#imageFile", () => download(result.file, data));
      bind("#flash", async () => {
        built.inert = true;
        btn.disabled = monitor.disabled = true;
        try {
          await flash(p.board, data, report, result.romChecksum);
        } catch (e) {
          report(e.message);
        } finally {
          history();
          built.inert = false;
          btn.disabled = monitor.disabled = false;
        }
      });
    } catch (e) {
      report(diagnosis(e.message));
      if (btn.isConnected) diagnostics(e.message);
    } finally {
      btn.disabled = false;
    }
  });
  bind("#settingsCopy", () => {
    popup(
      tr("Сохранить настройки", "Back up settings"),
      `<section class="eng">
      <ol><li>${tr("Отключите приводы. Запустите UART и дождитесь ответа платы в формате MANGO SETTINGS и объекта JSON на одной строке.", "Disconnect actuators. Start UART and wait for a MANGO SETTINGS line containing a JSON object.")}</li>
      <li>${tr("Проверьте содержимое. Экспортируйте файл локально и храните его в защищённом месте.", "Review the contents. Export locally and store the file securely.")}</li>
      <li>${tr("Остановите UART. После прошивки восстановите параметры средствами устройства.", "Stop UART. After updating, restore settings using the device tools.")}</li></ol>
      <p>${tr("Прошивка должна сама передавать параметры. Автоматического чтения или записи памяти нет.", "Requires firmware that voluntarily reports settings. No automatic flash memory read or restore.")}</p>
      <pre id="settingsPreview"></pre>${button("inspectSettings", tr("Проверить ответ", "Check response"))}${button("saveSettings", "JSON")}</section>`,
    );
    const save = qs("#saveSettings"),
      preview = qs("#settingsPreview");
    const inspect = () => {
      save.disabled = true;
      try {
        const latest = entries
          .filter(([, line]) => line.startsWith("MANGO SETTINGS "))
          .at(-1)?.[1];
        if (!latest) throw Error(tr("Ответа нет", "No response"));
        const data = JSON.parse(latest.slice(15));
        if (!data || typeof data !== "object" || Array.isArray(data))
          throw Error("JSON");
        preview.textContent = JSON.stringify(
          { board: p.board, settings: data },
          null,
          2,
        );
        save.disabled = false;
      } catch (e) {
        preview.textContent = e.message;
      }
    };
    bind("#inspectSettings", inspect);
    save.onclick = () => download("Settings.json", preview.textContent);
    inspect();
  });
  const baud = qs("#baud"),
    serialLabel = qs("#serialLabel"),
    filter = qs("#uartFilter"),
    info = qs("#uartInfo");
  let entries = [],
    from = 0,
    to = Infinity,
    index = 0;
  const refreshBuilds = FlowUSB.init(
    p,
    () => entries.map((x) => x[1]).join("\n"),
    btn,
  );
  const filtered = () =>
    entries
      .filter(
        ([i, line]) =>
          i >= from &&
          i <= to &&
          line.toLowerCase().includes(filter.value.toLowerCase()),
      )
      .map(([, line]) => line)
      .join("\n");
  filter.oninput = () => report(filtered().slice(-5000));
  bind("#uartStart", () => {
    from = index;
    to = Infinity;
    info.textContent = "[" + from + "…";
  });
  bind("#uartEnd", () => {
    to = index - 1;
    info.textContent = "[" + from + "…" + to + "]";
  });
  bind("#uartSave", () => download("UART.txt", filtered()));
  let reader = null,
    closed = false;
  const stop = () => {
    closed = true;
    reader?.cancel().catch(() => {});
  };
  const watch = new MutationObserver(() => {
    if (!monitor.isConnected) {
      watch.disconnect();
      stop();
    }
  });
  watch.observe(main, { subtree: true, childList: true });
  monitor.onclick = async () => {
    if (reader) {
      stop();
      return;
    }
    if (!navigator.serial)
      return report("Web Serial · Chrome / Edge (desktop)");
    closed = false;
    monitor.disabled = true;
    let port,
      release,
      opened = false,
      rate;
    const ctx = qs("#scope").getContext("2d"),
      points = [],
      dec = new TextDecoder();
    let partial = "";
    try {
      port = await navigator.serial.requestPort();
      if (closed) return;
      release = claimStudioPort(port);
      const usb = port.getInfo?.() || {},
        label = serialLabel.value.trim(),
        key =
          p.board +
          ":" +
          usb.usbVendorId +
          ":" +
          usb.usbProductId +
          (label ? "/" + label : "");
      const rates = engineeringData().baud || {};
      rate = baud.value === "auto" ? rates[key] || 115200 : Number(baud.value);
      if (
        ![9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].includes(
          rate,
        )
      )
        rate = 115200;
      await port.open({ baudRate: rate });
      opened = true;
      if (closed) return;
      saveEngineering({ baud: { ...rates, [key]: rate } });
      info.textContent = "UART · " + rate;
      entries = [];
      from = index = 0;
      to = Infinity;
      serialLabel.disabled = baud.disabled = true;
      monitor.disabled = false;
      monitor.textContent = tr("Остановить UART", "Stop UART");
      reader = port.readable.getReader();
      while (!closed) {
        const { value, done } = await reader.read();
        if (done || closed) break;
        const chunk = dec.decode(value, { stream: true });

        const lines = (partial + chunk).split(/\r?\n/);
        partial = lines.pop().slice(-4096);
        for (const s of lines) {
          entries.push([
            index++,
            s.slice(0, s.startsWith("MANGO SETTINGS ") ? 4096 : 500),
          ]);
          if (/^MANGO FLOW 2 [a-z0-9]+ /.test(s))
            info.textContent =
              (s.startsWith(Graph.programId(p) + " ") ? "✓ " : "⚠ ") +
              s.slice(0, 90);
          const m = s.match(/(?:^|=)(-?\d+(?:\.\d+)?)$/);
          if (m && Number.isFinite(+m[1])) points.push(+m[1]);
        }
        if (entries.length > 2000) entries = entries.slice(-2000);
        report(
          (
            filtered() +
            (partial.toLowerCase().includes(filter.value.toLowerCase())
              ? "\n" + partial
              : "")
          ).slice(-5000),
        );
        if (points.length > 160) points.splice(0, points.length - 160);
        const low = Math.min(0, ...points),
          high = Math.max(1, ...points);
        ctx.fillStyle = "#102632";
        ctx.fillRect(0, 0, 640, 128);
        ctx.strokeStyle = "#86efca";
        ctx.lineWidth = 2;
        ctx.beginPath();
        points.forEach((n, i) =>
          ctx.lineTo(i * 4, 120 - (112 * (n - low)) / (high - low)),
        );
        ctx.stroke();
      }
    } catch (e) {
      report(portHelp(e));
    } finally {
      reader?.releaseLock();
      reader = null;
      if (opened) await port.close().catch(() => {});
      release?.();
      serialLabel.disabled = baud.disabled = false;
      monitor.disabled = false;
      monitor.textContent = "UART · " + (rate || 115200);
    }
  };
}
function assistant(p, name) {
  popup(
    tr("Помощник Flow", "Flow assistant"),
    `<p>${tr("Локальные правила понимают, например, «мигать каждые 2 секунды», «измерять давление», «влажность» и «свет по кнопке».", "Try “blink every 2 seconds”, “pressure”, “humidity”, “button light”.")}</p>
 <input id="task" maxlength="1000" placeholder="${tr("Опишите схему", "Describe a circuit")}"><div class="wrap">${button("suggest", tr("Создать", "Generate"), "accent")}${button("explain", tr("Объяснить", "Explain"))}${cmd("speak", "Mic", tr("Голос", "Voice"))}</div>
 <div class="wrap">${button("mentor", tr("Ещё подсказка", "Next hint"))}${button("quizFlow", tr("Опрос", "Quiz"))}${button("localText", "Ollama · localhost")}</div>
 <details class="eng"><summary>${tr("Справочник и руководство", "Handbook and manual")}</summary><input type="search" id="findHelp" aria-label="Flow"><pre id="manualChapter" tabindex="-1"></pre><div class="wrap" id="manualList"></div><div id="helpList"></div></details>
 <details class="eng"><summary>Gemini · ${tr("Необязательно", "Optional")}</summary><p>${tr("Только по кнопке ниже текст, структура проекта и выбранное фото уходят в Google через локальный сервер. Уберите секреты. Оценка фото не подтверждает безопасность.", "Text, graph and optional image are sent to Google through the local server on explicit request only. Remove secrets. Photo advice cannot verify safety.")}</p><label><input type="checkbox" id="cloudGraph"> ${tr("Передать проект", "Include graph")}</label>
  <label><input type="checkbox" id="cloudPhoto"> ${tr("Передать фото", "Include photo")}</label>
  <input id="photo" type="file" accept="image/png,image/jpeg">
  <label><input type=checkbox id="shrinkPhoto07"> Уменьшить до 960 px, удалить метаданные</label><output id="size07"></output>
  <label>${tr("Лимит в сутки", "Daily cap")} <input type="number" min="0" max="9999" id="dailyLimit" required></label><output id="dailyStats"></output>
  <div class="wrap">${button("previewCloud", tr("Состав запроса", "Preview body"))}${button("cloud", tr("Отправить в Gemini", "Send to Gemini"))}</div><pre id="cloudPreview"></pre></details><pre role="status" id="advice"></pre><div id="proposal"></div>
<details><summary>Локальная диагностика</summary>
<div class="wrap">${button("basic07", "По шагам")}${button("expert07", "Параметры")}</div>
<label>Ошибка Arduino <input id="arduinoHelp07" maxlength="400"></label><output id="diagnosis07"></output>
${Studio07.glossary()}</details>`,
  );
  const out = qs("#advice"),
    box = qs("#proposal"),
    task = qs("#task");
  const snapshot = () => JSON.stringify([profile, p, get("draft", null)]),
    initial = snapshot(),
    ownerSession = guestStore;
  const stale = () => initial !== snapshot() || guestStore !== ownerSession;
  const warning = "Проект изменился. Закройте помощник и повторите проверку.";
  function simulate(copy) {
    try {
      const model = structuredClone(copy),
        mem = {},
        trace = [];
      Graph.compile(model);
      for (let step = 0; step < 5; step++) {
        for (const n of model.nodes)
          if (!Graph.def[n.type][0])
            Object.assign((mem[n.id] ??= {}), {
              pressed: step % 2 === 1,
              level: step * 250,
            });
        Graph.run(model, mem, step * 500);
        trace.push(
          model.nodes
            .filter((n) => Graph.def[n.type][1] === 2)
            .map((n) => "#" + n.id + "=" + mem[n.id].y)
            .join(",") || "—",
        );
      }
      return trace.join(" → ");
    } catch (e) {
      return e.message;
    }
  }
  bind("#basic07", () =>
    show(
      null,
      p.nodes
        .map(
          (n, i) =>
            i +
            1 +
            ". " +
            blockName(n.type) +
            " · " +
            groupName(Graph.def[n.type][1]) +
            " → " +
            p.edges
              .filter((x) => x[0] === n.id)
              .map((x) => "#" + x[1])
              .join(", "),
        )
        .join("\n"),
      "Схема",
    ),
  );
  bind("#expert07", () =>
    show(
      null,
      p.nodes
        .map(
          (n) =>
            "#" + n.id + " · " + spec(n, p) + " · GPIO " + n.pins.join(", "),
        )
        .join("\n"),
      tr("Схема", "Circuit"),
      simulate(p),
    ),
  );
  qs("#arduinoHelp07").oninput = (e) => {
    const s = e.target.value;
    qs("#diagnosis07").textContent = !s
      ? ""
      : /No such file|not found/i.test(s)
        ? "Справка · проверьте имя заголовка и установку библиотеки. Например, DHT.h входит в DHT sensor library."
        : /not declared|does not name a type/i.test(s)
          ? "Справка · объявите переменную до использования. Например, int level = 0."
          : /multiple definition|redefinition/i.test(s)
            ? "Справка · оставьте одно определение. Например, проверьте дубли setup() в соседней вкладке."
            : diagnosis(s);
  };
  function show(graph, message, origin = "Локальные правила", simulation) {
    box.innerHTML = "";
    out.textContent = String(message)
      .split(/\r\n?|\n|\u2028|\u2029/)
      .map((line) => (line ? origin + " · " + line : line))
      .join("\n");
    if (simulation !== undefined)
      out.textContent +=
        "\n" + tr("Симуляция · ", "Simulation · ") + simulation;
    if (!graph) return;
    if (stale()) {
      out.textContent = warning;
      return;
    }
    Graph.validate(graph);
    out.textContent +=
      "\n" +
      tr("Предложенная схема · ", "Proposed graph · ") +
      graph.nodes.map((n) => blockName(n.type)).join(" → ");
    box.innerHTML = button(
      "useProposal",
      tr("Открыть в Flow", "Open in Flow"),
      "primary",
    );
    const signals = Engineering.stimuli(
      graph,
      "boundary",
      60,
      graph.nodes[0].type === "timer" ? graph.nodes[0].value : 20,
    );
    box.insertAdjacentHTML(
      "afterbegin",
      '<div class="eng"><strong>' +
        tr("Сейчас", "Current") +
        "</strong>" +
        Engineering.svg(p) +
        "<strong>" +
        tr("Предложение", "Proposal") +
        "</strong>" +
        Engineering.svg(graph) +
        "</div>" +
        button("proposalCSV", "CSV"),
    );
    bind("#proposalCSV", () => download("Proposal.csv", signals));
    const key = Catalog.id("proposal", [p, graph]),
      refused = get("refused07", {})[key];
    if (refused) out.textContent += "\nОтклонено ранее · " + refused;
    box.insertAdjacentHTML(
      "beforeend",
      button("testAdvice07", "Сравнить в симуляторе") +
        '<input id="reason07" placeholder="Причина отказа" maxlength="120">' +
        button("reject07", "Отклонить"),
    );
    bind("#testAdvice07", () => {
      out.textContent = stale()
        ? warning
        : "Симуляция · 0…2000 мс, шаг 500 мс, кнопка 0/1, уровень 0…1000\nДо · " +
          simulate(p) +
          "\nПосле · " +
          simulate(graph);
    });
    bind("#reject07", () => {
      if (stale()) {
        out.textContent = warning;
        return;
      }
      const reason = qs("#reason07").value.trim();
      if (!reason) {
        qs("#reason07").focus();
        return;
      }
      save(
        "refused07",
        Object.fromEntries(
          Object.entries({ ...get("refused07", {}), [key]: reason }).slice(-80),
        ),
      );
      show(null, reason, "Отклонено");
    });
    const originalTask = task.value;
    bind("#useProposal", () => {
      if (stale() || task.value !== originalTask) {
        out.textContent = warning;
        box.replaceChildren();
        return;
      }
      dismiss();
      openProject(graph, task.value.slice(0, 48) || "Flow");
    });
  }
  bind("#suggest", () => {
    const s = task.value.toLowerCase();
    const query = s.replace(
      /\b(?:ds3231|dht22|bme280|bmp280|esp32|ds18b20)\b/g,
      "",
    );
    const humidity = /влаж|humidity/.test(query),
      clock = /распис|schedule|часов|часа/.test(query),
      pressure = /давлен|pressure/.test(query),
      temp = /темпер|temperature/.test(query);
    if (clock || ((humidity || pressure || temp) && /\d/.test(query))) {
      const sensor = clock
        ? "hour"
        : temp
          ? "dht"
          : pressure
            ? "pressure"
            : "humidity";
      const maxValue = clock ? 23 : temp ? 80 : pressure ? 1100 : 100;
      const numbers = (query.match(/\d+/g) || []).map(Number);
      const [start, end] = numbers.length ? numbers : [18, 23];
      if (
        [humidity, clock, pressure, temp].filter(Boolean).length !== 1 ||
        /мс|ms|сек|sec|[.,]\d|[−-]\s*-|^\D*[-−]\s*\d|°\s*[fф]|mmhg|кпа|kpa|мм\s*рт/.test(
          query,
        ) ||
        (!temp && /°|цельс/.test(query)) ||
        (!pressure && /гпа|hpa/.test(query)) ||
        (!humidity && query.includes("%")) ||
        (!clock && /час|hour/.test(query)) ||
        numbers.length > 2 ||
        (pressure && start < 300) ||
        start > maxValue ||
        end > (clock ? 24 : maxValue) ||
        (clock && (end === undefined || start === end)) ||
        (!clock && end !== undefined && end < start)
      )
        return show(
          null,
          tr(
            "Уточните диапазон и единицы. Влажность 40–60 % или расписание 18–23 ч.",
            "Clarify units and range. Humidity 40–60% or schedule 18–23 h.",
          ),
        );
      const g = Graph.make("dev", [sensor, "threshold", "led"]);
      g.nodes[1].value = start;
      if (end !== undefined) {
        const max = Graph.node(g, "threshold", 0, 0),
          neg = Graph.node(g, "not", 0, 0),
          gate = Graph.node(g, clock && end < start ? "either" : "both", 0, 0);
        max.value = clock ? end : end + 1;
        Graph.connect(g, 1, max.id, 0);
        Graph.connect(g, max.id, neg.id, 0);
        Graph.connect(g, neg.id, gate.id, 0);
        Graph.connect(g, 2, gate.id, 1);
        Graph.connect(g, gate.id, 3, 0);
        Engineering.layout(g);
      }
      return show(
        g,
        clock
          ? tr("RTC DS3231, до конечного часа", "DS3231 RTC, end hour excluded")
          : (pressure ? "BME280 · hPa" : temp ? "DHT22 · °C" : "DHT22 · %") +
              " · " +
              tr("целые значения включительно", "inclusive integers"),
      );
    }
    const i = [
      [/влаж|humidity/, 8],
      [/давлен|pressur/, 4],
      [/темпер|термом|therm|temperature/, 3],
      [/касани|touch/, 5],
      [/лент|ленту|pixel|ws2812/, 2],
      [/счёт|счет|counter/, 6],
      [/аналог|датчик света|analog/, 1],
      [/три вспыш|three flash/, 7],
      [/мига|blink|таймер|timer/, -1],
      [/ламп|кноп|button|light/, 0],
    ].find(([r]) => r.test(s))?.[1];
    if (i === undefined)
      return show(null, tr("Сценарий не распознан", "Unknown scenario"));
    const g = Graph.make("dev", i === -1 ? ["timer", "led"] : tmpl[i][0]),
      v = s.match(/(\d+(?:[.,]\d+)?)\s*(мс|ms|сек|sec|с(?![а-я])|s\b)/);
    if (g.nodes[0].type === "timer" && v)
      g.nodes[0].value = Math.min(
        30000,
        Math.max(
          100,
          Math.round(
            Number(v[1].replace(",", ".")) * (/мс|ms/.test(v[2]) ? 1 : 1000),
          ),
        ),
      );
    show(
      g,
      "ESP32 DevKit · " +
        tr("Проверьте GPIO до прошивки", "Check pins before flashing"),
    );
  });
  bind("#explain", () => {
    try {
      const doc = describe(p, name).split("```")[0];
      const free = p.nodes.filter(
        (n) => Graph.def[n.type][1] !== 2 && !p.edges.some(([a]) => a === n.id),
      );
      show(
        null,
        doc +
          (free.length
            ? tr("Не используются", "Unused") +
              " · " +
              free.map((n) => "#" + n.id).join(", ")
            : "") +
          (p.nodes.some((n) => n.type === "oled")
            ? "\nSSD1306 · RAM ≥ 1024 B"
            : ""),
      );
    } catch (e) {
      show(null, e.message);
    }
  });
  bind("#speak", () => {
    const ASR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!ASR)
      return show(
        null,
        tr("Распознавание речи недоступно", "Voice unavailable"),
      );
    if (
      !confirm(
        tr(
          "Браузер может отправить голос сервису распознавания. Продолжить?",
          "Your browser may use an external speech service. Continue?",
        ),
      )
    )
      return;
    const mic = new ASR();
    mic.lang = tr("ru-RU", "en-US");
    mic.onresult = (e) => {
      invalidate();
      task.value = e.results[0][0].transcript;
      qs("#suggest")?.click();
    };
    mic.onerror = (e) => show(null, e.error);
    qs("#modal").addEventListener("close", () => mic.abort(), { once: true });
    mic.start();
  });
  const hints = [
    ...Engineering.issues(p).map(([i, msg]) => "#" + i + " · " + msg),
    ...p.nodes.map((n) => "#" + n.id + " · " + spec(n, p)),
    tr(
      "Проверьте граничные значения в тесте.",
      "Check boundaries in the test panel.",
    ),
  ];
  let hint = 0;
  bind("#mentor", () => show(null, hints[hint++ % hints.length]));
  bind("#quizFlow", () => {
    const lab = get("weather", []);
    const weather = Array.isArray(lab)
      ? lab.filter(validWeatherRow).slice(-5)
      : [];
    const questions = [];
    let description = "";
    if (weather.length) {
      description +=
        tr(
          "Последние измерения · °C / % / гПа",
          "Recent readings · °C / % / hPa",
        ) +
        "\n" +
        weather.map((r) => r.slice(1, 4).join(" / ")).join("\n");
      questions.push(
        [
          tr("Максимум температуры, °C", "Maximum temperature, °C"),
          Math.max(...weather.map((r) => r[1])),
        ],
        [
          tr("Минимум влажности, %", "Minimum humidity, %"),
          Math.min(...weather.map((r) => r[2])),
        ],
        [
          tr("Последнее давление, гПа", "Latest pressure, hPa"),
          weather.at(-1)[3],
        ],
      );
    }
    const trace = p.testRun?.ref;
    if (trace?.length && p.testRun.out.length) {
      const values = trace.slice(0, 10).map((row) => row[1]);
      description += "\nFlow #" + p.testRun.out[0] + " · " + values.join(" → ");
      questions.push(
        [
          tr("Сколько ненулевых отсчётов?", "How many nonzero samples?"),
          values.filter(Boolean).length,
        ],
        [
          tr("Сколько изменений сигнала?", "How many signal changes?"),
          values.filter((v, i) => i && v !== values[i - 1]).length,
        ],
      );
    }
    if (!questions.length)
      for (const n of p.nodes.slice(0, 4))
        questions.push([
          "#" + n.id + " · " + blockName(n.type) + tr(" · входов", " · inputs"),
          Graph.def[n.type][0],
        ]);
    show(
      null,
      description ||
        tr(
          "Повторите схему и выполните тест для новых вопросов.",
          "Review the graph and run a test for more questions.",
        ),
    );
    if (!questions.length) return;
    box.innerHTML =
      questions
        .map(
          ([title]) =>
            "<label>" +
            esc(title) +
            ' <input data-answer type="number" step="any" required></label>',
        )
        .join("<br>") +
      button("gradeFlow", tr("Проверить", "Grade")) +
      '<p role="status" id="scoreFlow"></p>';
    bind("#gradeFlow", () => {
      const score = all("[data-answer]").filter((x, i) => {
        const ok = x.valueAsNumber === questions[i][1];
        x.setAttribute("aria-invalid", String(!ok));
        return ok;
      }).length;
      qs("#scoreFlow").textContent = score + "/" + questions.length;
    });
  });
  const manual = /*STUDIO_MANUAL*/ [];
  const sections = manual.flatMap(([file, markdown]) =>
    markdown
      .split(/(?=^#{1,6}\s)/m)
      .filter((x) => x.trim())
      .map((section) => {
        const lines = section.trim().split("\n");
        const title = lines[0].startsWith("#")
          ? lines.shift().replace(/^#+\s*/, "")
          : file;
        return { file, title, content: lines.join("\n") };
      }),
  );
  const findHelp = qs("#findHelp");
  findHelp.oninput = () => {
    const term = findHelp.value.trim().toLowerCase();
    const matches = term
      ? sections.filter(({ title, file, content }) =>
          (file + " " + title + " " + content).toLowerCase().includes(term),
        )
      : [];
    qs("#manualList").innerHTML = matches
      .map(
        ({ file, title }, i) =>
          '<button data-chapter="' +
          i +
          '">' +
          esc(file + " · " + title) +
          "</button>",
      )
      .join("");
    qs("#manualChapter").textContent = "";
    for (const b of all("[data-chapter]"))
      b.onclick = () => {
        const section = matches[+b.dataset.chapter],
          target = qs("#manualChapter");
        target.textContent =
          tr("Справка · ", "Handbook · ") +
          section.file +
          " · " +
          section.title +
          "\n\n" +
          section.content;
        target.focus();
        target.scrollTop = 0;
      };
    qs("#helpList").innerHTML = Object.keys(Graph.def)
      .map((type) => [
        blockName(type),
        type,
        spec({ type, value: Graph.def[type][7] ?? 0 }, p),
      ])
      .filter((row) =>
        row.join(" ").toLowerCase().includes(findHelp.value.toLowerCase()),
      )
      .map(
        ([title, type, text]) =>
          "<details><summary>" +
          esc(title) +
          " · " +
          type +
          "</summary>" +
          esc(text) +
          "</details>",
      )
      .join("");
  };
  findHelp.oninput();
  bind("#localText", async () => {
    try {
      const r = await callLab("/local-text", { text: task.value });
      if (out.isConnected) show(null, r.advice, "Гипотеза Ollama");
    } catch (e) {
      show(null, e.message);
    }
  });
  const limit = qs("#dailyLimit"),
    preview = qs("#cloudPreview"),
    send = qs("#cloud"),
    stats = qs("#dailyStats");
  function daily() {
    const day = new Date().toLocaleDateString("sv-SE"),
      old = engineeringData().daily;
    return old?.day === day &&
      Number.isSafeInteger(old.count) &&
      Number.isSafeInteger(old.tokens)
      ? old
      : { day, count: 0, tokens: 0 };
  }
  function totals() {
    const x = daily();
    stats.textContent =
      x.day +
      " · " +
      x.count +
      " / " +
      limit.value +
      " · " +
      x.tokens +
      " tokens";
  }
  limit.value = Number.isInteger(engineeringData().limit)
    ? engineeringData().limit
    : 10;
  limit.onchange = () => {
    if (limit.reportValidity()) saveEngineering({ limit: limit.valueAsNumber });
    totals();
  };
  totals();
  let pending,
    revision = 0;
  function invalidate() {
    revision++;
    pending = null;
    preview.textContent = "";
    qs("#size07").textContent = "";
    send.disabled = true;
  }
  invalidate();
  for (const x of [
    task,
    qs("#photo"),
    qs("#shrinkPhoto07"),
    qs("#cloudGraph"),
    qs("#cloudPhoto"),
  ])
    x.addEventListener("input", invalidate);
  bind("#previewCloud", async () => {
    invalidate();
    const stamp = revision;
    try {
      const f = qs("#cloudPhoto").checked && qs("#photo").files[0];
      const text =
        task.value +
        (qs("#cloudGraph").checked ? "\n" + JSON.stringify(p) : "");
      checkAssistantText(text);
      if (stale()) throw Error(warning);
      let photo,
        dimensions = "";
      if (f) {
        if (f.size > 2e6) throw Error("JPEG / PNG ≤ 2 MB");
        const image = await createImageBitmap(f);
        try {
          const shrink = qs("#shrinkPhoto07").checked;
          const scale = shrink
            ? Math.min(1, 960 / Math.max(image.width, image.height))
            : 1;
          const width = Math.max(1, Math.round(image.width * scale)),
            height = Math.max(1, Math.round(image.height * scale));
          dimensions =
            image.width +
            "×" +
            image.height +
            " · " +
            f.size +
            " B → " +
            width +
            "×" +
            height +
            " · ";
          if (shrink) {
            const c = document.createElement("canvas");
            c.width = width;
            c.height = height;
            c.getContext("2d").drawImage(image, 0, 0, width, height);
            photo = c.toDataURL("image/jpeg", 0.8);
          } else
            photo = await new Promise((ok, fail) => {
              const r = new FileReader();
              r.onload = () => ok(r.result);
              r.onerror = () => fail(Error("File"));
              r.readAsDataURL(f);
            });
        } finally {
          image.close();
        }
      }
      if (stamp !== revision || !out.isConnected) return;
      qs("#size07").textContent =
        dimensions +
        new Blob([JSON.stringify(Graph.cloudBody(text, photo))]).size +
        " B · JSON";
      preview.textContent = JSON.stringify(
        Graph.cloudBody(text, photo),
        null,
        2,
      );
      pending = { text, photo };
      send.disabled = false;
    } catch (e) {
      show(null, e.message);
    }
  });
  bind("#cloud", async () => {
    const current = daily(),
      owner = profile;
    if (
      !pending ||
      !limit.reportValidity() ||
      current.count >= limit.valueAsNumber
    )
      return show(
        null,
        tr(
          "Лимит исчерпан или запрос изменён",
          "Limit reached or request changed",
        ),
      );
    if (!localService())
      return show(
        null,
        tr("Запустите node tools/serve.cjs", "Run node tools/serve.cjs"),
      );
    send.disabled = true;
    if (stale()) return show(null, warning);
    const stamp = revision,
      body = pending;
    pending = null;
    saveEngineering({ daily: { ...current, count: current.count + 1 } });
    totals();
    try {
      const result = await callLab("/assistant", body);
      const fresh = daily();
      if (
        owner === profile &&
        guestStore === ownerSession &&
        current.day === fresh.day &&
        Number.isSafeInteger(result.tokens)
      )
        saveEngineering({
          daily: { ...fresh, tokens: fresh.tokens + result.tokens },
        });
      if (out.isConnected) {
        totals();
        if (stale() || stamp !== revision) show(null, warning);
        else show(result.graph, result.advice, "Гипотеза Gemini");
      }
    } catch (e) {
      show(null, e.message);
    }
  });
}
