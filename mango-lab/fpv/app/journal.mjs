import { validateTrack } from "./course.mjs";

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
export function courseKey({
  course,
  config,
  mode,
  wind,
  lesson,
  task,
  rubric,
  independent,
  camera,
}) {
  const { prices, charge, wear, damage, ...frame } = config;
  return JSON.stringify(
    stable([
      course,
      frame,
      mode,
      wind,
      lesson,
      task,
      rubric,
      !!independent,
      camera?.delay || 0,
      camera?.drop || 0,
    ]),
  );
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
// Older saves may contain an incomplete replay. Skip just that entry.
function validCourse(course, task) {
  if (!Array.isArray(course?.points) || course.points.length > 24) return false;
  try {
    const { points, lapLength, origin } = course;
    if (
      origin &&
      (task !== "checkpoint" ||
        !Array.isArray(origin) ||
        origin.length !== 3 ||
        !origin.every(Number.isFinite))
    )
      return false;
    if (lapLength !== undefined) {
      if (
        task !== "endurance" ||
        !Number.isInteger(lapLength) ||
        lapLength < 2 ||
        points.length !== 2 * lapLength
      )
        return false;
      const lap = points.slice(0, lapLength);
      if (JSON.stringify(lap) !== JSON.stringify(points.slice(lapLength)))
        return false;
      validateTrack({
        ...course,
        points: lap,
        bearings: course.bearings?.slice(0, lapLength),
        gateLayers: course.gateLayers?.slice(0, lapLength),
      });
    } else validateTrack(course, { allowEmpty: true });
    return true;
  } catch {
    return false;
  }
}
export function validRecord(r) {
  if (
    !r ||
    typeof r.win !== "boolean" ||
    !validCourse(r.course, r.task) ||
    !r.config ||
    typeof r.config !== "object" ||
    !Number.isFinite(r.time) ||
    r.time < 0 ||
    r.time > 302 ||
    !["angle", "assist", "acro"].includes(r.mode) ||
    !Array.isArray(r.splits) ||
    !Array.isArray(r.frames) ||
    !r.frames.length ||
    r.frames.length >= 12000
  )
    return false;
  if (
    r.data != null &&
    (!Array.isArray(r.data) ||
      r.data.length !== r.frames.length ||
      r.data.some(
        (a) =>
          !Array.isArray(a) ||
          a.length < 11 ||
          a.length > 15 ||
          !a.every(Number.isFinite),
      ))
  )
    return false;
  if (
    r.contacts != null &&
    (!Array.isArray(r.contacts) ||
      r.contacts.some(
        (t) => !Number.isFinite(t) || t < 0 || t > r.time + 0.00001,
      ))
  )
    return false;
  if (
    r.marks != null &&
    (!Array.isArray(r.marks) ||
      r.marks.length > 30 ||
      r.marks.some(
        (m) =>
          !Number.isFinite(m?.at) ||
          m.at < 0 ||
          m.at > r.time ||
          typeof m.text !== "string" ||
          m.text.length > 100 ||
          (m.audio != null &&
            (typeof m.audio !== "string" ||
              m.audio.length > 110000 ||
              !/^data:audio\/[^,]+;base64,/.test(m.audio))),
      ))
  )
    return false;
  for (const key of ["limits", "gaps"]) {
    const list = r[key];
    if (
      list != null &&
      (!Array.isArray(list) ||
        list.length > 37000 ||
        list.some(
          (v) =>
            !Array.isArray(v) ||
            v.length !== 3 ||
            !v.every(Number.isFinite) ||
            v[1] < v[0] ||
            !Number.isSafeInteger(v[2]),
        ))
    )
      return false;
  }
  if (
    r.jerks != null &&
    (!Array.isArray(r.jerks) ||
      r.jerks.length > 1300 ||
      !r.jerks.every(Number.isFinite))
  )
    return false;
  if (
    r.perf != null &&
    ["draws", "events"].some(
      (k) =>
        r.perf[k] != null &&
        (!Array.isArray(r.perf[k]) ||
          r.perf[k].length !== 3 ||
          !r.perf[k].every(Number.isFinite)),
    )
  )
    return false;
  if (r.issue != null && typeof r.issue !== "string") return false;
  const n = r.course.points.length;
  // Frame timestamps are rounded to five decimal places when recording.
  return (
    r.splits.length <= n &&
    (!r.win || r.splits.length === n) &&
    r.splits.every(
      (t, i) => Number.isFinite(t) && t > (r.splits[i - 1] ?? 0) && t <= r.time,
    ) &&
    r.frames.every(
      (f, i) =>
        Array.isArray(f) &&
        f.length === 11 &&
        f.every(Number.isFinite) &&
        Number.isInteger(f[10]) &&
        f[10] <= n &&
        (i
          ? f[0] >= r.frames[i - 1][0] && f[10] >= r.frames[i - 1][10]
          : f[0] === 0 && f[10] === 0),
    ) &&
    Math.abs(r.frames.at(-1)[0] - r.time) < 1e-5 &&
    r.frames.at(-1)[10] === r.splits.length
  );
}
