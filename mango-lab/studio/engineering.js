// Pure graph tools are shared with the Node tests. Keep test inputs independent
// of wall time so a failure can be reproduced from a downloaded project.
const Engineering = ((G) => {
  const digital = ["button", "touch", "expander"];
  const ranges = {
    dht: [0, 80],
    humidity: [0, 100],
    pressure: [0, 1200],
    ads: [0, 32767],
    lux: [0, 54612],
    ds: [-55, 125],
    encoder: [-1, 1],
    hour: [0, 23],
  };
  const limits = (p, n) =>
    n.type === "analog"
      ? [0, G.boards[p.board].max]
      : digital.includes(n.type)
        ? [0, 1]
        : ranges[n.type];
  const color = (n) => ["#117f78", "#9654ce", "#bd631f"][G.def[n.type][1]];
  const unit = (n) =>
    ({
      dht: "°C",
      ds: "°C",
      humidity: "%",
      pressure: "hPa",
      analog: "ADC",
      ads: "ADC",
      lux: "lx",
      encoder: "±",
      hour: "h",
      add: "N",
      value: "N",
      counter: "N",
      mult: "N",
      pass: "N",
    })[n.type] || "0/1";
  function downstream(p, ids) {
    const set = new Set(ids);
    for (const id of set)
      for (const [a, b] of p.edges) if (a === id) set.add(b);
    return set;
  }
  function layout(p) {
    const { order, links } = G.validate(p, false),
      levels = {},
      counts = [];
    for (const n of order) {
      const depth = Math.max(
        0,
        ...links.get(n.id).map((x) => (levels[x] ?? -1) + 1),
      );
      n.x = 32 + depth * 290;
      n.y = 80 + 180 * (counts[depth] ?? 0);
      counts[depth] = (counts[depth] ?? 0) + 1;
      levels[n.id] = depth;
    }
  }
  function fragment(p, ids) {
    const nodes = p.nodes.filter((n) => ids.has(n.id)),
      edges = p.edges.filter(([a, b]) => ids.has(a) && ids.has(b));
    return structuredClone({ ...G.bare(p.board), nodes, edges });
  }
  function paste(p, source) {
    G.validate(source, false);
    const y =
        Math.max(0, ...p.nodes.map((n) => n.y + 176)) -
        Math.min(...source.nodes.map((n) => n.y)),
      ids = new Map();
    for (const a of source.nodes) {
      const n = G.node(p, a.type, a.x, a.y + y);
      n.value = a.value;
      if (a.note) n.note = a.note;
      if (a.group) n.group = a.group;
      ids.set(a.id, n.id);
    }
    for (const [a, b, k] of source.edges)
      G.connect(p, ids.get(a), ids.get(b), k);
    return new Set(ids.values());
  }
  function reassign(p, key) {
    const base = G.bare(key),
      copy = structuredClone(p);
    copy.board = key;
    // Reserve buses and constrained ADC pins before generic digital pins.
    const rank = (t) =>
      [
        "tft",
        "ads",
        "hour",
        "expander",
        "expOut",
        "lux",
        "pressure",
        "touch",
        "oled",
      ].includes(t)
        ? 0
        : t === "analog"
          ? 1
          : 2;
    for (const n of [...copy.nodes].sort((a, b) => rank(a.type) - rank(b.type)))
      n.pins = G.node(base, n.type, 0, 0).pins;
    return copy;
  }
  function issues(p) {
    const items = [],
      { links } = G.validate(p, false);
    for (const n of p.nodes) {
      if (G.def[n.type][1] !== 2 && !p.edges.some(([a]) => a === n.id))
        items.push([n.id, "OUT"]);
      links.get(n.id).forEach((v, i) => {
        if (v === null) items.push([n.id, "IN " + (i + 1)]);
      });
      for (const [i, pin] of n.pins.entries()) {
        try {
          G.plan(p);
        } catch (e) {
          if (!e.message.includes("GPIO " + pin + " ")) continue;
          const free = G.options(G.boards[p.board], n.type).filter((x) => {
            const copy = structuredClone(p);
            copy.nodes.find((a) => a.id === n.id).pins[i] = x;
            try {
              G.plan(copy);
              return true;
            } catch {
              return false;
            }
          });
          items.push([n.id, "GPIO " + pin + " → " + (free.join(", ") || "—")]);
        }
      }
    }
    return items;
  }

  // Search only obstacle boundaries, never every pixel of a million-unit canvas.
  function detour(nodes, sx, sy, ex, ey, clear) {
    if (!clear(sx, sy, sx, sy) || !clear(ex, ey, ex, ey)) return null;
    const unique = (a) => [...new Set(a)].sort((a, b) => a - b);
    const xs = unique([sx, ex, ...nodes.flatMap((n) => [n.x - 10, n.x + 206])]);
    const ys = unique([sy, ey, ...nodes.flatMap((n) => [n.y - 13, n.y + 137])]);
    const w = xs.length,
      index = (x, y) => ys.indexOf(y) * w + xs.indexOf(x);
    const start = index(sx, sy),
      goal = index(ex, ey),
      queue = [start];
    const prev = new Int32Array(w * ys.length).fill(-1);
    prev[start] = start;
    for (let i = 0; i < queue.length && prev[goal] < 0; i++) {
      const at = queue[i],
        x = at % w,
        y = Math.floor(at / w);
      for (const [u, v] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        const to = v * w + u;
        if (
          u < 0 ||
          u >= w ||
          v < 0 ||
          v >= ys.length ||
          prev[to] >= 0 ||
          !clear(xs[x], ys[y], xs[u], ys[v])
        )
          continue;
        prev[to] = at;
        queue.push(to);
      }
    }
    if (prev[goal] < 0) return null;
    const path = [];
    for (let at = goal; at !== start; at = prev[at]) {
      path.push(
        at % w === prev[at] % w
          ? "V" + ys[Math.floor(at / w)]
          : "H" + xs[at % w],
      );
    }
    return "H" + sx + path.reverse().join("");
  }
  // Prefer a short elbow. If it crosses another card, search clear horizontal
  // lanes above/below the cards. Overlapping cards can still obstruct a port.
  function wire(p, [a, b, k]) {
    const l = p.nodes.find((n) => n.id === a),
      r = p.nodes.find((n) => n.id === b);
    const x = l.x + 196,
      y = l.y + 62,
      u = r.x,
      v = r.y + 62 + (G.def[r.type][0] === 2 ? (k ? 20 : -20) : 0);
    const clear = (x, y, u, v) =>
      !p.nodes.some(
        (n) =>
          Math.max(x, u) > n.x - 9 &&
          Math.min(x, u) < n.x + 205 &&
          Math.max(y, v) > n.y - 12 &&
          Math.min(y, v) < n.y + 136,
      );
    const start = x + 26,
      end = u - 26,
      mid = (x + u) / 2;
    let path;
    if (
      u - x >= 54 &&
      clear(start, y, mid, y) &&
      clear(mid, y, mid, v) &&
      clear(mid, v, end, v)
    )
      path = "H" + mid + "V" + v;
    else {
      const candidates = [
        (y + v) / 2,
        ...p.nodes.flatMap((n) => [n.y - 25, n.y + 149]),
      ].sort(
        (a, b) =>
          Math.abs(a - y) + Math.abs(a - v) - Math.abs(b - y) - Math.abs(b - v),
      );
      const lane = candidates.find(
        (h) =>
          clear(start, y, start, h) &&
          clear(start, h, end, h) &&
          clear(end, h, end, v),
      );
      path =
        lane === undefined
          ? detour(p.nodes, start, y, end, v, clear)
          : "H" + start + "V" + lane + "H" + end + "V" + v;
      if (path === null) path = "H" + start + "V" + v;
    }
    return {
      d: "M" + x + " " + y + path + "H" + (u - 12),
      x: x + 13,
      y: y - 9,
      color: color(l),
      unit: unit(l),
    };
  }
  const marker =
    '<defs><marker id="tip" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#cc651d" stroke="none"/></marker></defs>';
  function bounds(p) {
    const x = Math.min(0, ...p.nodes.map((n) => n.x - 60)),
      y = Math.min(0, ...p.nodes.map((n) => n.y - 60));
    return [
      x,
      y,
      Math.max(200, ...p.nodes.map((n) => n.x + 265)) - x,
      Math.max(120, ...p.nodes.map((n) => n.y + 205)) - y,
    ];
  }
  function signals(p, live) {
    return (
      marker +
      p.edges
        .map((edge, i) => {
          const w = wire(p, edge);
          return (
            '<path stroke="' +
            w.color +
            '" stroke-width="3" fill="none" marker-end="url(#tip)" data-wire="' +
            i +
            '" d="' +
            w.d +
            '"/><text x="' +
            w.x +
            '" y="' +
            w.y +
            '" font-size="12" stroke="none" fill="' +
            w.color +
            '">' +
            w.unit +
            "</text>" +
            (live
              ? '<path class="hit" data-cut="' +
                i +
                '" d="' +
                w.d +
                '"><title>' +
                tr("Разъединить", "Disconnect") +
                "</title></path>"
              : "")
          );
        })
        .join("")
    );
  }
  function svg(p) {
    const [x, y, w, h] = bounds(p);
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' +
      [x, y, w, h + 40].join(" ") +
      '" font-family="sans-serif"><rect x="' +
      x +
      '" y="' +
      y +
      '" width="100%" height="100%" fill="#f6faf9"/>' +
      signals(p, false) +
      p.nodes
        .map(
          (n) =>
            '<g transform="translate(' +
            n.x +
            " " +
            n.y +
            ')"><rect rx="16" width="196" height="124" fill="white" stroke="' +
            color(n) +
            '" stroke-width="3"/><text x="14" y="28">#' +
            n.id +
            " " +
            esc(blockName(n.type)) +
            '</text><text x="14" y="60">' +
            (n.pins.length ? "GPIO " + n.pins.join(", ") : "") +
            '</text><text x="14" y="81">' +
            (G.def[n.type][4] ? n.value + " " + G.def[n.type][4] : "") +
            '</text><text x="14" y="106">' +
            esc((n.note || "").slice(0, 18)) +
            "</text></g>",
        )
        .join("") +
      '<text x="' +
      (x + 12) +
      '" y="' +
      (y + h - 36) +
      '">' +
      esc(G.boards[p.board].label) +
      "</text>" +
      [0, 1, 2]
        .map(
          (i) =>
            '<text x="' +
            (x + 12 + i * 90) +
            '" y="' +
            (y + h - 10) +
            '" fill="' +
            color({ type: ["analog", "pass", "led"][i] }) +
            '">' +
            groupName(i) +
            "</text>",
        )
        .join("") +
      "</svg>"
    );
  }
  const rows = (p) => p.nodes.filter((n) => limits(p, n));
  function stimuli(
    p,
    mode = "boundary",
    count = 120,
    step = 10,
    seed = 42,
    bounce = 25,
  ) {
    const inputs = rows(p),
      rtc = mode === "rtc";
    let state = seed >>> 0;
    const rng = () =>
      (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
    const times = Array.from({ length: count }, (_, i) => i * step);
    return [
      ["ms", ...(rtc ? ["VCC"] : []), ...inputs.map((n) => n.id)],
      ...times.map((t, i) => [
        (mode === "wrap" ? 4294967196 : 0) + t,
        ...(rtc ? [+(i < 9 || i > 12)] : []),
        ...inputs.map((n) => {
          const [min, max] = limits(p, n);
          const gates = p.edges
            .filter(([a]) => n.id === a)
            .map(([, id]) => p.nodes.find((n) => n.id === id))
            .filter((n) => n.type === "threshold")
            .flatMap((n) => [n.value - 1, n.value, n.value + 1]);
          const vals = [min, ...gates, max];
          if (mode === "noise")
            return min + Math.floor(rng() * (max - min + 1));
          if (mode === "fault" && i % 4 >= 2)
            return i % 4 === 2 ? "OPEN" : "NaN";
          if (mode === "bounce" && digital.includes(n.type))
            return t < bounce ? i % 2 : 1;
          if (n.type === "hour" && mode === "rtc")
            return Math.floor(t / 3600000) % 24;
          const index = digital.includes(n.type) ? Math.floor(i / 6) : i;
          return Math.min(max, Math.max(min, vals[index % vals.length]));
        }),
      ]),
    ]
      .map((a) => a.join(","))
      .join("\n");
  }
  function simulate(p, csv, muted = new Set()) {
    if (typeof csv !== "string" || csv.length > 64000)
      throw Error("CSV ≤ 64 KB");
    const [header, ...data] = csv
      .trim()
      .split(/\r?\n/)
      .map((s) => s.split(/[,;]/).map((v) => v.trim()));
    const power = header[1] === "VCC";
    const inputs = header
      .slice(power ? 2 : 1)
      .map((id) => rows(p).find((n) => n.id === Number(id.replace(/^#/, ""))));
    if (
      header[0] !== "ms" ||
      !data.length ||
      data.length > 2000 ||
      inputs.includes(undefined) ||
      new Set(inputs).size !== inputs.length
    )
      throw Error("CSV · ms, #ID, … · 1–2000");
    const mem = {},
      out = p.nodes.filter((n) => G.def[n.type][1] === 2).map((n) => n.id);
    let last = -1,
      epoch = 0,
      wasOff = false;
    const samples = data.map((row, i) => {
      const t = Number(row[0]),
        faults = [];
      if (
        row.length !== header.length ||
        !row[0] ||
        !Number.isSafeInteger(t) ||
        t <= last
      )
        throw Error("CSV · " + (i + 2));
      last = t;
      if (power && !["0", "1"].includes(row[1])) throw Error("VCC · 0/1");
      const off = power && row[1] === "0";
      if (wasOff && !off) {
        epoch = t;
        for (const n of p.nodes) delete mem[n.id];
      }
      wasOff = off;
      inputs.forEach((n, j) => {
        const raw = row[j + (power ? 2 : 1)],
          val = Number(raw),
          m = (mem[n.id] ??= {}),
          [lo, hi] = limits(p, n);
        if (["OPEN", "NaN"].includes(raw)) {
          faults.push(n.id);
          if (raw === "NaN") return;
        } else if (!raw || !Number.isInteger(val) || val < lo || val > hi)
          throw Error(
            "CSV · " + (i + 2) + " · #" + n.id + " · " + lo + "…" + hi,
          );
        if (digital.includes(n.type)) m.pressed = raw !== "OPEN" && !!val;
        else m.level = raw === "OPEN" ? 0 : val;
      });
      G.run(p, mem, t - epoch, { debounce: true, muted, rtcMs: t });
      if (off) for (const n of p.nodes) if (n.type !== "hour") mem[n.id].y = 0;
      return {
        t,
        faults,
        values: Object.fromEntries(p.nodes.map((n) => [n.id, mem[n.id].y])),
      };
    });
    return { samples, out };
  }
  function reference({ samples, out }) {
    return samples.map((s) => [s.t, ...out.map((id) => s.values[id])]);
  }
  function mismatch(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++)
      if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return i;
    return -1;
  }
  function widths(trace, i) {
    let start = null;
    const result = [];
    for (const row of trace) {
      if (row[i] && start === null) start = row[0];
      if (!row[i] && start !== null) {
        result.push(row[0] - start);
        start = null;
      }
    }
    return result;
  }
  function vcd(p, samples) {
    return (
      [
        "$timescale 1ms $end",
        "$scope module flow $end",
        ...p.nodes.map(
          (n) => "$var wire 32 v" + n.id + " " + n.type + n.id + " $end",
        ),
        "$upscope $end",
        "$enddefinitions $end",
        ...samples.flatMap((s) => [
          "#" + s.t,
          ...p.nodes.map(
            (n) => "b" + (s.values[n.id] >>> 0).toString(2) + " v" + n.id,
          ),
        ]),
      ].join("\n") + "\n"
    );
  }
  function truth(n) {
    const binary = G.def[n.type][0] === 2;
    const p = G.make("dev", ["value", n.type, "debug"]);
    p.nodes[1].value = n.value;
    if (binary) G.connect(p, G.node(p, "value", 0, 0).id, 2, 1);
    return [
      binary ? "A,B,Y" : "A,Y",
      ...Array.from({ length: binary ? 4 : 2 }, (_, i) => {
        const a = i % 2,
          b = i >> 1;
        p.nodes[0].value = a;
        if (binary) p.nodes[3].value = b;
        return [a, ...(binary ? [b] : []), G.run(p, {}, 0)[2].y].join(",");
      }),
    ].join("\n");
  }
  return {
    limits,
    color,
    unit,
    downstream,
    layout,
    fragment,
    paste,
    reassign,
    issues,
    bounds,
    signals,
    wire,
    svg,
    stimuli,
    simulate,
    reference,
    mismatch,
    widths,
    vcd,
    truth,
  };
})(typeof Graph === "undefined" ? require("../flow/graph") : Graph);
if (typeof module !== "undefined") module.exports = Engineering;

function simulationBench(p, muted, commit) {
  const E = Engineering,
    old = p.testRun;
  popup(
    tr("Тест сигналов", "Signal test"),
    `<section class="eng">
  <p>${tr("Шаг задаёт виртуальное время. CSV с заголовком ms и номерами входов. Кнопка меняется после 30 мс. OPEN подаёт 0, NaN удерживает значение. При VCC = 0 работают только часы DS3231.", "Virtual time advances per row. CSV headers are ms and input IDs. Button debounce is 30 ms. OPEN forces zero, NaN holds the reading. Only the DS3231 runs when VCC = 0.")}</p>
  <div class="wrap"><label>${tr("Сценарий", "Scenario")}<select id="scenarioType">${Object.entries(
    {
      boundary: tr("Границы", "Boundaries"),
      noise: tr("Шум", "Noise"),
      fault: tr("Обрыв", "Fault"),
      bounce: tr("Дребезг", "Bounce"),
      wrap: "millis() ↻",
      rtc: "RTC 24 h",
    },
  )
    .map(([k, v]) => '<option value="' + k + '">' + v + "</option>")
    .join("")}</select></label>
  ${[
    ["steps", tr("Строки", "Rows"), 120, 1, 2000],
    ["stride", "Δ ms", 10, 1, 86400000],
    ["noiseSeed", "Seed", 42, 0, 1e9],
    ["bounce", tr("Дребезг, мс", "Bounce, ms"), 25, 0, 5000],
  ]
    .map(
      ([id, l, v, min, max]) =>
        `<label>${l}<input id="${id}" type="number" min="${min}" max="${max}" value="${v}" required></label>`,
    )
    .join("")}
  ${button("generateCsv", tr("Создать CSV", "Generate CSV"))}</div>
  <input aria-label="CSV" type="file" id="loadCsv" accept=".csv">
  <textarea id="signalCsv" aria-label="CSV" rows="4"></textarea>
  <div class="wrap">${button("stepSignal", tr("Шаг", "Step"))}${button("breakSignal", tr("До изменения", "Until change"))}${button("runSignal", tr("Прогон", "Run"), "primary")}${button("saveSignal", tr("Запомнить эталон", "Set reference"))}${button("saveVCD", "VCD")}${button("saveCSV", "CSV")}</div>
  <div role="status" id="signalStatus"></div><div id="oscillo"></div></section>`,
  );
  const csv = qs("#signalCsv"),
    status = qs("#signalStatus"),
    chart = qs("#oscillo");
  csv.value = old?.csv ?? E.stimuli(p);
  let cursor = -1;
  csv.oninput = () => {
    cursor = -1;
    chart.replaceChildren();
    status.textContent = "";
  };
  bind("#generateCsv", () => {
    if (!all(".eng [type=number]").every((x) => x.reportValidity())) return;
    const mode = qs("#scenarioType").value;
    if (mode === "rtc") {
      qs("#steps").value = 25;
      qs("#stride").value = 3600000;
    }
    csv.value = E.stimuli(
      p,
      mode,
      ...["steps", "stride", "noiseSeed", "bounce"].map((k) =>
        Number(qs("#" + k).value),
      ),
    );
    csv.oninput();
    run("runSignal");
  });
  qs("#loadCsv").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      if (f.size > 64000) throw Error("CSV ≤ 64 KB");
      csv.value = await f.text();
      csv.oninput();
      run("runSignal");
    } catch (e) {
      status.textContent = e.message;
    }
  };
  function run(action) {
    try {
      const trace = E.simulate(p, csv.value, muted),
        ref = E.reference(trace),
        { samples, out } = trace;
      if (action === "saveVCD") return download("Flow.vcd", E.vcd(p, samples));
      if (action === "saveCSV") return download("signals.csv", csv.value);
      if (action === "saveSignal") {
        const testRun = { csv: csv.value, ref, out };
        if (new Blob([JSON.stringify({ ...p, testRun })]).size > 96000)
          throw Error(
            tr("Уменьшите тест до 96 КБ", "Reduce test size to 96 KB"),
          );
        dismiss();
        commit(() => (p.testRun = testRun));
        return;
      }
      const diff = old
        ? String(old.out) === String(out)
          ? E.mismatch(ref, old.ref)
          : 0
        : -1;
      if (action === "stepSignal") cursor = (cursor + 1) % samples.length;
      else if (action === "breakSignal") {
        const start = cursor < 0 || cursor === samples.length - 1 ? 0 : cursor;
        cursor = samples.findIndex(
          (s, i) =>
            i > start &&
            out.some((k) => s.values[k] !== samples[start].values[k]),
        );
        if (cursor < 0) cursor = samples.length - 1;
      } else
        cursor = diff >= 0 && diff < samples.length ? diff : samples.length - 1;
      const sample = samples[cursor],
        end = samples.at(-1).t;
      const x = (t) =>
        Math.round(
          110 + (380 * (t - samples[0].t)) / (end - samples[0].t || 1),
        );
      status.textContent =
        (old
          ? (diff < 0
              ? "✓ " + tr("Совпадает", "Match")
              : "⚠ Δ " + tr("Шаг", "Step") + " " + (diff + 1)) + " · "
          : "") +
        (cursor + 1) +
        "/" +
        samples.length +
        " · " +
        sample.t +
        " ms" +
        (sample.faults.length ? " ⚠ #" + sample.faults.join(", #") : "");
      chart.innerHTML =
        '<svg viewBox="0 0 500 ' +
        (p.nodes.length * 43 + 24) +
        '">' +
        p.nodes
          .map((n, i) => {
            const values = samples.map((s) => s.values[n.id]),
              min = Math.min(...values, 0),
              max = Math.max(...values, 1),
              y = i * 43 + 31;
            const d = values
              .map(
                (v, j) =>
                  (j ? "H" : "M") +
                  x(samples[j].t) +
                  (j ? "V" : " ") +
                  Math.round(y - (24 * (v - min)) / (max - min)),
              )
              .join("");
            return `<text x="2" y="${y}" fill="currentColor">#${n.id} · ${sample.values[n.id]}</text><path fill="none" stroke="${E.color(n)}" stroke-width="2" d="${d}"/>`;
          })
          .join("") +
        '<path stroke="currentColor" d="M' +
        x(sample.t) +
        " 0v" +
        p.nodes.length * 43 +
        '"/><text x="110" y="' +
        (p.nodes.length * 43 + 14) +
        '" fill="currentColor">' +
        samples[0].t +
        "…" +
        end +
        " ms</text></svg>" +
        out
          .map(
            (k, i) =>
              "<p>#" +
              k +
              " · HIGH ms · " +
              (old && String(old.out) === String(out)
                ? esc(E.widths(old.ref, i + 1).join(", ")) + " → "
                : "") +
              E.widths(ref, i + 1).join(", ") +
              "</p>",
          )
          .join("");
    } catch (e) {
      chart.replaceChildren();
      status.textContent = e.message;
    }
  }
  for (const id of [
    "stepSignal",
    "breakSignal",
    "runSignal",
    "saveSignal",
    "saveVCD",
    "saveCSV",
  ])
    bind("#" + id, () => run(id));
  run("runSignal");
  cursor = -1;
}

function engineeringData() {
  const x = get("engineering", {});
  return x && typeof x === "object" && !Array.isArray(x) ? x : {};
}
function saveEngineering(patch) {
  return save("engineering", { ...engineeringData(), ...patch });
}

// Calculations use user-entered ratings. Never infer a safe current rating
// from a GPIO number or a nominal regulator voltage.
function wiringExtras(place, p) {
  const board = Graph.boards[p.board],
    plan = new Map(Graph.plan(p)),
    stock = engineeringData().stock || {};
  const parts = new Map();
  const add = (name, count = 1) =>
    parts.set(name, (parts.get(name) || 0) + count);
  add(board.label);
  for (const n of p.nodes) {
    if (
      Graph.def[n.type][1] === 1 ||
      ["debug", "value", "timer"].includes(n.type)
    )
      continue;
    if (["expander", "expOut"].includes(n.type)) {
      parts.set("MCP23017", 1);
      if (n.type === "expOut") {
        add("LED");
        add("330 Ω");
      }
      continue;
    }
    if (n.type === "ads" && parts.has(blockName(n.type))) continue;
    add(blockName(n.type), n.type === "pixels" ? n.value : 1);
    if (n.type === "led") add("330 Ω");
    if (["ds", "humidity", "dht"].includes(n.type)) add("4.7 kΩ");
  }
  const entries = [...parts],
    volts = board.adcV || board.volts;
  const pins =
    p.board === "dev"
      ? [
          [
            "EN",
            "VP",
            "VN",
            34,
            35,
            32,
            33,
            25,
            26,
            27,
            14,
            12,
            13,
            "GND",
            "VIN",
          ],
          [23, 22, "TX", "RX", 21, 19, 18, 5, 17, 16, 4, 2, 15, "GND", "3V3"],
        ]
      : [];
  const map = pins.length
    ? '<div class="boardMap">' +
      pins
        .map(
          (column) =>
            "<div>" +
            column
              .map(
                (pin) =>
                  '<div class="' +
                  (plan.has(pin) ? "used" : "") +
                  '">' +
                  pin +
                  " " +
                  esc(plan.get(pin) || "") +
                  "</div>",
              )
              .join("") +
            "</div>",
        )
        .join("") +
      "</div><center>USB ↓ · DOIT 30 pin</center>"
    : "";
  const number = (id, l, v, min = 0) =>
    `<label>${l}<input id="${id}" type="number" min="${min}" max="1000000" step="any" required value="${v}"></label>`;
  const exp = p.nodes.filter((n) => ["expander", "expOut"].includes(n.type));
  function expPin(i) {
    const n = exp.find((n) => n.value === i);
    return n ? (n.type === "expOut" ? "OUT #" : "IN #") + n.id : "—";
  }
  place.insertAdjacentHTML(
    "afterbegin",
    `<section class="eng">
    <div class="wrap"><span style="color:#cc6537">━ VCC · ${board.volts} V</span><span style="color:#15947c">━ DATA</span><span style="color:#915ddb">━ CTRL</span></div>
    <p>⚠ ${tr("Подтяжки и нагрузки на загрузочных контактах меняют режим запуска. Проверьте ревизию и отключите нагрузку до прошивки.", "Loads and pull resistors on strapping pins may change boot mode. Verify revision and disconnect loads before flashing.")} ${p.board === "dev" ? "ESP32 · GPIO 0, 2, 5, 12, 15 · Flash 6–11" : p.board === "s3" ? "S3 · Boot 0, 3, 45, 46 · USB 19, 20 · RGB 21" : board.reserved || ""}</p>
    <details><summary>${tr("Подключение по шагам", "Wiring steps")}</summary>${map}
    <ol><li>${tr("Отключите питание. Сверьте уровни и общую землю.", "Disconnect power. Verify levels and common ground.")}</li>
    ${[...plan].map(([pin, l]) => "<li>GPIO " + pin + " → " + esc(l) + "</li>").join("")}
    <li>${tr("Сверьте полярность, сопротивления, лимиты тока и адреса до подачи питания.", "Check polarity, resistors, current budgets and addresses before applying power.")}</li></ol>
    ${exp.length ? "MCP23017 · 0x20<table>" + Array.from({ length: 16 }, (_, i) => "<tr><td>GP" + (i < 8 ? "A" : "B") + (i % 8) + "</td><td>" + expPin(i) + "</td></tr>").join("") + "</table>" : ""}</details>
    <details><summary>${tr("Фото ревизий платы", "Revision photos")}</summary>
    <p>${tr("До четырёх фото в профиле. Они попадут в резервную копию.", "Up to four photos per profile, included in the backup.")} JPEG / PNG ≤ 200 KB</p>
    <label>${tr("Ревизия", "Revision")} <input id="revisionPhoto" maxlength="32" required></label>
    <input type="file" id="boardPhoto" accept="image/jpeg,image/png"><div id="revisionPhotos"></div></details>
    <details><summary>${tr("Детали в наличии", "Parts on hand")}</summary>${entries.map(([k, v], i) => `<label><input type="checkbox" data-stock="${i}" ${stock[k] === true ? "checked" : ""}>${v} × ${esc(k)}</label>`).join("")}${button("partsCSV", "CSV")}</details>
    <details><summary>${tr("Питание и измерения", "Power and measurement")}</summary><p>${tr("Введите ток каждой детали в мА для работы и сна. Оценка без потерь преобразователей.", "Enter total active and sleep mA per line item. Estimate ignores conversion losses.")}</p>
    ${entries.map(([k, v], i) => `<div class="wrap">${v} × ${esc(k)}<select aria-label="V" data-rail="${i}"><option>3.3</option><option>5</option><option>12</option></select>${number("run" + i, "mA", 0)}${number("sleep" + i, "☾", 0)}</div>`).join("")}
    <div class="wrap">${number("capacity", "mAh", 2000)}${number("batteryV", "V", 3.7)}${number("duty", "% ON", 60)}</div>
    <output id="life"></output>
    <h4>${tr("Делитель напряжения", "Voltage divider")}</h4>
    <div class="wrap"><select aria-label="kΩ" id="divider"><option>10/10</option><option>33/10</option><option>100/10</option><option>220/10</option></select>${number("inputV", "Vin max", 5)}</div><output id="vout"></output>
    <h4>${tr("Калибровка по двум точкам", "Two-point calibration")}</h4><div class="wrap">${number("rawA", "ADC 1", 0)}${number("voltA", "V 1", 0)}${number("rawB", "ADC 2", board.max)}${number("voltB", "V 2", volts)}${number("rawNow", "ADC", 512)}</div><output id="cal"></output></details></section>`,
  );
  const photos = engineeringData().photos;
  const album = Array.isArray(photos)
    ? photos
        .filter(
          (x) =>
            typeof x?.image === "string" &&
            /^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/=]{1,270000}$/.test(
              x.image,
            ),
        )
        .slice(0, 4)
    : [];
  const albumArea = qs("#revisionPhotos", place);
  function showAlbum() {
    albumArea.replaceChildren();
    album.forEach(({ board, revision, image }, i) => {
      const img = document.createElement("img"),
        remove = document.createElement("button");
      img.src = image;
      img.style.maxWidth = "100%";
      img.alt = board + " · " + revision;
      remove.textContent = "× " + img.alt;
      remove.onclick = () => {
        album.splice(i, 1);
        saveEngineering({ photos: album });
        showAlbum();
      };
      albumArea.append(img, remove);
    });
  }
  showAlbum();
  qs("#boardPhoto", place).onchange = (e) => {
    const file = e.target.files[0],
      revision = qs("#revisionPhoto").value.trim();
    if (!file) return;
    if (
      !revision ||
      file.size > 200000 ||
      !["image/png", "image/jpeg"].includes(file.type) ||
      album.length >= 4
    )
      return toast(
        tr(
          "Укажите ревизию и проверьте размер фото или освободите место.",
          "Check revision, photo size and free slots.",
        ),
      );
    const reader = new FileReader();
    reader.onload = () => {
      if (!albumArea.isConnected || album.length >= 4) return;
      album.push({ board: board.label, revision, image: reader.result });
      saveEngineering({ photos: album });
      showAlbum();
    };
    reader.readAsDataURL(file);
  };
  const rows = all("[data-stock]", place);
  for (const x of rows)
    x.onchange = () =>
      saveEngineering({
        stock: Object.fromEntries(
          entries.map(([k], i) => [k, rows[i].checked]),
        ),
      });
  bind("#partsCSV", () =>
    download(
      "Parts.csv",
      "name,count,stock\n" +
        entries
          .map(([k, v], i) => [k, v, +rows[i].checked].join(","))
          .join("\n"),
    ),
  );
  function update() {
    const value = (id) => {
      const x = qs("#" + id);
      return x.checkValidity() ? x.valueAsNumber : NaN;
    };
    const d = value("duty") / 100,
      rails = {},
      a = value("rawA"),
      b = value("rawB");
    let mw = 0;
    for (const [i, rail] of all("[data-rail]", place).entries()) {
      const r = rail.value,
        current = d * value("run" + i) + (1 - d) * value("sleep" + i);
      rails[r] = (rails[r] ?? 0) + current;
      mw += r * current;
    }
    qs("#life").textContent =
      d <= 1 && Number.isFinite(mw) && mw > 0
        ? Object.entries(rails)
            .map(([r, c]) => r + " V · " + c.toFixed(2) + " mA")
            .join(" + ") +
          " ≈ " +
          ((value("batteryV") * value("capacity")) / mw).toFixed(1) +
          " h"
        : "—";
    const [r1, r2] = qs("#divider").value.split("/").map(Number),
      u = (value("inputV") * r2) / (r1 + r2);
    qs("#vout").textContent =
      u.toFixed(3) + " V · " + (u > volts ? "⚠ > " : "≤ ") + volts + " V";
    const val =
      value("voltA") +
      ((value("rawNow") - a) * (value("voltB") - value("voltA"))) / (b - a);
    qs("#cal").textContent = Number.isFinite(val) ? val.toFixed(3) + " V" : "—";
  }
  qs(".eng", place).oninput = update;
  update();
}
