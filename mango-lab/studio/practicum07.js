// Lessons stay local. No simulator has access to the device's control channel.
const Practicum07 = (() => {
  const read = (id) => qs("#" + id).valueAsNumber;
  const line = (x) => 5 * Math.sin(x / 18);
  function integrate(p, left, right) {
    const turn = (right - left) / 12,
      step = (right + left) / 2;
    p.x += step * Math.cos(p.a + turn / 2);
    p.y += step * Math.sin(p.a + turn / 2);
    p.a += turn;
  }
  // Distances in cm. The encoder estimate assumes two 65 mm wheels.
  function run({
    left = 65,
    right = 65,
    gain = 1.4,
    trim = false,
    broken = true,
    straight = false,
    cable = 200,
    swapped = false,
  } = {}) {
    const actual = { x: 0, y: 0, a: 0 },
      estimate = { ...actual },
      samples = [],
      events = [];
    const course = (x) => (straight ? 0 : line(x));
    let integral = 0,
      departures = 0,
      lost = false,
      outside = false,
      limit = -1;
    const dt = 0.025;
    for (let n = 0; n < 520; n++) {
      const reflect = (side) => {
        const x = actual.x + 4 * Math.cos(actual.a) - side * Math.sin(actual.a);
        const y = actual.y + 4 * Math.sin(actual.a) + side * Math.cos(actual.a);
        if (broken && !straight && x >= 68 && x <= 76) return 0;
        return Math.exp(-Math.pow((y - course(x)) / 2.2, 2));
      };
      const l = reflect(1.25),
        r = reflect(-1.25),
        time = n * dt;
      const error = Math.abs(actual.y - course(actual.x));
      const blind = Math.max(l, r) < 0.05;
      if (blind !== lost) events.push([time, blind ? "lost" : "found"]);
      lost = blind;
      if (error > 5 && !outside) departures++;
      outside = error > 5;
      integral += error;
      if (limit < 0 && Math.hypot(actual.x, actual.y) > cable) limit = n;
      samples.push({
        actual: { ...actual },
        estimate: { ...estimate },
        l,
        r,
        time,
      });
      if (actual.x >= 160 || Math.abs(actual.y) > 34 || actual.x < -2) break;
      const steer = straight
        ? 0
        : Math.max(-0.8, Math.min(0.8, (l - r) * gain * (swapped ? -1 : 1)));
      const speed = (18 * dt) / (1 + Math.abs(steer));
      const a = speed * (1 - steer) * (trim ? 65 / left : 1),
        b = speed * (1 + steer) * (trim ? 65 / right : 1);
      integrate(actual, (a * left) / 65, (b * right) / 65);
      integrate(estimate, a, b);
    }
    const end = samples.at(-1);
    return {
      samples,
      events,
      limit,
      mean: integral / samples.length,
      departures,
      time: end.time,
      complete: end.actual.x >= 160,
      error: Math.hypot(
        end.actual.x - end.estimate.x,
        end.actual.y - end.estimate.y,
      ),
    };
  }
  function contact(x, y) {
    return Math.abs(x) > Math.abs(y) ? (x < 0 ? "L" : "R") : y < 0 ? "F" : "B";
  }
  // A one-cell passing bay at column 3. One robot reserves the corridor.
  function passing() {
    const route = [
      [
        [0, 0],
        [6, 0],
      ],
    ];
    while (route.length < 24) {
      let [[a, y], [b]] = route.at(-1);
      const wait = a === 3 && b >= 3;
      const nextA = wait ? 3 : y ? a : Math.min(6, a + 1);
      const nextB = a >= 3 ? Math.max(0, b - 1) : b;
      route.push([
        [nextA, +wait],
        [nextB, 0],
      ]);
      if (nextA === 6 && nextB === 0) break;
    }
    return route;
  }
  function robot() {
    popup(
      tr("Линия и механика", "Line and mechanics"),
      `<div class="experiment" id="mech">
    <canvas id="tracks07" width="640" height="270"></canvas>
    <p>${tr("Бирюзовый путь фактический, оранжевый рассчитан по энкодерам. Ширина колеи 12 см, база в начале линии.", "Teal is true position, orange is wheel odometry. Track width 12 cm, tether at start.")}</p>
    <label>${tr("Время", "Time")}<input id="sample07" type="range" min="0" value="0"></label>
    <output id="robotSample"></output>
    <div class="dual" id="tune07">
    ${[
      ["leftWheel", "Ø L mm", 65, 58, 72, 0.1],
      ["rightWheel", "Ø R mm", 66, 58, 72, 0.1],
      ["gain07", "Kp", 1.4, 0, 4, 0.1],
      ["cable07", tr("Кабель, см", "Cable, cm"), 170, 20, 220, 1],
    ]
      .map(
        ([id, k, v, a, b, s]) =>
          `<label>${k}<input id="${id}" type="number" min="${a}" max="${b}" value="${v}" step="${s}"></label>`,
      )
      .join("")}
    <label><input type="checkbox" id="trim07">${tr("Компенсация колёс", "Compensate wheel sizes")}</label>
    <label><input type="checkbox" id="straight07">${tr("Прямая · без коррекции", "Straight · open loop")}</label>
    <label><input type="checkbox" id="gap07" checked>${tr("Разрыв на 68–76 см", "Gap at 68–76 cm")}</label>
    </div>
    <output id="stats07"></output>
    ${button("compare07", tr("Запомнить проезд", "Capture reference"))}
    <output id="reference07"></output>
    <details><summary>${tr("Датчики и проводка", "Sensors and wiring")}</summary>
    <p>${tr("Коснитесь края корпуса. Передняя сторона отмечена стрелкой.", "Touch a side of the body. Arrow marks the front.")}</p>
    <canvas id="contact07" width="180" height="150"></canvas><output id="touch07"></output>
    <p>${tr("Неисправная схема. Контакт слева должен приходить на IN1, справа на IN2. Исправьте разводку.", "Faulty wiring. Left switch must feed IN1 and right switch IN2. Correct the wiring.")}</p>
    <label>L <select id="wireL"><option>IN2</option><option>IN1</option></select></label>
    <label>R <select id="wireR"><option>IN1</option><option>IN2</option></select></label>
    ${button("fix07", tr("Проверить схему", "Check circuit"))}<output id="wires07"></output></details>
    <details><summary>${tr("Один оборот энкодера", "One encoder revolution")}</summary>
    <p>${tr("Поднимите колёса и отключите питание моторов. Введите число импульсов за оборот из паспорта и разницу показаний внешнего счётчика при одном обороте вперёд для каждой стороны. Ожидается положительный знак.", "Raise wheels with motor power disconnected. Enter specified counts per turn and the change on an external counter for one forward turn of each wheel. Expected sign is positive.")}</p>
    <div class="dual"><label>CPR<input id="ticks07" type="number" min="1" value="20"></label>
    <label>Δ L<input id="turnL07" type="number"></label><label>Δ R<input id="turnR07" type="number"></label></div>
    <output id="encoder07"></output></details>
    <details><summary>${tr("Конвейер и разъезд", "Conveyor and passing bay")}</summary>
    <canvas id="belt07" width="490" height="190"></canvas>
    <div class="wrap">${button("move07", "▶ / ■")}${button("step07", tr("Шаг", "Step"))}${button("reset07", "↺")}</div>
    <output id="cargo07"></output></details></div>`,
    );
    qs("#ticks07").oninput =
      qs("#turnL07").oninput =
      qs("#turnR07").oninput =
        () => {
          const t = read("ticks07");
          qs("#encoder07").textContent = ["L", "R"]
            .map((k) => {
              const n = read("turn" + k + "07");
              return (
                k +
                " · " +
                (Number.isInteger(t) && t > 0 && Number.isInteger(n)
                  ? (n === t ? "✓ " : "× ") + (n / t).toFixed(3)
                  : "—")
              );
            })
            .join(" · ");
        };
    const ctx = qs("#tracks07").getContext("2d");
    let result;
    function draw() {
      const index = read("sample07"),
        row = result.samples[index];
      const point = (p) => [20 + 3.7 * p.x, 135 - 3.7 * p.y];
      ctx.fillStyle = "#102b3a";
      ctx.fillRect(0, 0, 640, 270);
      ctx.lineWidth = 2;
      const path = (points, color, width) => {
        ctx.beginPath();
        for (const p of points) ctx.lineTo(...point(p));
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      };
      const flat = qs("#straight07").checked;
      const guide = Array.from({ length: 161 }, (_, x) => ({
        x,
        y: flat ? 0 : line(x),
      }));
      if (!flat && qs("#gap07").checked) {
        path(guide.slice(0, 69), "#5e7485", 11);
        path(guide.slice(76), "#5e7485", 11);
      } else path(guide, "#5e7485", 11);
      for (const [key, color] of [
        ["estimate", "#ffb85b"],
        ["actual", "#76e9c6"],
      ]) {
        path(
          result.samples.map((p) => p[key]),
          color,
          3,
        );
        ctx.beginPath();
        ctx.arc(...point(row[key]), key === "actual" ? 5 : 8, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      if (result.limit >= 0) {
        path(
          result.samples
            .slice(Math.max(0, result.limit - 1), result.limit + 10)
            .map((p) => p.actual),
          "#ff6f72",
          8,
        );
      }
      const err = Math.hypot(
        row.actual.x - row.estimate.x,
        row.actual.y - row.estimate.y,
      );
      qs("#robotSample").textContent =
        `${row.time.toFixed(2)} s · L ${Math.round(row.l * 100)}% · R ${Math.round(row.r * 100)}% · Δ ${err.toFixed(2)} cm`;
    }
    function calculate() {
      if (
        all("#tune07 input").some(
          (e) => e.type === "number" && (!e.value || !e.validity.valid),
        )
      ) {
        qs("#stats07").textContent = tr(
          "Проверьте числа",
          "Check numeric fields",
        );
        return;
      }
      result = run({
        left: read("leftWheel"),
        right: read("rightWheel"),
        gain: read("gain07"),
        cable: read("cable07"),
        trim: qs("#trim07").checked,
        straight: qs("#straight07").checked,
        broken: qs("#gap07").checked,
      });
      const range = qs("#sample07");
      range.max = result.samples.length - 1;
      range.value = range.max;
      qs("#stats07").textContent = [
        (result.complete ? "✓ " : "STOP ") +
          result.time.toFixed(2) +
          " s · " +
          tr("Среднее отклонение ", "Mean deviation ") +
          result.mean.toFixed(2) +
          " cm · " +
          tr("Выходы за ±5 см ", "Departures beyond ±5 cm ") +
          result.departures,
        ...result.events.map(
          ([t, k]) =>
            t.toFixed(2) +
            " s · " +
            (k === "lost"
              ? tr("Потеря линии", "Line lost")
              : tr("Линия найдена", "Line found")),
        ),
        result.limit < 0
          ? ""
          : tr(
              "Красный отрезок вне досягаемости с ",
              "Red segment beyond reach from ",
            ) +
            result.samples[result.limit].time.toFixed(2) +
            " s",
      ].join("\n");
      draw();
    }
    qs("#sample07").oninput = draw;
    qs("#tune07").oninput = calculate;
    bind(
      "#compare07",
      () =>
        (qs("#reference07").textContent =
          "Kp " + read("gain07") + " · " + qs("#stats07").textContent),
    );
    calculate();
    const contactView = qs("#contact07");
    const c = contactView.getContext("2d");
    c.fillStyle = "#23465c";
    c.fillRect(0, 0, 180, 150);
    c.fillStyle = "#ffd792";
    c.font = "24px sans-serif";
    c.fillText("↑", 82, 28);
    c.fillText("L", 5, 83);
    c.fillText("R", 155, 83);
    c.fillText("B", 82, 141);
    contactView.onclick = (e) => {
      const side = contact(
        e.offsetX / contactView.clientWidth - 0.5,
        e.offsetY / contactView.clientHeight - 0.5,
      );
      const pin = qs("#wire" + side)?.value ?? (side === "F" ? "IN3" : "IN4");
      qs("#touch07").textContent = side + " → " + pin;
    };
    bind(
      "#fix07",
      () =>
        (qs("#wires07").textContent =
          qs("#wireL").value === "IN1" && qs("#wireR").value === "IN2"
            ? tr("✓ Оба входа исправлены", "✓ Both inputs corrected")
            : tr("× Проверьте разводку", "× Check wiring")),
    );
    const route = passing(),
      belt = qs("#belt07"),
      bc = belt.getContext("2d");
    let tick = 0,
      timer;
    function conveyor() {
      const pos = route[tick],
        done = tick === route.length - 1;
      bc.fillStyle = "#102b3a";
      bc.fillRect(0, 0, 490, 190);
      bc.fillStyle = "#506b7c";
      bc.fillRect(0, 10, 490, 42);
      bc.fillRect(0, 74, 490, 44);
      bc.fillRect(210, 118, 70, 55);
      bc.font = "bold 18px sans-serif";
      const box = (x, y, text, color) => {
        bc.fillStyle = color;
        bc.fillRect(x, y, 34, 34);
        bc.fillStyle = "#102b3a";
        bc.fillText(text, x + 10, y + 23);
      };
      for (let i = 0; i < 4; i++)
        box(
          168 - 50 * i + (tick * 285) / (route.length - 1),
          14,
          i + 1,
          "#97d2ed",
        );
      pos.forEach(([x, y], i) =>
        box(18 + x * 70, 79 + 50 * y, i ? "B" : "A", i ? "#7bdcbe" : "#feb760"),
      );
      qs("#cargo07").textContent =
        "1 → 2 → 3 → 4 · " +
        (done ? "✓" : pos[0][1] ? tr("A уступает B", "A yields to B") : tick);
      if (done) pause();
    }
    function pause() {
      clearInterval(timer);
      timer = null;
    }
    function step() {
      if (tick < route.length - 1) tick++;
      conveyor();
    }
    bind("#step07", () => {
      pause();
      step();
    });
    bind("#move07", () => {
      if (timer) pause();
      else timer = setInterval(step, 500);
    });
    bind("#reset07", () => {
      pause();
      tick = 0;
      conveyor();
    });
    qs("#modal").addEventListener("close", pause, { once: true });
    conveyor();
  }
  return { robot, run, contact, passing };
})();

// Fabrication assistant. All geometry remains in the same mm coordinates as
// the enclosure CSG. Re-read the serialized float32 mesh before downloading.
const Print07 = (() => {
  function inspect(stl) {
    const d = new DataView(stl);
    if (d.byteLength < 84) throw Error("STL");
    const n = d.getUint32(80, true);
    if (!n || n > 200000 || 84 + 50 * n !== d.byteLength)
      throw Error("Binary STL · 1…200000");
    const edges = new Map();
    let volume = 0;
    for (let i = 0; i < n; i++) {
      const point = (j) =>
        [0, 1, 2].map((k) => d.getFloat32(96 + 50 * i + 12 * j + k * 4, true));
      const a = point(0),
        b = point(1),
        c = point(2);
      if (![...a, ...b, ...c].every(Number.isFinite)) throw Error("STL · XYZ");
      const dot = (p, q, r) =>
        p[0] * (q[1] * r[2] - q[2] * r[1]) +
        p[1] * (q[2] * r[0] - q[0] * r[2]) +
        p[2] * (q[0] * r[1] - q[1] * r[0]);
      volume += dot(a, b, c);
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const x = u.join(","),
          y = v.join(",");
        if (x === y) throw Error("STL Δ " + x);
        const k = x < y ? x + " → " + y : y + " → " + x;
        const edge = edges.get(k) || [0, 0];
        edge[0]++;
        edge[1] += x < y ? 1 : -1;
        edges.set(k, edge);
      }
    }
    const issues = [];
    for (const [key, [count, orientation]] of edges)
      if (count !== 2 || orientation) issues.push(key);
    return { volume: Math.abs(volume) / 6, issues };
  }
  function toolCheck(posts, o) {
    const { w, d, t, tool } = o;
    return posts.map((p) => {
      const x = (p[0] + p[3]) / 2,
        y = (p[1] + p[4]) / 2;
      return (
        Math.min(x, y, w - x, d - y) - t < tool / 2 ||
        posts.some(
          (q) =>
            q !== p &&
            q[5] > p[5] &&
            Math.hypot(
              Math.max(q[0] - x, x - q[3], 0),
              Math.max(q[1] - y, y - q[4], 0),
            ) <
              tool / 2,
        )
      );
    });
  }
  // Connected strokes avoid corner-only joins in a printed label.
  const glyphs = {
    U: "55557",
    S: "74717",
    B: "75757",
    D: "75557",
    C: "74447",
    1: "26227",
    2: "71747",
    3: "71717",
  };
  function mark(part, text, x, y, unit, front, depth = 0.6) {
    const origin = x - ((4 * text.length - 1) * unit) / 2;
    [...text].forEach((k, i) =>
      [...glyphs[k]].forEach((mask, row) => {
        for (let col = 0; col < 3; col++)
          if (mask & (4 >> col)) {
            const a = origin + (4 * i + col) * unit,
              b = y + (4 - row) * unit;
            const u = origin + (4 * i + col + 1) * unit,
              v = y + (5 - row) * unit;
            part.add.push(
              front ? [a, -depth, b, u, 0, v] : [a, b, 2, u, v, 2 + depth],
            );
          }
      }),
    );
  }
  function coupon() {
    const plate = { add: [[0, 0, 0, 57, 22, 2]], cut: [] };
    [0.1, 0.25, 0.4].forEach((clearance, i) => {
      const x = 9.5 + 19 * i;
      plate.cut.push([
        x - 5.5 - clearance,
        10 - clearance,
        0,
        x + 5.5 + clearance,
        16 + clearance,
        2,
      ]);
      mark(plate, String(i + 1), x, 2, 0.9, false);
    });
    return plate;
  }
  function features(o, model) {
    const { base, posts, faces } = model;
    const guard = (ok, ru, en) => {
      if (!ok) throw Error(tr(ru, en));
    };
    guard(
      o.postHeight >= 2 &&
        o.postHeight <= 50 &&
        o.tool >= 1 &&
        o.tool <= 50 &&
        o.pcb >= 0.5 &&
        o.pcb <= 4 &&
        o.pcb <= o.height,
      "Проверьте стойку, плату и инструмент",
      "Check post, PCB and tool",
    );
    model.blocked = toolCheck(posts, o);
    if (o.cable) {
      guard(
        o.radius >= 2 * o.cable &&
          o.radius <= 60 &&
          o.cable >= 1 &&
          o.cable <= 16,
        "Для модели нужен R от 2Ø до 60 мм",
        "Model requires 2Ø ≤ R ≤ 60 mm",
      );
      const p = faces.at(-1);
      const rim = Math.max(1.2, 2 * o.nozzle);
      guard(
        p[2] > rim &&
          p[5] + rim < o.h &&
          faces
            .slice(0, -1)
            .every((q) => p[0] - q[3] > rim || q[0] - p[3] > rim),
        "Отодвиньте кабельный ввод от края или разъёма",
        "Move cable gland away from the edge or another port",
      );
      base.add.push([p[0] - rim, -6, p[2] - rim, p[3] + rim, 0, p[5] + rim]);
      p[1] = -6;
    }
    if (o.labels)
      o.portNames.forEach((name, i) => {
        const p = faces[i],
          unit = o.stroke,
          span = (name.length * 4 - 1) * unit;
        guard(
          unit >= Math.max(0.4, o.nozzle) &&
            unit <= 1.5 &&
            span < p[3] - p[0] &&
            p[5] + 1 + unit * 5 < o.h,
          "Подпись слишком мала для сопла или не помещается над вырезом",
          "Label too small for nozzle or too large for space above opening",
        );
        mark(base, name, (p[0] + p[3]) / 2, p[5] + 1, unit, true);
      });
    return model;
  }
  function section(o, m) {
    const ctx = qs("#plane07").getContext("2d");
    const k = +qs("#planeAxis07").value;
    const x = k === 0 ? 1 : 0,
      y = k === 2 ? 1 : 2;
    const dims = [o.w, o.d, o.h + o.t];
    const offset = (dims[k] * +qs("#section07").value) / 100;
    const scale = Math.min(500 / (dims[x] + 8), 180 / (dims[y] + 8));
    ctx.fillStyle = "#102a3a";
    ctx.fillRect(0, 0, 540, 250);
    const box = (b, color) => {
      if (offset < b[k] || offset >= b[k + 3]) return;
      ctx.fillStyle = color;
      ctx.fillRect(
        22 + b[x] * scale,
        206 - b[y + 3] * scale,
        scale * (b[x + 3] - b[x]),
        scale * (b[y + 3] - b[y]),
      );
    };
    const raise = (b) => b.map((v, i) => (i % 3 === 2 ? v + o.h : v));
    for (const [part, map] of [
      [m.base, (v) => v],
      [m.cover, raise],
    ]) {
      part.add.forEach((b) => box(map(b), "#90b9d8"));
      part.cut.forEach((b) => box(map(b), "#102a3a"));
    }
    box(m.view, "#30be9a");
    const gaps = [m.view[0] - o.t, m.view[1] - o.t, o.h - m.view[5]];
    const axis = "XYZ";
    const info = [k, x, y].map(
      (i, j) => axis[i] + " " + (j ? gaps[i] : offset).toFixed(1),
    );
    ctx.fillStyle = "#f8c261";
    ctx.font = "16px sans-serif";
    ctx.fillText(
      info[0] +
        " mm · " +
        tr("Зазор платы ", "Board clearance ") +
        info.slice(1).join(" / ") +
        " mm",
      12,
      234,
    );
    if (o.cable) {
      const p = m.faces.at(-1);
      const s = Math.min(85 / (o.radius + o.cable / 2), 70 / 6);
      const c = qs("#cableDiagram").getContext("2d");
      c.fillStyle = "#102a3a";
      c.fillRect(0, 0, 540, 170);
      c.fillStyle = "#90b9d8";
      c.fillRect(130, 10, 20, 145);
      c.fillStyle = "#102a3a";
      c.fillRect(130, 35 - (o.cable * s) / 2 - 1, 20, o.cable * s + 2);
      c.strokeStyle = "#ffb256";
      c.lineWidth = s * o.cable;
      c.beginPath();
      c.moveTo(36, 35);
      c.lineTo(220, 35);
      c.arc(220, 35 + o.radius * s, o.radius * s, -Math.PI / 2, 0);
      c.lineTo(220 + o.radius * s, 155);
      c.stroke();
      c.fillStyle = "#fff";
      c.font = "16px sans-serif";
      c.fillText("R min " + o.radius + " mm", 325, 60);
      c.fillText(
        "X " +
          ((p[0] + p[3]) / 2).toFixed(1) +
          " · Z " +
          ((p[2] + p[5]) / 2).toFixed(1),
        325,
        90,
      );
    }
    qs("#cableDiagram").hidden = !o.cable;
    const entry = Math.max(0, o.postHeight - 0.5);
    const recommended = Math.floor(2 * (entry + o.pcb)) / 2;
    qs("#mount07").textContent =
      tr("Стойки платы. Длина винта до ", "PCB posts. Screw length up to ") +
      recommended +
      " mm · " +
      tr("заход до ", "engagement up to ") +
      entry.toFixed(1) +
      " mm · " +
      (m.blocked.some(Boolean)
        ? tr("⚠ Отвёртка перекрыта у ", "⚠ Tool obstructed at ") +
          m.blocked.flatMap((b, i) => (b ? [i + 1] : [])).join(", ")
        : tr("Доступ сверху свободен", "Clear vertical access"));
  }
  function html(field) {
    return `<details><summary>${tr("Крепёж, разрез и печать", "Fasteners, sections and printing")}</summary>
    <div class="dual">
    ${field(tr("Высота стойки", "Post height"), "Post", 5)}
    ${field(tr("Плата", "PCB"), "PCB", 1.6)}
    ${field(tr("Ø отвёртки", "Driver Ø"), "Tool", 5)}
    ${field(tr("Кабель Ø · 0 выкл.", "Cable Ø · 0 off"), "Cable", 0)}
    ${field("X ±", "Entry", 0)}${field("R min", "Radius", 15)}
    <label><input id="mark07" type="checkbox">${tr("Подписи портов", "Port labels")}</label>
    ${field(tr("Штрих", "Stroke"), "Stroke", 0.6)}
    </div>
    <output id="mount07"></output>
    <label>${tr("Сборка", "Assembly")}<select id="stage07">${[tr("Лоток", "Tray"), "PCB", tr("Винты", "Screws"), tr("Дисплей", "Display"), tr("Крышка", "Cover")].map((s, i) => `<option ${i === 4 ? "selected" : ""}>${i + 1} · ${s}</option>`).join("")}</select></label>
    <label>${tr("Сечение", "Section")}<select id="planeAxis07"><option value="0">YZ</option><option value="1">XZ</option><option value="2">XY</option></select><input type="range" id="section07" value="50" min="1" max="99"></label>
    <canvas id="plane07" width="540" height="250"></canvas>
    <canvas id="cableDiagram" width="540" height="170" hidden></canvas>
    <p>${tr("Выступ удерживает кабель прямо на первых 6 мм. Обеспечьте радиус по паспорту снаружи корпуса. Дисплей условный.", "The guide supports the first 6 mm of cable. Maintain the specified bend radius outside. Display is schematic.")}</p>
    <div class="dual"><label>${tr("Материал", "Material")}<select id="filament07"><option>PLA</option><option>PETG</option><option>ABS</option></select></label>
    ${field(tr("Усадка, %", "Shrinkage, %"), "Shrink", 0)}${field("ρ g/cm³", "Density", 1.24)}${field(tr("Заполнение, %", "Infill, %"), "Fill", 100)}
    </div>
    ${button("keepShrink07", tr("Сохранить усадку", "Store shrinkage"))}
    ${button("mass07", tr("Масса лотка", "Tray mass"))}
    ${button("plate07", tr("Пластина USB STL", "USB coupon STL"))}
    <p>${tr("Зазор на сторону. 1 — 0,10 мм, 2 — 0,25 мм, 3 — 0,40 мм. Оценка массы с равномерным заполнением без периметров и поддержек.", "Clearance per side in mm. 1 = 0.10, 2 = 0.25, 3 = 0.40. Uniform infill estimate excludes perimeters and supports.")}</p>
    <label>${tr("Проверить двоичный STL", "Check binary STL")}<input type="file" id="inspect07" accept=".stl"></label>
    <output id="printResult07"></output></details>`;
  }
  function init(refresh) {
    const material = qs("#filament07"),
      msg = qs("#printResult07");
    const load = () => {
      const v = get("shrink07", {})?.[material.value];
      qs("#mkShrink").value = Number.isFinite(v) && v >= 0 && v <= 5 ? v : 0;
      qs("#mkDensity").value = { PLA: 1.24, PETG: 1.27, ABS: 1.04 }[
        material.value
      ];
    };
    load();
    material.onchange = () => {
      load();
      refresh();
    };
    const shrink = () => {
      const n = qs("#mkShrink").valueAsNumber;
      if (!(n >= 0 && n <= 5)) throw Error("0…5%");
      return n;
    };
    const attempt = (fn) => async () => {
      try {
        await fn();
      } catch (e) {
        msg.textContent = e.message;
      }
    };
    bind(
      "#keepShrink07",
      attempt(() => {
        const n = shrink();
        if (save("shrink07", { ...get("shrink07", {}), [material.value]: n }))
          msg.textContent = "✓ " + material.value + " · " + n + "%";
      }),
    );
    const report = (stl) => {
      const { issues, volume } = inspect(stl);
      if (issues.length)
        throw Error(
          tr("Непарные рёбра ", "Unpaired edges ") +
            issues.length +
            "\n" +
            issues.slice(0, 6).join("\n"),
        );
      const density = qs("#mkDensity").valueAsNumber,
        fill = qs("#mkFill").valueAsNumber;
      msg.textContent =
        "✓ STL · " +
        (volume / 1000).toFixed(2) +
        " cm³" +
        (density > 0 && density < 25 && fill >= 0 && fill <= 100
          ? " · ≈ " + ((volume * density * fill) / 100000).toFixed(2) + " g"
          : "");
    };
    qs("#inspect07").onchange = attempt(async () => {
      const f = qs("#inspect07").files[0];
      if (!f || f.size > 10000084) throw Error("STL ≤ 10 MB");
      report(await f.arrayBuffer());
    });
    const output = (part, name) =>
      attempt(() => {
        const scale = 1 / (1 - shrink() / 100);
        const mesh = cutMesh(part);
        if (scale !== 1)
          for (const triangle of mesh)
            for (let i = 0; i < 3; i++)
              triangle[i] = triangle[i].map((x) => x * scale);
        const stl = meshSTL(mesh);
        report(stl);
        if (name) download(name, stl);
      });
    bind("#plate07", output(coupon(), "usb-test.stl"));
    return output;
  }
  return { inspect, features, section, html, init, coupon, toolCheck };
})();

function trainingCamera07() {
  popup(
    tr("Учебная камера", "Practice camera"),
    `<div class="experiment">
  <p>${tr("Демонстрационный поток. Управляйте маркером клавиатурой или парой внешних кнопок в режиме USB-клавиатуры. Команды остаются в браузере.", "Test stream. Move the marker with keys or two USB keyboard switches. Inputs stay in this browser.")}</p>
  <canvas id="feed07" width="480" height="240"></canvas>
  <div class="dual"><label>← <input readonly id="switchA"></label><label>→ <input readonly id="switchB"></label></div>
  <p>${tr("Для переназначения выберите поле и нажмите нужную кнопку.", "To remap, focus an input and press the desired switch.")}</p>
  ${button("keepSwitches07", tr("Сохранить профиль", "Save profile"))}
  <output id="switchesStatus"></output>
  <label><input id="mask07" type="checkbox" checked>${tr("Скрывать прямоугольник", "Mask rectangle")}</label>
  <div class="dual">
  ${[
    ["X", 20, 400],
    ["Y", 22, 180],
    ["W", 150, 400],
    ["H", 52, 200],
  ]
    .map(
      ([k, v, m]) =>
        `<label>${k}<input type="range" min="${"WH".includes(k) ? 20 : 0}" id="mask${k}" value="${v}" max="${m}"></label>`,
    )
    .join("")}
  </div>
  ${button("masked07", tr("Снимок зрителя · PNG", "Viewer snapshot · PNG"))}</div>`,
  );
  const canvas = qs("#feed07"),
    ctx = canvas.getContext("2d");
  const modal = qs("#modal"),
    status = qs("#switchesStatus");
  const saved = get("switches07", []);
  let keys =
    Array.isArray(saved) &&
    saved.length === 2 &&
    saved.every((k) => typeof k === "string" && k.length <= 32) &&
    saved[0] !== saved[1]
      ? saved
      : ["ArrowLeft", "ArrowRight"];
  let pos = 240;
  const fields = [qs("#switchA"), qs("#switchB")];
  fields.forEach((field, i) => (field.value = keys[i]));
  const draw = () => {
    ctx.fillStyle = "#123047";
    ctx.fillRect(0, 0, 480, 240);
    ctx.fillStyle = "#ffbe59";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("MANGO · 07", 32, 53);
    ctx.fillStyle = "#99d7d8";
    ctx.fillText(new Date().toLocaleTimeString(), 346, 53);
    ctx.fillRect(0, 180, 480, 2);
    ctx.fillStyle = "#f5af5a";
    ctx.fillRect(pos - 14, 147, 28, 32);
    if (qs("#mask07").checked) {
      ctx.fillStyle = "#000";
      ctx.fillRect(...[..."XYWH"].map((k) => +qs("#mask" + k).value));
    }
  };
  function key(e) {
    if (
      e.code === "Escape" ||
      e.code === "Tab" ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      !e.code
    )
      return;
    const i = fields.indexOf(e.target);
    if (i >= 0) {
      e.preventDefault();
      fields[i].value = e.code;
      const conflict = fields[0].value === fields[1].value;
      qs("#keepSwitches07").disabled = conflict;
      status.textContent = conflict
        ? tr("Конфликт кнопок", "Switch conflict")
        : "";
    } else if (keys.includes(e.code) && e.target.type !== "range") {
      e.preventDefault();
      pos = Math.max(14, Math.min(466, pos + (e.code === keys[0] ? -12 : 12)));
      status.textContent = e.code + " · X " + pos;
      draw();
    }
  }
  bind("#keepSwitches07", () => {
    const next = fields.map((f) => f.value);
    if (next[0] !== next[1] && save("switches07", next)) {
      keys = next;
      status.textContent = "✓";
      canvas.tabIndex = 0;
      canvas.focus();
    }
  });
  bind("#masked07", () => {
    draw();
    canvas.toBlob((blob) => {
      if (blob) download("viewer.png", blob);
    });
  });
  modal.addEventListener("keydown", key);
  const section = canvas.parentElement;
  section.oninput = draw;
  draw();
  const timer = setInterval(draw, 500);
  modal.addEventListener(
    "close",
    () => {
      clearInterval(timer);
      modal.removeEventListener("keydown", key);
    },
    { once: true },
  );
}
