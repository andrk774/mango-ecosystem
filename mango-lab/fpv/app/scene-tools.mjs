import { CatmullRomCurve3, Vector3 } from "three";
import { directPath } from "./maps.mjs";
export function curveGates(path, spacing, height = 3.5) {
  if (
    !Array.isArray(path) ||
    path.length < 2 ||
    path.length > 2000 ||
    !Number.isFinite(spacing) ||
    spacing < 8 ||
    spacing > 90
  )
    throw Error("Нарисуйте линию и задайте шаг 8–90 м");
  const line = new CatmullRomCurve3(
    path.map(([x, z]) => new Vector3(x, height, z)),
  );
  const length = line.getLength();
  if (!Number.isFinite(length) || length < spacing)
    throw Error("Линия короче шага");
  if (length / spacing >= 25) throw Error("Больше 24 ворот. Увеличьте шаг");
  const points = [],
    bearings = [];
  for (let d = spacing; d <= length + 1e-8; d += spacing) {
    const at = Math.min(1, d / length),
      t = line.getTangentAt(at);
    points.push(
      line
        .getPointAt(at)
        .toArray()
        .map((n) => +n.toFixed(4)),
    );
    bearings.push(Math.atan2(-t.x, -t.z));
  }
  return { points, bearings };
}
export function planScale(a, b, meters) {
  const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (!Number.isFinite(d) || d < 0.001 || !(meters > 0 && meters <= 150))
    throw Error("Задайте две разные точки и расстояние до 150 м");
  return meters / d;
}
export function transform(items, pivot, shift, angle) {
  const [ox, oz] = pivot,
    [dx, dz] = shift;
  if (![ox, oz, dx, dz, angle].every(Number.isFinite))
    throw Error("Нужны координаты и угол");
  const radians = (angle * Math.PI) / 180,
    c = Math.cos(radians),
    s = Math.sin(radians);
  const rows = items.map((p) => {
    const gate = typeof p[0] === "number",
      k = gate ? 0 : 1;
    const x = p[k] - ox,
      z = p[2] - oz;
    const X = ox + dx + x * c + z * s,
      Z = oz + dz + z * c - x * s;
    if (Math.max(Math.abs(X), Math.abs(Z)) > (gate ? 46 : 54))
      throw Error("Группа выходит за границы");
    return [p, k, X, Z];
  });
  for (const [p, k, x, z] of rows) {
    p[k] = x;
    p[2] = z;
    if (k === 1 && radians) {
      p[7] ??= null;
      p[8] = ((p[8] || 0) + radians) % (2 * Math.PI);
    }
  }
}
export function blocked(points, props, distance = 0, height = 0) {
  const result = [];
  points.forEach((p, i) => {
    const a = points[i - 1] || [0, 3.5, 35];
    const len = Math.hypot(p[0] - a[0], p[2] - a[2]) || 1;
    const t = Math.min(1, Math.max(0, distance / len));
    const origin = a.map((n, k) => n + (p[k] - n) * t + (k === 1 ? height : 0));
    if (directPath([p], props, 0, null, origin)) result.push(i + 1);
  });
  return result;
}
export function metadata(course) {
  const out = {};
  if (course.bearings != null) {
    if (
      !Array.isArray(course.bearings) ||
      course.bearings.length !== course.points.length ||
      !course.bearings.every((x) => x === null || Number.isFinite(x))
    )
      throw Error("Проверьте поворот ворот");
    out.bearings = course.bearings.slice();
  }
  if (course.hour != null) {
    if (!Number.isFinite(course.hour) || course.hour < 0 || course.hour >= 24)
      throw Error("Проверьте время суток");
    out.hour = course.hour;
  }
  if (course.layers != null || course.gateLayers != null) {
    if (
      !Array.isArray(course.layers) ||
      !course.layers.length ||
      course.layers.length > 16 ||
      !course.layers.every(
        (l) =>
          typeof l?.name === "string" &&
          l.name.length <= 32 &&
          l.name.trim() &&
          typeof l.locked === "boolean",
      )
    )
      throw Error("Проверьте имена слоёв");
    out.layers = course.layers.map(({ name, locked }) => ({ name, locked }));
    if (
      !Array.isArray(course.gateLayers) ||
      course.gateLayers.length !== course.points.length ||
      !course.gateLayers.every((i) => Number.isInteger(i) && out.layers[i]) ||
      course.objects?.some((p) => !out.layers[p[9] ?? 0])
    )
      throw Error("Проверьте ссылки на слои");
    out.gateLayers = course.gateLayers.slice();
  }
  if (course.tram === true) out.tram = true;
  return out;
}
export function materialList(c) {
  const unknown = "Неизвестно";
  return [
    {
      model: c.map ? "Лаутербруннен" : "Йосемити",
      author: c.map ? "Copernicus / EU-DEM · Mapzen" : "USGS · Mapzen",
      license: c.map
        ? "Copernicus data and information · EU-DEM"
        : "USGS public domain",
    },
    { model: "Ворота", author: "Mango Studio", license: unknown },
    ...(c.objects || []).map((p, i) => ({
      model: p[10]?.name || p[0] + " №" + (i + 1),
      author: p[10]?.author || (p[0] === "mesh" ? unknown : "Mango Studio"),
      license: p[10]?.license || unknown,
    })),
  ];
}
export function tramCourse(long = false) {
  const objects = [];
  for (const x of [-32, -16, 0, 16, 32]) {
    for (const dx of [-1.5, 1.5])
      objects.push(["road", x + dx, 0, 0.26, 96, 0.08, 0]);
    if (x !== 0) {
      const z = x === -32 ? 18 : x === 32 ? -15 : 0;
      objects.push(
        ["crate", x, z, 4, 17, 3, 0],
        ["bridge", x, z, 4.2, 17, 0.4, 3],
        ["wall", x, z, 4.1, 15, 0.9, 1.45],
        ["bridge", x, z, 1, 3, 1, 3.4],
      );
    }
  }
  for (const x of [-44, 44]) {
    objects.push(["block", x, -1, 6, 78, 9, 0]);
    for (let i = -3; i <= 3; i++)
      objects.push(["tower", x < 0 ? -40 : 40, i * 12, 1, 1, 13, 0]);
  }
  objects.push(
    ["bridge", 0, -32, 80, 3, 1, 10],
    ["bridge", 0, 32, 80, 3, 1, 10],
  );
  const points = [
    [0, 3.5, 20],
    [0, 4, 4],
    [0, 4, -12],
    [0, 5, -25],
  ];
  if (long)
    points.push(
      [15, 5, -37],
      [24, 4, -24],
      [24, 4, 2],
      [24, 4, 20],
      [10, 4, 31],
      [-9, 4, 31],
      [-20, 4, 20],
    );
  return {
    name: "Старый трамвайный парк · " + (long ? "длинный" : "краткий"),
    map: 0,
    tram: true,
    hour: 17,
    points,
    objects,
  };
}
