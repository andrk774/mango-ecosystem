import { $, all, escape, download, read, write } from "./ui.mjs";
import { presets, vehicle, normalizeModel } from "./vehicle.mjs";
import { response } from "./dynamics.mjs";
import { Flight } from "./physics.mjs";
import { fmt, clamp } from "./course.mjs";
export function rows(key) {
  const data = read(key, []);
  return Array.isArray(data)
    ? data.filter((r) => r && typeof r === "object")
    : [];
}
export const buildKey = (c) => c.uid || c.name;
export function log(c, fields) {
  return write(
    "logbook",
    [
      { stamp: Date.now(), build: buildKey(c), ...fields },
      ...rows("logbook"),
    ].slice(0, 250),
  );
}
export function updateStoredBuild(c) {
  if (!c.uid) return;
  const stock = rows("builds");
  if (stock.some((b) => b.config?.uid === c.uid && b.kind === "Сборка"))
    write(
      "builds",
      stock.map((b) =>
        b.config?.uid === c.uid && b.kind === "Сборка"
          ? { ...b, config: c }
          : b,
      ),
    );
}
export function estimate(s, tolerance, sparePacks, spareProps) {
  const factor = 1 + tolerance / 100;
  const seconds = (k) =>
    (s.hoverSeconds * (2 - k) * s.hoverWatts) /
    (s.idleWatts + (s.hoverWatts - s.idleWatts) * k ** 1.5);
  return {
    min: seconds(factor),
    max: seconds(2 - factor),
    cost: s.total + s.prices.prop * spareProps + s.prices.battery * sparePacks,
  };
}
export function experiment(config, fps) {
  const flight = new Flight({ points: [] }, config, "angle", 0.65);
  const path = [];
  try {
    for (let frame = 0; frame < fps * 3 && !flight.end; frame++) {
      // Sample one continuous stick input per screen frame, keep a 120 Hz solver.
      const t = frame / fps;
      for (let i = 0; i < 120 / fps && !flight.end; i++) {
        flight.step([
          Math.sin(t * 4) * 0.5,
          t < 1 ? 0.55 : -0.2,
          0.3 * Math.sin(t * 2),
          0.35,
        ]);
        path.push(flight.pos.toArray());
      }
    }
    return {
      path,
      used: flight.usedMah,
      end: flight.end,
      density: flight.spec.density,
    };
  } finally {
    flight.dispose();
  }
}
export const drift = (a, b) =>
  Math.max(
    ...a.path
      .slice(0, b.path.length)
      .map((p, i) => Math.hypot(...p.map((x, k) => x - b.path[i][k]))),
  );
const component = {
  Сборка: null,
  Рама: ["frame", "mass", "material", "rotors", "guard"],
  Мотор: ["motor", "power", "curve"],
  Винт: ["diameter", "blades", "pitch"],
  Батарея: ["cells", "chemistry", "capacity", "offset"],
  Камера: ["tilt", "camera"],
  Контроллер: ["fc", "pidP", "pidI", "pidD"],
};
const num = (id, name, value, max = 100) =>
  `<label>${name}<input type="number" id="${id}" min="0" max="${max}" value="${value}"></label>`;
const line = (name, x) =>
  `<div class="row line"><span>${escape(name)}</span><b>${escape(x)}</b></div>`;
export const benchHTML = `<details class="study"><summary>Мои детали и сборки</summary>
<label>Имя<input id="buildName" maxlength="32" placeholder="Мой Scout"></label>
<label>Сохранить как<select id="kindPart">${Object.keys(component)
  .map((k) => `<option>${k}</option>`)
  .join("")}</select></label>
<button id="stock">Добавить в каталог</button><p id="stockMsg"></p><div id="stockList"></div></details>
<details class="study"><summary>Сравнение и бюджет</summary>
<label>Вторая сборка<select id="against"></select></label><div id="duet"></div>
${num("budget", "Бюджет, ₽", 25000, 50000000)}${num("spareProps", "Запасные винты", 4)}${num("sparePacks", "Запасные батареи", 1, 20)}${num("tolerance", "Допуск массы и ёмкости, ±%", 5, 30)}
<p id="spread"></p><div id="deals"></div></details>
<details class="study"><summary>Детали и обслуживание</summary><div id="exploded"></div><button id="printCard">Карточка для печати · SVG</button><div id="services"></div></details>
<details class="study"><summary>Стенд динамики</summary><p>Сравнение одного и того же манёвра с разными частотами опроса и двумя моделями атмосферы. Физика работает на 120 Гц.</p><button id="trial">Сравнить 3 секунды</button><div id="trialOutput"></div>
<p>Один импульс момента на двух роторах с инерцией аппарата I и 2I. Без торможения, скорость показа ¼.</p><button id="spinTrial">Поворот в замедлении</button><div id="spinOutput"></div>
<div id="reference"></div></details>`;
const options = (xs, label) =>
  xs
    .map((p, i) => `<option value="${i}">${escape(label(p))}</option>`)
    .join("");
const sheet = (models, scheme) =>
  models
    .map(
      ({ config: c, kg, hoverSeconds, total, ratio }) =>
        `<article>${scheme(vehicle(c))}<strong>${c.name}</strong><br>${Math.round(kg * 1000)} г · груз ${c.payload} г<br>Тяга / вес ${ratio.toFixed(2)}<br>${total} ₽ · ${fmt(hoverSeconds)}</article>`,
    )
    .join("");
function diagram(s) {
  const list = Object.entries(s.masses).filter(([, g]) => g);
  return `<svg viewBox="0 0 390 ${list.length * 36 + 16}" role="img" aria-label="Вклад деталей в массу"><path d="M60 5V${36 * list.length}" stroke="#85dec3" stroke-dasharray="2 4"/>${list
    .map(([name, g], i) => {
      const shapes = {
        "Основа с ESC и винтами": s.layout
          .map(
            ({ x, z }) =>
              `<path d="M0 0L${x * 45} ${z * 15}" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`,
          )
          .join(""),
        Моторы: s.layout
          .map(
            ({ x, z }) =>
              `<ellipse cx="${x * 45}" cy="${z * 10}" rx="6" ry="4" fill="currentColor"/>`,
          )
          .join(""),
        Защита: s.layout
          .map(
            ({ x, z }) =>
              `<ellipse cx="${x * 45}" cy="${z * 10}" rx="14" ry="6" fill="none" stroke="currentColor" stroke-width="2"/>`,
          )
          .join(""),
        Камера:
          '<rect x="-12" y="-10" width="24" height="20" rx="5" fill="currentColor"/><circle r="6" fill="#192f3a"/>',
        Батарея:
          '<rect x="-25" y="-9" width="50" height="18" rx="4" fill="currentColor"/><path d="M-14 -9V9 M14 -9V9" stroke="#192f3a" stroke-width="4"/>',
        Контроллер:
          '<rect x="-20" y="-9" width="40" height="18" rx="4" fill="currentColor"/><rect x="-5" y="-5" width="10" height="10" fill="#192f3a"/>',
      };
      const shape =
        shapes[name] ||
        '<rect x="-24" y="-10" width="48" height="20" fill="currentColor"/>';

      return `<g transform="translate(60 ${i * 36 + 18})"><g color="${["#7edcca", "#ff8f5b", "#fddd91"][i % 3]}">${shape}</g><text fill="white" x="64" y="5" font-size="14">${name} · ${g.toFixed(1)} г · ${Math.round(g / (10 * s.kg))}%</text></g>`;
    })
    .join("")}</svg>`;
}
function card(s, scheme) {
  const c = s.config;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="500" viewBox="0 0 760 500"><rect width="760" height="500" fill="white"/><g font-family="sans-serif" fill="#14323a">${["Mango " + c.name + " · Симулятор", Math.round(s.kg * 1000) + " г · " + s.total + " ₽", c.frame + " мм · " + c.rotors + " × " + c.motor, c.diameter + " × " + c.pitch + "″ · " + c.blades + " лоп.", c.cells + "S " + c.capacity + " мА·ч", c.chemistry + " · " + Math.round(c.charge) + "%", "Камера " + c.camera + " г · FPV +" + c.tilt + "°", "Груз " + c.payload + " г", "Висение ≈ " + fmt(s.hoverSeconds)].map((v, i) => `<text font-size="${i ? 21 : 27}" x="32" y="${50 + 49 * i}">${escape(v)}</text>`).join("")}</g>${scheme(s).replace("<svg ", '<svg x="370" y="80" width="360" height="360" ')}</svg>`;
}
export function bench(get, set, scheme) {
  const stock = rows("builds")
    .filter(
      (b) =>
        typeof b.label === "string" &&
        Object.hasOwn(component, b.kind) &&
        b.config,
    )
    .slice(0, 32);
  const sets = () => [
    ...presets,
    ...stock.filter((b) => !component[b.kind]).map((b) => b.config),
  ];
  const val = (id) =>
    clamp(Math.round(+$("#" + id).value), 0, +$("#" + id).max);
  const changes = () => {
    const c = get(),
      a = vehicle({ ...c, charge: 100, wear: 0 }),
      b = vehicle({
        ...sets()[+$("#against").value],
        elevation: c.elevation,
        airTemp: c.airTemp,
        airModel: c.airModel,
        charge: 100,
        wear: 0,
      });
    $("#duet").innerHTML =
      '<div class="compare">' +
      sheet([a, b], scheme) +
      "</div><small>Новые полные батареи, одна атмосфера. Оценка висения. Стоимость без запасных деталей.</small>";
    const cost = (s) =>
      estimate(s, val("tolerance"), val("sparePacks"), val("spareProps"));
    const r = cost(a);
    $("#spread").textContent =
      `С запасом ${r.cost} ₽. Разброс времени ${fmt(r.min)}–${fmt(r.max)}. Без груза ≈ ${fmt(vehicle({ ...a.config, payload: 0 }).hoverSeconds)}.`;
    const results = presets
      .map((p, i) => ({
        s: vehicle({
          ...p,
          elevation: c.elevation,
          airTemp: c.airTemp,
          airModel: c.airModel,
        }),
        i,
      }))
      .filter(({ s }) => !s.errors.length && cost(s).cost <= val("budget"))
      .sort((a, b) => b.s.hoverSeconds - a.s.hoverSeconds);
    $("#deals").innerHTML = results.length
      ? "<small>Самые долгие зависания в бюджете с учётом запаса. Сравните тяговооружённость и вес.</small>" +
        results
          .slice(0, 3)
          .map(
            ({ s, i }) =>
              `<button class="choice" data-deal="${i}">${s.config.name}<small>${cost(s).cost} ₽ · ${fmt(s.hoverSeconds)} · ${Math.round(s.kg * 1000)} г · тяга / вес ${s.ratio.toFixed(1)}</small></button>`,
          )
          .join("")
      : "Нет подходящих заводских моделей. Снизьте запас или увеличьте бюджет.";
    for (const b of all("[data-deal]"))
      b.onclick = () =>
        set({
          ...presets[b.dataset.deal],
          airTemp: c.airTemp,
          elevation: c.elevation,
          airModel: c.airModel,
        });
  };
  for (const id of [
    "against",
    "spareProps",
    "sparePacks",
    "budget",
    "tolerance",
  ])
    $("#" + id).oninput = changes;
  function catalog() {
    $("#against").innerHTML =
      options(presets, (p) => p.name) +
      stock
        .filter((b) => b.kind === "Сборка")
        .map(
          (b, i) =>
            `<option value="${i + presets.length}">${escape(b.label)}</option>`,
        )
        .join("");
    $("#against").value = "1";
    $("#stockList").innerHTML = stock
      .map(
        ({ label, kind }, i) =>
          `<div class="row line"><button data-use="${i}">${escape(kind)} · ${escape(label)}</button><button aria-label="Удалить" data-del="${i}">×</button></div>`,
      )
      .join("");
    for (const el of all("[data-use]"))
      el.onclick = () => {
        const { kind, config } = stock[el.dataset.use],
          c = normalizeModel(config),
          keys = component[kind];
        set(
          keys
            ? { ...get(), ...Object.fromEntries(keys.map((k) => [k, c[k]])) }
            : c,
        );
      };
    for (const el of all("[data-del]"))
      el.onclick = () => {
        if (
          write(
            "builds",
            stock.filter((_, i) => i !== +el.dataset.del),
          )
        ) {
          stock.splice(+el.dataset.del, 1);
          catalog();
          changes();
        }
      };
  }
  catalog();
  $("#stock").onclick = () => {
    const label = $("#buildName").value.trim(),
      kind = $("#kindPart").value,
      config = { ...get() };
    if (kind === "Сборка") config.uid = Date.now().toString(36);
    const errors = vehicle(config).errors;
    const msg = $("#stockMsg");
    if (!label || stock.length >= 32 || errors.length)
      return (msg.textContent =
        errors.join(" ") || "Задайте имя. Допустимо 32 записи.");
    const item = { label, kind, config };
    if (write("builds", [item, ...stock])) {
      stock.unshift(item);
      catalog();
      set(config);
      msg.textContent = "В каталоге · " + label;
    }
  };
  $("#printCard").onclick = () =>
    download("Mango-model.svg", card(vehicle(get()), scheme));
  $("#trial").onclick = () => {
    const c = get(),
      a = experiment({ ...c, airModel: "exp" }, 120);
    $("#trialOutput").innerHTML = [
      ["exp", 120],
      ["exp", 30],
      ["exp", 60],
      ["isa", 120],
    ]
      .map(([airModel, fps]) => {
        const b = experiment({ ...c, airModel }, fps);
        return line(
          airModel.toUpperCase() +
            " · " +
            b.density.toFixed(3) +
            " кг/м³ · " +
            fps +
            " Гц",
          b.end ||
            "Δ max " +
              (drift(a, b) * 100).toFixed(1) +
              " см · " +
              b.used.toFixed(1) +
              " мА·ч",
        );
      })
      .join("");
  };
  $("#spinTrial").onclick = () => {
    const I = vehicle(get()).inertia.y;
    $("#spinOutput").innerHTML =
      `<svg viewBox="0 0 300 130">${[1, 2].map((n, i) => `<g transform="translate(${75 + i * 150},50)"><circle r="40" fill="none" stroke="white"/><path stroke="#7eeacc" stroke-width="7" d="M0 0V-40"><animateTransform attributeName="transform" type="rotate" from="0" to="${240 / n}" dur="8s" fill="freeze"/></path><text x="-48" y="70" fill="white" font-size="12">${(1e3 * n * I).toFixed(3)} г·м²</text></g>`).join("")}</svg>`;
  };
  return () => {
    const c = get(),
      s = vehicle(c),
      history = rows("logbook").filter((r) => r.build === buildKey(c));
    changes();
    $("#exploded").innerHTML = diagram(s);
    $("#services").innerHTML =
      line(
        "Полёты / новые повреждения",
        history.filter((r) => r.skill).length +
          " / " +
          history.filter((r) => r.damage).length,
      ) +
      history
        .slice(0, 16)
        .map((r) =>
          line(
            new Date(r.stamp).toLocaleDateString("ru"),
            r.action || r.skill + " · " + fmt(r.time),
          ),
        )
        .join("");
    $("#trialOutput").replaceChildren();
    $("#spinOutput").replaceChildren();
    const en = document.documentElement.lang === "en";
    const value = (n, d) =>
      n.toLocaleString(en ? "en-GB" : "ru-RU", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      });
    const ref = benchComparison(s);
    $("#reference").innerHTML =
      "<h3>Контрольная точка · Bitcraze</h3>" +
      line(
        c.name + " · " + value(56.25, 2) + "%",
        value(ref.thrust, 3) + (en ? " N" : " Н"),
      ) +
      line(
        en ? "Hover" : "Висение",
        fmt(s.hoverSeconds) +
          " · " +
          value(ref.current, 2) +
          (en ? " A" : " А"),
      ) +
      line(
        en ? "Consumption per minute" : "Расход за минуту",
        value(ref.mahPerMinute, 1) + (en ? " mAh" : " мА·ч"),
      ) +
      line(
        en ? "Thrust vs stand" : "Тяга к стенду",
        value(ref.thrustDelta, 1) + "%",
      ) +
      line(
        en ? "Current vs stand" : "Ток к стенду",
        value(ref.currentDelta, 1) + "%",
      ) +
      "<small>" +
      (en
        ? "Crazyflie 2.x at 56.25% PWM measured 28.6 gf (0.280 N), 2.11 A on a stand. Crazyflie 2.1+ weighs 29 g and flies up to 7 min. Different motors and operating points. Flight time is not hover time."
        : "Стенд Crazyflie 2.x при 56,25% PWM дал 28,6 гс (0,280 Н), 2,11 А. Crazyflie 2.1+ весит 29 г и летает до 7 мин. Сравните с Pico. Разные моторы и режимы, время полёта не равно времени висения.") +
      "</small>";
  };
}

// Different airframes. These relative differences are not calibration errors.
export function benchComparison(s) {
  const c = s.config,
    thrust = s.thrust * response(c.curve, 0.5625);
  const current =
    s.hoverWatts / (c.cells * (c.chemistry === "LiPo" ? 3.7 : 3.6));
  return {
    thrust,
    current,
    mahPerMinute: (current * 1000) / 60,
    thrustDelta: 100 * (thrust / (0.0286 * 9.80665) - 1),
    currentDelta: 100 * (current / 2.11 - 1),
  };
}
