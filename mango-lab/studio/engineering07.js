// Portable analysis shared by the browser, local builder and host tests.
const FlowLab = ((G, E) => {
  function partitions(bytes, capacity = 0x10000000, blank = false) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 0xc00)
      throw Error("ESP · missing partition table @ 0x8000");
    const table = bytes.subarray(0, 0xc00);
    if (blank && table.every((b) => b === 255)) return [];
    const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
    const list = [];
    for (let i = 0; i < table.length; i += 32) {
      const tag = view.getUint16(i, true);
      if (tag === 0xffff || tag === 0xebeb) {
        if (list.length && list.some((x) => x.type === 0)) return list;
        break;
      }
      if (tag !== 0x50aa) break;
      const type = table[i + 2],
        subtype = table[i + 3],
        offset = view.getUint32(i + 4, true),
        size = view.getUint32(i + 8, true),
        flags = view.getUint32(i + 28, true),
        name = String.fromCharCode(...table.subarray(i + 12, i + 28)).split(
          "\0",
        )[0];
      if (
        !/^[\x20-\x7e]{1,16}$/.test(name) ||
        !size ||
        offset < 0x9000 ||
        offset % 4096 ||
        offset + size > capacity ||
        list.some(
          (r) =>
            r.name === name ||
            (offset < r.offset + r.size && offset + size > r.offset),
        )
      )
        break;
      list.push({ name, type, subtype, offset, size, flags });
    }
    throw Error("ESP · invalid partition table @ 0x8000 · STOP");
  }
  function partitionDiff(previous, next, bytes) {
    const names = new Set([...previous, ...next].map((x) => x.name));
    return [...names].map((name) => {
      const before = previous.find((x) => x.name === name),
        after = next.find((x) => x.name === name);
      const changed = JSON.stringify(before) !== JSON.stringify(after);
      // A merged image also erases sectors covered by 0xff padding.
      const danger =
        !!before &&
        before.type !== 0 &&
        (changed || before.offset < Math.ceil(bytes / 4096) * 4096);
      return { name, before, after, changed, danger };
    });
  }
  function otaSpace(parts, size) {
    const slots = parts.filter(
      (x) => x.type === 0 && x.subtype >= 16 && x.subtype <= 31,
    );
    return {
      ok: slots.length >= 2 && slots.every((x) => x.size >= size),
      slots: slots.map((x) => ({ name: x.name, free: x.size - size })),
    };
  }
  function buildDiff(a, b) {
    const changes = [];
    for (const field of [
      "board",
      "fqbn",
      "toolchain",
      "partitions",
      "sha256",
      "appSha256",
      "symbolsSha256",
    ]) {
      if (JSON.stringify(a[field]) !== JSON.stringify(b[field]))
        changes.push([field, a[field], b[field]]);
    }
    return changes;
  }
  function buildReason(project, manifest) {
    if (project.board !== manifest.board) return "board";
    const lines = G.compile(project).split("\n"),
      old = manifest.code.split("\n");
    const i = lines.findIndex((x, i) => x !== old[i]);
    if (i < 0 && lines.length === old.length) return "";
    return (
      "Flow.ino · " +
      (i < 0 ? lines.length + 1 : i + 1) +
      " · " +
      (old[i] ?? "—") +
      " → " +
      (lines[i] ?? "—")
    );
  }
  return { partitions, partitionDiff, otaSpace, buildDiff, buildReason };
})(
  typeof Graph === "undefined" ? require("../flow/graph") : Graph,
  typeof Engineering === "undefined" ? require("./engineering") : Engineering,
);
if (typeof module !== "undefined") module.exports = FlowLab;

async function reviewPartitions(loader, image, capacity, report) {
  const next = FlowLab.partitions(image.subarray(0x8000), capacity);
  const previous = FlowLab.partitions(
    await loader.readFlash(0x8000, 4096),
    capacity,
    true,
  );
  const diff = FlowLab.partitionDiff(previous, next, image.length);
  const risk = diff.filter((r) => r.danger);
  const desc = (x) =>
    x
      ? "0x" +
        x.offset.toString(16) +
        " + " +
        x.size +
        " B · " +
        x.type +
        "/" +
        x.subtype +
        " · " +
        x.flags
      : "—";
  const message = [
    tr(
      "Разделы ESP · плата → образ (адрес, размер, тип, флаги)",
      "ESP partitions · device → image (offset, size, type, flags)",
    ),
    ...diff.map(
      (r) =>
        (r.danger ? "⚠ " : r.changed ? "Δ " : "= ") +
        r.name +
        " · " +
        desc(r.before) +
        " → " +
        desc(r.after),
    ),
    ...(risk.length
      ? [
          tr(
            "Запись приостановлена. Будут затронуты настройки или файлы в разделах ",
            "Write paused. Settings or files at risk in ",
          ) + risk.map((x) => x.name).join(", "),
          tr(
            "Полная запись стирает также заполнители FF. Сделайте копию до продолжения. Подтверждаете потерю данных?",
            "A full write also erases FF padding. Back up before continuing. Accept loss of data?",
          ),
        ]
      : []),
  ].join("\n");
  report(message);
  return !risk.length || confirm(message);
}

function lampLesson() {
  const p = Graph.make("dev", ["button", "led"]);
  p.edges = [];
  const title = instruction07("Виртуальная лампа", "Virtual lamp");
  const tasks = [
    instruction07("Нажмите на выход кнопки.", "Select the button output."),
    instruction07(
      "Соедините его со входом светодиода.",
      "Connect it to the LED input.",
    ),
    instruction07("Запустите проверку схемы.", "Run the circuit check."),
    instruction07(
      "Нажмите кнопку. Убедитесь, что светодиод загорелся.",
      "Press the button to light the LED.",
    ),
    instruction07(
      "Сохраните работающую схему в проектах.",
      "Save the working circuit in Projects.",
    ),
    instruction07(
      "Готово! Копия в проектах. Можно открыть схему и изменить её.",
      "Done! Saved in Projects. Open the circuit to edit it.",
    ),
  ];
  popup(
    title,
    `<section class="eng">
    <p>${instruction07("Этот урок работает без платы. Черновик останется на месте.", "No hardware needed. The current draft stays in place.")}</p>
    <progress id="lessonProgress" max="5" value="0"></progress>
    <p id="lampHint" role="status"></p>
    <div class="wrap lampCircuit">${button("lampOut", instruction07("Кнопка · выход", "Button · OUT"))}<span id="lampWire">⋯</span>${button("lampIn", instruction07("Вход · LED", "IN · LED"))}<output id="lampBulb">○</output></div>
    <div class="wrap">${button("lampRun", instruction07("Запустить", "Run"))}${button("lampPress", instruction07("Нажать", "Press"))}${button("lampSave", instruction07("Сохранить", "Save"))}${button("lampOpen", instruction07("Открыть схему", "Open circuit"))}</div></section>`,
  );
  const ids = [
    "lampOut",
    "lampIn",
    "lampRun",
    "lampPress",
    "lampSave",
    "lampOpen",
  ];
  const mem = { 1: { pressed: false } };
  let stage = 0;
  function display() {
    qs("#lessonProgress").value = stage;
    qs("#lampHint").textContent = stage + "/5 · " + tasks[stage];
    ids.forEach((id, i) => {
      const el = qs("#" + id);
      el.disabled = i !== stage;
      el.classList.toggle("primary", !el.disabled);
    });
    qs("#lampOpen").hidden = stage !== 5;
    qs("#" + ids[stage]).focus();
  }
  ids.forEach((id, i) =>
    bind("#" + id, () => {
      if (i !== stage) return;
      if (stage === 1) {
        Graph.connect(p, 1, 2, 0);
        qs("#lampWire").textContent = "━━▶";
      } else if (stage === 2) Graph.run(p, mem, 0);
      else if (stage === 3) {
        mem[1].pressed = true;
        if (!Graph.run(p, mem, 100)[2].y) return;
        qs("#lampBulb").textContent = "☀";
        qs("#lampBulb").className = "illuminated";
      } else if (stage === 4) {
        const gallery = projectList("gallery");
        if (
          gallery.length >= 80 ||
          !save("gallery", [{ name: title, p }, ...gallery])
        ) {
          qs("#lampHint").textContent = tr(
            "Не удалось сохранить. Проверьте место. Скачана копия JSON.",
            "Storage unavailable. Downloaded a JSON copy.",
          );
          return download("VirtualLamp.json", JSON.stringify(p));
        }
      } else if (stage === 5) {
        dismiss();
        return openProject(p, title);
      }
      stage++;
      display();
    }),
  );
  display();
}

function showFlowConnections(p, connect, cut, go) {
  const name = (n) =>
    "#" +
    n.id +
    " " +
    esc(n.note || blockName(n.type)) +
    " · " +
    tr("лист ", "sheet ") +
    (n.sheet ?? 1);
  const label = (i) => name(p.nodes.find((n) => n.id === i));
  const units = Graph.validate(p, false).units;
  const inputs = p.nodes.flatMap((n) =>
    Array.from(
      { length: Graph.def[n.type][0] },
      (_, i) =>
        `<option value="${n.id}/${i}">${name(n)} · IN ${i + 1}${n.type === "timed" && !i ? " (ms)" : ""}</option>`,
    ),
  );
  const outputs = p.nodes
    .filter((n) => Graph.def[n.type][1] !== 2)
    .map(
      (n) => `<option value="${n.id}">${name(n)} · ${units.get(n.id)}</option>`,
    );
  popup(
    tr("Таблица соединений", "Connections"),
    `<section class="eng">
  <label>OUT<select id="wireFrom">${outputs.join("")}</select></label>
  <label>IN<select id="wireTo">${inputs.join("")}</select></label>
  ${button("joinPorts", tr("Соединить", "Connect"), "primary")}
  <p role="status" id="connectionStatus"></p>
  <table class="wireTable"><thead><tr><th>OUT</th><th>IN</th><th>×</th></tr></thead><tbody>${p.edges
    .map(
      ([a, b, k], i) => `<tr>
  <td><button data-port="${a}">${label(a)}</button></td>
  <td><button data-port="${b}">${label(b)} · ${k + 1}</button></td>
  <td><button data-disconnect="${i}">${tr("Удалить", "Remove")}</button></td></tr>`,
    )
    .join("")}</tbody></table></section>`,
  );
  const add = qs("#joinPorts");
  add.disabled = !outputs.length || !inputs.length;
  const source = qs("#wireFrom"),
    target = qs("#wireTo");
  const ports = () => [+source.value, ...target.value.split("/").map(Number)];
  if (!add.disabled) {
    source.onchange = target.onchange = () => {
      const status = qs("#connectionStatus");
      try {
        const [a, b, k] = ports();
        Graph.connect({ ...p }, a, b, k);
        status.textContent = p.edges.some((e) => e[1] === b && e[2] === k)
          ? tr("Заменит существующий провод", "Replaces existing wire")
          : "✓";
      } catch (error) {
        status.textContent = error.message;
      }
    };
    source.onchange();
    add.onclick = () => {
      dismiss();
      connect(...ports());
    };
  }
  for (const el of all("[data-disconnect]"))
    el.onclick = () => {
      dismiss();
      cut(+el.dataset.disconnect);
    };
  for (const el of all("[data-port]"))
    el.onclick = () => {
      dismiss();
      go(+el.dataset.port);
    };
}

function flowNodeFields(n, p) {
  const flag = (id, label, value) =>
    `<label><input type="checkbox" id="${id}" ${value ? "checked" : ""}> ${label}</label>`;
  const limits = (id, label, v, lo, hi) =>
    `<label>${label}<input id="${id}" type="number" required min="${lo}" max="${hi}" value="${v}"></label>`;
  let fields = "";
  if (n.type === "fresh")
    fields += flag(
      "freshSafe",
      tr("Включать при потере сигнала", "On if stale"),
      n.safe,
    );
  if (n.type === "machine")
    fields += n.states
      .map(
        ([ms, next], i) =>
          limits("duration" + i, "S" + i + " · ms", ms, 1, 60000) +
          limits("nextState" + i, "S" + i + " →", next, 0, 2),
      )
      .join("");
  if (
    ["led", "expOut", "pixels", "pwm", "oled", "tft", "debug"].includes(n.type)
  )
    fields += limits(
      "startValue",
      tr("До первого ненулевого сигнала", "Until first nonzero signal"),
      n.start ?? 0,
      0,
      n.type === "pwm" ? 255 : 1,
    );
  if (["counter", "toggle"].includes(n.type))
    fields += flag(
      "keepValue",
      tr(
        "Сохранять при сбое VCC в тесте",
        "Retain across VCC failure in tests",
      ),
      n.keep,
    );
  if (n.type === "ads")
    fields += button(
      "fourChannels",
      tr("Создать четыре канала ADS", "Create four ADS channels"),
    );
  fields += limits("nodeSheet", tr("Лист", "Sheet"), n.sheet ?? 1, 1, 16);
  const peers = new Set(
    p.edges
      .filter(([a, b]) => a === n.id || b === n.id)
      .map(([a, b]) => (a === n.id ? b : a)),
  );
  for (const other of p.nodes.filter(
    (x) => peers.has(x.id) && (x.sheet ?? 1) !== (n.sheet ?? 1),
  ))
    fields += `<button data-sheet-link="${other.id}">${tr("Лист", "Sheet")} ${other.sheet ?? 1} · #${other.id} ${esc(other.note || blockName(other.type))} ${p.edges.some(([a, b]) => a === other.id && b === n.id) ? "→ IN" : "← OUT"}</button>`;
  return fields;
}

function wireNodeFields(n, p, commit, go, fit) {
  function field(id, set) {
    const el = qs("#" + id);
    if (el)
      el.onchange = () => {
        if (!el.reportValidity()) return;
        commit(() =>
          set(el.type === "checkbox" ? el.checked : el.valueAsNumber),
        );
      };
  }
  field("freshSafe", (v) => (n.safe = +v));
  field("keepValue", (v) => (n.keep = v));
  field("startValue", (v) => (n.start = v));
  field("nodeSheet", (v) => (n.sheet = v));
  if (n.type === "machine")
    n.states.forEach((r, i) => {
      field("duration" + i, (v) => (r[0] = v));
      field("nextState" + i, (v) => (r[1] = v));
    });
  for (const el of all("[data-sheet-link]"))
    el.onclick = () => go(+el.dataset.sheetLink);
  bind("#fourChannels", () => {
    commit(() => {
      const name = n.note || "ADS1115";
      for (let i = 0; i < 4; i++) {
        const item =
          n.value === i
            ? n
            : Graph.node(
                p,
                "ads",
                n.x,
                n.y + (1 + ((i - n.value + 3) % 4)) * 172,
              );
        item.value = i;
        item.sheet = n.sheet ?? 1;
        item.note = (name + " · AIN" + i).slice(0, 120);
      }
      Graph.plan(p);
    });
    fit(true);
  });
}

// Samples use milliseconds. A missing value breaks temporal integration.
const FlowMeter = (() => {
  function parse(csv) {
    if (typeof csv !== "string" || csv.length > 180000)
      throw Error("CSV · 180 KB");
    const [head, ...lines] = csv.trim().split(/\r?\n/);
    if (
      !/^ms[,;][^,;]+([,;][^,;]+)?$/i.test(head) ||
      !lines.length ||
      lines.length > 4096
    )
      throw Error("CSV · ms,A[,B] · 1…4096");
    let last = -1;
    return lines.map((row, i) => {
      const parts = row.split(/[,;]/).map((x) => x.trim());
      const nums = parts.map((x) =>
        x === "" || x === "NaN" ? null : Number(x),
      );
      if (
        parts.length !== head.split(/[,;]/).length ||
        !Number.isFinite(nums[0]) ||
        nums[0] <= last ||
        nums.some(
          (x) => x !== null && (!Number.isFinite(x) || Math.abs(x) > 1e15),
        )
      )
        throw Error("CSV · " + (i + 2));
      last = nums[0];
      return nums;
    });
  }
  function accuracy(reading, abs, percent) {
    const delta = abs + (Math.abs(reading) * percent) / 100;
    if (
      ![reading, abs, percent, delta].every(Number.isFinite) ||
      abs < 0 ||
      percent < 0
    )
      throw Error("±");
    if (!delta) return String(reading);
    const exponent = Math.floor(Math.log10(delta));
    const decimals = (delta / 10 ** exponent < 3 ? 1 : 0) - exponent;
    const places = Math.min(Math.max(0, decimals), 12);
    const scale = 10 ** Math.min(12, decimals);
    const format = (n, round = Math.round) =>
      (round(Number((n * scale).toPrecision(14))) / scale).toFixed(places);
    return (
      format(reading) +
      " ± " +
      format(delta, Math.ceil) +
      " · [" +
      format(reading - delta, Math.floor) +
      ", " +
      format(reading + delta, Math.ceil) +
      "]"
    );
  }
  function energy(rows, maxGap = Infinity) {
    let wh = 0,
      gaps = 0,
      missingMs = 0;
    for (let i = 1; i < rows.length; i++) {
      const [t, x] = rows[i],
        [t0, y] = rows[i - 1],
        dt = t - t0;
      if (x === null || y === null || dt > maxGap) {
        gaps++;
        missingMs += dt;
      } else wh += ((x + y) * dt) / 7200000;
    }
    return { wh, gaps, missingMs };
  }
  function capture(rows, threshold, before, after) {
    const at = rows.findIndex(
      (r, i) =>
        i > 0 &&
        r[1] !== null &&
        rows[i - 1][1] !== null &&
        rows[i - 1][1] < threshold &&
        r[1] >= threshold,
    );
    if (at < 0) return [];
    const t = rows[at][0];
    return rows.filter((r) => r[0] >= t - before && r[0] <= t + after);
  }
  function regular(rows, col) {
    const n = rows.length,
      dt = rows[1]?.[0] - rows[0][0];
    if (
      n < 4 ||
      n > 4096 ||
      !dt ||
      rows.some(
        (r, i) =>
          !Number.isFinite(r[col]) ||
          (i && Math.abs(r[0] - rows[i - 1][0] - dt) > dt * 1e-6),
      )
    )
      throw Error("CSV · 4…4096 · Δt = const");
    const mean = rows.reduce((s, r) => s + r[col], 0) / n;
    return { dt, values: rows.map((r) => r[col] - mean) };
  }
  function spectrum(rows) {
    const { dt, values } = regular(rows, 1),
      n = values.length;
    const resolution = 1000 / (n * dt);
    let peak = 0,
      amplitude = 0;
    for (let k = 1; k <= n / 2; k++) {
      let re = 0,
        im = 0;
      const phase = (2 * Math.PI * k) / n;
      for (let j = 0; j < n; j++) {
        re += values[j] * Math.cos(phase * j);
        im += values[j] * Math.sin(phase * j);
      }
      const a = (Math.hypot(re, im) * (k === n / 2 ? 1 : 2)) / n;
      if (a > amplitude) {
        peak = k * resolution;
        amplitude = a;
      }
    }
    return { peak, resolution, amplitude };
  }
  function lag(rows) {
    const { dt, values: a } = regular(rows, 1),
      b = regular(rows, 2).values;
    const max = Math.floor(a.length / 2);
    let best = -Infinity,
      samples = 0;
    for (let k = -max; k <= max; k++) {
      let aa = 0,
        ab = 0,
        bb = 0;
      for (let i = Math.max(0, -k); i < Math.min(a.length, b.length - k); i++) {
        aa += a[i] ** 2;
        ab += a[i] * b[i + k];
        bb += b[i + k] ** 2;
      }
      const score = ab / Math.sqrt(aa * bb);
      if (
        score > best + 1e-10 ||
        (Math.abs(score - best) < 1e-10 && Math.abs(k) < Math.abs(samples))
      ) {
        best = score;
        samples = k;
      }
    }
    if (!Number.isFinite(best)) throw Error("A/B · flat");
    return { ms: dt * samples, correlation: best };
  }
  function uart(text) {
    const lines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith("MANGO METER "));
    return lines.map((line) => {
      const [stamp, type, state, number] = line.slice(12).split(" ");
      if (
        !["INA219", "SCD4x", "VL53L1X"].includes(type) ||
        !["warming", "ready", "error", "invalid"].includes(state) ||
        !Number.isSafeInteger(+stamp) ||
        +stamp < 0 ||
        (state === "ready" && !Number.isFinite(+number))
      )
        throw Error("MANGO METER");
      return {
        ms: +stamp,
        type,
        state,
        value: state === "ready" ? +number : null,
        unit: { INA219: "mA", SCD4x: "ppm", VL53L1X: "mm" }[type],
      };
    });
  }
  function sketch(type, shunt) {
    if (!Number.isFinite(shunt) || shunt < 0.001 || shunt > 10)
      throw Error("0.001…10 Ω");
    const head = `// ESP32 DevKit I2C 3.3 V. Disconnect loads before wiring.
#include <Arduino.h>
#include <Wire.h>
void report(const char *state, float value=0){
  Serial.print("MANGO METER "); Serial.print(millis());
  Serial.print(" ${type} "); Serial.print(state);
  Serial.print(' '); Serial.println(value,4);
}
`;
    if (type === "INA219")
      return (
        head +
        `
constexpr float shuntOhm=${shunt};
void setup(){
  Serial.begin(115200); Wire.begin();
  Wire.beginTransmission(0x40); Wire.write(0);Wire.write(0x39);Wire.write(0x9f);
  if(Wire.endTransmission()!=0)while(true){report("error");delay(1000);}
}
void loop(){
  delay(250);
  Wire.beginTransmission(0x40);Wire.write(1);
  if(Wire.endTransmission()!=0 || Wire.requestFrom(uint8_t(0x40),uint8_t(2))!=2){report("error");return;}
  uint16_t hi=Wire.read(); int16_t shunt=(hi<<8)|Wire.read();
  if(shunt>=32000 || shunt<=-32000)report("invalid");
  else report("ready",shunt*0.01f/shuntOhm);
}
`
      );
    if (type === "VL53L1X")
      return (
        head +
        `// Library: Pololu VL53L1X
#include <VL53L1X.h>
VL53L1X sensor;
void setup(){
  Serial.begin(115200); Wire.begin(); sensor.setTimeout(500);
  if(!sensor.init())while(true){report("error");delay(1000);}
  sensor.startContinuous(100);
}
void loop(){
  uint16_t mm=sensor.read();
  if(sensor.timeoutOccurred()) report("error");
  else report(sensor.ranging_data.range_status==VL53L1X::RangeValid?"ready":"invalid",mm);
}
`
      );
    if (type !== "SCD4x") throw Error("Meter");
    return (
      head +
      `
bool command(uint16_t code){
  Wire.beginTransmission(0x62); Wire.write(uint8_t(code>>8)); Wire.write(uint8_t(code));
  return Wire.endTransmission()==0;
}
bool readWords(uint16_t code,uint8_t count,uint16_t &first){
  if(!command(code))return false;
  delay(2);
  if(Wire.requestFrom(uint8_t(0x62),uint8_t(count*3))!=count*3)return false;
  for(uint8_t i=0;i<count;i++){
    uint8_t crc=255; uint16_t value=0;
    for(int j=0;j<2;j++){
      uint8_t b=Wire.read(); value=(value<<8)|b; crc^=b;
      for(int k=0;k<8;k++)crc=(crc&128)?(crc<<1)^0x31:crc<<1;
    }
    if(crc!=Wire.read())return false;
    if(!i)first=value;
  }
  return true;
}
void setup(){
  Serial.begin(115200); Wire.begin(); delay(1100);
  command(0x3f86); delay(550);
  if(!command(0x21b1))while(true){report("error");delay(1000);}
  report("warming");
}
void loop(){
  delay(1000); static bool started=false;
  uint16_t status,ppm;
  if(!readWords(0xe4b8,1,status)){report("error");return;}
  if(!(status&0x7ff)){if(!started)report("warming");return;}
  if(!readWords(0xec05,3,ppm)){report("error");return;}
  started=true; report(ppm?"ready":"invalid",ppm);
}
`
    );
  }
  return { parse, accuracy, energy, capture, spectrum, lag, uart, sketch };
})();
if (typeof module !== "undefined") module.exports.meter = FlowMeter;

function measurementLab(project, serialText = "") {
  const m = FlowMeter,
    data = engineeringData();
  const history = Array.isArray(data.experiments07) ? data.experiments07 : [];
  const field = (id, label, value, min = -1e12) =>
    `<label>${label}<input id="meter${id}" type="number" required step="any" min="${min}" max="1000000000000" value="${value}"></label>`;
  const $ = (id) => qs("#meter" + id);
  popup(
    tr("Измерения", "Measurements"),
    `<section class="eng">
  <p>${tr("CSV с заголовком ms,A или ms,A,B. До 4096 строк. Пустой отсчёт или NaN означает пропуск.", "CSV header ms,A or ms,A,B. Up to 4096 rows. Empty or NaN samples mark gaps.")}</p>
  <input type="file" id="meterFile" accept=".csv,.txt" aria-label="CSV / UART">
  <textarea rows="5" id="meterCsv" aria-label="ms,A,B"></textarea>
  <div class="wrap">${button("meterExample", "50 Hz")}${button("meterSpectrum", tr("Спектр", "Spectrum"))}${button("meterLag", tr("Задержка A → B", "Lag A → B"))}</div>
  <div class="wrap">${field("Gap", "Δ max, ms", 1800000, 0)}${button("meterWh", "W → Wh")}</div>
  <div class="wrap">${field("Level", tr("Фронт", "Rising"), 1)}${field("Before", tr("До, мс", "Before, ms"), 10, 0)}${field("After", tr("После, мс", "After, ms"), 20, 0)}${button("meterTrigger", tr("Импульс CSV", "Pulse CSV"))}</div>
  ${button("meterSavePulse", tr("Записать импульс в опыты", "Save pulse in experiments"))}
  <pre role="status" id="meterStatus"></pre>
  <details ${serialText ? "open" : ""}><summary>INA219 · SCD4x · VL53L1X</summary>
  <p>ESP32 DevKit · I²C 3.3 V · SDA 21 · SCL 22 · UART 115200 · ${tr("Программы для испытаний. Измерения на стенде не проверены. Для VL53L1X нужна библиотека Pololu.", "Test sketches. No hardware validation. VL53L1X requires the Pololu library.")}</p>
  <div class="wrap"><select id="meterSensor" aria-label="Sensor"><option>INA219</option><option>SCD4x</option><option>VL53L1X</option></select>${field("Shunt", tr("Шунт, Ом", "Shunt, Ω"), 0.1, 0.001)}${button("meterSketch", "Arduino .ino")}</div>
  <pre id="meterDevice"></pre>${button("meterLog", "UART · JSON")}</details>
  <h3>${tr("Прибор и калибровка", "Instrument and calibration")}</h3>
  <div class="wrap"><label>ID<input id="meterName" maxlength="48" value="M1" list="meterNames"></label>
  <datalist id="meterNames">${[...new Set(history.map((h) => h?.instrument))].map((k) => `<option value="${esc(k)}"></option>`).join("")}</datalist>
  <label>${tr("Единица", "Unit")}<input id="meterUnit" maxlength="12" value="W"></label>
  <label>${tr("Годна по", "Valid through")}<input id="meterExpiry" type="date"></label>
  ${field("K", "A ×", 1)}${field("Bias", "+", 0)}${field("Abs", "±", 0.01, 0)}${field("Percent", "± %", 0, 0)}</div>
  <label>${tr("Методика", "Method")}<textarea id="meterMethod" maxlength="1000"></textarea></label>
  <label>${tr("Вывод", "Conclusion")}<textarea id="meterResult" maxlength="1000"></textarea></label>
  <div class="wrap">${button("meterCalculate", tr("Погрешность", "Uncertainty"))}${button("meterRecord", tr("Сохранить опыт", "Save run"), "primary")}${button("meterPrint", tr("Протокол для печати", "Printable report"))}</div>
  <pre id="meterReading" role="status"></pre>
  <p>${tr("Последние 12 опытов в профиле", "Latest 12 runs in this profile")}</p>
  <div id="meterHistory"></div></section>`,
  );
  const val = (id) => {
    const el = $(id);
    if (!el.reportValidity()) throw Error(id);
    return el.valueAsNumber;
  };
  const csv = $("Csv"),
    status = $("Status"),
    reading = $("Reading");
  csv.value = "ms,A\n0,10\n1800000,10";
  const run = (id, fn, output = status) =>
    bind("#meter" + id, () => {
      try {
        output.textContent = fn() ?? "";
      } catch (e) {
        output.textContent = e.message;
      }
    });
  let deviceRows = [];
  function load(raw) {
    const log = m.uart(raw);
    if (!log.length) {
      csv.value = raw;
      return;
    }
    deviceRows = log;
    const last = log.at(-1);
    $("Name").value = last.type;
    $("Unit").value = last.unit;
    $("Device").textContent = log
      .map(
        (r) =>
          r.ms +
          " ms · " +
          r.type +
          " · " +
          r.state +
          " · " +
          (r.value ?? "—") +
          " " +
          r.unit,
      )
      .join("\n");
    csv.value = [
      "ms,A",
      ...log
        .filter((r) => r.type === last.type)
        .map((r) => [r.ms, r.value ?? "NaN"].join(",")),
    ].join("\n");
  }
  if (serialText)
    try {
      load(serialText);
    } catch (e) {
      status.textContent = e.message;
    }
  $("File").onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 180000) throw Error("180 KB");
      load(await file.text());
    } catch (e) {
      status.textContent = e.message;
    }
  };
  run("Sketch", () =>
    download(
      $("Sensor").value + ".ino",
      m.sketch($("Sensor").value, val("Shunt")),
    ),
  );
  run("Log", () =>
    download("Instruments.json", JSON.stringify(deviceRows, null, 2)),
  );
  run("Example", () => {
    csv.value = [
      "ms,A",
      ...Array.from(
        { length: 1000 },
        (_, i) => i + "," + Math.sin((Math.PI * i) / 10),
      ),
    ].join("\n");
    $("Unit").value = "V";
  });
  run("Spectrum", () => {
    const r = m.spectrum(m.parse(csv.value));
    return (
      tr("Пик", "Peak") +
      " " +
      r.peak.toFixed(3) +
      " Hz · Δf " +
      r.resolution.toFixed(3) +
      " Hz · A " +
      r.amplitude.toPrecision(5)
    );
  });
  run("Lag", () => {
    const r = m.lag(m.parse(csv.value));
    return r.ms + " ms · r " + r.correlation.toFixed(5);
  });
  run("Wh", () => {
    const r = m.energy(m.parse(csv.value), val("Gap"));
    return (
      r.wh +
      " Wh · " +
      tr("Пропуски", "Gaps") +
      " " +
      r.gaps +
      " · " +
      r.missingMs +
      " ms"
    );
  });
  function pulse() {
    const rows = m.capture(
      m.parse(csv.value),
      val("Level"),
      val("Before"),
      val("After"),
    );
    if (!rows.length) throw Error(tr("Нет фронта", "No rising edge"));
    return {
      data: [
        rows[0].length === 2 ? "ms,A" : "ms,A,B",
        ...rows.map((x) => x.join(",")),
      ].join("\n"),
      range: rows[0][0] + "…" + rows.at(-1)[0] + " ms",
    };
  }
  run("Trigger", () => {
    const { data, range } = pulse();
    download("Pulse.csv", data);
    return range;
  });
  run("SavePulse", () => {
    const { data, range } = pulse();
    const r = record(data);
    r.Method = [
      "↑ " +
        val("Level") +
        " · −" +
        val("Before") +
        " / +" +
        val("After") +
        " ms",
      r.Method,
    ].join("\n");
    remember(r);
    return "✓ " + range;
  });
  $("Name").onchange = () => {
    const record = history.find((r) => r?.instrument === $("Name").value);
    if (record)
      for (const key of ["K", "Bias", "Percent", "Abs", "Expiry", "Unit"])
        $(key).value = record[key];
  };
  function record(samples = csv.value) {
    const r = {
      instrument: $("Name").value.trim(),
      revision: Graph.programId(project),
      at: new Date().toISOString(),
      csv: samples,
    };
    if (!r.instrument) throw Error("ID");
    for (const key of ["K", "Bias", "Percent", "Abs"]) r[key] = val(key);
    for (const key of ["Expiry", "Unit", "Method", "Result"])
      r[key] = $(key).value;
    r.expired = !!r.Expiry && r.Expiry < r.at.slice(0, 10);
    r.readings = m
      .parse(r.csv)
      .map(
        ([t, x]) =>
          t +
          " ms · " +
          (x === null
            ? "—"
            : m.accuracy(x * r.K + r.Bias, r.Abs, r.Percent) + " " + r.Unit),
      )
      .join("\n");
    return r;
  }
  function protocol(r) {
    return [
      r.instrument + " · " + r.at + " · " + r.revision,
      r.Method,
      "A × " +
        r.K +
        " + " +
        r.Bias +
        " · ± " +
        r.Abs +
        " " +
        r.Unit +
        " + " +
        r.Percent +
        "% · " +
        (r.Expiry || "—") +
        (r.expired
          ? tr(" ⚠ Калибровка просрочена", " ⚠ Calibration expired")
          : ""),
      tr("Исходные значения", "Raw values"),
      r.csv,
      tr("Показания и границы", "Readings and bounds"),
      r.readings,
      tr("Вывод", "Conclusion"),
      r.Result,
    ].join("\n\n");
  }
  function printReport(r) {
    download(
      "Experiment.html",
      `<!doctype html><meta charset="utf-8"><title>Mango · ${esc(r.instrument)}</title><style>pre{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}</style><h1>Mango Flow</h1><pre>${esc(protocol(r))}</pre>`,
    );
  }
  function updateHistory() {
    const list = $("History");
    list.replaceChildren();
    for (const r of history) {
      if (!r || typeof r.instrument !== "string") continue;
      const entry = document.createElement("button");
      entry.textContent =
        r.instrument + " · " + r.at + (r.expired ? " ⚠" : "") + " · HTML";
      entry.onclick = () => printReport(r);
      list.append(entry);
    }
  }
  function remember(r) {
    const records = [r, ...history].slice(0, 12);
    if (!saveEngineering({ experiments07: records })) throw Error("Storage");
    history.splice(0, history.length, ...records);
    updateHistory();
  }
  run("Calculate", () => protocol(record()), reading);
  run(
    "Record",
    () => {
      const r = record();
      remember(r);
      return "✓ " + protocol(r);
    },
    reading,
  );
  run("Print", () => printReport(record()), reading);
  updateHistory();
}

function nodeLibrary(node, project, commit, fit) {
  const stored = engineeringData().nodeLibrary;
  const library = Array.isArray(stored)
    ? stored.filter((item) => {
        try {
          return (
            typeof item.name === "string" &&
            Number.isSafeInteger(item.id) &&
            Number.isSafeInteger(item.version) &&
            Graph.validate(item.graph, false).order.length === 1
          );
        } catch {
          return false;
        }
      })
    : [];
  const current = library.find((t) => t.id === node?.template?.[0]);
  popup(
    tr("Шаблоны блоков", "Block templates"),
    `<section class="eng">
    ${
      node
        ? `<p>#${node.id} · ${blockName(node.type)} ${current ? esc(current.name) + " v" + node.template[1] + " → v" + current.version : ""}</p>
    <div class="wrap"><input id="nodeTemplateName" maxlength="48" aria-label="Template" value="${esc(current?.name ?? node.note ?? blockName(node.type))}">${button("saveTemplate", tr("Новая версия", "Save version"))}
    ${current ? button("syncTemplate", tr("Обновить только этот блок", "Update this block only")) : ""}</div>`
        : ""
    }
    <p>${tr("При обновлении переносятся параметры. Номера GPIO и провода остаются прежними.", "Updates copy parameters, preserving pins and wires.")}</p>
    <div class="wrap">${library.map((t, i) => `<button data-template-add="${i}">+ ${esc(t.name)} · v${t.version}</button>`).join("")}</div>
    </section>`,
  );
  bind("#saveTemplate", () => {
    const name = qs("#nodeTemplateName").value.trim();
    if (!name) return;
    const old = library.find((x) => x.name === name);
    if (old && old.graph.nodes[0].type !== node.type)
      return toast("Type mismatch");
    const graph = Engineering.fragment(project, new Set([node.id]));
    delete graph.nodes[0].template;
    const entry = {
      name,
      id: old?.id ?? Date.now(),
      version: (old?.version ?? 0) + 1,
      graph,
    };
    if (!old && library.length >= 36) return toast("36 max");
    if (
      saveEngineering({
        nodeLibrary: [entry, ...library.filter((t) => t !== old)],
      })
    ) {
      dismiss();
      commit(() => (node.template = [entry.id, entry.version, 0]));
    }
  });
  function apply(item, target) {
    const source = item.graph.nodes[0];
    if (target.type !== source.type) throw Error("Type mismatch");
    for (const key of ["value", "states", "safe", "start", "keep"]) {
      if (Object.hasOwn(source, key))
        target[key] = structuredClone(source[key]);
      else delete target[key];
    }
    target.template = [item.id, item.version, 0];
  }
  bind("#syncTemplate", () => {
    dismiss();
    commit(() => apply(current, node));
  });
  for (const el of all("[data-template-add]"))
    el.onclick = () => {
      const item = library[+el.dataset.templateAdd];
      dismiss();
      commit(() =>
        apply(
          item,
          Graph.node(
            project,
            item.graph.nodes[0].type,
            30,
            Math.max(0, ...project.nodes.map((x) => x.y + 170)),
          ),
        ),
      );
      fit(true);
    };
}

const FlowUSB = (() => {
  // Volatile per-workspace images are excluded from backups and web storage.
  const workspaces = new Map();
  function builds(project) {
    const key = guestStore ?? profile;
    if (!workspaces.has(key)) workspaces.set(key, new Map());
    const boards = workspaces.get(key);
    if (!boards.has(project.board)) boards.set(project.board, []);
    return boards.get(project.board);
  }
  function remember(project, result) {
    const list = builds(project);
    list.unshift({ project: structuredClone(project), result });
    list.splice(3);
  }
  function passport(text) {
    const line = text
      .split(/\r?\n/)
      .filter((s) => s.startsWith("MANGO BOARD "))
      .at(-1);
    if (!line) throw Error("MANGO BOARD · UART");
    const item = JSON.parse(line.slice(12));
    if (
      !item ||
      typeof item !== "object" ||
      !Number.isSafeInteger(item.protocol) ||
      !Array.isArray(item.interfaces) ||
      !item.interfaces.every((x) => typeof x === "string")
    )
      throw Error("MANGO BOARD · JSON");
    return item;
  }
  function identificationSketch() {
    return `// ESP32 DevKit V1 · external indicator GPIO 25 -> 330 ohm -> LED -> GND
#include <Arduino.h>
#include <Wire.h>
void setup(){
  Serial.begin(115200);
  Wire.begin(21,22);
  pinMode(25,OUTPUT);
  digitalWrite(25,LOW);
}
void loop(){
  Serial.println(R"json(MANGO BOARD {"protocol":1,"interfaces":["UART","I2C"],"indicator":25,"device":"ESP32 DevKit V1"})json");
  if(Serial.available() && Serial.readStringUntil('\\n')=="MANGO IDENTIFY"){
    for(int i=0;i<3;i++){
      digitalWrite(25,HIGH);delay(250);digitalWrite(25,LOW);delay(250);
    }
    Serial.println("MANGO IDENTIFIED");
  }
  delay(250);
}
`;
  }
  async function identify(port) {
    if (!navigator.serial.getPorts || !port.getInfo) return true;
    const info = port.getInfo();
    const twins = (await navigator.serial.getPorts()).filter((p) => {
      const x = p.getInfo();
      return (
        info.usbVendorId === x.usbVendorId &&
        info.usbProductId === x.usbProductId
      );
    });
    if (twins.length < 2) return true;
    if (
      !confirm(
        tr(
          "Есть одинаковые USB-платы. Для опознания нужна тестовая программа Mango. Откройте порт только на отключённом от приводов стенде.",
          "Identical USB devices. Identification requires the Mango test sketch. Open only on a bench with actuators disconnected.",
        ),
      )
    )
      return false;
    await port.open({ baudRate: 115200 });
    let reader;
    try {
      reader = port.readable.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      async function until(prefix) {
        const timer = setTimeout(() => reader.cancel().catch(() => {}), 6000);
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) throw Error("MANGO BOARD · timeout");
            const lines = (
              buffer + decoder.decode(value, { stream: true })
            ).split(/\r?\n/);
            buffer = lines.pop().slice(-4096);
            const match = lines.find((x) => x.startsWith(prefix));
            if (match) return match;
          }
        } finally {
          clearTimeout(timer);
        }
      }
      const card = passport(await until("MANGO BOARD "));
      if (card.protocol !== 1 || card.indicator !== 25)
        throw Error("MANGO BOARD · protocol");
      const writer = port.writable.getWriter();
      try {
        await writer.write(new TextEncoder().encode("MANGO IDENTIFY\n"));
      } finally {
        writer.releaseLock();
      }
      await until("MANGO IDENTIFIED");
      return confirm(
        tr(
          "Нужная плата мигнула три раза на GPIO 25?",
          "Did the correct device blink three times on GPIO 25?",
        ),
      );
    } finally {
      reader?.releaseLock();
      await port.close();
    }
  }
  function buttons(service) {
    const boards = Object.entries(Graph.boards).filter(([, v]) => v.fqbn);
    return `<details class="eng" id="firmwareHistory"><summary>${tr("Сборки, очередь и паспорт платы", "Builds, queue and device passport")}</summary>
    <p>${tr("В этой вкладке хранятся три последние успешные сборки каждой платы. Скачайте нужные файлы до закрытия.", "This tab retains the last three successful builds per board. Save required files before closing.")}</p>
    <div id="oldImages"></div>
    ${
      service
        ? `<label><input id="buildSymbols" type="checkbox"> ${tr("Включить файл символов ELF для разбора перезапуска", "Include ELF symbols for crash analysis")}</label>
      <div class="wrap">${boards.map(([key, b]) => `<label><input type="checkbox" data-queue-board="${key}">${b.label}</label>`).join("")}</div>
      ${button("runQueue", tr("Собрать выбранные", "Build selected"))}
      ${button("cleanCompare", tr("Две чистые сборки", "Two clean builds"))}<table id="buildRows"></table>`
        : ""
    }
    <label>${tr("Сравнить два Build.json", "Compare two Build.json files")}<input type="file" id="compareBuilds" multiple accept=".json"></label>
    <label>${tr("Журнал перезапуска", "Reboot log")}<input id="rebootFile" type="file"></label>
    <label>ELF<input id="rebootElf" type="file"></label>
    <label>Build.json<input id="rebootBuild" type="file" accept=".json"></label>
    ${button("matchCrash", tr("Сверить ELF с журналом", "Match ELF to log"))}
    <div class="wrap">${button("boardProgram", "ESP32 · Identity.ino")}${button("boardPassport", tr("Паспорт из UART", "Passport from UART"))}${button("meterUART", tr("Измерения из UART", "UART measurements"))}</div>
    <pre id="firmwareStatus" role="status"></pre></details>`;
  }
  const decode = (b64) => Uint8Array.from(atob(b64), (x) => x.charCodeAt(0));
  function init(p, entries, btn) {
    const old = qs("#oldImages"),
      report = qs("#firmwareStatus");
    function history() {
      old.replaceChildren();
      builds(p).forEach(({ project, result }) => {
        const m = result.manifest,
          reason = FlowLab.buildReason(p, m);
        const id = Graph.programId(project);
        const line = document.createElement("p");
        line.textContent =
          m.at +
          " · " +
          id +
          " · " +
          (reason ? tr("⚠ Устарела · ", "⚠ Outdated · ") + reason : "✓");
        for (const [label, action] of [
          [result.file, () => download(result.file, decode(result.data))],
          [
            "Build.json",
            () =>
              download(
                "Build.json",
                JSON.stringify({ ...m, project }, null, 2),
              ),
          ],
          ...(result.symbols
            ? [["Flow.elf", () => download("Flow.elf", decode(result.symbols))]]
            : []),
        ]) {
          const el = document.createElement("button");
          el.textContent = label;
          el.onclick = action;
          line.append(" ", el);
        }
        old.append(line);
      });
    }
    history();
    function task(id, action) {
      bind("#" + id, async () => {
        try {
          report.textContent = (await action()) ?? "";
        } catch (e) {
          report.textContent = e.message;
        }
      });
    }
    task("boardProgram", () =>
      download("Identity.ino", identificationSketch()),
    );
    task("boardPassport", () => {
      const text = JSON.stringify(passport(entries()), null, 2);
      download("Board.json", text);
      return text;
    });
    task("meterUART", () => {
      const raw = entries();
      if (!FlowMeter.uart(raw).length) throw Error("MANGO METER · UART");
      measurementLab(p, raw);
    });
    async function fileText(f) {
      if (!f || f.size > 2000000) throw Error("File · 2 MB");
      return f.text();
    }
    qs("#compareBuilds").onchange = async (e) => {
      try {
        const files = [...e.target.files];
        if (files.length !== 2) throw Error("2 × Build.json");
        const pair = await Promise.all(
          files.map(async (f) => JSON.parse(await fileText(f))),
        );
        if (pair.some((m) => !m?.sha256 || !m?.toolchain))
          throw Error("Build.json");
        const delta = FlowLab.buildDiff(...pair);
        report.textContent = delta.length
          ? JSON.stringify(delta, null, 2)
          : "✓";
      } catch (e) {
        report.textContent = e.message;
      }
    };
    task("matchCrash", async () => {
      const log = await fileText(qs("#rebootFile").files[0]),
        elf = qs("#rebootElf").files[0],
        m = JSON.parse(await fileText(qs("#rebootBuild").files[0]));
      if (!elf || elf.size > 64000000) throw Error("ELF · 64 MB");
      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await elf.arrayBuffer()),
        ),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      const prefix = log.match(/ELF file SHA256:\s*([0-9a-f]{8,64})/i)?.[1];
      if (
        hash !== m.symbolsSha256 ||
        !prefix ||
        !hash.startsWith(prefix.toLowerCase())
      )
        throw Error("ELF · mismatch");
      return "✓ " + m.at + " · " + m.board + " · " + m.sha256;
    });
    task("cleanCompare", async () => {
      const clean = qs("#cleanCompare"),
        queue = qs("#runQueue");
      clean.disabled = queue.disabled = btn.disabled = true;
      const graph = structuredClone(p);
      try {
        report.textContent = "1 / 2 …";
        const a = await callLab("/compile-clean", graph);
        if (!report.isConnected) return;
        report.textContent = "2 / 2 …";
        const b = await callLab("/compile-clean", graph);
        if (!report.isConnected) return;
        const delta = FlowLab.buildDiff(a, b);
        download(
          "Reproducibility.json",
          JSON.stringify({ a, b, delta }, null, 2),
        );
        return delta.length ? JSON.stringify(delta, null, 2) : "✓";
      } finally {
        clean.disabled = queue.disabled = btn.disabled = false;
      }
    });
    task("runQueue", async () => {
      const targets = all("[data-queue-board]:checked").map(
        (x) => x.dataset.queueBoard,
      );
      if (!targets.length) throw Error("Board");
      const queue = qs("#runQueue"),
        table = qs("#buildRows");
      qs("#cleanCompare").disabled = queue.disabled = btn.disabled = true;
      table.replaceChildren();
      const snapshot = structuredClone(p);
      try {
        for (const board of targets) {
          if (!table.isConnected) return;
          const row = table.insertRow();
          row.insertCell().textContent = board;
          const state = row.insertCell();
          state.textContent = "…";
          let message = "";
          try {
            const project = Engineering.reassign(snapshot, board);
            Graph.validate(project);
            const result = await callLab("/compile", project);
            if (!table.isConnected) return;
            remember(project, result);
            history();
            state.textContent = "✓";
            message = result.log;
            const binary = document.createElement("button");
            binary.textContent = result.file;
            binary.onclick = () => download(result.file, decode(result.data));
            row.insertCell().append(binary);
          } catch (e) {
            state.textContent = "⚠";
            message = e.message;
          }
          const log = document.createElement("button");
          log.textContent = "Log";
          log.onclick = () => download(board + ".log", message);
          row.insertCell().append(log);
        }
      } finally {
        if (table.isConnected) qs("#cleanCompare").disabled = false;
        queue.disabled = btn.disabled = false;
      }
    });
    return history;
  }
  return { remember, identificationSketch, identify, passport, buttons, init };
})();
if (typeof module !== "undefined") module.exports.usb = FlowUSB;
