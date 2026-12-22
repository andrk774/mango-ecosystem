// Personal best is chosen by elapsed time, irrespective of insertion order.
const stable = (value) =>
  Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, stable(value[k])]),
        )
      : value;
export function courseKey({ course, config, mode, wind, lesson, task }) {
  const { prices, charge, wear, damage, ...frame } = config;
  return JSON.stringify(stable([course, frame, mode, wind, lesson, task]));
}
export function bestFor(records, s) {
  if (s.task === "free") return null;
  const key = courseKey(s);
  return records.reduce(
    (a, r) =>
      r.win && courseKey(r) === key && (!a || r.time < a.time) ? r : a,
    null,
  );
}
export function keepRecent(records, result) {
  const next = [result, ...records],
    best = new Map();
  for (const r of next) {
    if (!r.win || r.task === "free") continue;
    const key = courseKey(r),
      old = best.get(key);
    if (!old || r.time < old.time) best.set(key, r);
  }
  const saved = [
    result,
    ...[...best.values()].filter((r) => r !== result),
  ].slice(0, 9);
  while (saved.length > 1 && JSON.stringify(saved).length > 2100000)
    saved.pop();
  return saved;
}
export function validRecord(r) {
  return (
    r &&
    r.course &&
    Array.isArray(r.course.points) &&
    r.course.points.length <= 24 &&
    r.course.points.every(
      (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite),
    ) &&
    [0, 1].includes(r.course.map) &&
    typeof r.course.name === "string" &&
    r.config &&
    Number.isFinite(r.time) &&
    r.time >= 0 &&
    r.time <= 302 &&
    ["angle", "assist", "acro"].includes(r.mode) &&
    Array.isArray(r.splits) &&
    r.splits.every(Number.isFinite) &&
    Array.isArray(r.frames) &&
    r.frames.length > 0 &&
    r.frames.length < 12000 &&
    r.frames.every(
      (f, i) =>
        Array.isArray(f) &&
        f.length === 11 &&
        f.every(Number.isFinite) &&
        Number.isInteger(f[10]) &&
        f[10] >= 0 &&
        f[10] <= r.course.points.length &&
        (!i || f[0] >= r.frames[i - 1][0]),
    )
  );
}
