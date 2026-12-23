const Studio07 = (() => {
  const prefs = () => get("prefs07", {}),
    update = (v) => save("prefs07", { ...prefs(), ...v });
  const messages = [],
    jobs = [];
  let safe = false,
    marker = "mango.boot.incomplete",
    started = 0;
  function boot() {
    safe = new URLSearchParams(location.search).get("safe") === "1";
    try {
      started = Number(sessionStorage.getItem(marker)) || 0;
      safe ||= started >= 2;
      if (!safe) sessionStorage.setItem(marker, String(started + 1));
    } catch {}
    const clear = () => {
      try {
        sessionStorage.removeItem(marker);
      } catch {}
    };
    window.addEventListener("pagehide", clear);
    window.addEventListener(
      "load",
      () => {
        if (!safe && main.childElementCount) setTimeout(clear, 1500);
      },
      { once: true },
    );
    const adjust = () => {
      const v = window.visualViewport;
      document.documentElement.style.setProperty(
        "--screen07",
        (v?.height || innerHeight) + "px",
      );
      const field = document.activeElement;
      if (
        field?.matches("textarea,input,select") &&
        v?.height < innerHeight * 0.8
      )
        field.scrollIntoView({ block: "center" });
    };
    window.visualViewport?.addEventListener("resize", adjust);
    adjust();
    document.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      // Browsers hide the file name before drop. Prefer MIME, fall back to
      // both valid targets only when the platform provides no usable hint.
      const mime = e.dataTransfer.items?.[0]?.type || "";
      const csv = /csv|spreadsheet|excel/i.test(mime);
      const stl = /stl/i.test(mime);
      qs("#tabLab")?.classList.toggle("drop07", !stl);
      qs("#tabDesign")?.classList.toggle("drop07", !csv);
    });
    const reset = () =>
      all(".drop07").forEach((n) => n.classList.remove("drop07"));
    document.addEventListener("dragleave", (e) => {
      if (!e.relatedTarget) reset();
    });
    document.addEventListener("drop", async (e) => {
      reset();
      const file = e.dataTransfer.files[0];
      if (!file || e.target.matches("input[type=file]")) return;
      e.preventDefault();
      if (qs("#modal").open) return;
      const target = /\.csv$/i.test(file.name)
        ? "Lab"
        : /\.stl$/i.test(file.name)
          ? "Design"
          : null;
      if (!target || current === "FPV") return toast("CSV · STL");
      if (current !== target) {
        navigate(target, "", true);
        if (current !== target) return;
        history.replaceState(null, "", "#" + target);
      }
      if (target === "Lab") logs(file);
      else
        try {
          await mesh(file);
        } catch (err) {
          toast(err.message);
        }
    });
  }
  async function job(label, fn) {
    const row = {
      label,
      start: Date.now(),
      state: "…",
      steps: [],
      owner: profile,
      guest: !!guestStore,
    };
    jobs.unshift(row);
    jobs.length = Math.min(40, jobs.length);
    try {
      const stage = (name) => {
        row.steps.push(name);
        refreshJobs();
      };
      stage(tr("Начало", "Started"));
      const v = await fn(stage);
      row.state = "✓";
      return v;
    } catch (e) {
      row.state = "× " + e.message;
      throw e;
    } finally {
      row.end = Date.now();
      refreshJobs();
    }
  }
  function refreshJobs() {
    const out = qs("#jobList07");
    if (!out) return;
    out.textContent =
      jobs
        .filter((x) => x.owner === profile && x.guest === !!guestStore)
        .map(
          (j) =>
            j.label +
            " · " +
            j.steps.join(" → ") +
            " · " +
            j.state +
            (j.end ? " · " + (j.end - j.start) + " ms" : ""),
        )
        .join("\n") || "—";
  }
  function notice(s, el) {
    messages.unshift({
      owner: profile,
      guest: !!guestStore,
      s: String(s),
      at: Date.now(),
    });
    messages.length = Math.min(60, messages.length);
    const v = Number(prefs().delay);
    el.onclick = () => (el.hidden = true);
    if (v === 0 || /места|ошиб|недоступ|error|failed|storage full/i.test(s)) {
      el.insertAdjacentHTML("beforeend", ' <button aria-label="OK">×</button>');
      return 0;
    }
    return [2000, 4200, 10000].includes(v) ? v : 4200;
  }
  function journal() {
    popup(
      tr("Операции и уведомления", "Operations and alerts"),
      '<pre id="jobList07"></pre><hr><pre>' +
        esc(
          messages
            .filter((x) => x.owner === profile && x.guest === !!guestStore)
            .map((x) => new Date(x.at).toLocaleTimeString() + " · " + x.s)
            .join("\n") || "—",
        ) +
        "</pre>",
    );
    refreshJobs();
  }
  function logs(file) {
    if (!file || file.size > 24e6) return toast("CSV ≤ 24 MB");
    popup(
      "CSV · предварительный просмотр",
      `<p>До 100 000 записей. Числовые каналы с разделителем-запятой. Импорт в память до закрытия просмотра.</p><output id="logView07">…</output>${button("stopLog07", "Отмена")}`,
    );
    const out = qs("#logView07");
    function parse() {
      onmessage = async ({ data: file }) => {
        try {
          const [header, ...lines] = (await file.text()).trim().split(/\r?\n/),
            names = header.split(",");
          if (names.length > 60 || !lines.length || lines.length > 100000)
            throw Error("1…100000");
          const min = names.map(() => Infinity),
            max = names.map(() => -Infinity),
            counts = names.map(() => 0);
          for (const [i, s] of lines.entries()) {
            const row = s.split(",");
            if (row.length !== names.length) throw Error("CSV #" + (i + 2));
            row.forEach((v, k) => {
              if (!v.trim() || !Number.isFinite(+v)) return;
              min[k] = Math.min(min[k], +v);
              max[k] = Math.max(max[k], +v);
              counts[k]++;
            });
          }
          postMessage({
            count: lines.length,
            summary: names.map(
              (n, i) =>
                n +
                " · " +
                (counts[i] ? min[i] + " … " + max[i] + " · " + counts[i] : "—"),
            ),
          });
        } catch (err) {
          postMessage({ error: err.message });
        }
      };
    }
    const url = URL.createObjectURL(
      new Blob(["(" + parse.toString() + ")()"], { type: "text/javascript" }),
    );
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    job(
      "CSV · " + file.size + " B",
      (stage) =>
        new Promise((resolve, reject) => {
          let settled = false;
          // A close event from the previous dialog can arrive after this
          // preview has opened. It must not cancel the new worker.
          const cancel = () => {
            if (!qs("#modal").open || !out.isConnected) end("Отмена");
          };
          const end = (error) => {
            if (settled) return;
            settled = true;
            qs("#modal").removeEventListener("close", cancel);
            worker.terminate();
            if (error) {
              out.textContent = error;
              reject(Error(error));
            } else resolve();
          };
          qs("#modal").addEventListener("close", cancel);
          bind("#stopLog07", dismiss);
          worker.onerror = () => end("CSV · Worker");
          worker.onmessage = (e) => {
            const x = e.data;
            if (x.error) return end(x.error);
            stage(tr("Сводка", "Summary"));
            out.textContent = x.count + " · " + x.summary.join("\n");
            end();
            if (out.isConnected) qs("#stopLog07").textContent = "OK";
          };
          stage(tr("Разбор таблицы", "Parsing table"));
          worker.postMessage(file);
        }),
    ).catch(() => {});
  }
  async function mesh(file) {
    if (file.size > 6e6) throw Error("STL ≤ 6 MB");
    const bytes = await file.arrayBuffer(),
      d = new DataView(bytes),
      vertices = [];
    if (
      bytes.byteLength >= 84 &&
      84 + 50 * d.getUint32(80, true) === bytes.byteLength
    ) {
      for (let i = 84; i < bytes.byteLength; i += 50)
        for (let j = 0; j < 3; j++)
          vertices.push(
            [0, 4, 8].map((k) => d.getFloat32(i + 12 + 12 * j + k, true)),
          );
    } else
      for (const m of new TextDecoder()
        .decode(bytes)
        .matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi))
        vertices.push(m.slice(1).map(Number));
    if (
      !vertices.length ||
      vertices.length % 3 ||
      vertices.some((v) =>
        v.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6),
      )
    )
      throw Error("STL");
    if (qs("#modal").open) return;
    popup(
      "STL · " + vertices.length / 3 + " △",
      '<canvas id="stl07" width=600 height=400 style="width:100%"></canvas><input type=range id="angle07" aria-label="Поворот" min=0 max=360 value=30>',
    );
    const ctx = qs("#stl07").getContext("2d"),
      angle = qs("#angle07");
    angle.oninput = () => {
      const a = (+angle.value * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      const points = vertices.map(([x, y, z]) => {
        const u = x * c - y * s,
          v = (x * s + y * c) * 0.5 - z * 0.866;
        x0 = Math.min(x0, u);
        y0 = Math.min(y0, v);
        x1 = Math.max(x1, u);
        y1 = Math.max(y1, v);
        return [u, v];
      });
      const scale = Math.min(560 / (x1 - x0 || 1), 360 / (y1 - y0 || 1));
      ctx.clearRect(0, 0, 600, 400);
      ctx.strokeStyle = "#159980";
      ctx.beginPath();
      points.forEach(([x, y], i) => {
        ctx[i % 3 ? "lineTo" : "moveTo"](
          300 + (x - (x0 + x1) / 2) * scale,
          200 + (y - (y0 + y1) / 2) * scale,
        );
        if (i % 3 === 2) ctx.closePath();
      });
      ctx.stroke();
    };
    angle.oninput();
  }
  function trainer() {
    const copy = Graph.make(),
      n = copy.nodes[0],
      original = n.x,
      done = new Set(),
      keys = {
        ArrowRight: () => (n.x += 12),
        ArrowLeft: () => (n.x -= 12),
        ArrowUp: () => (n.y -= 12),
        ArrowDown: () => (n.y += 12),
        Enter: () => Graph.validate(copy),
      };
    popup(
      "Тренажёр · учебная копия",
      `<p>Выполните пять действий. Стрелки перемещают первый блок, Enter проверяет схему.</p><div id="practice07" tabindex=0></div>${button("skip07", "Что осталось?")}<output id="practiceStatus"></output>`,
    );
    const el = qs("#practice07");
    const render = () => {
      el.textContent =
        "Кнопка #1 · x " + n.x + " / y " + n.y + " · " + done.size + "/5";
      el.style.paddingLeft =
        Math.max(0, Math.min(60, n.x - original + 20)) + "px";
    };
    el.onkeydown = (e) => {
      if (Object.hasOwn(keys, e.key)) {
        e.preventDefault();
        keys[e.key]();
        done.add(e.key);
        render();
      }
    };
    bind("#skip07", () => {
      qs("#practiceStatus").textContent =
        Object.keys(keys)
          .filter((k) => !done.has(k))
          .join(" · ") || "✓";
      el.focus();
    });
    render();
    el.focus();
  }
  function nodeLinks(note) {
    const ids = new Set(
      Array.from(note.matchAll(/#Flow\/node-(\d{1,9})\b/g), (m) => m[1]),
    );
    return [...ids]
      .map(
        (id) =>
          `<button data-ref07="${id}">↗ ${tr("Блок", "Block")} #${id}</button>`,
      )
      .join(" ");
  }
  function glossary() {
    return [
      [
        "ADC",
        tr(
          "Преобразование напряжения в число. Пример для 12 бит — 0…4095 отсчётов.",
          "Analog-to-digital conversion. A 12-bit ADC produces 0…4095 counts.",
        ),
      ],
      [
        "PWM",
        tr(
          "Широтно-импульсная модуляция. Заполнение 50 % означает половину периода под напряжением.",
          "Pulse-width modulation. A 50% duty cycle keeps the signal high for half the period.",
        ),
      ],
      [
        "RSSI",
        tr(
          "Уровень принятого радиосигнала. Например, −65 дБм.",
          "Received signal strength. For example, −65 dBm.",
        ),
      ],
    ]
      .map(
        ([key, desc]) =>
          `<details data-term07="${key}"><summary>${key} · ?</summary>${desc}</details>`,
      )
      .join("");
  }
  function flow(action) {
    if (action === "lamp") qs("#lampLesson")?.click();
    const area = qs("#viewport");
    const jump = (id) => {
      if (!currentDraft().p.nodes.some((n) => n.id === id)) {
        toast("Блок #" + id + " отсутствует в текущей схеме");
        return false;
      }
      area.focusNode07?.(id);
      return true;
    };
    if (/^node-\d+$/.test(action)) jump(+action.slice(5));
    let hold,
      cycle,
      index = 0;
    const cancel = () => clearTimeout(hold);
    const menu = (brick) => {
      const id = +brick.dataset.id;
      if (!jump(id)) return;
      popup(
        "Flow · #" + id,
        `<div class="wrap">${button("noteBlock07", "Заметка")}${button("linkBlock07", "Ссылка")}${button("removeBlock07", "Удалить")}</div><output id="blockUrl"></output>`,
      );
      bind("#noteBlock07", () => {
        dismiss();
        qs("#nodeNote")?.focus();
      });
      bind("#linkBlock07", () => {
        const a = document.createElement("a");
        a.href = "#Flow/node-" + id;
        a.textContent = a.hash;
        const insert = document.createElement("button");
        insert.textContent = tr(
          "Вставить в заметку другого блока",
          "Insert into another block note",
        );
        insert.onclick = () => {
          const source = currentDraft().p.nodes.filter((n) => n.id !== id);
          if (!source.length)
            return toast(
              tr("В схеме только один блок", "Only one block in this circuit"),
            );
          qs("#blockUrl").replaceChildren(
            ...source.map((n) => {
              const b = document.createElement("button");
              b.textContent = "#" + n.id + " · " + blockName(n.type);
              b.onclick = () => {
                if (!jump(n.id)) return;
                const note = qs("#nodeNote");
                const value = (note.value + " " + a.hash).trim();
                if (value.length > note.maxLength)
                  return toast(
                    tr(
                      "Заметка длиннее 120 символов",
                      "Note exceeds 120 characters",
                    ),
                  );
                note.value = value;
                note.dispatchEvent(new Event("change"));
                dismiss();
              };
              return b;
            }),
          );
        };
        qs("#blockUrl").replaceChildren(a, insert);
      });
      bind("#removeBlock07", () => {
        dismiss();
        qs("#remove")?.click();
      });
    };
    area.addEventListener("contextmenu", (e) => {
      const b = e.target.closest(".brick");
      if (b) {
        cancel();
        e.preventDefault();
        menu(b);
      }
    });
    area.addEventListener(
      "pointerdown",
      (e) => {
        const b = e.target.closest(".brick");
        if (b && e.pointerType !== "mouse")
          hold = setTimeout(() => {
            if (b.isConnected) menu(b);
          }, 650);
      },
      true,
    );
    for (const t of ["pointermove", "pointerup", "pointercancel"])
      area.addEventListener(t, cancel, true);
    if (prefs().scan) {
      const candidates = () =>
        (qs("#modal").open
          ? all("#modal div button, #modal form button")
          : all(
              "#lampLesson,#addBlock,#pinProject,#wireTable,#testFlow,#undo,#redo,#toolsFlow,#canvas,#source,#remove",
            )
        ).filter((x) => !x.disabled && x.offsetWidth);
      cycle = setInterval(() => {
        if (
          (qs("#modal").open && !qs("#lessonProgress")) ||
          document.activeElement?.matches("input,select,textarea")
        )
          return;
        const a = candidates();
        if (a.length) {
          const next = a[index++ % a.length];
          next.focus({ preventScroll: true });
          next.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }, 1800);
    }
    const previous = finish;
    finish = () => {
      cancel();
      clearInterval(cycle);
      previous();
    };
  }
  // Only these named actions can be triggered by a restored preference.
  const shortcuts = new Map([
    ["pinProject", ["Flow", "Сохранить", "Save copy"]],
    ["addBlock", ["Flow", "Блок +", "Add block"]],
    ["undo", ["Flow", "Отменить", "Undo"]],
    ["testFlow", ["Flow", "Тест", "Test"]],
    ["measureFlow", ["Flow", "Измерения", "Measure"]],
    ["caseEditor", ["Design", "Корпус", "Enclosure"]],
    ["exportProfile", ["Settings", "Копия JSON", "Backup"]],
    ["book07", ["Library", "Справочник", "Handbook"]],
  ]);
  const commandLabel = (key) => {
    const item = shortcuts.get(key);
    return item
      ? prefs().dual
        ? item.slice(1).join(" / ")
        : tr(item[1], item[2])
      : navLabel(key);
  };
  const commands = () =>
    Array.isArray(prefs().quick) &&
    prefs().quick.length === 4 &&
    prefs().quick.every(
      (k) => shortcuts.has(k) || studios.some((x) => x[0] === k),
    )
      ? prefs().quick
      : ["Home", "Flow", "Lab", "Library"];
  function settings() {
    const p = prefs();
    qs("main .hub").insertAdjacentHTML(
      "beforeend",
      `<section class="cardBox studio07">
 <h2>${tr("Рабочее место", "Workspace")}</h2><p>Быстрый доступ на телефоне · разделы и команды</p>
 <div class="wrap">${commands()
   .map(
     (id, i) =>
       `<select class="quickPick" aria-label="Раздел или команда ${i + 1}">${[...studios.map(([k]) => k), ...shortcuts.keys()].map((k) => `<option value="${k}" ${id === k ? "selected" : ""}>${shortcuts.has(k) ? shortcuts.get(k)[0] + " · " : ""}${commandLabel(k)}</option>`).join("")}</select>`,
   )
   .join("")}</div>
 <div class="wrap"><label>Инспектор · ПК <input type=range min=220 max=380 id="desktop07"></label><label>Телефон · высота <input type=range min=220 max=640 id="phone07"></label><label>Уведомления <select id="delay07"><option value=2000>2 с</option><option value=4200>4 с</option><option value=10000>10 с</option><option value=0>До закрытия</option></select></label></div>
 <div class="wrap">${[
   ["scan", "Циклический выбор · Flow, Enter"],
   ["gentle", "Уменьшить вспышки · FPV и Retro"],
   ["dual", "Разделы и команды Flow · RU + EN"],
 ]
   .map(
     ([k, title]) =>
       `<label><input id="${k}07" type=checkbox ${p[k] ? "checked" : ""}>${title}</label>`,
   )
   .join("")}</div>
 <div class="wrap">${button("notifications07", "Операции и сообщения")}${button("trainer07", "Тренажёр клавиш")}${button("safeStart07", "Без 3D")}<label>CSV <input id="bigLog07" type=file accept=".csv"></label></div></section>`,
    );
    const ranges = { desktop: 276, phone: 380, delay: 4200 };
    for (const [key, defaultVal] of Object.entries(ranges)) {
      const el = qs("#" + key + "07");
      el.value = Number.isFinite(p[key]) ? p[key] : defaultVal;
      el.onchange = () => update({ [key]: +el.value });
    }
    for (const key of ["scan", "gentle", "dual"])
      qs("#" + key + "07").onchange = (e) => {
        update({ [key]: e.target.checked });
        if (key === "dual") renderAgain();
      };
    all(".quickPick").forEach(
      (el) =>
        (el.onchange = () => {
          update({ quick: all(".quickPick").map((x) => x.value) });
          dock();
        }),
    );
    bind("#trainer07", trainer);
    bind("#notifications07", journal);
    bind("#safeStart07", () => {
      safe = true;
      location.hash = "Library";
    });
    qs("#bigLog07").onchange = (e) => logs(e.target.files[0]);
    Recovery07.settings();
  }
  function dock() {
    qs("#dock07")?.remove();
    if (current === "FPV" || !prefs().quick) return;
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div id="dock07">' +
        commands()
          .map((k) =>
            shortcuts.has(k)
              ? `<button data-command07="${k}" type="button">${commandLabel(k)}</button>`
              : `<a href="#${k}" ${k === current ? 'aria-current="page"' : ""}>${navLabel(k)}</a>`,
          )
          .join("") +
        "</div>",
    );
    for (const b of all("#dock07 button")) {
      const key = b.dataset.command07,
        [section] = shortcuts.get(key);
      const reason = () =>
        current !== section
          ? tr("Команда доступна в разделе «", "Open this section first · ") +
            navLabel(section) +
            tr("»", "")
          : tr(
              "Сейчас действие недоступно",
              "This action is currently unavailable",
            );
      if (current !== section) {
        b.classList.add("mutedCommand07");
        b.title = reason();
      }
      b.onclick = () => {
        const target = qs("#" + key, main);
        if (current !== section || !target || target.disabled)
          return toast(reason());
        target.click();
      };
    }
  }
  let session;
  function enter(name, action) {
    if (session !== guestStore) {
      session = guestStore;
      messages.length = jobs.length = 0;
      qs("#toast").hidden = true;
    }
    const p = prefs();
    dock();
    document.documentElement.style.setProperty(
      "--inspector07",
      (Number(p.desktop) || 276) + "px",
    );
    document.documentElement.style.setProperty(
      "--phone07",
      (Number(p.phone) || 380) + "px",
    );
    if (safe)
      main.insertAdjacentHTML(
        "afterbegin",
        `<aside class="studio07 cardBox">3D · OFF ${button("emergency07", "Скачать профиль")} ${button("restart07", "Обычный запуск")}</aside>`,
      );
    bind("#emergency07", exportProfile);
    bind("#restart07", () => {
      try {
        sessionStorage.removeItem(marker);
      } catch {}
      location.replace(location.pathname + "#Home");
      if (!location.search) location.reload();
    });
    if (name === "Home") {
      qs("#studioHome .hubTitle").insertAdjacentHTML(
        "beforeend",
        `<div class="wrap links07">${navLink("Flow/lamp", "Lightbulb", tr("Виртуальная лампа", "Virtual lamp"))}${button("lesson07", tr("Класс", "Classroom"))}${button("notices07", tr("Журнал", "Activity"))}</div>`,
      );
      bind("#lesson07", Classroom07.render);
      bind("#notices07", journal);
    }
    if (name === "Lab") {
      Connect07.lab(action);
      if (/^run-[a-z0-9]+-[a-z0-9]+$/.test(action)) Classroom07.openRun(action);
      if (/^log-\d{1,15}$/.test(action)) Connect07.log(+action.slice(4));
    }
    if (name === "Library") {
      qs("main .hub").insertAdjacentHTML(
        "beforeend",
        `<div class="wrap">${button("book07", "Личный справочник")}${button("eventLog07", "Журнал опытов")}</div>`,
      );
      bind("#book07", Classroom07.book);
      bind("#eventLog07", Connect07.log);
      if (/^(gallery|custom|cases|fleet)-/.test(action)) {
        const entry = Catalog.entries().find((e) => e.uuid === action);
        if (entry) Catalog.open(entry);
        else toast("Документ отсутствует в этом профиле");
      }
    }
    if (name === "Flow") flow(action);
    if (name === "Settings") settings();
  }
  return {
    get safe() {
      return safe;
    },
    boot,
    enter,
    nodeLinks,
    glossary,
    notice,
    job,
    journal,
    mesh,
    logs,
  };
})();
