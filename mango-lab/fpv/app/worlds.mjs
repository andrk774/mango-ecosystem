import * as T from "three";
import { markers } from "./missions.mjs";
import { panel, read, write, all, $, note } from "./ui.mjs";
export const places = [
  "По трассе",
  "Мегаполис",
  "Москва-Сити",
  "Ночной Дубай",
  "Гонконг",
  "Нью-Йорк",
  "Сочи",
  "Красная Поляна",
  "Байкал",
  "Горный Алтай",
  "Кавказское ущелье",
  "Остров",
  "Пески",
  "Тайга",
  "Старый завод",
  "Паркинг",
  "Порт",
  "Депо",
  "Арена",
  "Галерея",
  "Спортзал",
];
const groups = [
  "",
  "Город",
  "Город",
  "Город",
  "Город",
  "Город",
  "Берег",
  "Горы",
  "Горы",
  "Горы",
  "Горы",
  "Берег",
  "Пески",
  "Природа",
  "Промзона",
  "Внутри",
  "Берег",
  "Промзона",
  "Спорт",
  "Внутри",
  "Внутри",
];
const palette = [
  "#5e9881",
  "#5985a5",
  "#69a9cd",
  "#674683",
  "#da7969",
  "#436986",
  "#35ada7",
  "#b1d6f4",
  "#5ac2e5",
  "#78a365",
  "#686877",
  "#42c698",
  "#e0a761",
  "#417663",
  "#bf7047",
  "#728598",
  "#598daa",
  "#a17556",
  "#9655af",
  "#d1847c",
  "#5176bb",
];
const defaults = {
  place: 0,
  weather: "clear",
  clock: "auto",
  quality: "auto",
  fps: 60,
  fov: 86,
  signal: "clean",
  noise: 22,
  delay: 0,
  savePower: false,
  gentle: false,
  stereo: false,
  shake: true,
  details: false,
  radar: true,
  warp: 0,
  exposure: true,
  gpu: false,
};
const saved = read("visual", {});
export const visual = { ...defaults };
for (const [key, value] of Object.entries(defaults)) {
  if (typeof saved[key] === typeof value) visual[key] = saved[key];
}
if (!Number.isInteger(visual.place) || !places[visual.place]) visual.place = 0;
if (![24, 30, 60, 90, 120].includes(visual.fps)) visual.fps = defaults.fps;
for (const [key, min, max] of [
  ["fov", 56, 120],
  ["delay", 0, 400],
  ["noise", 0, 100],
  ["warp", 0, 75],
]) {
  if (!Number.isFinite(visual[key]) || visual[key] < min || visual[key] > max)
    visual[key] = defaults[key];
}
export const gentle = () =>
  !!(visual.gentle || globalThis.studioHost?.a11y?.gentle);
export function worldMenu(updated) {
  panel(
    "Место полёта",
    `<p>Две реальные карты высот и 20 стилизованных окружений. Маршрут можно оставить прежним.</p><div id="places">${places.map((v, i) => `<button class="place ${visual.place === i ? "picked" : ""}" style="--hue:${palette[i]}" data-place="${i}"><small>${groups[i] || "Рельеф"}</small>${v}</button>`).join("")}</div>`,
  );
  for (const b of all("[data-place]"))
    b.onclick = () => {
      visual.place = +b.dataset.place;
      write("visual", visual);
      updated();
    };
}
export function cinema(updated) {
  const select = (id, title, items) =>
    `<label>${title}<select id="vis${id}">${Object.entries(items)
      .map(
        ([k, v]) =>
          `<option value="${k}" ${String(visual[id]) === k ? "selected" : ""}>${v}</option>`,
      )
      .join("")}</select></label>`;
  const slider = (id, title, min, max) =>
    `<label>${title}<input id="vis${id}" type="range" min="${min}" max="${max}" value="${visual[id]}" oninput="this.nextElementSibling.value=this.value"><output>${visual[id]}</output></label>`;
  const flag = (id, title) =>
    `<label>${title}<input type="checkbox" id="vis${id}" ${visual[id] ? "checked" : ""}></label>`;
  panel(
    "Изображение",
    `<div class="tiny">Мир</div>
 ${select("clock", "Освещение", { auto: "По локации", day: "День", dawn: "Рассвет", sunset: "Закат", night: "Ночь", cycle: "Сутки за 3 минуты" })}
 ${select("weather", "Погода", { clear: "Ясно", fog: "Туман", rain: "Дождь", snow: "Метель", storm: "Гроза" })}
 <small>Гроза и помехи могут вызывать вспышки и мерцание. Щадящий режим отключает их.</small>
 ${flag("gentle", "Щадящий режим")}
 <div class="tiny">FPV-камера</div>
 ${slider("fov", "Угол обзора, °", 56, 120)}${slider("warp", "Рыбий глаз, %", 0, 75)}
 ${select("signal", "Видеосигнал", { clean: "Чистый", analog: "Аналоговый", digital: "Цифровой" })}
 ${slider("noise", "Помехи, %", 0, 100)}${slider("delay", "Задержка, мс", 0, 400)}
 ${flag("shake", "Вибрация при повреждении")}${flag("stereo", "Разделённый экран FPV")}${flag("exposure", "Автоэкспозиция")}${flag("details", "Вольтаж и температуры на экране")}${flag("radar", "Показывать мини-карту")}
 <div class="tiny">Производительность</div>
 ${flag("savePower", "Экономия батареи · после 12 с покоя")}
 ${select("quality", "Детализация", { auto: "Автоматически", eco: "Экономия", high: "Высокая" })}
 ${select("fps", "Предел кадров/с", { 24: "24", 30: "30", 60: "60", 90: "90", 120: "120" })}
 ${navigator.gpu ? flag("gpu", "Вывод через WebGPU (опытный)") : ""}
 <div class="rack"><button id="visSave" class="orange">Применить</button><button data-act="xr">WebXR</button></div><p>Стереопара и WebXR доступны по отдельности. На слабых устройствах начните с экономии и 30 кадров/с.</p>`,
  );
  $("#visSave").onclick = () => {
    for (const id in visual) {
      const el = $("#vis" + id);
      if (el)
        visual[id] =
          el.type === "checkbox"
            ? el.checked
            : typeof visual[id] === "number"
              ? +el.value
              : el.value;
    }
    write("visual", visual);
    updated();
  };
}
export function zone(root, id, low) {
  let seed = 27 + id * 31;
  const r = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const cube = new T.BoxGeometry(),
    cone = new T.ConeGeometry(0.5, 1, 9),
    cyl = new T.CylinderGeometry(0.5, 0.5, 1, 14);
  const flat = new Map(),
    city = id >= 1 && id <= 5,
    coast = [6, 8, 11, 16].includes(id),
    indoor = [15, 19, 20].includes(id);
  const trees = [],
    windows = [],
    blocks = [],
    roofs = [],
    traffic = [],
    birds = [];
  function piece(parent, material, x, y, z, w, h, d, geo = cube) {
    if (Number.isFinite(material)) {
      if (!flat.has(material))
        flat.set(
          material,
          new T.MeshStandardMaterial({ color: material, roughness: 0.78 }),
        );
      material = flat.get(material);
    }
    const m = new T.Mesh(geo, material);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    parent.add(m);
    m.receiveShadow = true;
    return m;
  }
  const box = (...args) => piece(root, ...args);
  const ground =
    city || indoor || [14, 16, 17, 18].includes(id)
      ? 0x4f686f
      : id === 12
        ? 0xeac280
        : id === 11
          ? 0xc5bc7c
          : id === 7
            ? 0xf2f6ff
            : id === 20
              ? 0xd3a063
              : 0x729753;
  if (id) box(ground, 0, -0.15, 0, coast ? 130 : 430, 0.3, coast ? 130 : 430);
  if (indoor || city || [14, 17, 18].includes(id)) {
    for (let i = -55; i <= 55; i += 10)
      for (const sign of [-1, 1])
        blocks.push([sign * 55, 0.025, i, 0.2, 0.04, 6, 0xffefb0]);
    for (let i = -2; i <= 2; i++)
      blocks.push([i * 22, 0.011, 0, 0.1, 0.016, 108, 0xb9bec1]);
  }
  function scatter(geometry, rows, material) {
    if (!rows.length) return;
    const inst = new T.InstancedMesh(geometry, material, rows.length),
      temp = new T.Object3D();
    rows.forEach(([x, y, z, w, h, d, color, a = 0], i) => {
      temp.position.set(x, y, z);
      temp.rotation.y = a;
      temp.scale.set(w, h, d);
      temp.updateMatrix();
      inst.setMatrixAt(i, temp.matrix);
      inst.setColorAt(i, new T.Color(color));
    });
    root.add(inst);
    return inst;
  }
  // Static surroundings for glass and water, without a second scene render.
  let reflections;
  if (!low && (city || coast)) {
    const sky = document.createElement("canvas");
    sky.width = 256;
    sky.height = 128;
    const ctx = sky.getContext("2d"),
      color = ctx.createLinearGradient(0, 0, 0, 128);
    color.addColorStop(0, "#4376ab");
    color.addColorStop(0.46, "#ecf8ff");
    color.addColorStop(0.52, "#748c96");
    color.addColorStop(1, "#273848");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#546479";
    for (let j = 0; j < 256; j += 6) ctx.fillRect(j, 65, 5, -((j * 11) % 23));
    reflections = new T.CanvasTexture(sky);
    reflections.mapping = T.EquirectangularReflectionMapping;
    reflections.colorSpace = T.SRGBColorSpace;
  }
  let water;
  if (coast) {
    const geom = new T.PlaneGeometry(620, 620, 72, 72);
    geom.rotateX(-Math.PI / 2);
    water = new T.Mesh(
      geom,
      new T.MeshPhongMaterial({
        color: id === 8 ? 0x2185bb : 0x149d9e,
        specular: 0xedfaff,
        shininess: 85,
        flatShading: true,
      }),
    );
    if (reflections) {
      water.material.envMap = reflections;
      water.material.reflectivity = 0.29;
      water.material.combine = T.MixOperation;
    }
    water.position.y = -1;
    root.add(water);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, r() * 0.72);
    geom.computeVertexNormals();
  }
  if (city || id === 6) {
    for (let i = 0; i < (low ? 40 : 90); i++) {
      const a = (2 * Math.PI * i) / 43,
        l = 84 + (i % 3) * 33 + r() * 19,
        x = Math.cos(a) * l,
        z = Math.sin(a) * l,
        w = 7 + r() * 11;
      const h =
        id === 6
          ? 9 + r() * 21
          : id === 4
            ? 15 + r() * 80
            : 18 + r() * (id === 3 ? 60 : 48);
      const color = [
        0x446482, 0x5493ad, 0x6c7292, 0x38576c, 0x656385, 0x5c859c,
      ][Math.floor(r() * 6)];
      blocks.push([x, h / 2, z, w, h, w, color]);
      for (let j = 4; j < h; j += low ? 8 : 4)
        windows.push([
          x,
          j,
          z,
          w + 0.1,
          0.65,
          w + 0.1,
          id === 4 ? 0xee96bd : i % 2 ? 0xffda94 : 0x91d9ee,
        ]);
      if (id === 5) blocks.push([x, h + 3, z, w * 0.55, 6, w * 0.55, 0x6c8892]);
    }
    if (id === 2)
      for (let j = 0; j < 29; j++)
        blocks.push([
          -30,
          1.5 + j * 3,
          -91,
          15,
          2.94,
          18,
          j % 2 ? 0x3a7797 : 0x7dccea,
          j * 0.058,
        ]);
    if (id === 3 || id === 5) {
      for (let j = 0; j < 7; j++)
        box(
          id === 3 ? 0x829cb2 : 0x8e9792,
          0,
          9 + j * 18,
          -92,
          22 - j * 3,
          18,
          22 - j * 3,
          id === 3 ? cyl : cube,
        );
      box(0xffce93, 0, 135, -92, 0.6, 22, 0.6);
    }
    if (id === 6) {
      const wheel = new T.Mesh(
        new T.TorusGeometry(19, 0.58, 8, 48),
        new T.MeshBasicMaterial({ color: 0xffb758 }),
      );
      wheel.position.set(-38, 21, -68);
      root.add(wheel);
      for (let i = 0; i < 9; i++)
        box(0xfff4e6, -38, 21, -68, 0.28, 38, 0.2).rotation.z =
          (i * Math.PI) / 9;
    }
  }
  if ([7, 8, 9, 10, 11, 12, 13].includes(id)) {
    for (let i = 0; i < 54; i++) {
      const a = i * 2.4,
        rad = 110 + 100 * r(),
        x = rad * Math.cos(a),
        z = rad * Math.sin(a),
        h =
          (id === 12
            ? 14
            : id === 11
              ? 21
              : id === 10
                ? 130
                : id === 13
                  ? 25
                  : 76) *
          (0.5 + r());
      if (id !== 11 || x < 0)
        roofs.push([
          x,
          h / 2 - 2,
          z,
          65 + r() * 68,
          h,
          80,
          id === 12
            ? 0xe4aa61
            : id === 7
              ? 0xe3f6ff
              : id === 9
                ? 0x699372
                : 0x81929e,
        ]);
    }
    if (id !== 12)
      for (let i = 0; i < (low ? 100 : id === 13 ? 1150 : 360); i++) {
        const a = i * 2.4,
          l = 58 + r() * (coast ? 5 : 70),
          h = 3 + 14 * r(),
          x = l * Math.cos(a),
          z = l * Math.sin(a);
        if (coast && Math.max(Math.abs(x), Math.abs(z)) < 56) continue;
        if (!coast && Math.max(Math.abs(x), Math.abs(z)) < 60) continue;
        if (id === 11) {
          blocks.push([x, h * 0.5, z, 0.35, h, 0.35, 0x92643e]);
          for (let j = 0; j < 3; j++)
            trees.push([x, h, z, 1.3, 1.5, 9, 0x398f42, j * 1.04]);
        } else
          trees.push([
            x,
            h / 2,
            z,
            h * 0.42,
            h,
            h * 0.42,
            id === 7 ? 0x85aea3 : id === 13 ? 0x175a45 : 0x397864,
          ]);
      }
    if (id === 7)
      for (let i = -4; i <= 4; i++) {
        const x = i * 15;
        blocks.push([x, 3, -69, 11, 6, 10, 0x8f6141]);
        roofs.push([x, 8, -69, 18, 5, 16, 0xffffff]);
      }
  }
  if (indoor || id === 18) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < (id === 18 ? 11 : 5); i++)
        for (const axis of [true, false]) {
          const x = side * (63 + i * 2),
            y = 1 + i * (id === 18 ? 1.8 : 6);
          blocks.push([
            axis ? x : 0,
            y,
            axis ? 0 : x,
            axis ? 8 : 140,
            id === 18 ? 1.8 : 1,
            axis ? 140 : 8,
            i % 2 ? 0x7693ab : 0xdb8466,
          ]);
          if (id === 19)
            windows.push([
              axis ? x - side * 4 : 0,
              y + 2,
              axis ? 0 : x - side * 4,
              axis ? 1 : 130,
              2,
              axis ? 130 : 1,
              0xff94a0,
            ]);
        }
      for (let i = -6; i <= 6; i++) {
        blocks.push(
          [i * 10, 18, side * 58, 0.7, 36, 0.7, 0x405665],
          [side * 58, 18, i * 10, 0.7, 36, 0.7, 0x405665],
        );
        windows.push([i * 10, 32, side * 57, 7, 0.6, 0.7, 0xffefa4]);
      }
      if (id === 20) {
        box(0xfff1dc, 0, 5, side * 50, 6, 4, 0.2);
        const hoop = new T.Mesh(
          new T.TorusGeometry(1, 0.13, 5, 24),
          new T.MeshBasicMaterial({ color: 0xff591e }),
        );
        hoop.position.set(0, 4, side * 48.6);
        hoop.rotation.x = Math.PI / 2;
        root.add(hoop);
      }
    }
    if (indoor) {
      box(0x667178, 0, 37, 0, 130, 0.9, 130);
      for (let i = -5; i <= 5; i++)
        windows.push([0, 36, i * 10, 98, 0.32, 1, 0xfff5de]);
    }
    if (id === 15)
      for (let i = -5; i <= 5; i++)
        blocks.push([i * 9, 0.02, -42, 0.24, 0.04, 15, 0xffdf8c]);
  }
  if ([14, 16, 17].includes(id)) {
    for (let i = 0; i < 75; i++) {
      const x = ((i % 15) - 7) * 9,
        z = -62 - Math.floor(i / 15) * 6,
        h = id === 14 ? 7 + (i % 3) * 3 : 4;
      blocks.push([
        x,
        h / 2,
        z,
        8,
        h,
        5,
        [0xda6341, 0x8a8983, 0x387182][i % 3],
      ]);
      if (id === 14 && i % 6 === 0) box(0x834c35, x, 16, z, 4, 32, 4, cyl);
      if (id === 17)
        for (const s of [-1, 1])
          blocks.push([x, 0.01, 59 + s * 1.4, 22, 0.15, 0.2, 0xd2c08b]);
    }
    if (id === 16)
      for (const x of [-33, 38]) {
        box(0xfac449, x, 20, -70, 3, 40, 3);
        box(0xffb330, x, 40, -70, 50, 2, 2);
        box(0x182f40, x + 13, 30, -70, 0.4, 20, 0.4);
      }
  }
  if (id && id !== 12 && !indoor) {
    for (let i = 0; i < 12; i++) {
      const car = new T.Group();
      root.add(car);
      piece(
        car,
        i % 2 ? 0xf26a49 : 0x66c1d4,
        0,
        0.7,
        0,
        id === 17 ? 11 : 3,
        0.98,
        1.6,
      );
      piece(car, 0x23304b, 0, 1.5, 0, id === 17 ? 10 : 1.75, 0.6, 1.45);
      traffic.push(car);
    }
  }
  for (let i = 0; i < (low ? 2 : 7); i++) {
    const bird = new T.Group();
    root.add(bird);
    for (const k of [-1, 1])
      piece(bird, 0x26323b, k * 0.6, 0, 0, 1.4, 0.08, 0.34);
    birds.push(bird);
  }
  const surface = new T.MeshLambertMaterial({ flatShading: true });
  scatter(
    cube,
    blocks,
    city && reflections
      ? new T.MeshPhongMaterial({
          envMap: reflections,
          reflectivity: 0.17,
          combine: T.MixOperation,
          shininess: 57,
        })
      : surface,
  );
  scatter(cone, roofs, surface);
  const wood = scatter(cone, trees, surface),
    lights = scatter(cube, windows, new T.MeshBasicMaterial());
  return (time, night) => {
    if (wood) wood.rotation.z = Math.sin(time * 1.5) * 0.0015;
    if (water) water.rotation.y = time * 0.012;
    if (lights) lights.material.color.setScalar(0.38 + night * 0.92);
    traffic.forEach((o, i) =>
      o.position.set(
        ((time * 10 + i * (id === 17 ? 12 : 34)) % 200) - 100,
        0,
        id === 17 ? 59 : -58,
      ),
    );
    birds.forEach((o, i) => {
      o.position.set(
        Math.sin(0.18 * time + i * 0.21) * 67,
        26 + i * 1.6,
        Math.cos(0.18 * time + i * 0.21) * 67,
      );
      o.rotation.y = 0.18 * time + i * 0.21;
      o.children.forEach(
        (wing, j) =>
          (wing.rotation.z = (j ? 1 : -1) * Math.sin(time * 6 + i) * 0.58),
      );
    });
  };
}
export function targets(group, task) {
  const models = markers(task, 0).map((p, i) => {
    const o = new T.Group();
    group.add(o);
    const item = (geo, color, x, y, z) => {
      const obj = new T.Mesh(geo, new T.MeshBasicMaterial({ color }));
      obj.position.set(x, y, z);
      o.add(obj);
    };
    if (task === "deck" || task === "land" || task === "circle") {
      item(new T.CylinderGeometry(1.9, 1.9, 0.2, 40), 0xff8844, 0, 0, 0);
      item(new T.CylinderGeometry(1.45, 1.45, 0.21, 40), 0xffffff, 0, 0, 0);
    } else if (task === "film") {
      item(new T.BoxGeometry(3, 1, 1.8), 0xf73416, 0, 0, 0);
      item(new T.BoxGeometry(1.6, 0.6, 1.45), 0x102343, 0, 0.7, 0);
      for (const k of [-1, 1])
        for (const l of [-1, 1])
          item(
            new T.BoxGeometry(0.65, 0.55, 0.35),
            0x243643,
            k,
            -0.44,
            l * 0.82,
          );
    } else {
      item(
        new T.OctahedronGeometry(1),
        i === 1 && task === "parcel" ? 0x48ff9b : 0xffa31d,
        0,
        0,
        0,
      );
      item(new T.TorusGeometry(1.5, 0.09, 6, 28), 0xffec9e, 0, 0, 0);
    }
    return o;
  });
  return (time, found) => {
    const list = markers(task, time);
    models.forEach((o, i) => {
      o.position.fromArray(list[i]);
      o.visible = !found?.has(i);
      o.rotation.y =
        task === "film"
          ? Math.atan2(Math.sin(time * 0.27) * 5, Math.cos(time * 0.27) * 16)
          : time;
    });
  };
}
