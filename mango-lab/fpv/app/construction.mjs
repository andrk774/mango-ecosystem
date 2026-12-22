import * as T from "three";
import R from "@dimforge/rapier3d-compat";
import {
  kinds,
  checkedProps,
  directPath,
  randomRoute,
  footprints,
} from "./maps.mjs";
import { $, panel } from "./ui.mjs";
import { start, validateTrack, gates, clamp } from "./course.mjs";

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
  const prim = json.meshes[0].primitives[0];
  if ((prim.mode ?? 4) !== 4 || prim.extensions)
    throw Error("Нужны несжатые треугольники");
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
  const vertices = access(prim.attributes.POSITION, true),
    idx = prim.indices != null ? access(prim.indices, false) : null,
    arr = [];
  for (let i = 0; i < (idx?.n ?? vertices.n); i++)
    for (let k = 0; k < 3; k++)
      arr.push(vertices.read(idx ? idx.read(i) : i, k));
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
export function addProp(root, [kind, x, z, w, d, h, y, tri]) {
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
  item.castShadow = item.receiveShadow = true;
  root.add(item);
  return item;
}
export function collisions(f, props = []) {
  for (const [type, x, z, w, d, h, y] of props)
    if (type !== "road")
      f.world.createCollider(
        R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(
          x,
          y + h / 2,
          z,
        ),
      );
}
function clear(g) {
  g.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  g.clear();
}
export function workshop(course, commit) {
  const points = structuredClone(course.points),
    props = structuredClone(course.objects || []);
  let yaw = 0.35,
    pitch = 1.08,
    angle = 0,
    selected = null,
    drag,
    disposed = false;
  // Switching views must also work before a draft is ready to save.
  const back = () => commit({ ...course, points, objects: props });
  const kindsList = Object.entries(kinds).filter(([k]) => k !== "mesh");
  panel(
    "Mango World",
    `<p>Коснитесь поля для установки. Перемещайте мышью или пальцем. Выберите «Обзор», чтобы вращать карту.</p>
 <div class="rack"><select id="brush" aria-label="Инструмент"><option value="move">Выбор</option><option value="orbit">Обзор</option><option value="gate">Ворота</option>${kindsList.map(([k, name]) => `<option value="${k}">${name}</option>`).join("")}</select><button id="eraseObj">Удалить</button><button id="rollMap">Случайная</button></div>
 <canvas width="850" height="580" style="width:100%" id="builder"></canvas>
 <label>Высота <input type="range" min="1" max="22" value="5" id="level"><output id="heightVal">5 м</output></label>
 <div class="rack"><button id="modelFile">GLB / glTF / GeoJSON</button><button id="checkPath">Проверить путь</button><button id="turn">Повернуть 90°</button><input hidden type="file" id="asset" accept=".glb,.gltf,.geojson,.json"></div><p id="hint" class="alert"></p>
 <div class="rack"><button id="back" class="orange">К схеме</button><button id="undo" >Отменить правку</button></div>`,
    () => {
      disposed = true;
      clear(scene);
      renderer.dispose();
      renderer.forceContextLoss();
    },
    back,
  );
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
    new T.GridHelper(112, 16, 0x6db4ab, 0x2d565a),
    objects,
  );
  const tool = $("#brush"),
    level = $("#level"),
    hint = $("#hint"),
    history = [];
  const snapshot = () => {
    history.push(structuredClone([points, props]));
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
    if (points.length)
      objects.add(
        new T.Line(
          new T.BufferGeometry().setFromPoints(
            [start, ...points].map((p) => new T.Vector3(...p)),
          ),
          new T.LineBasicMaterial({ color: 0xfffaab }),
        ),
      );
    gates({ points }).forEach((g, i) => {
      const obj = new T.Mesh(
        new T.RingGeometry(3, 3.85, 4, 1, Math.PI / 4),
        new T.MeshBasicMaterial({ color: 0xff8039, side: T.DoubleSide }),
      );
      obj.scale.setScalar(1.2);
      obj.position.set(g.x, g.y, g.z);
      obj.rotation.y = g.angle;
      obj.userData.ref = points[i];
      objects.add(obj);
    });
    for (const p of props) addProp(objects, p).userData.ref = p;
    objects.children.forEach((o) => {
      if (selected && o.userData.ref === selected)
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
      x: Math.round(vec.x),
      z: Math.round(vec.z),
      hit: ray
        .intersectObjects(objects.children)
        .find((v) => v.object.userData.ref)?.object.userData.ref,
    };
  }
  const type = (p) => points.includes(p);
  const pair = (p) => (type(p) ? [0, 2] : [1, 2]);
  let editingHeight = false;
  const select = (p) => {
    selected = p;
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
        select(points.at(-1));
      }
      return;
    }
    if (props.length >= 150) return;
    const [w, d, height, y] = {
      road: [20, 4, 0.05, 0],
      bridge: [18, 6, 0.6, h],
      hill: [5, 5, h, 0],
      tower: [6, 6, h, 0],
      wall: [14, 1, h, 0],
      pine: [3, 3, h, 0],
    }[key] || [8, 6, h, 0];
    props.push([key, x, z, angle ? d : w, angle ? w : d, height, y]);
    select(props.at(-1));
  }
  canvas.onpointerdown = (e) => {
    const { x, z, hit } = at(e);
    drag = { x, z, mx: e.clientX, my: e.clientY, yaw, pitch };
    canvas.setPointerCapture(e.pointerId);
    if (tool.value === "orbit") return;
    snapshot();
    if (tool.value === "move") {
      select(hit || points.find((p) => Math.hypot(p[0] - x, p[2] - z) < 5));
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
    if (tool.value === "hill" && Math.hypot(x - drag.x, z - drag.z) >= 5) {
      drag.x = x;
      drag.z = z;
      place(x, z);
    }
    if (tool.value === "move" && selected) {
      const limit = type(selected) ? 46 : 52,
        [a, b] = pair(selected);
      selected[a] = clamp(x + drag.dx, -limit, limit);
      selected[b] = clamp(z + drag.dz, -limit, limit);
      draw();
    }
  };
  canvas.onpointerup = canvas.onlostpointercapture = () => (drag = null);
  level.onchange = () => {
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
      const [p, o] = history.pop();
      points.splice(0, points.length, ...p);
      props.splice(0, props.length, ...o);
      select(null);
    }
  };
  $("#turn").onclick = () => {
    angle = 1 - angle;
    if (selected && !type(selected)) {
      snapshot();
      [selected[3], selected[4]] = [selected[4], selected[3]];
      if (selected[0] === "mesh") {
        const vertices = selected[7];
        for (let i = 0; i < vertices.length; i += 3)
          [vertices[i], vertices[i + 2]] = [vertices[i + 2], -vertices[i]];
      }
      draw();
    }
  };
  $("#eraseObj").onclick = () => {
    if (!selected) return;
    snapshot();
    const list = type(selected) ? points : props;
    list.splice(list.indexOf(selected), 1);
    select(null);
  };
  $("#rollMap").onclick = () => {
    const next = randomRoute(props);
    if (!next) {
      hint.textContent =
        "Не удалось подобрать свободный маршрут. Передвиньте препятствия или расставьте ворота вручную.";
      return;
    }
    hint.textContent = "";
    snapshot();
    points.splice(0, points.length, ...next);
    select(null);
  };
  $("#modelFile").onclick = () => $("#asset").click();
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
      checkedProps([...props, ...added]);
      snapshot();
      props.push(...added);
      tool.value = "move";
      select(added[0]);
      hint.textContent = "Импортировано объектов — " + added.length;
    } catch (e) {
      hint.textContent = "Импорт не выполнен. " + e.message;
    }
  };
  $("#checkPath").onclick = () => {
    try {
      validateTrack({ ...course, points, objects: props });
      const issue = directPath(points, props);
      if (issue) throw Error(issue);
      hint.textContent =
        "Прямые участки свободны. Проверьте развороты в полёте.";
    } catch (e) {
      hint.textContent = e.message;
    }
  };
  $("#back").onclick = back;
  draw();
}
