import { bench, benchHTML, log, updateStoredBuild } from "./bench.mjs";
import { thrustCurve } from "./dynamics.mjs";

import { $, all, close, panel } from "./ui.mjs";
import {
  vehicle,
  normalizeModel,
  chargeBattery,
  presets,
  motors,
  controllers,
  materials,
  parts,
} from "./vehicle.mjs";

const money = (n) => Math.round(n).toLocaleString("ru") + " ₽";
const hex = (n) => "#" + n.toString(16).padStart(6, "0");
const fields = {
  frame: [
    ["frame", "Диагональ рамы", 55, 800, 1, "мм"],
    ["mass", "Основа при штатной длине", 8, 1600, 1, "г"],
    ["payload", "Груз", 0, 1800, 10, "г"],
    ["camera", "Экшн-камера", 0, 250, 5, "г"],
    ["tilt", "Наклон FPV-камеры", 0, 55, 1, "°"],
  ],
  drive: [
    ["power", "Номинальная тяга одного мотора", 0.1, 14, 0.01, "Н"],
    ["diameter", "Диаметр", 1, 10, 0.25, "″"],
    ["pitch", "Шаг", 0.5, 8, 0.1, "″"],
  ],
  battery: [
    ["capacity", "Ёмкость", 150, 9000, 50, "мА·ч"],
    ["offset", "Сдвиг батареи вперёд", -100, 100, 1, "мм"],
  ],
  tune: [
    ["pidP", "P · отклик на ошибку", 3, 35, 1, ""],
    ["pidI", "I · поправка на дрейф", 0, 24, 1, ""],
    ["pidD", "D · затухание колебаний", 0, 0.65, 0.01, ""],
    ["airTemp", "Температура воздуха", -25, 50, 1, "°C"],
    ["elevation", "Высота площадки над морем", 0, 5000, 50, "м"],
  ],
};
const fieldId = (id) => (id === "pitch" ? "propPitch" : id);
const sliders = (tab) =>
  fields[tab]
    .map(
      ([id, label, min, max, step]) =>
        `<label class="adjust">${label} <output id="v${id}" for="${fieldId(id)}"></output>
  <input data-part="${id}" id="${fieldId(id)}" type="range" min="${min}" max="${max}" step="${step}"></label>`,
    )
    .join("");
function selector(id, label, values, name = (v) => v) {
  return `<label>${label}<select data-part id="${id}">${values.map((v) => `<option value="${v}">${name(v)}</option>`).join("")}</select></label>`;
}

// Top view with the same motor order as the physics mixer.
function schematic(s) {
  const c = s.config;
  const diameter = 25.4 * c.diameter;
  const scale = 118 / (c.frame + diameter * 1.13);
  const r = (diameter * scale) / 2;
  const layout = s.layout.map(({ x, z }) => [
    (x * c.frame * scale) / 2,
    (z * c.frame * scale) / 2,
  ]);
  const blades = Array.from(
    { length: c.blades },
    (_, i) =>
      `<path transform="rotate(${(360 * i) / c.blades})" d="M0 0 Q${r * 0.36} ${-r * 0.57} 0 ${-r * 0.91} Q${-r * 0.35} ${-r * 0.71} 0 0" fill="currentColor"/>`,
  ).join("");
  return `<svg role="img" aria-label="Вид сверху, ${c.rotors} моторов" viewBox="-66 -66 132 132" style="color:${hex(c.color)}">
  <path d="M0 -62V62M-62 0H62" stroke="#89c1bf44" stroke-dasharray="3 3"/>
  ${layout.map(([x, z]) => `<path d="M0 0L${x} ${z}" stroke="#799a9c" stroke-width="5"/>`).join("")}
  ${layout
    .map(
      (
        [x, z],
        i,
      ) => `<g transform="translate(${x} ${z})" ${c.damage[i] ? 'style="color:#ff5d43"' : ""}>
    <circle r="${r * (c.guard ? 1.12 : 1)}" fill="${s.clearance < 1 ? "#ec5a5499" : "#29505a"}" stroke="${s.clearance < 1 || c.damage[i] ? "#ff5d43" : "#83b0ad"}" stroke-width="${c.guard ? 3 : 0.6}"/>
    ${blades}<circle r="2.7" fill="white"/></g>`,
    )
    .join("")}
  <rect x="-8" y="-17" width="16" height="34" rx="4" fill="currentColor" stroke="#aac4c8"/>
  <path fill="#fff" d="M-5 -18L0 -24L5 -18Z"/>
  <rect x="-5" y="${-9 - c.offset * scale}" width="10" height="18" rx="2" fill="#12292e" stroke="white"/>
  <circle cy="${-s.cg * scale}" r="3.6" fill="#91f7d8" stroke="#0d252b"/>
  </svg>`;
}

const sections = {
  models: "Модели",
  frame: "Рама",
  drive: "Моторы",
  battery: "Батарея",
  tune: "PID и воздух",
  prices: "Смета",
};
const styles = `<style>
#sheet:has(.garage){padding-block:min(16px,2.5dvh);overflow:hidden}
#content:has(.garage){display:flex;flex-direction:column;max-height:calc(87dvh - 2px)}
.garage{display:flex;flex-direction:column;min-height:0;font-variant-numeric:tabular-nums}
.garage section{overflow-y:auto;scrollbar-width:thin;scrollbar-color:#79a5a5 transparent;margin:-3px;padding:3px}
.garage .summary,.garage .tabs,.garage .saveBuild{flex:none}
.garage .summary{display:grid;grid-template-columns:30% 1fr;align-items:center;gap:12px;margin:8px 0 0;padding:7px 14px 7px 4px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(110deg,#244b54aa,#0d252b44)}
.garage .summary svg{max-height:128px;width:100%}
.garage .summary strong{font-size:19px}
.garage .summary small{display:block}
.garage .tabs,.garage .models{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:14px 0}
.garage .tabs button{font-size:13px;padding:8px 3px}
.garage .models{grid-template-columns:repeat(2,minmax(0,1fr));margin-top:0}
.garage .models button{padding:10px;text-align:left;justify-content:flex-start;line-height:1.25}
.garage .models i{width:8px;height:23px;border-radius:3px;flex:none}
.garage .models small{display:block;margin-top:3px}
#sheet .garage .adjust{display:grid;grid-template-columns:1fr auto;gap:3px}
.garage .adjust input{grid-column:1/-1;width:100%;height:23px}
.garage input[type=color]{width:72px;height:36px;padding:3px}
.garage input[type=number]{width:100px}
.garage .saveBuild{padding:9px 0 0;border-top:1px solid var(--line);margin-top:12px}
.garage .saveBuild small{display:block;margin-bottom:5px;max-height:3em;overflow:auto}
.garage .chargeBar{display:flex;gap:4px;margin:8px 0}
.garage .chargeBar i{flex:1;border-radius:3px;height:8px;background:#486267}
@media(max-width:440px){.garage .models button{padding:9px 6px;gap:6px}.garage .models small{font-size:11px}.garage .summary{font-size:13px;padding-right:8px;gap:5px}.garage .summary strong{font-size:16px}}
@media(max-height:680px){
  .garage .summary svg{max-height:84px}
  .garage .summary{padding-block:3px;margin:2px 0}
  .garage .tabs{margin:8px 0}
  .garage .tabs button{padding-block:5px}
  .garage .saveBuild{margin-top:8px;padding-top:5px}
}
@media(max-height:490px){
  .garage .summary{display:none}
  .garage .tabs button{padding-block:4px}
}
@media(min-width:610px){
  .garage .tabs{grid-template-columns:repeat(6,1fr);gap:6px}
}
</style>`;

export function hangar(current, commit) {
  let model = normalizeModel(current),
    pending = [];
  window.studioDirty = () =>
    !!$(".garage") && JSON.stringify(model) !== JSON.stringify(current);
  panel(
    "Ангар",
    `${styles}<div class="garage">
    <div class="summary" id="ratio"></div>
    <div class="tabs">${Object.entries(sections)
      .map(([id, label]) => `<button data-garage="${id}">${label}</button>`)
      .join("")}</div>
    <section data-section="models">
      <div class="models">${presets.map((p, i) => `<button data-model="${i}"><i style="background:${hex(p.color)}"></i><span>${p.name}<small>${p.type}</small></span></button>`).join("")}</div>
      <small>Выбор модели загружает заводскую сборку с полной батареей. Сохраните изменения кнопкой «Установить».</small>${benchHTML}
    </section>
    <section data-section="frame" hidden>
      ${selector("rotors", "Моторы", [4, 6, 8])}
      ${selector("material", "Материал", Object.keys(materials), (k) => materials[k].name)}
      <label>Защита винтов<input data-part id="guard" type="checkbox"></label>
      <label>Цвет рамы<input data-part type="color" id="color"></label>
      ${sliders("frame")}
      <small>Масса основы меняется с длиной рамы и материалом. Для снятия груза или экшн-камеры задайте 0 г.</small>
    </section>
    <section data-section="drive" hidden>
      ${selector("motor", "Мотор", Object.keys(motors), (k) => k + " · " + motors[k].kv + " KV")}
      <small id="motorSpec"></small>
      <details class="study"><summary>Кривая тяги мотора</summary>
      <p>Загрузите JSON с полями source, unit (N или gf), points (пары газ в % и тяга одного мотора). Укажите точки для 0 и 100%. Мощность пересчитается по последней точке.</p>
      <input type="file" id="curveFile" accept=".json"><button id="dropCurve">Стандартная</button><p id="curveState"></p></details>
      ${sliders("drive")}
      ${selector("blades", "Лопасти", [2, 3, 4])}
      <div class="line">
        <label>Винт<select id="rotorIndex"></select></label>
        <label class="adjust">Повреждение<output id="damageValue" for="propDamage"></output>
        <input id="propDamage" type="range" min="0" max="100"></label>
        <button id="repair">Заменить винты</button>
      </div>
    </section>
    <section data-section="battery" hidden>
      <b id="packState"></b><div class="chargeBar" id="chargeBar"></div>
      <small id="packEstimate"></small>
      <div class="rack"><button id="charge">Зарядить</button><button id="partialCharge">+15 мин</button><button id="replacePack">Новая батарея</button></div>
      <small>Время зарядки в игре перематывается. Новая батарея сбрасывает износ.</small>
      ${selector("chemistry", "Тип", ["LiPo", "Li-ion"])}
      ${selector("cells", "Число ячеек", [1, 2, 3, 4, 5, 6, 7, 8], (x) => x + "S")}
      ${sliders("battery")}
      <small id="beforePack"></small>
      <small id="balance"></small>
    </section>
    <section data-section="tune" hidden>
      ${selector("fc", "Контроллер", Object.keys(controllers), (k) => k + " · " + controllers[k].channels + " мот. · до " + controllers[k].maxS + "S")}
      ${sliders("tune")}
      <small id="airState"></small>
      ${selector("airModel", "Плотность", ["exp", "isa"], (v) => (v === "exp" ? "По температуре" : "Стандартная ISA"))}
      <label>Ветер на высоте 20 м, м/с<input data-part id="shear" type="range" min="-8" max="8" step=".5"><output id="windVal"></output></label>
      <label>Порывы за объектами по +X<input type="checkbox" id="wake" data-part></label>
      ${selector("surface", "Поверхность", ["dry", "ice", "foam", "water"], (v) => ({ dry: "Грунт", ice: "Лёд", foam: "Амортизатор", water: "Вода" })[v])}
      <label>Коэффициент трения<input type="range" data-part id="friction" min="0" max="2" step=".05"><output id="frictionVal"></output></label>
      <div class="rack"><button id="resetGains">Сбросить PID</button></div>
      <p>Проверяйте изменения в свободном полёте. Слишком высокий отклик усиливает раскачку. Параметры относятся только к игре.</p>
    </section>
    <section data-section="prices" hidden>
      <p>Условные цены за штуку в рублях. Измените сумму для своей сборки.</p>
      ${Object.entries(parts)
        .map(
          ([id, label]) =>
            `<label id="item-${id}">${label}<span class="row"><small id="count-${id}"></small><input aria-label="${label}, ₽" type="number" min="0" max="999999" step="1" data-price="${id}"></span></label>`,
        )
        .join("")}
      <button id="resetPrices">Сбросить цены</button>
    </section>
    <div class="saveBuild">
      <small id="fit" role="status"></small>
      <div class="row"><b id="total"></b><button id="apply" class="orange">Установить</button></div>
    </div>
  </div>`,
  );
  function tab(id) {
    for (const b of all("[data-garage]")) {
      const active = b.dataset.garage === id;
      b.classList.toggle("picked", active);
      b.setAttribute("aria-pressed", active);
    }
    for (const el of all(".garage section"))
      el.hidden = el.dataset.section !== id;
  }
  const updateBench = bench(
    () => model,
    (c) => {
      model = normalizeModel(c);
      pending = [];
      refresh();
    },
    schematic,
  );
  $("#curveFile").onchange = async (e) => {
    const el = e.target,
      f = el.files[0];
    el.value = "";
    if (!f) return;
    try {
      if (f.size > 16000) throw Error("Лимит 16 кБ");
      const data = thrustCurve(JSON.parse(await f.text()));
      if (!el.isConnected) return;
      model.curve = data;
      refresh();
    } catch (err) {
      if (el.isConnected) $("#curveState").textContent = err.message;
    }
  };
  $("#dropCurve").onclick = () => {
    delete model.curve;
    model.power = motors[model.motor].thrust;
    refresh();
  };
  function refresh() {
    const s = vehicle(model);
    const c = s.config;
    model = c;
    for (const b of all("[data-model]")) {
      const active = presets[b.dataset.model].name === c.name;
      b.classList.toggle("picked", active);
      b.setAttribute("aria-pressed", active);
    }
    for (const el of all("[data-part]")) {
      if (el.type === "checkbox") el.checked = c[el.id];
      else
        el.value =
          el.id === "color" ? hex(c.color) : c[el.dataset.part || el.id];
    }
    for (const [id, , , , , unit] of Object.values(fields).flat())
      $("#v" + id).value = c[id] + " " + unit;

    $("#curveState").textContent = c.curve
      ? c.curve.source +
        " · " +
        c.curve.unit +
        " · точек " +
        c.curve.points.length
      : "Стандартная квадратичная";
    $("#power").disabled = !!c.curve;
    $("#windVal").value = c.shear;
    $("#frictionVal").value = c.friction;
    const full = vehicle({ ...c, charge: 100, wear: 0 });
    $("#beforePack").textContent =
      "После замены батареи · " +
      Math.round(full.kg * 1000) +
      " г · висение " +
      (full.hoverSeconds / 60).toFixed(1) +
      " мин (сейчас " +
      (s.hoverSeconds / 60).toFixed(1) +
      ")";
    updateBench();
    const en = document.documentElement.lang === "en";
    const number = (v, d) =>
      v.toLocaleString(en ? "en-GB" : "ru-RU", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      });
    $("#ratio").innerHTML =
      schematic(s) +
      `<div>
      <strong>${c.name} · ${Math.round(s.kg * 1000)} ${en ? "g" : "г"}</strong>
      <small>${c.rotors} × ${c.motor} · ${c.diameter} × ${c.pitch}″ · ${c.cells}S</small>
      <small>${en ? "Thrust" : "Тяга"} ${number(s.thrust, 1)} ${en ? "N · Thrust / weight" : "Н · Тяга / вес"} ${number(s.ratio, 2)}</small>
      <small>${en ? "Hover" : "Висение"} ${Math.round(s.hover * 100)}% · ≈ ${number(s.hoverSeconds / 60, 1)} ${en ? "min" : "мин"}</small>
    </div>`;
    const motor = motors[c.motor];
    $("#motorSpec").textContent =
      `${motor.g} г · ${motor.cells.join("–")}S · ${motor.prop.join("–")}″ · Зазор ${s.clearance.toFixed(1)} мм`;
    $("#airState").textContent =
      `Плотность воздуха ${s.density.toFixed(2)} кг/м³`;
    $("#balance").textContent =
      `Масса батареи ${Math.round(s.batteryMass)} г. Центр масс смещён на ${Math.abs(s.cg).toFixed(1)} мм ${s.cg >= 0 ? "вперёд" : "назад"}. На схеме он отмечен мятной точкой.`;
    $("#packState").textContent =
      `Заряд ${c.charge.toFixed(1)}% · Износ ${c.wear.toFixed(2)}%`;
    $("#packEstimate").textContent =
      `Доступно ${Math.round((s.usableMah * c.charge) / 100)} мА·ч · Висение ≈ ${Math.round(s.hoverWatts)} Вт`;
    $("#chargeBar").innerHTML =
      `<i style="background:linear-gradient(to right,var(--mint) ${c.charge}%,#486267 ${c.charge}%)"></i>`.repeat(
        c.cells,
      );
    $("#charge").disabled = $("#partialCharge").disabled = c.charge >= 100;
    $("#replacePack").disabled = c.charge === 100 && c.wear === 0;
    const i = Math.min(+$("#rotorIndex").value, c.rotors - 1);
    $("#rotorIndex").innerHTML = c.damage
      .map(
        (d, j) => `<option value="${j}">№${j + 1} · ${Math.round(d)}%</option>`,
      )
      .join("");
    $("#rotorIndex").value = i;
    $("#propDamage").value = c.damage[i];
    $("#damageValue").value = Math.round(c.damage[i]) + "%";
    $("#repair").disabled = !c.damage.some(Boolean);
    for (const el of all("[data-price]")) {
      const id = el.dataset.price;
      if (el !== document.activeElement) el.value = s.prices[id];
      $("#item-" + id).hidden = !s.counts[id];
      $("#count-" + id).textContent = s.counts[id] + " ×";
    }
    $("#total").textContent = money(s.total);
    const warning = c.damage.some(Boolean)
      ? "Винты повреждены. Замена во вкладке «Моторы»."
      : c.charge <= 20
        ? "Мало заряда. Откройте «Батарея»."
        : "";
    $("#fit").textContent =
      s.errors.join(" ") || warning || "Детали совместимы";
    $("#fit").classList.toggle("alert", !!(s.errors.length || warning));
    $("#apply").disabled = s.errors.length > 0;
  }
  for (const b of all("[data-garage]")) b.onclick = () => tab(b.dataset.garage);
  for (const b of all("[data-model]"))
    b.onclick = () => {
      pending = [];
      model = normalizeModel(presets[b.dataset.model]);
      refresh();
    };
  for (const el of all("[data-part]"))
    el.oninput = () => {
      const key = el.dataset.part || el.id;
      if (el.type === "checkbox") model[el.id] = el.checked;
      else if (el.id === "color")
        model.color = Number.parseInt(el.value.slice(1), 16);
      else model[key] = typeof model[key] === "number" ? +el.value : el.value;
      if (el.id === "surface")
        model.friction = { ice: 0.05, dry: 0.5, foam: 1, water: 0 }[el.value];
      if (el.id === "motor") {
        delete model.curve;
        model.power = motors[el.value].thrust;
      }
      refresh();
    };
  for (const el of all("[data-price]")) {
    el.oninput = () => {
      if (el.value === "") delete model.prices[el.dataset.price];
      else model.prices[el.dataset.price] = +el.value;
      refresh();
    };
    el.onblur = () => (el.value = vehicle(model).prices[el.dataset.price]);
  }
  $("#rotorIndex").onchange = refresh;
  $("#propDamage").oninput = (e) => {
    model.damage[+$("#rotorIndex").value] = +e.target.value;
    refresh();
  };
  $("#repair").onclick = () => {
    pending.push("Замена винтов");
    model.damage.fill(0);
    refresh();
  };
  $("#resetPrices").onclick = () => {
    model.prices = {};
    refresh();
  };
  $("#resetGains").onclick = () => {
    for (const key of ["pidP", "pidI", "pidD"]) model[key] = presets[0][key];
    refresh();
  };
  $("#charge").onclick = () => {
    pending.push("Полный заряд");
    model = chargeBattery(model, 240);
    refresh();
  };
  $("#partialCharge").onclick = () => {
    pending.push("Зарядка 15 минут");
    model = chargeBattery(model, 15);
    refresh();
  };
  $("#replacePack").onclick = () => {
    pending.push("Замена батареи");
    model.wear = 0;
    model.charge = 100;
    refresh();
  };
  $("#apply").onclick = () => {
    if (vehicle(model).errors.length) return;
    if (commit(model) === false) {
      $("#fit").textContent =
        "Не удалось сохранить сборку. Освободите место в браузере и повторите попытку.";
      $("#fit").classList.add("alert");
      return;
    }
    if (pending.length) log(model, { action: pending.join(", ") });
    updateStoredBuild(model);
    close();
  };
  tab("models");
  refresh();
}
