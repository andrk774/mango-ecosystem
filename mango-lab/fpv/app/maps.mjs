// Prop boxes use [kind, x, z, width, depth, height, bottom, optional triangles].
export const kinds = {
  block: "Дом",
  tower: "Башня",
  crate: "Контейнер",
  road: "Дорога",
  bridge: "Мост",
  pine: "Ель",
  hill: "Рельеф",
  mesh: "Модель",
  wall: "Стена",
};
export function checkedProps(list = []) {
  if (!Array.isArray(list) || list.length > 150)
    throw Error("До 150 объектов на карте");
  let coords = 0;
  return list.map((p) => {
    if (
      !Array.isArray(p) ||
      p.length < 7 ||
      typeof p[0] !== "string" ||
      !Object.hasOwn(kinds, p[0]) ||
      !p.slice(1, 7).every(Number.isFinite) ||
      Math.max(Math.abs(p[1]), Math.abs(p[2])) > 54 ||
      p.slice(3, 6).some((n) => n <= 0 || n > 110) ||
      p[6] < 0 ||
      p[5] + p[6] > 40
    )
      throw Error("Проверьте размеры объектов");
    const object = p.slice(0, 7);
    if (p.length > 8) {
      if (!Number.isFinite(p[8]) || Math.abs(p[8]) > Math.PI * 2)
        throw Error("Проверьте угол объекта");
      object.push(null, p[8]);
    }
    if (p.length > 9) {
      if (!Number.isInteger(p[9]) || p[9] < 0 || p[9] >= 16)
        throw Error("Проверьте номер слоя");
      object.push(p[9]);
    }
    if (p.length > 10) {
      if (
        !p[10] ||
        !["name", "author", "license"].every(
          (k) => typeof p[10][k] === "string" && p[10][k].length <= 160,
        )
      )
        throw Error("Проверьте права на модель");
      const { name, author, license } = p[10];
      object.push({ name, author, license });
    }
    if (p[0] !== "mesh") return object;
    if (
      !Array.isArray(p[7]) ||
      p[7].length < 9 ||
      p[7].length % 9 ||
      !p[7].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) ||
      (coords += p[7].length) > 36000
    )
      throw Error("Слишком сложная 3D-модель");
    object[7] = p[7];
    return object;
  });
}
export function directPath(
  points,
  props = [],
  radius = 0.26,
  onHit,
  origin = [0, 3.5, 35],
) {
  let a = origin;
  for (const [i, b] of points.entries()) {
    for (const [kind, x, z, w, d, h, y, , angle = 0] of props) {
      if (kind === "road") continue;
      const local = (point) =>
        angle
          ? [
              x +
                (point[0] - x) * Math.cos(angle) -
                (point[2] - z) * Math.sin(angle),
              point[1],
              z +
                (point[0] - x) * Math.sin(angle) +
                (point[2] - z) * Math.cos(angle),
            ]
          : point;
      const from = local(a),
        to = local(b);
      let min = 0,
        max = 1;
      for (const [j, center, extent] of [
        [0, x, w / 2],
        [1, y + h / 2, h / 2],
        [2, z, d / 2],
      ]) {
        const delta = to[j] - from[j],
          r = extent + radius;
        if (Math.abs(delta) < 1e-7) {
          if (Math.abs(from[j] - center) > r) max = -1;
          continue;
        }
        const u = (center - r - from[j]) / delta,
          v = (center + r - from[j]) / delta;
        min = Math.max(min, Math.min(u, v));
        max = Math.min(max, Math.max(u, v));
      }
      if (min <= max) {
        onHit?.(a.map((v, k) => v + min * (b[k] - v)));
        return (
          "Путь к воротам №" +
          (i + 1) +
          " перекрыт. Переместите объект или измените высоту."
        );
      }
    }
    a = b;
  }
  return "";
}
export function generated(random = Math.random, n = 7) {
  const start = [0, 3.5, 35],
    points = [];
  for (let i = 0; i < n; i++) {
    const z = 20 - i * 10,
      x = Math.round((random() - 0.5) * 12);
    if (z < -45) break;
    points.push([i ? x : start[0], i ? Math.round(3 + random() * 7) : 3.5, z]);
  }
  return points;
}
// In the editor existing scenery may block even the launch corridor.
// Keep the current draft if none of the candidates clears the obstacles.
export function randomRoute(objects, random = Math.random) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const points = generated(random);
    if (!directPath(points, objects)) return points;
  }
  return null;
}
// Import only local coordinates from GeoJSON. One rectangular volume per footprint.
export function footprints(json) {
  const shapes = json?.features
    ?.filter((f) => f?.geometry?.type === "Polygon")
    .slice(0, 80)
    .map((f) => f.geometry.coordinates[0]);
  if (!shapes?.length)
    throw Error("Нужен GeoJSON FeatureCollection с полигонами");
  const all = shapes.flat();
  if (
    all.length > 8000 ||
    all.some(
      (p) =>
        !Array.isArray(p) ||
        !p.slice(0, 2).every(Number.isFinite) ||
        p.length < 2,
    )
  )
    throw Error("Ошибка координат");
  const bounds = (pts, i) => [
    Math.min(...pts.map((p) => p[i])),
    Math.max(...pts.map((p) => p[i])),
  ];
  const [x, X] = bounds(all, 0),
    [z, Z] = bounds(all, 1),
    k = 96 / Math.max(X - x, Z - z);
  return checkedProps(
    shapes.map((shape) => {
      const [a, b] = bounds(shape, 0),
        [c, d] = bounds(shape, 1);
      return [
        "block",
        (k * (a + b - x - X)) / 2,
        (-k * (c + d - z - Z)) / 2,
        Math.max(1, (b - a) * k),
        Math.max(1, (d - c) * k),
        6,
        0,
      ];
    }),
  );
}

// Paint a continuous stroke on a 5 m grid, even if pointer events are sparse.
// Keep the same hill objects for drawing, collisions, validation and replay.
export function terrainStroke(
  props,
  from,
  to,
  height,
  radius,
  smooth = false,
  editable = () => true,
) {
  const [x, z] = from,
    dx = to[0] - x,
    dz = to[1] - z;
  const len = dx * dx + dz * dz;
  const distance = (a, b) => {
    const t = len
      ? Math.max(0, Math.min(1, ((a - x) * dx + (b - z) * dz) / len))
      : 0;
    return Math.hypot(a - x - dx * t, b - z - dz * t);
  };
  if (
    ![x, z, ...to, height, radius].every(Number.isFinite) ||
    height < 1 ||
    height > 22 ||
    radius < 0 ||
    radius > 12
  )
    return 0;
  const hills = props.filter((p) => p[0] === "hill");
  if (smooth === "lower" || smooth === "level") {
    let count = 0;
    for (const p of hills) {
      if (!editable(p) || distance(p[1], p[2]) > radius) continue;
      if (smooth === "lower") p[5] = Math.max(0.05, p[5] - height);
      else {
        p[6] = 0;
        p[5] = height;
      }
      count++;
    }
    if (smooth === "level")
      for (let a = -50; a <= 50; a += 5)
        for (let b = -50; b <= 50; b += 5) {
          if (
            distance(a, b) > radius ||
            hills.some((p) => p[1] === a && p[2] === b) ||
            props.length >= 150
          )
            continue;
          props.push(["hill", a, b, 5, 5, height, 0]);
          count++;
        }
    return count;
  }
  if (smooth === true || smooth === "soften") {
    const before = hills.map((p) => p[5]);
    let count = 0;
    for (const p of hills) {
      if (!editable(p) || distance(p[1], p[2]) > radius) continue;
      let sum = 0,
        total = 0;
      hills.forEach((q, i) => {
        const w = Math.max(
          0,
          1 - Math.hypot(p[1] - q[1], p[2] - q[2]) / (radius + 1),
        );
        sum += w * before[i];
        total += w;
      });
      p[5] = Math.min(40 - p[6], sum / total);
      count++;
    }
    return count;
  }
  let count = 0;
  for (let a = -50; a <= 50; a += 5)
    for (let b = -50; b <= 50; b += 5) {
      const d = distance(a, b);
      if (d > radius + Math.SQRT1_2 * 5) continue;
      const h = 1 + (height - 1) * Math.max(0, 1 - d / (radius + 4));
      const old = hills.find((p) => p[1] === a && p[2] === b && p[6] === 0);
      if (old && !editable(old)) continue;
      if (old) old[5] = Math.max(h, old[5]);
      else if (props.length < 150) props.push(["hill", a, b, 5, 5, h, 0]);
      else continue;
      count++;
    }
  return count;
}
