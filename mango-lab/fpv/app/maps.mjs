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
    if (p[0] !== "mesh") return p.slice(0, 7);
    if (
      !Array.isArray(p[7]) ||
      p[7].length < 9 ||
      p[7].length % 9 ||
      !p[7].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) ||
      (coords += p[7].length) > 36000
    )
      throw Error("Слишком сложная 3D-модель");
    return p.slice(0, 8);
  });
}
export function directPath(points, props = [], radius = 0.26, onHit) {
  let a = [0, 3.5, 35];
  for (const [i, b] of points.entries()) {
    for (const [kind, x, z, w, d, h, y] of props) {
      if (kind === "road") continue;
      let min = 0,
        max = 1;
      for (const [j, center, extent] of [
        [0, x, w / 2],
        [1, y + h / 2, h / 2],
        [2, z, d / 2],
      ]) {
        const delta = b[j] - a[j],
          r = extent + radius;
        if (Math.abs(delta) < 1e-7) {
          if (Math.abs(a[j] - center) > r) max = -1;
          continue;
        }
        const u = (center - r - a[j]) / delta,
          v = (center + r - a[j]) / delta;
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
