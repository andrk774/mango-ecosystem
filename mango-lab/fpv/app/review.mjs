import { reportTrace, limited, subtitles } from "./recording.mjs";
import { Vector3, CatmullRomCurve3 } from "three";
import { start, clamp, fmt, lessons, sample } from "./course.mjs";
import { $, all, download, escape, write, panel, close, note } from "./ui.mjs";
import { rows } from "./bench.mjs";

export function median(values) {
  if (!values.length) return null;
  const a = [...values].sort((a, b) => a - b),
    m = Math.floor(a.length / 2);
  return (a[m] + a[Math.ceil(a.length / 2) - 1]) / 2;
}
const pos = (f) => new Vector3(f[1], f[2], f[3]);
const turn = (a, b) =>
  2 *
  Math.acos(
    Math.min(
      1,
      Math.abs(a.slice(4, 8).reduce((sum, v, i) => sum + v * b[4 + i], 0)),
    ),
  );
export function breakdown(r) {
  const { frames, course } = r;
  const points = [course.origin || start, ...course.points].map(
    (p) => new Vector3(...p),
  );
  const line =
    points.length > 1
      ? new CatmullRomCurve3(points).getPoints(18 * (points.length - 1))
      : [];
  const errors = course.points.map(() => [0, 0]),
    seconds = [0, 0, 0, 0];
  let unstable,
    voltageDrop = 0;
  for (const [i, f] of frames.entries()) {
    if (f[10] < errors.length) {
      const j = 18 * f[10],
        p = pos(f);
      let d = Infinity;
      for (let k = j; k < j + 18; k++) {
        const a = line[k],
          v = line[k + 1].clone().sub(a);
        const t = clamp(
          p.clone().sub(a).dot(v) / Math.max(1e-9, v.lengthSq()),
          0,
          1,
        );
        d = Math.min(d, v.multiplyScalar(t).add(a).distanceTo(p));
      }
      errors[f[10]][0] += d;
      errors[f[10]][1]++;
    }
    if (!i) continue;
    const prev = frames[i - 1],
      dt = f[0] - prev[0],
      a = f[8] - prev[8];
    seconds[
      turn(f, prev) > dt * 0.6 ? 1 : a > 0.3 * dt ? 0 : a < -0.3 * dt ? 2 : 3
    ] += dt;
    if (
      unstable == null &&
      (1 - 2 * (f[4] ** 2 + f[6] ** 2) < 0.55 || turn(f, prev) > dt * 4)
    )
      unstable = i;
    if ((r.data?.[i]?.[6] || 0) > (r.data?.[voltageDrop]?.[6] || 0))
      voltageDrop = i;
  }
  return {
    seconds,
    unstable,
    voltageDrop,
    errors: errors.map(([sum, n]) => (n ? sum / n : null)),
  };
}
export function metrics(f, sticks) {
  return [
    ...sticks,
    f.config.cells * f.cell,
    f.current,
    f.sag,
    ...f.rotors.map((r) => r.thrust),
  ].map((n) => Math.round(n * 1000) / 1000);
}
export function csv(r) {
  const data = r.data || [];
  const names = [
    "time_s",
    "x_m",
    "y_m",
    "z_m",
    "qx",
    "qy",
    "qz",
    "qw",
    "speed_m_s",
    "charge_fraction",
    "gate",
  ];
  if (data.length)
    names.push(
      "yaw",
      "throttle",
      "roll",
      "pitch",
      "voltage_V",
      "current_A",
      "sag_V",
      ...Array.from(
        { length: r.config.rotors },
        (_, i) => "rotor_" + (i + 1) + "_N",
      ),
    );
  return [
    names.join(","),
    ...r.frames.map((f, i) => [...f, ...(data[i] || [])].join(",")),
  ].join("\r\n");
}
const colors = [
  "#83e7cb",
  "#ff895a",
  "#bca5ff",
  "#ffd36b",
  "#60aee9",
  "#fd7db3",
  "#98ee65",
  "#e8f5fa",
];
function graph(data, keys, focus) {
  const points = data.filter(
    (_, i) => i % Math.ceil(data.length / 300) === 0 || i === focus,
  );
  const range = keys.flatMap((k) => points.map((p) => p[k]));
  const min = Math.min(...range),
    max = Math.max(...range);
  const lines = keys
    .map(
      (key, i) =>
        `<polyline fill="none" stroke="${colors[i]}" stroke-width="1.6" points="${points.map((row, i) => [(i * 336) / Math.max(1, points.length - 1), 80 - ((row[key] - min) * 70) / (max - min || 1)].join(",")).join(" ")}"/>`,
    )
    .join("");
  return `<svg viewBox="-4 0 344 86" role="img" aria-label="Минимум ${min}, максимум ${max}">${lines}${focus == null ? "" : `<path stroke="#fff" stroke-dasharray="2 4" d="M${(336 * focus) / Math.max(1, data.length - 1)} 4V84"/>`}</svg><small>${min.toFixed(2)} – ${max.toFixed(2)}</small>`;
}
export function lessonFor(reason) {
  return /Удар|касани/.test(reason)
    ? 4
    : /границ|первым/.test(reason)
      ? 2
      : /батар|напряж|высот/i.test(reason)
        ? 3
        : 1;
}
export function report(r) {
  const { seconds, errors, unstable, voltageDrop } = breakdown(r);
  const i = unstable ?? r.frames.length - 1;
  const recent = rows("logbook")
    .filter(
      (item) =>
        item.skill === r.skill &&
        item.stamp !== r.stamp &&
        Number.isFinite(item.time),
    )
    .slice(0, 10);
  const middle = median(recent.map((v) => v.time));
  return (
    reportTrace(r) +
    `<details class="study"><summary>Разбор · траектория и тяга</summary>
  ${middle == null ? "" : `<p>Медиана последних ${recent.length} попыток · ${fmt(middle)}. Разница ${(r.time - middle).toFixed(2)} с, включая сходы.</p>`}
  <p>${["Разгон", "Разворот", "Торможение", "Ровный ход"].map((name, i) => name + " " + seconds[i].toFixed(1) + " с").join(" · ")}</p>
  ${errors.length ? "<p>Среднее отклонение от пунктира, м</p>" + errors.map((v, i) => (v == null ? "" : `<div class="row">№${i + 1}<meter min="0" max="8" value="${v}"></meter>${v.toFixed(2)}</div>`)).join("") : ""}
  ${
    r.data?.length
      ? `<h3>Тяга роторов, Н</h3>
  <p>${unstable == null ? "Последний кадр" : "Потеря устойчивости по наклону или скорости вращения"} · ${fmt(r.frames[i][0])}</p>
  ${graph(
    r.data,
    r.data[i].slice(7).map((_, j) => j + 7),
    i,
  )}
  <div>${r.data[i]
    .slice(7)
    .map(
      (v, i) => `<b style="color:${colors[i]}">№${i + 1} ${v.toFixed(2)} </b>`,
    )
    .join("")}</div>
  <h3>Напряжение под нагрузкой, В</h3>
  ${graph(r.data, [4], voltageDrop)}
  <p>Пик просадки ${r.data[voltageDrop][6]} В при ${r.data[voltageDrop][5]} А. После пика напряжение выросло максимум на ${(Math.max(...r.data.slice(voltageDrop).map((d) => d[4])) - r.data[voltageDrop][4]).toFixed(2)} В.</p>`
      : ""
  }
  </details>`
  );
}
export function progressChart() {
  const data = rows("logbook").filter(
    (r) =>
      typeof r.skill === "string" &&
      Number.isFinite(r.smooth) &&
      Number.isFinite(r.time),
  );
  const misses = new Map();
  for (const r of data.slice(0, 12)) {
    if (!r.win && typeof r.issue === "string")
      misses.set(r.issue, (misses.get(r.issue) || 0) + 1);
  }
  const top = [...misses].sort((a, b) => b[1] - a[1])[0];
  const idx = top && lessonFor(top[0]);
  return (
    (top?.[1] >= 2
      ? `<p>${escape(top[0])} · повторилось ${top[1]} раз.</p><button data-lesson="${idx}">Отработать · ${lessons[idx][0]}</button>`
      : "") +
    (data.length
      ? `<details class="study"><summary>Динамика навыков</summary><small>Плавность, % · до 12 попыток по порядку</small>${[
          ...new Set(data.map((r) => r.skill)),
        ]
          .map((key) => {
            const list = data
              .filter((v) => v.skill === key)
              .slice(0, 12)
              .reverse();
            return `<h3>${escape(key)} · ${list.filter((r) => r.win).length}/${list.length} зачтено</h3>${
              list.length === 1
                ? list[0].smooth + "%"
                : graph(
                    list.map((r) => [r.smooth]),
                    [0],
                  )
            }`;
          })
          .join("")}</details>`
      : "")
  );
}
export function timeline(r, t, other) {
  const i = Math.min(r.frames.length - 1, Math.max(0, Math.round(t * 20)));
  const values = r.data?.[i]?.slice(0, 4);
  const txt = r.marks?.find((m) => m.at <= t && m.at > t - 1.4);
  const mask = r.limits?.find(([a, b]) => a <= t && t < b)?.[2];
  const bad = r.gaps?.some(([a, b]) => a <= t && t < b);
  const jerk = r.jerks?.some((at) => at <= t && at > t - 0.18);
  $("#axesOverlay").hidden =
    !values && !txt && !other && !mask && !bad && !jerk;
  $("#axesOverlay").textContent = [
    values
      ?.map(
        (v, i) =>
          ["Курс", "Газ", "Крен", "Тангаж"][i] + " " + Math.round(v * 100),
      )
      .join(" · "),
    txt?.text,
    mask ? "Насыщение · " + limited(mask) : null,
    bad ? "Пропущены шаги · результат недостоверен" : null,
    jerk ? "Рывок камеры" : null,
    other ? "Соперник · " + other.course.name : null,
  ]
    .filter(Boolean)
    .join("\n");
}
export function raceGhost(r, t, other) {
  if (!other) return null;
  const s = t - r.splits[0] + other.splits[0];
  return s < 0 || s > other.time ? null : sample(other.frames, s, other.splits);
}
export function topClips(records) {
  const seen = new Set();
  return records
    .flatMap((r) => {
      if (!r.win || !r.splits.length) return [];
      const chunks = r.splits.map((stop, i) => ({
        r,
        start: r.splits[i - 1] || 0,
        stop,
      }));
      return chunks
        .sort((a, b) => a.stop - a.start - (b.stop - b.start))
        .slice(0, 1);
    })
    .sort((a, b) => a.stop - a.start - (b.stop - b.start))
    .filter((e) => {
      if (seen.has(e.r)) return false;
      seen.add(e.r);
      e.start = Math.max(e.start, e.stop - 6);
      return true;
    })
    .slice(0, 5);
}
export function replayTools(r, replay, t, records, jump) {
  const candidates = records.filter(
    (v) =>
      v !== r &&
      v.splits.length &&
      r.splits.length &&
      JSON.stringify(v.course) === JSON.stringify(r.course),
  );
  let recording, stream, player;
  const marks = r.marks || [];
  const done = () => {
    close();
    jump(t);
  };
  panel(
    "Разбор повтора",
    `
    <p>${escape(r.course.name)} · ${fmt(t)} / ${fmt(r.time)}</p>
    <small>По записанным положениям · ${escape(r.engine || "архив до 0.7 · точная версия неизвестна")}</small>
    ${r.score ? "<p>" + escape(r.score) + "</p>" : ""}
    ${r.issue ? `<p class="alert">${escape(r.issue)} · ${fmt(r.time)}</p><button data-lesson="${lessonFor(r.issue)}">Отработать · ${lessons[lessonFor(r.issue)][0]}</button>` : ""}
    ${report(r)}
    <label>Остановки при касании<input id="contactStop" type="checkbox" ${replay.contacts ? "checked" : ""}></label>
    ${candidates.length ? `<label>Синхронно от первых ворот<select id="second"><option value="-1">Без соперника</option>${candidates.map((v, i) => `<option value="${i}" ${v === replay.other ? "selected" : ""}>${fmt(v.time)} · ${escape(v.config.name)}</option>`).join("")}</select></label>` : ""}
    <label>С начала, с<input type="number" id="fromSec" min="0" step="0.05" value="${t.toFixed(2)}"></label>
    <label>До, с<input type="number" id="toSec" max="${r.time}" step="0.05" value="${r.time}"></label>
    <div class="rack"><button id="clip">Фрагмент WebM</button><button id="csv">Телеметрия CSV</button><button id="vtt">Субтитры WebVTT</button></div>
    <h3>Пометки инструктора</h3>
    <div class="rack"><input id="tagTitle" maxlength="100" placeholder="Что повторить"><button id="bookmark">Закладка</button><button id="voice">Голос · 6 с</button></div>
    <p id="recState"></p>
    <div id="tags"></div>
    <button id="reviewBack" class="orange">К повтору</button>`,
    () => {
      stream?.getTracks().forEach((t) => t.stop());
      player?.pause();
    },
    done,
  );
  $("#reviewBack").onclick = done;
  $("#contactStop").onchange = (e) => (replay.contacts = e.target.checked);
  if ($("#second"))
    $("#second").onchange = (e) => (replay.other = candidates[+e.target.value]);
  $("#csv").onclick = () => download("Mango-flight.csv", csv(r));
  $("#vtt").onclick = () => {
    try {
      download(
        "Mango-flight.vtt",
        subtitles(r, +$("#fromSec").value, +$("#toSec").value),
      );
    } catch (e) {
      $("#recState").textContent = e.message;
    }
  };
  $("#clip").onclick = () => {
    const a = +$("#fromSec").value,
      b = +$("#toSec").value;
    if (!(a >= 0 && a < b && b <= r.time))
      return ($("#recState").textContent =
        "Проверьте начало и конец фрагмента.");
    replay.stop = b;
    replay.contacts = false;
    close();
    jump(a, true);
    $("#movie").click();
  };
  const box = $("#tags");
  const update = () => {
    box.innerHTML = marks
      .map(
        (m, i) =>
          `<div class="rack"><button data-at="${i}">${fmt(m.at)} · ${escape(m.text)}</button>${m.audio ? `<button data-audio="${i}">Слушать</button>` : ""}<button data-forget="${i}">×</button></div>`,
      )
      .join("");
    for (const b of all("[data-at]"))
      b.onclick = () => {
        close();
        jump(marks[b.dataset.at].at);
      };
    for (const b of all("[data-forget]"))
      b.onclick = () => {
        marks.splice(+b.dataset.forget, 1);
        persist();
      };
    for (const b of all("[data-audio]"))
      b.onclick = () => {
        player?.pause();
        player = new Audio(marks[b.dataset.audio].audio);
        player.play().catch(() => note("Нет аудио"));
      };
  };
  function persist() {
    r.marks = marks;
    write("records", records);
    update();
  }
  function add(audio) {
    if (marks.length >= 30)
      return ($("#recState").textContent = "Лимит 30 заметок.");
    marks.push({
      at: t,
      text: $("#tagTitle").value.trim() || (audio ? "Комментарий" : "Метка"),
      audio,
    });
    marks.sort((a, b) => a.at - b.at);
    $("#tagTitle").value = "";
    persist();
  }
  $("#bookmark").onclick = () => add();
  $("#voice").onclick = async () => {
    const out = $("#recState"),
      btn = $("#voice");
    if (!records.includes(r) || marks.filter((m) => m.audio).length >= 4)
      return (out.textContent =
        "Доступно до четырёх заметок в сохранённом повторе.");
    try {
      btn.disabled = true;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!out.isConnected) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      recording = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      recording.ondataavailable = (e) => {
        stream.getTracks().forEach((t) => t.stop());
        btn.disabled = false;
        if (!out.isConnected) return;
        if (!e.data.size || e.data.size > 80000)
          return (out.textContent = "Слишком большая запись или нет данных");
        const reader = new FileReader();
        reader.onload = () => {
          if (out.isConnected) {
            out.textContent = "";
            add(reader.result);
          }
        };
        reader.readAsDataURL(e.data);
      };
      recording.start();
      out.textContent = "Идёт локальная запись, 6 секунд…";
      setTimeout(() => {
        if (recording.state === "recording") recording.stop();
      }, 6000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      out.textContent = "Микрофон или аудиозапись недоступны.";
      btn.disabled = false;
    }
  };
  update();
}
