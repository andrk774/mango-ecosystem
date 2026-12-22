const localService = () =>
  (!document.body.classList.contains("studio") ||
    document.body.hasAttribute("data-arena")) &&
  location.protocol === "http:" &&
  ["127.0.0.1", "localhost"].includes(location.hostname);
async function callLab(path, input) {
  if (!localService())
    throw Error(
      tr(
        "Запустите node tools/serve.cjs и откройте локальную мастерскую",
        "Start node tools/serve.cjs and open localhost",
      ),
    );
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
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
const chipMap = {
  dev: "ESP32",
  s3: "ESP32-S3",
  s2: "ESP32-S2",
  c3: "ESP32-C3",
  c6: "ESP32-C6",
};
async function flash(board, data, report) {
  if (!navigator.serial) throw Error("Web Serial · Chrome / Edge (desktop)");
  const port = await navigator.serial.requestPort(),
    transport = new LabKit.Transport(port);
  const loader = new LabKit.ESPLoader({
    transport,
    baudrate: 115200,
    terminal: { clean() {}, write() {}, writeLine: report },
  });
  try {
    await loader.main();
    if (loader.chip.CHIP_NAME !== chipMap[board])
      throw Error("Chip mismatch · " + loader.chip.CHIP_NAME);
    if (
      !confirm(
        tr(
          "Записать полную прошивку с адреса 0? Существующие данные могут быть потеряны. Отключите приводы.",
          "Write full firmware at address 0? Existing data may be lost. Disconnect actuators.",
        ) +
          " " +
          loader.chip.CHIP_NAME,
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
      reportProgress: (_, n, total) => report(n + " / " + total),
    });
    await loader.after();
    report(
      tr("Запись завершена. Проверьте запуск.", "Write finished. Verify boot."),
    );
  } finally {
    await transport.disconnect();
  }
}
function usbPanel(el, p) {
  const b = Graph.boards[p.board];
  el.innerHTML = `<div class="wiring"><h2>${b.label}</h2><p>${!b.fqbn ? tr("Только экспорт .ino", "Export .ino only") : localService() ? b.fqbn : tr("Для сборки запустите node tools/serve.cjs и откройте http://127.0.0.1:8790", "For builds run node tools/serve.cjs and open http://127.0.0.1:8790")}</p><div class="wrap">${b.fqbn && localService() ? button("build", tr("Собрать", "Build"), "primary") : ""}<span id="built"></span>${button("serial", "UART · 115200")}</div><canvas width="640" height="128" id="scope" style="max-width:100%"></canvas><pre id="log">Web Serial · Chromium Desktop</pre></div>`;
  const log = qs("#log"),
    built = qs("#built"),
    btn = qs("#build"),
    monitor = qs("#serial");
  const report = (s) => (log.textContent = String(s));
  bind("#build", async () => {
    btn.disabled = true;
    built.innerHTML = "";
    report(tr("Сборка…", "Compiling…"));
    try {
      const result = await callLab("/compile", p);
      if (!btn.isConnected) return;
      const data = Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0));
      report(result.log);
      built.innerHTML =
        button("imageFile", result.file) +
        (chipMap[p.board]
          ? button("flash", tr("Прошить USB", "Flash USB"), "accent")
          : "");
      bind("#imageFile", () => download(result.file, data));
      bind("#flash", async () => {
        built.inert = true;
        btn.disabled = monitor.disabled = true;
        try {
          await flash(p.board, data, report);
        } catch (e) {
          report(e.message);
        } finally {
          built.inert = false;
          btn.disabled = monitor.disabled = false;
        }
      });
    } catch (e) {
      report(diagnosis(e.message));
    } finally {
      btn.disabled = false;
    }
  });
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
    let port;
    const ctx = qs("#scope").getContext("2d"),
      points = [],
      dec = new TextDecoder();
    let text = "",
      partial = "";
    try {
      port = await navigator.serial.requestPort();
      if (closed) return;
      await port.open({ baudRate: 115200 });
      monitor.disabled = false;
      monitor.textContent = tr("Остановить UART", "Stop UART");
      reader = port.readable.getReader();
      while (!closed) {
        const { value, done } = await reader.read();
        if (done || closed) break;
        const chunk = dec.decode(value, { stream: true });
        text = (text + chunk).slice(-1400);
        report(text);
        const lines = (partial + chunk).split(/\r?\n/);
        partial = lines.pop().slice(-250);
        for (const s of lines) {
          const m = s.match(/(?:^|=)(-?\d+(?:\.\d+)?)$/);
          if (m && Number.isFinite(+m[1])) points.push(+m[1]);
        }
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
      report(e.message);
    } finally {
      reader?.releaseLock();
      reader = null;
      await port?.close().catch(() => {});
      monitor.disabled = false;
      monitor.textContent = "UART · 115200";
    }
  };
}
function assistant(p, name) {
  popup(
    tr("Помощник Flow", "Flow assistant"),
    `<p>${tr("Локальные правила понимают, например, «мигать каждые 2 секунды», «измерять давление», «влажность» и «свет по кнопке».", "Try “blink every 2 seconds”, “pressure”, “humidity”, “button light”.")}</p>
 <input id="task" maxlength="1000" placeholder="${tr("Опишите схему", "Describe a circuit")}"><div class="wrap">${button("suggest", tr("Создать", "Generate"), "accent")}${button("explain", tr("Объяснить", "Explain"))}${cmd("speak", "Mic", tr("Голос", "Voice"))}</div>
 <details><summary>Gemini · ${tr("Необязательно", "Optional")}</summary><p>${tr("Только по кнопке ниже текст, структура проекта и выбранное фото уходят в Google через локальный сервер. Уберите секреты. Оценка фото не подтверждает безопасность.", "Text, graph and optional image are sent to Google through the local server on explicit request only. Remove secrets. Photo advice cannot verify safety.")}</p><input id="photo" type="file" accept="image/png,image/jpeg"><div class="wrap">${button("cloud", tr("Отправить в Gemini", "Send to Gemini"))}</div></details><pre id="advice"></pre><div id="proposal"></div>`,
  );
  const out = qs("#advice"),
    box = qs("#proposal"),
    task = qs("#task");
  function show(graph, message) {
    box.innerHTML = "";
    out.textContent = message;
    if (!graph) return;
    Graph.validate(graph);
    out.textContent +=
      "\n" + graph.nodes.map((n) => blockName(n.type)).join(" → ");
    box.innerHTML = button(
      "useProposal",
      tr("Открыть в Flow", "Open in Flow"),
      "primary",
    );
    bind("#useProposal", () => {
      dismiss();
      openProject(graph, task.value.slice(0, 48) || "Flow");
    });
  }
  bind("#suggest", () => {
    const s = task.value.toLowerCase();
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
      task.value = e.results[0][0].transcript;
      qs("#suggest")?.click();
    };
    mic.onerror = (e) => show(null, e.error);
    qs("#modal").addEventListener("close", () => mic.abort(), { once: true });
    mic.start();
  });
  bind("#cloud", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const f = qs("#photo").files[0];
      let photo;
      if (f) {
        if (f.size > 2e6) throw Error("JPEG / PNG ≤ 2 MB");
        photo = await new Promise((ok, fail) => {
          const r = new FileReader();
          r.onload = () => ok(r.result);
          r.onerror = () => fail(Error("File"));
          r.readAsDataURL(f);
        });
      }
      const { advice, graph } = await callLab("/assistant", {
        text: task.value + "\n" + JSON.stringify(p),
        photo,
      });
      if (out.isConnected) show(graph, advice);
    } catch (e) {
      show(null, e.message);
    } finally {
      btn.disabled = false;
    }
  });
}
