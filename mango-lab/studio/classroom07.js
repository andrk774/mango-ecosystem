const Classroom07 = (() => {
  const json = JSON.stringify;
  const fields = [
    "id",
    "type",
    "x",
    "y",
    "pins",
    "value",
    "safe",
    "start",
    "keep",
    "sheet",
  ];
  const check = (v) => {
    if (!v) throw Error("Проверьте формат, номер урока и идентификатор работы");
  };
  const code = (s) => typeof s === "string" && /^[\p{L}0-9_-]{1,32}$/u.test(s);
  // Reconstruct from the allowed numeric properties. No notes, paths, photos,
  // auxiliary sketches, personal metadata or reference output are serialized.
  function clean(p) {
    Graph.validate(p, false);
    const nodes = p.nodes.map((n) => {
      const v = Object.fromEntries(
        fields.filter((k) => n[k] !== undefined).map((k) => [k, n[k]]),
      );
      if (n.type === "machine") v.states = n.states.map(([t, i]) => [t, i]);
      return v;
    });
    const next = {
      version: 2,
      board: p.board,
      nodes,
      edges: p.edges.map(([a, b, c]) => [a, b, c]),
    };
    Graph.validate(next, false);
    return next;
  }
  function lesson(l) {
    check(
      l?.format === "studio-lesson-1" &&
        code(l.id) &&
        /^[01]{3}$/.test(l.led) &&
        typeof l.boardLock === "boolean",
    );
    return {
      format: l.format,
      id: l.id,
      led: l.led,
      boardLock: l.boardLock,
      starter: clean(l.starter),
    };
  }
  function diff(a, b) {
    const result = [];
    if (a.board !== b.board) result.push([0, a.board + " → " + b.board]);
    for (const id of new Set([...a.nodes, ...b.nodes].map((n) => n.id))) {
      const old = a.nodes.find((n) => n.id === id),
        now = b.nodes.find((n) => n.id === id);
      if (!old || !now)
        result.push([id, (old ? "− " : "+ ") + (old || now).type]);
      else
        for (const k of new Set([...Object.keys(old), ...Object.keys(now)]))
          if (json(old[k]) !== json(now[k]))
            result.push([id, k + " · " + json(old[k]) + " → " + json(now[k])]);
    }
    for (const [from, to, s] of [
      [a, b, "−"],
      [b, a, "+"],
    ])
      for (const edge of from.edges)
        if (!to.edges.some((x) => json(x) === json(edge)))
          result.push([
            edge[1],
            s + " " + edge[0] + " → " + edge[1] + " / " + edge[2],
          ]);
    return result;
  }
  function grade(l, p) {
    const same = !l.boardLock || l.starter.board === p.board,
      checks = [same, false, false, false, false],
      m = {};
    let actual = "",
      error = "";
    try {
      Graph.compile(p);
      checks[1] = true;
      const input = p.nodes.find((x) => x.type === "button"),
        output = p.nodes.find((x) => x.type === "led");
      if (!input || !output) throw Error("Нужны кнопка и LED");
      for (let i = 0; i < 3; i++) {
        (m[input.id] ??= {}).pressed = i === 1;
        Graph.run(p, m, i * 100);
        actual += m[output.id].y;
        checks[i + 2] = actual[i] === l.led[i];
      }
    } catch (e) {
      error = e.message;
    }
    return { checks, actual, error };
  }
  function evaluate(l, rows, roster, weights) {
    const counts = new Map(),
      attempts = [],
      hits = weights.map(() => 0),
      sum = weights.reduce((a, b) => a + b, 0);
    let bad = 0;
    for (const row of rows) {
      try {
        check(
          row?.format === "studio-work-1" &&
            row.lesson === l.id &&
            code(row.id),
        );
        const p = clean(row.p),
          trial = grade(l, p);
        const attempt = (counts.get(row.id) || 0) + 1;
        counts.set(row.id, attempt);
        const score = trial.checks.reduce((s, v, i) => {
          hits[i] += +v;
          return s + (v ? weights[i] : 0);
        }, 0);
        attempts.push({
          ...trial,
          id: row.id,
          p,
          attempt,
          score: sum ? Math.round((100 * score) / sum) : 0,
        });
      } catch {
        bad++;
      }
    }
    return {
      attempts,
      bad,
      missing: roster.filter((n) => !counts.has(n)),
      stats: hits.map((n) => [n, attempts.length]),
    };
  }
  const read = async (f) => {
    check(f && f.size < 160000);
    return JSON.parse(await f.text());
  };
  const state = () => get("class07", {});
  function store(d) {
    return save("class07", { ...state(), ...d });
  }
  function ready() {
    const failures = [];
    for (const [name, fn] of [
      ["Flow", () => Graph.compile(Graph.make("dev", ["button", "led"]))],
      [
        "Симуляция",
        () =>
          check(
            Connect07.signal(Graph.make("dev", ["button", "led"]), 1) === 1,
          ),
      ],
      ["JSON", () => JSON.parse(json(Graph.make()))],
      [
        "Файлы",
        () => URL.revokeObjectURL(URL.createObjectURL(new Blob(["test"]))),
      ],
      [
        "Хранение",
        () => {
          check(!guestStore);
          const key = "studio-test-" + Date.now();
          localStorage.setItem(key, "1");
          localStorage.removeItem(key);
        },
      ],
    ])
      try {
        fn();
      } catch {
        failures.push(name);
      }
    return failures;
  }
  function render() {
    const saved = state();
    let l;
    try {
      l = lesson(saved.lesson);
    } catch {
      const starter = Graph.make("dev", ["button", "led"]);
      starter.edges = [];
      l = lesson({
        format: "studio-lesson-1",
        id: "LED-1",
        led: "010",
        boardLock: true,
        starter,
      });
    }
    popup(
      "Класс · Flow",
      `<div class="studio07">
 <p>Кнопка → LED. Входы по шагам · 0, 1, 0. Сравниваются первые кнопка и светодиод. Проверка в симуляторе, без платы.</p>
 <div class="wrap"><label>Код урока <input id="lessonId" maxlength=32></label><label>Ожидаемые выходы <input id="expected07" maxlength=3 size=4></label><label><input type=checkbox id="lock07"> Не менять плату</label></div>
 <details><summary>Преподаватель · раздать задание</summary>
 <p>Исходная схема попадёт в файл ученика. Выберите заготовку без готового решения. Имя, заметки и история удаляются.</p>
 <div class="wrap">${button("starter07", "Взять текущую схему")}${button("template07", "Скачать урок JSON")}${button("offline07", "Комплект ZIP")}</div><pre id="starterView"></pre></details>
 <div class="wrap"><label>Загрузить урок <input type=file id="loadLesson" accept=".json"></label>${button("openLesson", "Открыть заготовку")}${button("ready07", "Готовность класса")}</div>
 <details open><summary>Ученик · текущая схема</summary>
 <div class="wrap"><input placeholder="Код ученика" maxlength=32 id="student07">${button("verify07", "Проверить")}${button("work07", "Сдать JSON")}</div>
 <label>Загрузить отзыв <input type=file id="loadFeedback" accept=".json"></label><div id="advice07"></div>
 <div class="wrap">${button("role07", "")}${["Схема", "Провода", "Проверка"].map((s, i) => `<label><input type=checkbox data-step07="${i}"> ${s}</label>`).join("")}</div></details>
 <details><summary>Преподаватель · проверить группу</summary>
 <label>Коды учеников через пробел <input id="roster07"></label><label>Работы JSON <input type=file accept=".json" multiple id="batch07"></label>
 <label>Папка группы <input type=file multiple webkitdirectory id="folder07"></label>
 <div class="wrap">${["Плата", "Код", "Шаг 1", "Шаг 2", "Шаг 3"].map((s, i) => `<label>${s}<input type=number min=0 max=100 value=${[10, 30, 20, 20, 20][i]} data-weight07="${i}"></label>`).join("")}</div><p id="summary07"></p>
 <div id="grades07"></div><label>Блок № <input id="ref07" type=number min=0 max=1000000 value=0></label><textarea id="feedback07" placeholder="Отзыв для выбранной работы" maxlength=1200></textarea></details>
 <output role=status id="answer07"></output></div>`,
    );
    const out = qs("#answer07"),
      id = qs("#lessonId"),
      pattern = qs("#expected07"),
      lock = qs("#lock07"),
      student = qs("#student07");
    let rows = [],
      token = 0;
    function refresh() {
      id.value = l.id;
      pattern.value = l.led;
      lock.checked = l.boardLock;
      qs("#starterView").textContent =
        l.starter.board +
        " · " +
        l.starter.nodes.map((n) => "#" + n.id + " " + n.type).join(", ") +
        " · проводов " +
        l.starter.edges.length;
    }
    refresh();
    const sync = () => {
      l = lesson({
        ...l,
        id: id.value,
        led: pattern.value,
        boardLock: lock.checked,
      });
      store({ lesson: l });
      return l;
    };
    function action(key, fn, type = "onclick") {
      qs("#" + key)[type] = async (e) => {
        try {
          out.textContent = "";
          await fn(e);
        } catch (err) {
          out.textContent = err.message;
        }
      };
    }
    action("ready07", () => {
      out.textContent =
        ready().join(", ") || "Готово · препятствий не обнаружено";
    });
    action("starter07", () => {
      sync();
      l.starter = clean(currentDraft().p);
      sync();
      refresh();
      report();
    });
    action("openLesson", () => {
      sync();
      dismiss();
      openProject(l.starter, "Урок " + l.id);
    });
    action("template07", () => download("lesson.json", json(sync())));
    action("offline07", async () => {
      sync();
      await Vault.pack(
        "Mango-Lesson.zip",
        new Map([
          ["lesson.json", json(l)],
          ["diagram.svg", Engineering.svg(l.starter)],
          [
            "README.txt",
            "В автономной Mango Studio откройте Класс, загрузите lesson.json, откройте заготовку. Соедините кнопку с LED и вернитесь в Класс для проверки.",
          ],
        ]),
      );
    });
    action(
      "loadLesson",
      async (e) => {
        const data = lesson(await read(e.target.files[0]));
        if (!out.isConnected) return;
        l = data;
        refresh();
        store({ lesson: l });
        rows = [];
        report();
        out.textContent = "Урок загружен";
      },
      "onchange",
    );
    function verify() {
      const t = grade(sync(), currentDraft().p);
      out.textContent =
        "LED · " +
        t.actual +
        " / " +
        l.led +
        " · " +
        t.checks.map((b) => (b ? "✓" : "×")).join(" ") +
        " " +
        t.error;
    }
    action("verify07", verify);
    action("work07", () => {
      check(code(student.value));
      sync();
      download(
        "work-" + student.value + ".json",
        json({
          format: "studio-work-1",
          lesson: l.id,
          id: student.value,
          p: clean(currentDraft().p),
        }),
      );
    });
    const role = qs("#role07");
    function toggle() {
      role.textContent = state().review ? "Проверяю ⇄" : "Собираю ⇄";
    }
    toggle();
    role.onclick = () => {
      store({ review: !state().review });
      toggle();
    };
    const steps = all("[data-step07]");
    steps.forEach((el, i) => {
      el.checked = !!saved.steps?.[i];
      el.onchange = () => store({ steps: steps.map((e) => e.checked) });
    });
    const feedback = qs("#advice07");
    function comment(v) {
      feedback.textContent = "";
      if (
        !v ||
        v.lesson !== l.id ||
        !Number.isSafeInteger(v.node) ||
        typeof v.text !== "string"
      )
        return;
      const found = currentDraft().p.nodes.some((n) => n.id === v.node);
      feedback.textContent =
        (v.node
          ? "#" + v.node + (found ? "" : " · блок отсутствует") + " · "
          : "") + v.text;
    }
    comment(saved.feedback);
    action(
      "loadFeedback",
      async (e) => {
        const v = await read(e.target.files[0]);
        if (!out.isConnected) return;
        check(
          v.format === "studio-feedback-1" &&
            v.lesson === l.id &&
            v.id === student.value &&
            code(v.id) &&
            typeof v.text === "string" &&
            Number.isSafeInteger(v.node),
        );
        store({ feedback: v });
        comment(v);
      },
      "onchange",
    );
    function report() {
      const weights = all("[data-weight07]").map((x) => x.valueAsNumber);
      check(weights.every((v) => v >= 0 && v <= 100) && weights.some(Boolean));
      const res = evaluate(
        sync(),
        rows,
        qs("#roster07")
          .value.split(/[\s,]+/)
          .filter(Boolean),
        weights,
      );
      qs("#summary07").textContent =
        "Ошибок файлов или урока · " +
        res.bad +
        " · нет работ · " +
        (res.missing.join(", ") || "—") +
        "\nУспехи / попытки · " +
        res.stats.map((x) => x.join("/")).join(" · ");
      const list = qs("#grades07");
      list.replaceChildren();
      res.attempts.forEach((a, i) => {
        const row = document.createElement("details"),
          changes = diff(l.starter, a.p);
        row.innerHTML = `<summary>${esc(a.id)} · №${a.attempt} · ${a.score}% · ${a.checks.map((c) => (c ? "✓" : "×")).join(" ")}</summary>${esc(a.error)}<div class=wrap>${changes.map(([n, text]) => `<button data-jump07="${n}">#${n} ${esc(text)}</button>`).join("")}</div>${button("review07" + i, "Скачать отзыв")}`;
        list.append(row);
        for (const b of all("[data-jump07]", row))
          b.onclick = () => {
            const n = +b.dataset.jump07;
            if (n && !a.p.nodes.some((x) => x.id === n)) {
              out.textContent = "Блок удалён";
              return;
            }
            dismiss();
            openProject(a.p, "Проверка · " + a.id);
            if (n) location.hash = "Flow/node-" + n;
          };
        bind("#review07" + i, () =>
          download(
            "feedback-" + a.id + ".json",
            json({
              format: "studio-feedback-1",
              id: a.id,
              lesson: l.id,
              node: +qs("#ref07").value,
              text: qs("#feedback07").value,
            }),
          ),
        );
      });
    }
    for (const el of [
      ...all("[data-weight07]"),
      qs("#roster07"),
      id,
      pattern,
      lock,
    ])
      el.oninput = () => {
        try {
          report();
        } catch (e) {
          out.textContent = e.message;
        }
      };
    for (const key of ["batch07", "folder07"])
      action(
        key,
        async (e) => {
          const ticket = ++token,
            files = Array.from(e.target.files);
          check(
            files.length <= 250 &&
              files.reduce((s, f) => s + f.size, 0) <= 12e6,
          );
          const loaded = await Promise.all(
            files.map((f) => read(f).catch(() => null)),
          );
          if (!out.isConnected || ticket !== token) return;
          rows = loaded;
          report();
        },
        "onchange",
      );
  }
  function savedRuns() {
    const history = engineeringData().experiments07;
    if (!Array.isArray(history)) return [];
    return history
      .slice(0, 12)
      .filter(
        (r) =>
          r &&
          ["instrument", "at", "csv", "Method", "Result"].every(
            (k) => typeof r[k] === "string",
          ),
      );
  }
  function openRun(key) {
    const r = savedRuns().find((r) => Catalog.id("run", r) === key);
    if (!r)
      return toast(
        tr(
          "Опыт больше не хранится в этом профиле",
          "Run unavailable in this profile",
        ),
      );
    popup(tr("Протокол опыта", "Experiment record"), '<pre id="run07"></pre>');
    qs("#run07").textContent = [
      r.instrument + " · " + r.at,
      r.revision,
      r.Method,
      r.csv,
      r.readings,
      r.Result,
    ].join("\n\n");
  }
  function book() {
    const entries = Catalog.entries(),
      notes = Connect07.events().filter(
        (e) =>
          ["sim", "flight", "weather", "program", "note"].includes(e.type) &&
          Number.isSafeInteger(e.at) &&
          e.at > 0,
      );
    const runs = savedRuns();
    popup(
      "Личный справочник",
      `<p>Выберите проекты, опыты и выводы. Файл содержит только отмеченные записи. Сохраните Markdown рядом с Mango-Studio.html и откройте нужный профиль.</p>${[...entries.map((e) => e.name), ...notes.map((n) => new Date(n.at).toLocaleString() + " · " + n.text), ...runs.map((r) => r.instrument + " · " + r.at)].map((s, i) => `<label><input type=checkbox data-book07="${i}"> ${esc(s)}</label><br>`).join("")}${button("bookDownload", "Markdown")}`,
    );
    bind("#bookDownload", () => {
      const list = all("[data-book07]:checked")
        .map((b) => +b.dataset.book07)
        .map((i) => {
          const e = entries[i],
            note = notes[i - entries.length];
          const plain = (s) =>
            String(s)
              .replace(/[\r\n]/g, " ")
              .replace(/[\\`*_{}\[\]()<>#!|]/g, "\\$&");
          const run = runs[i - entries.length - notes.length];
          if (run)
            return (
              "## " +
              plain(run.instrument) +
              " · " +
              plain(run.at) +
              "\n\n" +
              plain(run.Result) +
              "\n\n[Протокол опыта](Mango-Studio.html#Lab/" +
              Catalog.id("run", run) +
              ")"
            );
          return e
            ? "## " +
                plain(e.name) +
                "\n\n[Открыть](Mango-Studio.html#Library/" +
                e.uuid +
                ")\n\n    " +
                json(e.doc)
            : "> " +
                plain(note.text) +
                "\n\n[Запись опыта](Mango-Studio.html#Lab/log-" +
                note.at +
                ")";
        });
      download("Mango-Book.md", "# Mango Studio\n\n" + list.join("\n\n"));
    });
  }
  return { render, book, openRun, clean, grade, evaluate, diff, ready };
})();
