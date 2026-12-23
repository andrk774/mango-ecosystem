import { visual, zone, targets, gentle } from "./worlds.mjs";
import { addProp } from "./construction.mjs";
import { atmosphere, gpuOutput, filter } from "./lens.mjs";
import { vehicle } from "./vehicle.mjs";
import * as T from "three";
import tiles from "../data/terrain.json";
import { gates, start, clamp } from "./course.mjs";
const V = T.Vector3,
  pi = Math.PI,
  C = T.Color;
const cube = new T.BoxGeometry(1, 1, 1),
  pipe = new T.CylinderGeometry(0.5, 0.5, 1, 16);
const mat = (color, metalness = 0.05, roughness = 0.71) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });
const flat = (color) => new T.MeshBasicMaterial({ color });
function piece(parent, shape, m, x, y, z, w, h, d) {
  const mesh = new T.Mesh(shape, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  parent.add(mesh);
  return mesh;
}
function block(p, m, ...args) {
  return piece(p, cube, m, ...args);
}
function cyl(p, m, ...args) {
  return piece(p, pipe, m, ...args);
}
function group(p) {
  const g = new T.Group();
  p.add(g);
  return g;
}
function seed(n) {
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function dispose(g) {
  const mats = new Set(),
    geo = new Set();
  g.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    if (o.material) mats.add(o.material);
    if (o.geometry && o.geometry !== cube && o.geometry !== pipe)
      geo.add(o.geometry);
  });
  geo.forEach((v) => v.dispose());
  mats.forEach((m) => {
    m.map?.dispose();
    m.envMap?.dispose();
    m.dispose();
  });
  g.removeFromParent();
}
function batch(parent, geo, items) {
  const mesh = new T.InstancedMesh(
      geo,
      new T.MeshLambertMaterial({ flatShading: true }),
      items.length,
    ),
    obj = new T.Object3D();
  items.forEach(([x, y, z, w, h, d, col, r = 0], i) => {
    obj.position.set(x, y, z);
    obj.rotation.set(0, r, 0);
    obj.scale.set(w, h, d);
    obj.updateMatrix();
    mesh.setMatrixAt(i, obj.matrix);
    mesh.setColorAt(i, new C(col));
  });
  parent.add(mesh);
}
function sky(p, alps) {
  const dome = new T.Mesh(
    new T.SphereGeometry(670, 40, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        sunPos: { value: new V(0.49, 0.413, -0.93) },
        glow: { value: 1 },
        zen: { value: new C(alps ? 0x416eae : 0x198dc0) },
        mid: { value: new C(alps ? 0xffb690 : 0x9cdce0) },
        low: { value: new C(alps ? 0xffdfaf : 0xffeece) },
      },
      vertexShader: `varying vec3 vDir;
  void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 vDir;uniform vec3 zen,mid,low,sunPos;uniform float glow;
  void main(){
   vec3 d=normalize(vDir);
   float h=clamp(d.y*1.7,0.,1.);
   vec3 c=mix(low,mid,smoothstep(.0,.39,h));
   c=mix(c,zen,smoothstep(.15,1.,h));
   float t=length(d-normalize(sunPos));
   c+=vec3(1.,.61,.27)*.09*glow/(.025+t*t*3.0);
   c=mix(c,vec3(1.,.975,.8),glow*(1.-smoothstep(.055,.059,t)));
   gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
  }`,
    }),
  );
  p.add(dome);
  return dome.material.uniforms;
}
function valley(p, map, low) {
  const alps = !!map,
    rand = seed(map + 1487),
    raw = Uint8Array.from(atob(tiles[map].samples), (v) => v.charCodeAt(0));
  const grid = new Int16Array(raw.buffer),
    n = 193,
    half = 96;
  const base = grid[half * n + half],
    scale = alps ? 0.048 : 0.052;
  const detail = 3.85;
  const alt = (x, z) => {
    const col = clamp(Math.round(x / detail) + half, 0, n - 1),
      row = clamp(Math.round(z / detail) + half, 0, n - 1);
    const blend = clamp((Math.max(Math.abs(x), Math.abs(z)) - 63) / 45, 0, 1);
    return ((grid[row * n + col] - base) * scale + (alps ? 3 : 6)) * blend;
  };
  const field = new T.PlaneGeometry(
    detail * (n - 1),
    detail * (n - 1),
    n - 1,
    n - 1,
  );
  field.rotateX(-pi / 2);
  const pos = field.attributes.position,
    colors = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      h = alt(x, z);
    pos.setY(i, h);
    const slope =
      Math.hypot(alt(x + detail, z) - h, alt(x, z + detail) - h) / detail;
    const rock = alps ? 0x817f98 : 0x999597,
      grass = alps ? 0x568f85 : 0x72a863;
    const c = new C(
      slope > 0.49 || h > 46
        ? rock
        : h > 8
          ? grass
          : alps
            ? 0x719f85
            : 0x90b975,
    );
    if (h > (alps ? 70 : 71) + rand() * 16) c.lerp(new C(0xfffaff), 0.88);
    else if (h > 24) c.lerp(new C(0xc9b39b), rand() * 0.32);
    c.multiplyScalar(0.91 + rand() * 0.16);
    colors.push(c.r, c.g, c.b);
  }
  field.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  field.computeVertexNormals();
  p.add(
    new T.Mesh(
      field,
      new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    ),
  );
  const trunks = [],
    leaves = [],
    stones = [],
    meadow = [],
    clouds = [];
  for (let i = 0; i < (low ? 820 : 2600); i++) {
    let x = rand() * 390 - 195,
      z = rand() * 390 - 195;
    if (Math.max(Math.abs(x), Math.abs(z)) < 61) continue;
    const y = alt(x, z);
    if (
      Math.abs(y - alt(x + 3, z)) > 2.4 ||
      Math.abs(y - alt(x, z + 3)) > 2.4 ||
      y > 32 ||
      y < -4
    )
      continue;
    const h = 3 + rand() * 13;
    const pine = [0x164c46, 0x1b5852, 0x1c6257, 0x255e48, 0x317460, 0x578953][
      Math.floor(rand() * 6)
    ];
    trunks.push([
      x,
      y + h * 0.17 - 1,
      z,
      h * 0.066,
      h * 0.55 + 2,
      h * 0.066,
      0x665343,
    ]);
    for (let j = 0; j < 3; j++) {
      const d = h * (0.46 - j * 0.078);
      leaves.push([
        x,
        y + h * (0.38 + 0.2 * j),
        z,
        d,
        h * 0.55,
        d,
        pine,
        rand() * 6,
      ]);
    }
  }
  for (let i = 0; i < 330; i++) {
    const a = rand() * 2 * pi,
      r = 90 + rand() * 130;
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r,
      d = 2 + rand() * 11;
    if (Math.max(Math.abs(x), Math.abs(z)) < 65) continue;
    stones.push([
      x,
      alt(x, z),
      z,
      d,
      d * 0.8,
      d * 0.88,
      rand() > 0.5 ? 0x93857b : 0x928e89,
      a,
    ]);
  }
  for (let i = 0; i < (low ? 450 : 2400); i++) {
    const x = rand() * 120 - 60,
      z = rand() * 120 - 60;
    const size = rand() * 0.12 + 0.05;
    if (i < 400)
      meadow.push([
        x,
        0.013,
        z,
        0.25 + rand() * 3,
        0.018,
        0.15 + rand() * 0.64,
        alps ? 0x6e9783 : 0x8bb473,
        rand() * pi,
      ]);
    else
      meadow.push([
        x,
        0.055,
        z,
        size,
        0.05 + size,
        size,
        rand() < 0.06 ? 0xffdb68 : alps ? 0x62947a : 0x83ab68,
      ]);
  }
  for (let i = 0; i < 20; i++) {
    const x = rand() * 650 - 325,
      z = rand() * 280 - 350,
      y = rand() * 65 + 68;
    for (let j = 0; j < 5; j++)
      clouds.push([
        x + j * 11,
        y + rand() * 5,
        z,
        rand() * 26 + 12,
        rand() * 9 + 5,
        22,
        0xfff5e0,
      ]);
  }
  batch(p, pipe, trunks);
  const treeGeometry = new T.ConeGeometry(0.5, 1, low ? 4 : 7);
  const treeTiles = new Map();
  for (const item of leaves) {
    const key = Math.floor(item[0] / 80) + "," + Math.floor(item[2] / 80);
    if (!treeTiles.has(key)) treeTiles.set(key, []);
    treeTiles.get(key).push(item);
  }
  for (const arr of treeTiles.values()) {
    batch(p, treeGeometry, arr);
    const tree = p.children.at(-1);
    tree.computeBoundingSphere();
    tree.userData.trees = true;
    tree.userData.center = tree.boundingSphere.center.clone();
  }
  batch(p, new T.DodecahedronGeometry(0.5), stones);
  batch(p, cube, meadow);
  batch(p, new T.IcosahedronGeometry(0.5, 1), clouds);
  p.children.at(-1).userData.clouds = true;
  // A contrasting flight boundary and an inset take-off pad.
  const line = flat(0xffeec4);
  for (const side of [-56, 56]) {
    for (let i = -54; i <= 54; i += 6) {
      block(p, line, side, 0.035, i, 0.14, 0.03, 3);
      block(p, line, i, 0.035, side, 3, 0.03, 0.14);
    }
  }
  cyl(p, mat(0x263e40), 0, 0.02, 35, 7, 0.05, 7);
  cyl(p, mat(0xf5b448), 0, 0.06, 35, 6.5, 0.04, 6.5);
  cyl(p, mat(0x365051), 0, 0.09, 35, 6.1, 0.03, 6.1);
  for (const s of [-1, 1]) block(p, line, s, 0.111, 35, 0.32, 0.04, 3.3);
  block(p, line, 0, 0.111, 35, 2.16, 0.04, 0.32);
  // Small field buildings with sloped roofs beyond the boundary.
  for (let i = 0; i < 7; i++) {
    const hut = group(p);
    hut.position.set((i - 3) * 15, 0, -63);
    block(hut, mat(0xe6c69b), 0, 1.7, 0, 9, 3.5, 6);
    for (const s of [-1, 1]) {
      block(
        hut,
        mat(i % 2 ? 0x314950 : 0xb35537),
        0,
        4,
        s * 1.7,
        10,
        0.32,
        4,
      ).rotation.x = s * 0.44;
      block(hut, mat(0x345461), 2.8 * s, 1.8, 3.04, 1.45, 1.4, 0.1);
    }
    block(hut, mat(0x594536), 0, 1.2, 3.03, 1.5, 2.4, 0.1);
  }
  const balloons = [];
  for (const [x, y, z, k] of [
    [-72, 32, -89, 1.2],
    [79, 46, -132, 0.92],
    [50, 32, -122, 0.58],
    [92, 37, 60, 1.1],
  ]) {
    const g = group(p);
    g.position.set(x, y, z);
    g.scale.setScalar(k);
    const stripes = [mat(0xfff4cb), mat(alps ? 0xf0673d : 0xeb522e)];
    for (let i = 0; i < 12; i++)
      piece(
        g,
        new T.SphereGeometry(1, 4, 14, (i * pi) / 6, pi / 6),
        stripes[i % 2],
        0,
        0,
        0,
        6,
        7.2,
        6,
      );
    cyl(g, stripes[1], 0, -6.6, 0, 3.8, 1.9, 3.8);
    block(g, mat(0x633922), 0, -9.3, 0, 2, 1.5, 2);
    balloons.push([g, y]);
  }
  return balloons;
}
function board(i) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const c = canvas.getContext("2d");
  c.fillStyle = "#17282c";
  c.fillRect(0, 0, 256, 128);
  c.fillStyle = "white";
  c.font = "900 90px sans-serif";
  c.textAlign = "center";
  c.fillText(String(i + 1).padStart(2, "0"), 128, 96);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide });
}
function ring(parent, g, i) {
  const obj = group(parent);
  obj.position.set(g.x, g.y, g.z);
  obj.rotation.y = g.angle;
  const main = flat(0xff7129),
    alt = flat(0xfff6df),
    base = mat(0x223842);
  const s = g.size;
  for (const side of [-1, 1]) {
    block(obj, main, side * s, 0, 0, 0.34, 2 * s + 0.24, 0.32);
    block(obj, base, side * s, -g.y / 2, 0, 0.17, g.y, 0.16);
    for (const h of [-2.6, -2.1, 1.95, 2.45])
      block(obj, alt, side * s, (h * s) / 3.05, 0, 0.355, 0.25, 0.34);
    block(obj, base, side * s, -g.y + 0.16, 0, 0.7, 0.32, 0.76);
    block(obj, main, side * (s + 1.5), 0, 0, 0.16, 0.75, 0.1).rotation.z =
      side * 0.6;
    block(obj, main, side * (s + 1.5), -0.59, 0, 0.16, 0.75, 0.1).rotation.z =
      -side * 0.6;
  }
  for (const y of [s, -s]) block(obj, main, 0, y, 0, 2 * s, 0.32, 0.32);
  const panel = piece(
    obj,
    new T.PlaneGeometry(2.1, 1.05),
    board(i),
    0,
    s + 0.72,
    0,
    1,
    1,
    1,
  );
  return { obj, main, panel };
}
function aircraft(parent, config) {
  const {
    color: accent,
    guard,
    rotors: count,
    blades,
    camera: actionCam,
  } = config;
  const body = group(parent),
    rotors = [];
  const black = mat(0x172128, 0.45, 0.29),
    rubber = mat(0x192831),
    alloy = mat(0x889998, 0.82, 0.28),
    coat = mat(accent, 0.28, 0.35),
    glass = mat(0x173865, 0.64, 0.1),
    mint = flat(0x71ffde),
    white = mat(0xf7f3df);
  block(body, black, 0, 0.02, 0, 1.05, 0.31, 1.92);
  block(body, coat, 0, 0.18, 0.08, 1.1, 0.08, 1.8);
  block(body, black, 0, -0.16, 0.04, 0.88, 0.09, 1.95);
  // Battery pack, elastic bands, standoffs and camera gimbal
  block(body, rubber, 0, 0.44, 0.12, 0.81, 0.45, 1.52);
  block(body, white, 0, 0.677, 0.16, 0.64, 0.026, 0.73);
  for (let i = -2; i <= 2; i++)
    block(body, black, 0, 0.695, 0.16 + i * 0.09, 0.4, 0.02, 0.03);
  for (const z of [-0.36, 0.62])
    block(body, coat, 0, 0.44, z, 0.866, 0.53, 0.19);
  for (const x of [-0.5, 0.5]) {
    block(body, coat, x, 0.25, -0.89, 0.15, 0.66, 0.66);
    for (const z of [-0.62, 0.6])
      cyl(body, alloy, x, 0.04, z, 0.08, 0.46, 0.08);
  }
  block(body, rubber, 0, 0.23, -0.99, 0.87, 0.59, 0.56);
  for (const [radius, z, m] of [
    [0.59, -1.26, black],
    [0.54, -1.34, alloy],
    [0.49, -1.41, black],
    [0.37, -1.48, glass],
    [0.21, -1.5, black],
  ]) {
    cyl(body, m, 0, 0.245, z, radius, 0.105, radius).rotation.x = pi / 2;
  }
  cyl(body, mint, -0.066, 0.302, -1.56, 0.05, 0.012, 0.05).rotation.x = pi / 2;
  block(body, mint, 0, 0, 1.007, 0.72, 0.065, 0.06);
  for (const side of [-1, 1]) {
    const antenna = group(body);
    antenna.position.set(0.3 * side, 0.19, 0.91);
    antenna.rotation.set(0.48, 0, -side * 0.52);
    cyl(antenna, black, 0, 0.52, 0, 0.038, 1.04, 0.038);
    cyl(antenna, coat, 0, 1.05, 0, 0.107, 0.42, 0.107);
  }
  if (actionCam) {
    block(body, black, 0, 0.98, -0.48, 0.83, 0.6, 0.45);
    cyl(body, glass, 0, 0.98, -0.75, 0.38, 0.18, 0.38).rotation.x = Math.PI / 2;
  }
  if (config.payload) block(body, mat(0xdcb583), 0, -0.5, 0, 1.32, 0.55, 1.45);
  for (const { x: rx, z: rz, spin } of vehicle(config).layout) {
    const x = rx * 2,
      z = rz * 2;
    const dir = Math.sign(z),
      radius = Math.min(1.05, Math.sin(Math.PI / count) * 1.75);
    if (guard) {
      const ring = new T.Mesh(
        new T.TorusGeometry(radius * 1.12, 0.071, 5, 32),
        coat,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0.32, z);
      body.add(ring);
    }
    const arm = block(body, black, x / 2, -0.03, z / 2, 0.295, 0.185, 2.02);
    arm.rotation.y = Math.atan2(x, z);
    block(
      body,
      coat,
      x * 0.64,
      0.069,
      z * 0.64,
      0.306,
      0.035,
      0.27,
    ).rotation.y = arm.rotation.y;
    cyl(body, coat, x, -0.14, z, 0.57, 0.195, 0.57);
    cyl(body, black, x, 0.073, z, 0.51, 0.31, 0.51);
    cyl(body, alloy, x, 0.232, z, 0.46, 0.095, 0.46);
    cyl(body, coat, x, 0.315, z, 0.385, 0.11, 0.385);
    cyl(body, black, x, 0.42, z, 0.18, 0.12, 0.18);
    for (let j = 0; j < 8; j++) {
      const a = (j * pi) / 4;
      cyl(
        body,
        alloy,
        x + 0.236 * Math.sin(a),
        0.065,
        z + 0.236 * Math.cos(a),
        0.042,
        0.19,
        0.042,
      );
    }
    const rotor = group(body);
    rotor.position.set(x, 0.38, z);
    rotor.rotation.y = x + z;
    rotor.scale.setScalar(radius);
    for (let j = 0; j < blades; j++) {
      const wing = group(rotor);
      wing.rotation.y = (j * 2 * pi) / blades;
      piece(
        wing,
        new T.SphereGeometry(1, 12, 8),
        dir === -1 ? coat : black,
        0.535,
        0,
        0,
        0.545,
        0.032,
        0.128,
      ).rotation.x = 0.26;
      block(wing, white, 0.9, 0.012, 0, 0.057, 0.038, 0.154);
    }
    rotors.push([rotor, spin]);
  }
  return { body, rotors };
}
export function createScene(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(73, 1, 0.045, 1000);
  const hemi = new T.HemisphereLight(0xfff7e9, 0xbdb8a0, 1.62);
  scene.add(hemi);
  renderer.toneMapping = T.LinearToneMapping;
  const render = filter(renderer, canvas),
    output = gpuOutput(canvas);
  let updateZone,
    updateAir,
    cones = () => {},
    foliage = [],
    clouds = [],
    pixels = 1,
    counts = 0,
    started = 0;
  const scenery = group(scene);
  let activeXR;
  async function xr() {
    if (
      !navigator.xr ||
      !(await navigator.xr.isSessionSupported("immersive-vr"))
    )
      throw Error("Нет WebXR");
    const sess = await navigator.xr.requestSession("immersive-vr");
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    await renderer.xr.setSession(sess);
    activeXR = sess;
    sess.addEventListener(
      "end",
      () => {
        renderer.xr.enabled = false;
        activeXR = null;
        resize();
      },
      { once: true },
    );
  }
  const sun = new T.DirectionalLight(0xffefd6, 2.07);
  sun.position.set(70, 90, 50);
  scene.add(sun);
  const route = group(scene),
    others = group(scene),
    ghost = new T.Group();
  scene.add(ghost);
  const outline = new T.MeshBasicMaterial({
    color: 0x4de5f4,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  block(ghost, outline, 0, 0, 0, 0.68, 0.12, 0.2);
  for (const i of [-1, 1])
    for (const j of [-1, 1])
      cyl(ghost, outline, 0.3 * i, 0, j * 0.19, 0.25, 0.06, 0.25);
  let land,
    air,
    arches = [],
    totalGates = 0,
    balloons = [],
    currentMap = -1,
    active = -1,
    peers = new Map(),
    trace;
  function setup(course, config, task = null, place = visual.place) {
    const low =
      course.tram === true ||
      visual.quality === "eco" ||
      (visual.quality === "auto" && innerWidth < 650);
    const key = [
      course.map,
      course.hour,
      course.tram,
      place,
      visual.weather,
      visual.clock,
      visual.quality,
      low,
    ].join("/");
    if (currentMap !== key) {
      if (land) dispose(land);
      land = group(scene);
      currentMap = key;
      scene.fog = new T.FogExp2(0xfbe9c9, 0.00385);
      const env = sky(land, course.map);
      balloons = place ? [] : valley(land, course.map, low);
      updateZone = zone(land, place, low);
      updateAir = atmosphere(
        land,
        scene,
        sun,
        hemi,
        env,
        place,
        renderer,
        course.hour,
        course.tram,
      );
      foliage = land.children.filter((o) => o.userData.trees);
      clouds = land.children.filter((o) => o.userData.clouds);
      land.traverse((o) => {
        if (o.isMesh && !o.isInstancedMesh && o.material?.vertexColors)
          o.receiveShadow = true;
      });
      pixels = low ? 0.8 : Math.min(devicePixelRatio, 1.55);
      counts = started = 0;
    }
    for (const obj of [...scenery.children]) dispose(obj);
    for (const prop of course.objects || []) addProp(scenery, prop);
    if (config.surface === "water") {
      const water = new T.Mesh(
        new T.PlaneGeometry(114, 114),
        new T.MeshLambertMaterial({
          color: 0x339aba,
          transparent: true,
          opacity: 0.75,
        }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.4;
      scenery.add(water);
    }
    cones = targets(scenery, task);
    if (air) dispose(air.body);
    air = aircraft(scene, config);
    air.body.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    for (const obj of [...route.children]) dispose(obj);
    totalGates = course.points.length;
    arches = gates(course)
      .slice(0, course.lapLength)
      .map((g, i) => ring(route, g, i));
    active = -1;
    if (arches.length) {
      const path = new T.CatmullRomCurve3([
        new V(...(course.origin || start)),
        ...course.points.map((a) => new V(...a)),
      ]);
      const geom = new T.BufferGeometry().setFromPoints(
        path.getPoints(course.points.length * 18),
      );
      trace = new T.Line(
        geom,
        new T.LineDashedMaterial({
          color: 0xffefad,
          dashSize: 0.7,
          gapSize: 0.55,
          transparent: true,
          opacity: 0.83,
        }),
      );
      trace.computeLineDistances();
      route.add(trace);
    } else trace = null;
    route.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    renderer.setPixelRatio(pixels);
    resize();
  }
  function resize() {
    if (activeXR) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  let transition, currentView;
  function pilot(
    s,
    view,
    time,
    config,
    best,
    remote,
    info,
    found,
    independent = false,
    fade = false,
  ) {
    if (fade && currentView && view !== currentView) {
      transition = {
        since: performance.now(),
        position: camera.position.clone(),
        q: camera.quaternion.clone(),
        fov: camera.fov,
      };
    }
    if (!fade) transition = null;
    currentView = view;
    const [x, y, z, a, b, c, d, , , index] = s;
    // Reuse the arches for the next lap only while the race is in progress.
    const i = index < totalGates ? index % arches.length : arches.length;
    const q = new T.Quaternion(a, b, c, d);
    if (active !== i) {
      active = i;
      arches.forEach(({ main }, j) =>
        main.color.setHex(j === i ? 0xff6010 : j < i ? 0x319b84 : 0xf4f3d0),
      );
    }
    if (trace) trace.visible = view !== "home" && !independent;
    const home = view === "home";
    route.visible = !home;
    scenery.visible = !home;
    const night = updateAir(time, s, home);
    updateZone(time, night);
    cones(time, found);
    for (const tree of foliage) {
      tree.visible =
        tree.userData.center.distanceToSquared(new V(x, y, z)) <
        (visual.quality === "eco" ? 136 : 229) ** 2;
      tree.rotation.z = Math.sin(time * 1.7) * 0.0016;
    }
    for (const cloud of clouds) cloud.position.x = Math.sin(time * 0.011) * 35;
    if (!home && visual.quality === "auto" && !activeXR) {
      const now = performance.now();
      if (!started) started = now;
      counts++;
      if (now - started > 2000) {
        const fps = (counts * 1000) / (now - started);
        counts = 0;
        started = now;
        const target = Math.min(45, visual.fps);
        if (fps < target * 0.72 && renderer.shadowMap.enabled) {
          renderer.shadowMap.enabled = false;
          sun.castShadow = false;
        }
        const k = clamp(
          pixels *
            (fps < target * 0.72 ? 0.81 : fps >= target * 0.98 ? 1.08 : 1),
          0.58,
          Math.min(devicePixelRatio, 1.5),
        );
        if (Math.abs(k - pixels) > 0.04) {
          pixels = k;
          renderer.setPixelRatio(k);
        }
      }
    }
    const body = air.body;
    body.visible = view !== "fpv";
    body.scale.setScalar(home ? 1 : 0.16);
    if (home) {
      camera.fov = 43;
      camera.position.set(0, 45, 31);
      camera.lookAt(0, 43.5, 0);
      const phone = camera.aspect < 0.93;
      body.position.set(
        (phone ? 0.01 : 0.208) * camera.aspect * 6.6,
        phone ? 45.55 : 44.91,
        22.5,
      );
      body.scale.setScalar(
        Math.min(0.94, camera.aspect * (phone ? 0.96 : 0.54)),
      );
      body.rotation.set(
        -0.34 + Math.sin(time * 1.18) * 0.038,
        pi - 0.85 + Math.sin(time * 0.45) * 0.16,
        -0.14,
        "YXZ",
      );
      body.position.y += Math.sin(time * 1.64) * 0.115;
    } else {
      camera.fov = view === "fpv" ? visual.fov : 68;
      body.position.set(x, y, z);
      body.quaternion.copy(q);
      if (view === "fpv") {
        camera.position.copy(body.position);
        camera.quaternion.copy(q);
        camera.rotateX((config.tilt * pi) / 180);
        if (!gentle() && visual.shake && info?.damage)
          camera.rotateZ(
            Math.sin(time * 87) * Math.max(0, ...info.damage) * 0.00046,
          );
      } else if (view === "chase") {
        const yaw = new T.Euler().setFromQuaternion(q, "YXZ").y;
        camera.position
          .set(Math.sin(yaw) * 3, 1.28, Math.cos(yaw) * 3)
          .add(body.position);
        camera.lookAt(x, y + 0.12, z);
      } else {
        camera.position.set(17, 10, 50);
        camera.lookAt(body.position);
      }
    }
    if (transition) {
      const t = clamp((performance.now() - transition.since) / 780, 0, 1),
        u = 1 - t * t * (3 - 2 * t);
      camera.position.lerp(transition.position, u);
      camera.quaternion.slerp(transition.q, u);
      camera.fov += (transition.fov - camera.fov) * u;
      if (t >= 1) transition = null;
    }
    const grid = document.querySelector("#gridOverlay");
    if (!grid.hidden && view === "fpv") {
      const up = new V(0, 1, 0).applyQuaternion(
        camera.quaternion.clone().invert(),
      );
      const angle = Math.atan2(up.x, up.y);
      const distance =
        (up.z * innerHeight) /
        (2 *
          Math.tan((camera.fov * pi) / 360) *
          Math.max(0.001, Math.hypot(up.x, up.y)));
      grid.firstElementChild.style.transform = `rotate(${angle}rad) translateY(${-distance}px)`;
    }
    camera.updateProjectionMatrix();
    for (const [r, d] of air.rotors)
      r.rotation.y = (home ? 1.18 : 32) * time * d;
    for (const [g, h] of balloons)
      g.position.y = h + Math.sin(time * 0.38 + h) * 1.2;
    ghost.visible =
      !home &&
      !!best &&
      (view !== "fpv" ||
        Math.hypot(best[0] - x, best[1] - y, best[2] - z) > 0.8);
    if (best) {
      ghost.position.fromArray(best);
      ghost.quaternion.fromArray(best, 3);
    }
    for (const [key, obj] of peers) {
      if (!remote.has(key)) {
        dispose(obj);
        peers.delete(key);
      }
    }
    for (const [key, r] of remote) {
      if (!peers.has(key)) {
        const o = group(others),
          m = flat(0xe64197);
        block(o, m, 0, 0, 0, 1.1, 0.14, 0.28);
        block(o, m, 0, 0.05, 0, 0.4, 0.21, 0.63);
        for (const t of [-1, 1])
          cyl(o, flat(0xfffaec), 0.51 * t, 0.1, 0, 0.32, 0.08, 0.32);
        peers.set(key, o);
      }
      const o = peers.get(key);
      o.visible =
        !home &&
        (view !== "fpv" || Math.hypot(r[0] - x, r[1] - y, r[2] - z) > 0.9);
      o.position.fromArray(r);
      o.quaternion.fromArray(r, 3);
    }
    render(scene, camera, view === "fpv", time);
    if (!activeXR) output();
    if (!home && arches[i]) {
      const point = arches[i].obj.position.clone(),
        v = point.clone().project(camera);
      return {
        u: v.x,
        v: v.y,
        front: v.z <= 1 && v.z >= -1,
        meters: point.distanceTo(body.position),
      };
    }
  }
  return {
    setup,
    pilot,
    resize,
    xr,
    endXR: () => activeXR?.end(),
    destroy() {
      renderer.setAnimationLoop(null);
      activeXR?.end().catch(() => {});
      dispose(scene);
      cube.dispose();
      pipe.dispose();
      render.dispose();
      output.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
    loop: (fn) => renderer.setAnimationLoop(fn),
  };
}
