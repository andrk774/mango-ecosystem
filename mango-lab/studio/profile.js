// The original Studio profile keeps the 0.4 keys. Other workspaces are isolated.
const studioShell = document.body.classList.contains("studio");
const profilePrefix = (p) => "space/" + encodeURIComponent(p) + "/";
const flightKeys = [
  "custom",
  "model",
  "records",
  "selected",
  "controls",
  "visual",
  "coach",
  "diploma",
  "laps",
  "nick",
  "stage",
  "school",
  "logbook",
  "builds",
  "draft",
  "groups",
  "academy07",
  "training07",
  "reviews07",
];
const localKeys = [
  "draft",
  "previous",
  "gallery",
  "macros",
  "hidden",
  "caption",
  "dots",
  "weather",
  "blocks",
  "walls",
  "flight",
  "volume",
  "bright",
  "record",
  "recent",
  "fleet",
  "program",
  "cases",
  "revisions",
  "bin",
  "catalog",
  "desk",
  "prefs06",
  "engineering",
  "routes06",
  "levels06",
  "journal06",
  "weatherPrefs06",
  "prefs07",
  "class07",
  "events07",
  "refused07",
  "shrink07",
  "switches07",
  "sprites07",
  "labels07",
];
const storageKey = (area, key, p = profile) => {
  const prefix = "ml2." + profilePrefix(p);
  if (area === "lab") return prefix + key;
  if (area === "quick")
    return p === "Studio" ? "mango.flow.v1" : prefix + "quick";
  return (p === "Studio" ? "" : prefix) + "fpv1." + key;
};
function readShared(key, fallback) {
  try {
    if (guestStore)
      return JSON.parse(guestStore.get(key) ?? "null") ?? fallback;
    return JSON.parse(memoryStore.get(key) ?? Vault.raw(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeShared(key, value) {
  const data = JSON.stringify(value);
  try {
    if (guestStore) {
      guestStore.set(key, data);
      return true;
    }
    localStorage.setItem(key, data);
    memoryStore.delete(key);
    return true;
  } catch {
    memoryStore.set(key, data);
    toast(
      tr(
        "Недостаточно места. Скачайте копию профиля.",
        "Storage full. Export your workspace.",
      ),
    );
    return false;
  }
}
const fpvGet = (k, d) => readShared(storageKey("fpv", k), d);
const fpvSet = (k, v) => writeShared(storageKey("fpv", k), v);
function readQuick() {
  try {
    const p = readShared(storageKey("quick"), null);
    Flow.check(p);
    return p;
  } catch {
    return Flow.make();
  }
}
const customRoutes = () => {
  const tracks = fpvGet("custom", []);
  if (!Array.isArray(tracks)) return [];
  return tracks.flatMap((t) => {
    try {
      return [LabKit.validateTrack(t)];
    } catch {
      return [];
    }
  });
};
const currentModel = () =>
  LabKit.normalizeModel(fpvGet("model", LabKit.presets[0]));
function listProfiles() {
  const names = read("profiles", []);
  return Array.from(
    new Set([
      "Studio",
      profile,
      ...(Array.isArray(names)
        ? names.filter((n) => typeof n === "string" && n.length)
        : []),
    ]),
  );
}
function backupData() {
  const lab = {},
    fpv = {};
  const keys = new Set(localKeys);
  const memoryPrefix = localKey("");
  for (const k of memoryStore.keys())
    if (k.startsWith(memoryPrefix + "maze-"))
      keys.add(k.slice(memoryPrefix.length));
  try {
    const prefix = storageKey("lab", "");
    for (const k of Object.keys(localStorage))
      if (k.startsWith(prefix + "maze-")) keys.add(k.slice(prefix.length));
  } catch {}
  for (const k of keys) lab[k] = get(k, undefined);
  for (const k of flightKeys) fpv[k] = fpvGet(k, undefined);
  return {
    format: "mango-studio",
    version: 1,
    profile,
    appVersion: "/*VERSION*/",
    savedAt: Date.now(),
    lab,
    fpv,
    quick: readQuick(),
  };
}
function exportProfile() {
  download("Mango-Studio.json", JSON.stringify(backupData()));
}
function validBackup(data) {
  const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const check = (ok) => {
    if (!ok)
      throw Error(tr("Некорректная копия профиля", "Invalid workspace backup"));
  };
  check(
    data?.format === "mango-studio" &&
      data.version === 1 &&
      obj(data.lab) &&
      obj(data.fpv),
  );
  const { lab, fpv, quick } = data;
  for (const k of Object.keys(lab))
    check(
      localKeys.includes(k) || k === "maze-" || /^maze-(\d+-)*\d+$/.test(k),
    );
  for (const k of Object.keys(fpv)) check(flightKeys.includes(k));
  if (quick != null) Flow.check(quick);
  const each = (list, predicate) => {
    if (list !== undefined) check(Array.isArray(list) && list.every(predicate));
  };
  for (const k of ["draft", "previous"])
    if (lab[k] != null) check(readFlowProject(lab[k]));
  for (const k of ["gallery", "macros"]) each(lab[k], readFlowProject);
  for (const k of ["hidden", "recent"])
    each(lab[k], (s) => typeof s === "string");
  const within = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  each(lab.blocks, (n) => within(n, 0, 80) && n !== 76);
  each(lab.walls, (n) => within(n, 1, 47));
  if (lab.program !== undefined) check(validProgram(lab.program));
  if (lab.flight != null)
    check(
      typeof lab.flight === "string" && /^[0-7]{1,36000}$/.test(lab.flight),
    );
  for (const k of [
    "bright",
    "volume",
    "record",
    ...Object.keys(lab).filter((k) => k.startsWith("maze-")),
  ])
    if (lab[k] != null) check(Number.isFinite(lab[k]));
  each(
    lab.dots,
    (xy) => Array.isArray(xy) && xy.length === 2 && xy.every(Number.isFinite),
  );
  each(lab.weather, (row) => validWeatherRow(row));
  if (lab.caption != null) check(typeof lab.caption === "string");
  for (const k of ["prefs07", "class07", "refused07"])
    if (lab[k] !== undefined) check(obj(lab[k]));
  each(lab.events07, obj);
  if (lab.labels07 !== undefined)
    check(
      obj(lab.labels07) &&
        typeof lab.labels07.text === "string" &&
        lab.labels07.text.length <= 8192 &&
        typeof lab.labels07.font === "string" &&
        lab.labels07.font.length <= 4096,
    );
  if (lab.shrink07 !== undefined)
    check(
      obj(lab.shrink07) &&
        Object.entries(lab.shrink07).every(
          ([k, v]) =>
            ["PLA", "PETG", "ABS"].includes(k) &&
            Number.isFinite(v) &&
            v >= 0 &&
            v <= 5,
        ),
    );
  if (lab.switches07 !== undefined)
    check(
      Array.isArray(lab.switches07) &&
        lab.switches07.length === 2 &&
        lab.switches07.every((x) => typeof x === "string" && x.length <= 50),
    );
  each(
    lab.sprites07,
    (s) =>
      obj(s) &&
      Array.isArray(s.rows) &&
      s.rows.length === 8 &&
      s.rows.every((v) => within(v, 0, 255)) &&
      within(s.delay, 20, 2000),
  );
  if (lab.sprites07) check(lab.sprites07.length <= 16);
  Vault.checkExtra(lab, fpv, check, obj);
  each(lab.fleet, obj);
  each(fpv.custom, (t) => LabKit.validateTrack(t));
  each(fpv.records, LabKit.validRecord);
  each(fpv.laps, (t) => Number.isFinite(t) && t >= 0.8 && t <= 3600);
  if (fpv.stage !== undefined)
    check(within(fpv.stage, 0, LabKit.courses.length));
  if (fpv.selected !== undefined)
    check(
      within(
        fpv.selected,
        0,
        LabKit.courses.length + (fpv.custom?.length ?? 0) - 1,
      ),
    );
  if (fpv.coach !== undefined) check(typeof fpv.coach === "boolean");
  if (fpv.school != null)
    for (const [index, t] of Object.entries(fpv.school)) {
      check(
        Object.hasOwn(LabKit.lessons, index) &&
          index !== "length" &&
          Number.isFinite(t) &&
          t > 0 &&
          t <= 300,
      );
    }
  for (const k of ["model", "visual", "controls", "school"])
    if (fpv[k] != null) check(obj(fpv[k]));
  for (const k of ["nick", "diploma"])
    if (fpv[k] != null) check(typeof fpv[k] === "string");
  return data;
}
function restoreWorkspace(raw) {
  if (guestStore)
    throw Error(tr("Завершите гостевой сеанс", "Exit guest mode first"));
  const { lab, fpv, quick } = validBackup(JSON.parse(raw));
  const profiles = listProfiles();
  const base = tr("Импорт", "Import");
  let index = 1,
    name;
  // Never reuse a namespace, including one left behind by an interrupted import.
  const existing = Object.keys(localStorage);
  do {
    name = base + " " + index++;
  } while (
    profiles.includes(name) ||
    existing.some((k) => k.startsWith(storageKey("lab", "", name)))
  );
  const changes = new Map();
  for (const [area, values] of Object.entries({ lab, fpv, quick: { quick } }))
    for (const [key, value] of Object.entries(values))
      if (value !== undefined)
        changes.set(
          storageKey(area, key, name),
          JSON.stringify(
            key === "journal06" ? Recovery07.compact(value) : value,
          ),
        );
  changes.set("ml2.profiles", JSON.stringify([...profiles, name]));
  changes.set("ml2.active", JSON.stringify(name));
  const old = [];
  try {
    for (const [key, value] of changes) {
      const before = localStorage.getItem(key);
      localStorage.setItem(key, value);
      old.push([key, before]);
    }
  } catch {
    for (const [k, v] of old.reverse()) {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
    throw Error(
      tr(
        "Не хватает места для копии. Предыдущий профиль сохранён.",
        "Not enough space. Your previous profile is unchanged.",
      ),
    );
  }
  for (const k of changes.keys()) memoryStore.delete(k);
  Vault.stopSchedule();
  profile = name;
  project = readQuick();
  prefs();
  if (location.hash === "#Home") route();
  else location.hash = "Home";
}
