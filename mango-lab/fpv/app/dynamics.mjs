// Optional teaching models. The defaults retain the original training conditions.
export function thrustCurve(raw) {
  if (
    !raw ||
    typeof raw.source !== "string" ||
    !raw.source.trim() ||
    raw.source.length > 150 ||
    !["N", "gf"].includes(raw.unit) ||
    !Array.isArray(raw.points) ||
    raw.points.length < 2 ||
    raw.points.length > 64
  )
    throw Error("Нужны source, unit (N или gf), points из 2–64 пар.");
  const points = raw.points.map((p, i) => {
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !p.every(Number.isFinite) ||
      (!i
        ? p[0] !== 0 || p[1] !== 0
        : p[0] <= raw.points[i - 1][0] || p[1] <= raw.points[i - 1][1])
    )
      throw Error("Пары [газ в %, тяга] должны возрастать от [0,0].");
    return p.slice();
  });
  if (
    points.at(-1)[0] !== 100 ||
    peak({ points, unit: raw.unit }) < 0.1 ||
    peak({ points, unit: raw.unit }) > 14
  )
    throw Error("Конечная точка — 100%, от 0,1 до 14 Н на мотор.");
  return { source: raw.source.trim(), unit: raw.unit, points };
}
export const peak = (c) =>
  c.points.at(-1)[1] * (c.unit === "gf" ? 0.00980665 : 1);
export function response(curve, input, inverse = false) {
  if (!curve) return inverse ? Math.sqrt(input) : input ** 2;
  const x = +inverse,
    y = 1 - x,
    p = curve.points,
    end = p.at(-1),
    u = input * end[x];
  if (u <= 0) return 0;
  if (input >= 1) return 1;
  const i = p.findIndex((a) => a[x] >= u),
    a = p[i - 1],
    b = p[i];
  return (a[y] + ((b[y] - a[y]) * (u - a[x])) / (b[x] - a[x])) / end[y];
}
// Interpolate front and underside effective areas using the squared
// direction cosine between the model's up axis and the flow.
export function dragFactor(s, cosine = 0) {
  const area = (s.arm * 2) ** 2 * (s.config.guard ? 1.03 : 0.76);
  return 0.5 * s.density * area * (1 + 0.35 * cosine * cosine);
}
export function speeds(v, [wx, wz]) {
  return {
    airSpeed: Math.hypot(v.x - wx, v.y, v.z - wz),
    groundSpeed: Math.hypot(v.x, v.y, v.z),
  };
}
export function windAt(c, base, t, p, obstacles) {
  const breeze = base * Math.sin(0.77 * t) + 0.23 * base * Math.sin(3.2 * t);
  const gradient = c.shear * Math.min(1, p.y / 20);
  // Short turbulent wakes behind solid obstacles in the +X direction.
  const wake =
    c.wake &&
    obstacles.some(
      ([kind, x, z, w, d, h, y]) =>
        kind !== "road" &&
        p.x > x + w / 2 &&
        p.x < x + w / 2 + 10 &&
        Math.abs(p.z - z) < d / 2 + 1 &&
        p.y >= y &&
        p.y <= y + h + 1,
    );
  return [
    2.5 * breeze + gradient,
    wake ? breeze + 4 * Math.sin(4 * t) : breeze,
  ];
}
export function landing(c, p, v) {
  const water = c.surface === "water";
  const depth = Math.max(
    0,
    Math.min(water ? 0.5 : 0.13, (water ? 0.65 : 0.38) - p.y),
  );
  if (!depth || (!water && c.surface !== "foam")) return [0, 0, 0];
  const stiffness = water ? 42 : 190;
  return [
    depth,
    Math.max(0, depth * stiffness - 2 * Math.sqrt(stiffness) * v.y),
    water ? 4 : 0,
  ];
}
export function margin(f) {
  const speed = Math.max(0, -f.vel.y);
  const a =
    ((f.rotors.reduce((sum, r) => sum + (1 - r.damage / 100), 0) /
      f.rotors.length) *
      f.spec.thrust *
      response(f.config.curve, f.cell / 4.2) *
      Math.max(0, f.up.y)) /
      f.spec.kg -
    9.81;
  if (speed > 0 && a <= 0) return -Infinity;
  return f.pos.y - 0.25 - speed * 0.12 - (speed ? speed ** 2 / (2 * a) : 0);
}
