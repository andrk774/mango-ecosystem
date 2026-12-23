import { blocked, transform } from "./scene-tools.mjs";
import * as T from "three";

import {
  kinds,
  checkedProps,
  terrainStroke,
  directPath,
  randomRoute,
  footprints,
} from "./maps.mjs";
import { $, panel, read, write, escape } from "./ui.mjs";
import { start, validateTrack, gates, clamp, vehicle } from "./course.mjs";

export function loadMesh(data) {
  const view = new DataView(data);
  let bin, json;
  if (view.getUint32(0, true) === 0x46546c67) {
    const n = view.getUint32(12, true);
    json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, n)));
    bin = data.slice(28 + n);
  } else {
    json = JSON.parse(new TextDecoder().decode(data));
    const uri = json.buffers[0].uri;
    if (!/^data:application\/(octet-stream|gltf-buffer);base64,/.test(uri))
      throw Error("Только встроенный буфер");
    bin = Uint8Array.from(atob(uri.split(",")[1]), (s) =>
      s.charCodeAt(0),
    ).buffer;
  }
  const bytes = new DataView(bin);
  function access(id, xyz) {
    const a = json.accessors[id],
      b = json.bufferViews[a.bufferView],
      byte = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    if (
      !byte ||
      b.buffer !== 0 ||
      a.sparse ||
      !Number.isInteger(a.count) ||
      a.count > 36000 ||
      a.count < 3 ||
      a.type !== (xyz ? "VEC3" : "SCALAR") ||
      xyz !== (a.componentType === 5126)
    )
      throw Error("Неподдерживаемый буфер");
    const read = (i, k = 0) => {
      if (i >= a.count) throw Error("Индекс вне сетки");
      const pos =
        (b.byteOffset || 0) +
        (a.byteOffset || 0) +
        i * (b.byteStride || byte * (xyz ? 3 : 1)) +
        k * byte;
      return xyz
        ? bytes.getFloat32(pos, true)
        : bytes["getUint" + byte * 8](pos, true);
    };
    return { read, n: a.count };
  }
  const arr = [],
    seen = new Set();
  function append(id, matrix) {
    const primitives = json.meshes[id]?.primitives;
    if (!Array.isArray(primitives)) throw Error("Неизвестный меш");
    for (const prim of primitives) {
      if ((prim.mode ?? 4) !== 4 || prim.extensions)
        throw Error("Нужны несжатые треугольники");
      const vertices = access(prim.attributes.POSITION, true),
        idx = prim.indices != null ? access(prim.indices, false) : null,
        count = idx?.n ?? vertices.n;
      if (count % 3 || arr.length + 3 * count > 36000)
        throw Error("До 4000 треугольников");
      const v = new T.Vector3();
      for (let i = 0; i < count; i++) {
        const j = idx ? idx.read(i) : i;
        v.set(
          vertices.read(j, 0),
          vertices.read(j, 1),
          vertices.read(j, 2),
        ).applyMatrix4(matrix);
        arr.push(v.x, v.y, v.z);
      }
    }
  }
  function visit(id, parent, depth = 0) {
    const node = json.nodes[id];
    if (
      !node ||
      !Number.isInteger(id) ||
      seen.has(id) ||
      depth > 64 ||
      seen.size >= 512
    )
      throw Error("Проверьте иерархию узлов");
    seen.add(id);
    for (const [value, n] of [
      [node.matrix, 16],
      [node.scale, 3],
      [node.translation, 3],
      [node.rotation, 4],
    ])
      if (
        value != null &&
        (!Array.isArray(value) ||
          value.length !== n ||
          !value.every(Number.isFinite))
      )
        throw Error("Ошибка преобразования");
    const local = node.matrix
      ? new T.Matrix4().fromArray(node.matrix)
      : new T.Matrix4().compose(
          new T.Vector3(...(node.translation || [])),
          new T.Quaternion(...(node.rotation || [])).normalize(),
          new T.Vector3(...(node.scale || [1, 1, 1])),
        );
    const world = parent.clone().multiply(local);
    if (node.mesh != null) append(node.mesh, world);
    for (const child of node.children || []) visit(child, world, depth + 1);
  }
  if (json.nodes?.length) {
    const children = new Set(json.nodes.flatMap((n) => n.children || []));
    const roots =
      json.scenes?.[json.scene ?? 0]?.nodes ??
      json.nodes.map((_, i) => i).filter((i) => !children.has(i));
    for (const root of roots) visit(root, new T.Matrix4());
  } else json.meshes.forEach((_, i) => append(i, new T.Matrix4()));
  if (!arr.length) throw Error("Нет треугольников");
  const box = new T.Box3().setFromArray(arr),
    size = box.getSize(new T.Vector3()).toArray(),
    c = box.getCenter(new T.Vector3()).toArray();
  return checkedProps([
    [
      "mesh",
      0,
      0,
      ...size.map((n) => Math.max(0.1, (n / Math.max(...size)) * 8)),
      0,
      arr.map((n, i) => +((n - c[i % 3]) / (size[i % 3] || 1)).toFixed(4)),
    ].map((v, i, a) => (i === 4 ? a[5] : i === 5 ? a[4] : v)),
  ])[0];
}
export function addProp(root, [kind, x, z, w, d, h, y, tri, angle = 0]) {
  const colors = {
    block: 0x879fa2,
    tower: 0x588ca5,
    crate: 0xe87343,
    road: 0x425156,
    bridge: 0xd4b995,
    pine: 0x30836b,
    hill: 0x8db365,
    mesh: 0xf5a646,
    wall: 0x436d84,
  };
  let geo;
  if (kind === "mesh") {
    geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(tri, 3));
    geo.computeVertexNormals();
  } else
    geo = kind === "pine" ? new T.ConeGeometry(0.5, 1, 7) : new T.BoxGeometry();
  const item = new T.Mesh(
    geo,
    new T.MeshLambertMaterial({ color: colors[kind], side: T.DoubleSide }),
  );
  item.position.set(x, y + h / 2, z);
  item.scale.set(w, h, d);
  item.rotation.y = angle;
  item.castShadow = item.receiveShadow = true;
  root.add(item);
  return item;
}
export function collisions(f, props) {
  f.addObstacles(props);
}
function clear(g) {
  g.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  g.clear();
}
export function workshop(course, commit) {
  const grouped = new Set();
  let measure, collision;
  const layers = structuredClone(
      course.layers || [{ name: "Основной", locked: false }],
    ),
    gateInfo = new WeakMap();
  let layer = 0,
    cut = 40;
  const layerOf = (p) =>
    typeof p[0] === "number" ? (gateInfo.get(p)?.layer ?? 0) : (p[9] ?? 0);
  const visible = (p) => (typeof p[0] === "number" ? p[1] : p[6] + p[5]) <= cut;
  const editable = (p) => visible(p) && !layers[layerOf(p)]?.locked;
  const setLayer = (p, n) => {
    if (typeof p[0] === "number")
      gateInfo.set(p, { ...gateInfo.get(p), layer: n });
    else {
      p[7] ??= null;
      p[8] ??= 0;
      p[9] = n;
    }
  };
  const draft = () => {
    const bearings = points.map((p) => gateInfo.get(p)?.angle ?? null);
    return {
      ...course,
      points,
      objects: props,
      layers,
      gateLayers: points.map(layerOf),
      bearings: bearings.some(Number.isFinite) ? bearings : undefined,
    };
  };
  const save = () => write("draft", draft());
  const snap = (x) =>
    Math.round(x / Number($("#gridM").value)) * Number($("#gridM").value);
  const spec = vehicle(read("model", {}));
  const radius = Math.max(
    0.26,
    spec.arm + spec.config.diameter * 0.0127 * (spec.config.guard ? 1.12 : 1),
  );
  const points = structuredClone(course.points),
    props = structuredClone(course.objects || []);
  points.forEach((p, i) =>
    gateInfo.set(p, {
      layer: course.gateLayers?.[i] ?? 0,
      angle: course.bearings?.[i],
    }),
  );
  let yaw = 0.35,
    pitch = 1.08,
    angle = 0,
    selected = null,
    drag,
    disposed = false;
  // Switching views must also work before a draft is ready to save.
  const back = () => {
    save();
    commit(draft());
  };
  const kindsList = Object.entries(kinds).filter(([k]) => k !== "mesh");
  panel(
    "Mango World",
    `<p>Коснитесь поля для установки. Перемещайте мышью или пальцем. Выберите «Обзор», чтобы вращать карту.</p>
 <div class="rack"><select id="brush" aria-label="Инструмент"><option value="move">Выбор</option><option value="orbit">Обзор</option><option value="gate">Ворота</option><option value="ruler">Линейка</option><option value="soften">Сгладить рельеф</option><option value="lower">Понизить на высоту кисти</option><option value="level">Выровнять до высоты кисти</option>${kindsList.map(([k, name]) => `<option value="${k}">${name}</option>`).join("")}</select><button id="eraseObj">Удалить</button><button id="rollMap">Случайная</button></div>
 <div class="rack"><label>Сетка, м<select id="gridM"><option>0.5</option><option selected>1</option><option>2</option><option>5</option></select></label><label>Группа<input type="checkbox" id="multi"></label><small id="groupN"></small></div>
 <label>Радиус кисти, м<select id="terrainRadius"><option>0</option><option selected>5</option><option>8</option><option>12</option></select></label>
 <details class="study"><summary>Слои и срез по высоте</summary>
 <label>Срез, м<input id="cut" type="range" min="0" max="40" value="40"><output>40</output></label>
 <label>Текущий слой<select id="layer"></select></label>
 <div class="rack"><input id="newLayer" placeholder="Имя слоя" maxlength="32"><button id="createLayer">Создать</button></div>
 <label>Заблокировать<input id="lockLayer" type="checkbox"></label><button id="sendLayer">Перенести группу на слой</button></details>
 <canvas width="850" height="580" style="width:100%" id="builder"></canvas>
 <label>Высота <input type="range" min="1" max="22" value="5" id="level"><output id="heightVal">5 м</output></label>
 <div class="rack"><button id="modelFile">GLB / glTF / GeoJSON</button><button id="meshPreview">Оценить файл</button><button id="checkPath">Проверить путь</button><button id="turn">Повернуть 90°</button><input hidden type="file" id="asset" accept=".glb,.gltf,.geojson,.json"></div><p id="hint" class="alert"></p>
 <details class="study"><summary>Точные координаты и видимость</summary>
 <p>Задайте центр поворота и его конечные координаты в метрах.</p>
 ${[
   ["ox", "Центр X"],
   ["oz", "Центр Z"],
   ["tx", "Новый X"],
   ["tz", "Новый Z"],
   ["angleDeg", "Угол, °"],
 ]
   .map(
     ([id, name]) =>
       "<label>" +
       name +
       '<input type="number" step="any" value="0" id="' +
       id +
       '"></label>',
   )
   .join("")}
 <button id="transform">Применить к группе</button>
 <label>От предыдущих ворот, м<input type="number" id="eyeForward" min="0" value="0"></label>
 <label>Выше центра, м<input type="number" id="eyeHeight" value="0"></label>
 <button id="visibility">Видимость следующих ворот</button>
 </details>
 <details class="study"><summary>Права на импортируемую модель</summary><label>Автор<input id="author" maxlength="160"></label><label>Лицензия<input id="license" maxlength="160"></label><small>Заполните до импорта. Неизвестные поля будут отмечены в комплекте.</small></details>
 <details class="study"><summary>Библиотека фрагментов</summary><p>Включите «Группа» и выберите несколько объектов. Вставленный фрагмент можно перемещать целиком.</p>
 <button id="storeSet">Запомнить группу</button><label>Группа<select id="savedSets"></select></label>
 <button id="insertSet">Вставить</button><button id="deleteSet">Забыть</button></details>
 <div class="rack"><button id="back" class="orange">К схеме</button><button id="undo" >Отменить правку</button></div>`,
    () => {
      disposed = true;
      window.removeEventListener("pagehide", save);
      clear(scene);
      renderer.dispose();
      renderer.forceContextLoss();
    },
    back,
  );
  window.addEventListener("pagehide", save);
  window.studioDirty = () => !disposed;
  const canvas = $("#builder"),
    renderer = new T.WebGLRenderer({ canvas, antialias: true }),
    scene = new T.Scene(),
    objects = new T.Group(),
    cam = new T.OrthographicCamera(-110, 110, 75, -75, 0.1, 800),
    sun = new T.DirectionalLight(0xffefd4, 2.1);
  scene.background = new T.Color(0x13363d);
  sun.position.set(30, 50, 30);
  scene.add(
    sun,
    new T.HemisphereLight(0xf8ffff, 0xc2bdad, 1.6),
    new T.GridHelper(110, 110, 0x6db4ab, 0x2d565a),
    objects,
  );
  const tool = $("#brush"),
    brushRadius = $("#terrainRadius"),
    level = $("#level"),
    hint = $("#hint"),
    history = [];
  // Smoothing needs at least one adjacent cell on the 5 m terrain grid.
  tool.onchange = () => {
    const smoothing = tool.value === "soften";
    if (smoothing && brushRadius.value === "0") brushRadius.value = "5";
    brushRadius.options[0].disabled = smoothing;
  };
  const snapshot = () => {
    collision = null;
    measure = null;
    history.push(
      structuredClone([
        points,
        props,
        points.map((p) => gateInfo.get(p)),
        layers,
      ]),
    );
    if (history.length > 12) history.shift();
  };
  function draw() {
    clear(objects);
    const startMesh = new T.Mesh(
      new T.CircleGeometry(3.3, 16),
      new T.MeshBasicMaterial({ color: 0x59ffe1 }),
    );
    startMesh.rotation.x = -Math.PI / 2;
    startMesh.position.set(start[0], 0.05, start[2]);
    objects.add(startMesh);
    if (points.length && cut >= 40)
      objects.add(
        new T.Line(
          new T.BufferGeometry().setFromPoints(
            [start, ...points].map((p) => new T.Vector3(...p)),
          ),
          new T.LineBasicMaterial({ color: 0xfffaab }),
        ),
      );
    if (collision) {
      const dot = new T.Mesh(
        new T.SphereGeometry(1.8),
        new T.MeshBasicMaterial({ color: 0xff3048, depthTest: false }),
      );
      dot.position.fromArray(collision);
      dot.renderOrder = 10;
      objects.add(dot);
    }
    if (measure) {
      const path = new T.Line(
        new T.BufferGeometry().setFromPoints(measure),
        new T.LineBasicMaterial({ color: 0x7bfaff, depthTest: false }),
      );
      path.renderOrder = 11;
      objects.add(path);
    }
    $("#groupN").textContent = "Выбрано " + grouped.size;
    gates(draft()).forEach((g, i) => {
      if (!visible(points[i])) return;
      const obj = new T.Mesh(
        new T.RingGeometry(3, 3.85, 4, 1, Math.PI / 4),
        new T.MeshBasicMaterial({ color: 0xff8039, side: T.DoubleSide }),
      );
      obj.scale.setScalar(g.size / 2.3);
      obj.position.set(g.x, g.y, g.z);
      obj.rotation.y = g.angle;
      obj.userData.ref = points[i];
      objects.add(obj);
    });
    for (const p of props) if (visible(p)) addProp(objects, p).userData.ref = p;
    objects.children.forEach((o) => {
      if (
        selected &&
        (o.userData.ref === selected || grouped.has(o.userData.ref))
      )
        o.material.color.set(0xffda2b);
    });
    cam.position.set(
      Math.sin(yaw) * Math.cos(pitch) * 200,
      Math.sin(pitch) * 200,
      Math.cos(yaw) * Math.cos(pitch) * 200,
    );
    cam.lookAt(0, 0, 0);
    renderer.render(scene, cam);
  }
  function at(e) {
    const r = canvas.getBoundingClientRect(),
      ray = new T.Raycaster(),
      vec = new T.Vector3();
    ray.setFromCamera(
      {
        x: ((e.clientX - r.x) * 2) / r.width - 1,
        y: 1 - ((e.clientY - r.y) * 2) / r.height,
      },
      cam,
    );
    ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), vec);
    return {
      x: snap(vec.x),
      z: snap(vec.z),
      hit: ray
        .intersectObjects(objects.children)
        .find((v) => v.object.userData.ref && editable(v.object.userData.ref))
        ?.object.userData.ref,
    };
  }
  const type = (p) => points.includes(p);
  const pair = (p) => (type(p) ? [0, 2] : [1, 2]);
  let editingHeight = false;
  const select = (p) => {
    if (p && !editable(p)) p = null;
    selected = p;
    if (p) {
      $("#ox").value = $("#tx").value = p[pair(p)[0]];
      $("#oz").value = $("#tz").value = p[2];
    }
    if (!p || !$("#multi").checked) grouped.clear();
    if (p) grouped.add(p);
    editingHeight = false;
    level.min = type(p) ? 3 : 1;
    level.max = type(p) ? 16 : 22;
    level.step = 0.5;
    if (p && p[0] !== "road")
      level.value = type(p) ? p[1] : p[p[0] === "bridge" ? 6 : 5];
    $("#heightVal").value = level.value + " м";
    draw();
  };
  function place(x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) > 50) return;
    const key = tool.value,
      h = +level.value;
    if (key === "gate") {
      if (points.length < 24) {
        points.push([clamp(x, -46, 46), clamp(h, 3, 16), clamp(z, -46, 46)]);
        setLayer(points.at(-1), layer);
        select(points.at(-1));
      }
      return;
    }
    if (props.length >= 150) return;
    const [w, d, height, y] = {
      road: [20, 4, 0.05, 0],
      bridge: [18, 6, 0.6, h],

      tower: [6, 6, h, 0],
      wall: [14, 1, h, 0],
      pine: [3, 3, h, 0],
    }[key] || [8, 6, h, 0];
    props.push([key, x, z, angle ? d : w, angle ? w : d, height, y]);
    setLayer(props.at(-1), layer);
    select(props.at(-1));
  }
  function paint(x, z) {
    if (!["hill", "soften", "lower", "level"].includes(tool.value))
      return false;
    const n = props.length;
    const count = terrainStroke(
      props,
      [drag.x, drag.z],
      [x, z],
      +level.value,
      +brushRadius.value,
      tool.value,
      editable,
    );
    for (const p of props.slice(n)) setLayer(p, layer);
    drag.x = x;
    drag.z = z;
    hint.textContent =
      props.length === 150
        ? "До 150 объектов на карте"
        : "Δ " + count + " · " + props.length + "/150";
    draw();
    return true;
  }
  canvas.onpointerdown = (e) => {
    const { x, z, hit } = at(e);
    drag = { x, z, mx: e.clientX, my: e.clientY, yaw, pitch };
    canvas.setPointerCapture(e.pointerId);
    if (tool.value === "orbit") return;
    if (tool.value === "ruler") {
      const here = new T.Vector3(x, 0.2, z);
      measure = measure?.length === 1 ? [...measure, here] : [here];
      hint.textContent =
        measure.length === 1
          ? "Укажите вторую точку"
          : measure[0].distanceTo(here).toFixed(2) + " м в плане";
      draw();
      return;
    }
    if (tool.value !== "move" && layers[layer].locked) {
      drag = null;
      hint.textContent = "Слой заблокирован";
      return;
    }
    snapshot();
    if (paint(x, z)) return;
    if (tool.value === "move") {
      select(
        hit ||
          points.find((p) => editable(p) && Math.hypot(p[0] - x, p[2] - z) < 5),
      );
      if (selected) {
        const [a, b] = pair(selected);
        drag.dx = selected[a] - x;
        drag.dz = selected[b] - z;
      }
    } else place(x, z);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    if (tool.value === "orbit") {
      yaw = drag.yaw + (e.clientX - drag.mx) * 0.012;
      pitch = clamp(drag.pitch + (e.clientY - drag.my) * 0.01, 0.25, 1.56);
      draw();
      return;
    }
    const { x, z } = at(e);
    if (Math.hypot(x - drag.x, z - drag.z) >= 2 && paint(x, z)) return;
    if (tool.value === "move" && selected) {
      const [a, b] = pair(selected);
      const dx = snap(x + drag.dx) - selected[a],
        dz = snap(z + drag.dz) - selected[b];
      if (
        [...grouped].every(
          (p) =>
            Math.max(Math.abs(p[pair(p)[0]] + dx), Math.abs(p[2] + dz)) <=
            (type(p) ? 46 : 52),
        )
      ) {
        for (const p of grouped) {
          p[pair(p)[0]] += dx;
          p[2] += dz;
        }
      }
      draw();
    }
  };
  canvas.onpointerup = canvas.onlostpointercapture = () => {
    if (drag && !["ruler", "orbit"].includes(tool.value)) save();
    drag = null;
  };
  function showLayers() {
    $("#layer").innerHTML = layers
      .map(
        (l, i) =>
          '<option value="' +
          i +
          '">' +
          escape(l.name) +
          (l.locked ? " · замок" : "") +
          "</option>",
      )
      .join("");
    $("#layer").value = layer;
    $("#lockLayer").checked = layers[layer].locked;
  }
  showLayers();
  $("#createLayer").onclick = () => {
    const name = $("#newLayer").value.trim();
    if (!name || layers.length >= 16 || layers.some((l) => l.name === name))
      return (hint.textContent = "Укажите новое имя. До 16 слоёв.");
    snapshot();
    layer = layers.push({ name, locked: false }) - 1;
    showLayers();
    save();
  };
  $("#layer").onchange = (e) => {
    layer = +e.target.value;
    showLayers();
  };
  $("#lockLayer").onchange = (e) => {
    snapshot();
    layers[layer].locked = e.target.checked;
    select(null);
    showLayers();
    save();
  };
  $("#sendLayer").onclick = () => {
    if (layers[layer].locked || !grouped.size)
      return (hint.textContent = "Выберите группу и открытый слой");
    snapshot();
    for (const p of grouped) setLayer(p, layer);
    hint.textContent = "Перенесено на слой " + layers[layer].name;
    save();
    draw();
  };
  $("#cut").oninput = (e) => {
    cut = +e.target.value;
    e.target.nextElementSibling.value = cut;
    select(null);
  };
  $("#transform").onclick = () => {
    try {
      if (!grouped.size) throw Error("Выберите объекты");
      const [x, z, tx, tz, degrees] = ["ox", "oz", "tx", "tz", "angleDeg"].map(
        (k) => $("#" + k).valueAsNumber,
      );
      const orientations = gates(draft());
      snapshot();
      transform([...grouped], [x, z], [tx - x, tz - z], degrees);
      points.forEach((p, i) => {
        if (grouped.has(p))
          gateInfo.set(p, {
            layer: layerOf(p),
            angle: orientations[i].angle + (degrees * Math.PI) / 180,
          });
      });
      draw();
      save();
      hint.textContent = "Перемещено " + grouped.size;
    } catch (e) {
      hint.textContent = e.message;
    }
  };
  $("#visibility").onclick = () => {
    const list = blocked(
      points,
      props,
      +$("#eyeForward").value,
      +$("#eyeHeight").value,
    );
    hint.textContent = list.length
      ? "Закрыт центр ворот №" + list.join(", ")
      : "Центры следующих ворот видны";
  };
  $("#multi").onchange = () => {
    if (!$("#multi").checked) select(selected);
  };
  $("#gridM").onchange = () => {
    const old = scene.children.find(
      (o) => o.isGridHelper || o.type === "GridHelper",
    );
    if (old) {
      scene.remove(old);
      old.geometry.dispose();
      old.material.dispose();
    }
    scene.add(
      new T.GridHelper(110, 110 / +$("#gridM").value, 0x6db4ab, 0x2d565a),
    );
    draw();
  };
  const stored = read("groups", []);
  const sets = Array.isArray(stored)
    ? stored.slice(0, 8).filter((s) => s && typeof s.name === "string")
    : [];
  const renderSets = () => {
    $("#savedSets").innerHTML = sets
      .map((s, i) => `<option value="${i}">${escape(s.name)}</option>`)
      .join("");
  };
  renderSets();
  $("#storeSet").onclick = () => {
    if (!grouped.size) return (hint.textContent = "Сначала выберите объект");
    const item = {
      name: (course.name || "Фрагмент") + " · " + grouped.size + " шт.",
      points: points.filter((p) => grouped.has(p)),
      objects: props.filter((p) => grouped.has(p)),
      map: course.map,
    };
    sets.unshift(structuredClone(item));
    sets.splice(8);
    write("groups", sets);
    renderSets();
  };
  $("#deleteSet").onclick = () => {
    sets.splice(+$("#savedSets").value, 1);
    write("groups", sets);
    renderSets();
  };
  $("#insertSet").onclick = () => {
    if (!sets.length) return;
    try {
      const data = validateTrack(
        { ...sets[+$("#savedSets").value], name: "Фрагмент" },
        { allowEmpty: true },
      );
      const items = [...data.points, ...(data.objects || [])];
      if (!items.length || points.length + data.points.length > 24)
        throw Error("Нет места для ворот");
      checkedProps([...props, ...(data.objects || [])]);
      if (layers[layer].locked) throw Error("Слой заблокирован");
      snapshot();
      items.forEach((p) => setLayer(p, layer));
      points.push(...data.points);
      props.push(...(data.objects || []));
      grouped.clear();
      $("#multi").checked = true;
      items.forEach((p) => grouped.add(p));
      tool.value = "move";
      select(items[0]);
      save();
    } catch (e) {
      hint.textContent = e.message;
    }
  };
  level.onchange = () => {
    save();
    editingHeight = false;
  };
  level.oninput = () => {
    $("#heightVal").value = level.value + " м";
    if (selected && selected[0] !== "road") {
      if (!editingHeight) snapshot();
      editingHeight = true;
      if (type(selected)) selected[1] = clamp(+level.value, 3, 16);
      else if (selected[0] === "bridge") selected[6] = +level.value;
      else selected[5] = +level.value;
      draw();
    }
  };
  $("#undo").onclick = () => {
    if (history.length) {
      collision = measure = null;
      const [p, o, info, previousLayers] = history.pop();
      layers.splice(0, layers.length, ...previousLayers);
      layer = Math.min(layer, layers.length - 1);
      showLayers();
      p.forEach((point, i) => gateInfo.set(point, info[i]));
      points.splice(0, points.length, ...p);
      props.splice(0, props.length, ...o);
      select(null);
      save();
    }
  };
  $("#turn").onclick = () => {
    angle = 1 - angle;
    if (!selected) return;
    const oldGates = gates(draft());
    const ox = selected[pair(selected)[0]],
      oz = selected[2];
    const rotated = [...grouped].map((p) => [
      p,
      ox + p[2] - oz,
      oz - p[pair(p)[0]] + ox,
    ]);
    if (
      rotated.some(
        ([p, x, z]) => Math.max(Math.abs(x), Math.abs(z)) > (type(p) ? 46 : 52),
      )
    )
      return (hint.textContent = "Группа выходит за границы");
    snapshot();
    for (const [p, x, z] of rotated) {
      p[pair(p)[0]] = x;
      p[2] = z;
      if (type(p)) {
        const i = points.indexOf(p);
        gateInfo.set(p, {
          layer: layerOf(p),
          angle: oldGates[i].angle + Math.PI / 2,
        });
      } else {
        [p[3], p[4]] = [p[4], p[3]];
        if (p[0] === "mesh") {
          const vertices = p[7];
          for (let i = 0; i < vertices.length; i += 3)
            [vertices[i], vertices[i + 2]] = [vertices[i + 2], -vertices[i]];
        }
      }
    }
    draw();
    save();
  };
  $("#eraseObj").onclick = () => {
    if (!selected) return;
    snapshot();
    const list = type(selected) ? points : props;
    list.splice(list.indexOf(selected), 1);
    select(null);
    save();
  };
  $("#rollMap").onclick = () => {
    if (layers.some((l) => l.locked))
      return (hint.textContent = "Сначала разблокируйте слои");
    const next = randomRoute(props);
    if (!next) {
      hint.textContent =
        "Не удалось подобрать свободный маршрут. Передвиньте препятствия или расставьте ворота вручную.";
      return;
    }
    hint.textContent = "";
    snapshot();
    points.splice(0, points.length, ...next);
    next.forEach((p) => setLayer(p, layer));
    select(null);
    save();
  };
  let previewOnly = false;
  $("#meshPreview").onclick = () => {
    previewOnly = true;
    $("#asset").click();
  };
  $("#modelFile").onclick = () => {
    previewOnly = false;
    $("#asset").click();
  };
  $("#asset").onchange = async (e) => {
    try {
      const f = e.target.files[0];
      if (!f) return;
      e.target.value = "";
      if (f.size > 3000000) throw Error("Лимит 3 МБ");
      const added = /json$/i.test(f.name)
        ? footprints(JSON.parse(await f.text()))
        : [loadMesh(await f.arrayBuffer())];
      if (disposed) return;
      if (!previewOnly) checkedProps([...props, ...added]);
      const triangles = added.reduce(
        (sum, p) => sum + (p[7]?.length / 9 || 12),
        0,
      );
      const stats =
        triangles +
        " треугольников · ≈ " +
        Math.ceil((triangles * 72) / 1024) +
        " КиБ позиций и нормалей";
      if (previewOnly) {
        hint.textContent = stats;
        return;
      }
      if (triangles > 100 && !confirm(stats + ". Импортировать?")) return;
      if (layers[layer].locked) throw Error("Слой заблокирован");
      snapshot();
      for (const p of added) {
        setLayer(p, layer);
        p[10] = {
          name: f.name.slice(0, 160),
          author: $("#author").value.trim(),
          license: $("#license").value.trim(),
        };
      }
      props.push(...added);
      tool.value = "move";
      select(added[0]);
      save();
      hint.textContent =
        "Импортировано объектов — " + added.length + " · " + stats;
    } catch (e) {
      hint.textContent = "Импорт не выполнен. " + e.message;
    }
  };
  $("#checkPath").onclick = () => {
    try {
      validateTrack({ ...course, points, objects: props });
      collision = null;
      const issue = directPath(points, props, radius, (p) => (collision = p));
      draw();
      if (issue) throw Error(issue);
      hint.textContent =
        "Прямые участки свободны. " +
        spec.config.name +
        " · радиус проверки " +
        radius.toFixed(2) +
        " м. Проверьте развороты в полёте.";
    } catch (e) {
      hint.textContent = e.message;
    }
  };
  $("#back").onclick = back;
  draw();
}
