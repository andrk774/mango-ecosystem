function enhanceRetro(retro, draw) {
  const container = qs("aside");
  const gentle = !!get("prefs07", {}).gentle;
  const renderKeys = (k) => k | (gentle ? 8 : 0);
  container.insertAdjacentHTML(
    "afterbegin",
    `<section class="info"><p>${gentle ? tr("Щадящий режим · без мигания при ударе", "Gentle mode · no collision flashes") : tr("При ударе корабль мигает. Щадящий режим можно включить в настройках.", "The ship blinks on impact. Use gentle mode in settings to disable flashing.")}</p><h2>${tr("Мои игры", "My games")}</h2>
 <div class="wrap">${button("gridGame", tr("Маяки", "Beacons"), "primary") + button("resume", tr("Продолжить рейс", "Resume flight"))}</div>
 <div class="pair"><span id="record"></span><span id="gamepad">Gamepad —</span></div>
 <label>${tr("Звук", "Sound")} <input id="vol" type="range" min="0" max="100" value="${get("volume", 0)}"></label>
 <label>${tr("Яркость", "Brightness")} <input id="light" type="range" min="30" max="100" value="${get("bright", 100)}"></label>
 <label>${tr("Темп тренировки", "Practice speed")} <select id="practice"><option value="1">100%</option><option value="2">50%</option><option value="4">25%</option></select></label>
 <p id="battery"></p>
 <div class="experiment"><details><summary>${tr("Сверка кадров с P4", "Compare frames on P4")}</summary>
 <p>${tr("Экспортируйте запись кнопок как проверочную main.c для отдельной копии Retro. Импортируйте журнал P4 с контрольными суммами кадров.", "Export the input recording as a test main.c for a separate Retro copy. Import the P4 frame checksum log.")}</p>
 ${button("p4Test", "main.c")}<input type="file" id="p4Log" accept=".txt,.log"><output id="p4Result"></output></details></div></section>`,
  );
  const volume = qs("#vol"),
    light = qs("#light"),
    best = qs("#record"),
    pad = qs("#gamepad"),
    battery = qs("#battery");
  let topScore = get("record", 0),
    context,
    previous = 0,
    ticks = 0,
    input = [],
    prevKey = false;
  const refresh = () => (best.textContent = tr("Рекорд ", "Best ") + topScore);
  refresh();
  light.oninput = () => {
    qs("#orbit").style.filter = "brightness(" + light.value + "%)";
    save("bright", +light.value);
  };
  qs("#orbit").style.filter = "brightness(" + light.value + "%)";
  volume.oninput = () => {
    save("volume", +volume.value);
    tone(523);
  };
  function tone(f) {
    if (!+volume.value || !window.AudioContext) return;
    context ??= new AudioContext();
    const osc = context.createOscillator(),
      gain = context.createGain();
    gain.gain.value = +volume.value / 1800;
    osc.frequency.value = f;
    osc.connect(gain).connect(context.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.13);
    osc.stop(context.currentTime + 0.14);
  }
  let bat;
  const percent = () =>
    (battery.textContent =
      "PC · " +
      Math.round(bat.level * 100) +
      "% " +
      (bat.charging ? "⚡" : ""));
  navigator
    .getBattery?.()
    .then((x) => {
      if (!battery.isConnected) return;
      bat = x;
      percent();
      bat.onlevelchange = bat.onchargingchange = percent;
    })
    .catch(() => {});
  let saved = get("flight", null);
  const resume = qs("#resume");
  resume.disabled = !saved;
  bind("#resume", () => {
    if (typeof saved !== "string" || !/^[0-7]{1,36000}$/.test(saved)) return;
    // Replay deterministic inputs, never write user data into WASM memory.
    const engine = retro();
    input = [];
    for (const c of saved) {
      engine.tick(renderKeys(+c));
      input.push(+c);
    }
    if (engine.mode() === 1) {
      engine.tick(4);
      engine.tick(0);
      input.push(4, 0);
    }
    draw();
  });
  function checkpoint() {
    if (!input.length) return;
    saved = input.length <= 36000 ? input.join("") : null;
    save("flight", saved);
    resume.disabled = !saved;
  }
  let timing = 0,
    trial = "",
    practice = false;
  const tempo = qs("#practice");
  bind("#p4Test", () => {
    trial = input.join("");
    if (!trial || trial.length > 36000)
      return toast(
        tr("Сначала запишите до 36000 шагов", "First record 1–36000 steps"),
      );
    download("main.c", testFlightC(trial));
    qs("#p4Result").textContent = "WASM · " + trial.length;
  });
  qs("#p4Log").onchange = async (e) => {
    const result = qs("#p4Result");
    const file = e.target.files[0],
      sequence = trial;
    try {
      if (!file || file.size > 1800000 || !sequence)
        throw Error("main.c → LOG ≤ 1.8 MB");
      const log = await file.text();
      if (!result.isConnected || trial !== sequence) return;
      const frames = [...log.matchAll(/^FRAME (\d+) (\d+) (\d+)\r?$/gm)];
      if (frames.length !== sequence.length)
        throw Error("P4 " + frames.length + " ≠ " + sequence.length);
      const engine = new WebAssembly.Instance(
        new WebAssembly.Module(
          Uint8Array.from(atob(wasm), (c) => c.charCodeAt(0)),
        ),
      ).exports;
      engine.tick(0);
      for (const [i, [, at, key, value]] of frames.entries()) {
        engine.tick(+sequence[i]);
        if (+at !== i || key !== sequence[i] || +value !== frameSum(engine))
          throw Error("P4 ≠ WASM · #" + i);
      }
      result.textContent = "✓ P4 = WASM · " + frames.length;
    } catch (err) {
      result.textContent = err.message;
    }
  };
  for (const [id, label, open] of [
    ["sprite07", tr("Спрайты и звук", "Sprites and audio"), Retro07.editor],
    ["post07", tr("Почтовые пути", "Postal routes"), Retro07.post],
  ]) {
    qs("#gridGame").insertAdjacentHTML("afterend", button(id, label));
    bind("#" + id, () => {
      if (retro(false).mode() === 1) qs("#play").click();
      open();
    });
  }
  bind("#gridGame", () => {
    if (retro(false).mode() === 1) qs("#play").click();
    beacons();
  });
  return {
    tick(engine, k) {
      if (
        engine.mode() === 1 &&
        !(k & 4) &&
        !(input.at(-1) & 4) &&
        ++timing % +tempo.value
      )
        return;
      if ((engine.mode() === 0 || engine.mode() === 3) && k & 4) {
        input = [];
        practice = false;
      }
      if (tempo.value !== "1") practice = true;
      const released = !(k & 4) && !!(input.at(-1) & 4);
      if (k & 4 || engine.mode() === 1 || released) {
        if (input.length <= 36000) input.push(k);
      }
      engine.tick(renderKeys(k));
      // Include the key-up tick so the next press can resume a restored game.
      if (released && engine.mode() === 2) checkpoint();
      if (engine.mode() === 1) {
        ticks++;
        if (engine.points() !== previous) {
          previous = engine.points();
          tone(880);
        } else if (!(ticks % 18))
          tone([220, 330, 440, 494, 392, 330, 294, 330][(ticks / 18) % 8]);
        if (ticks % 150 === 0) checkpoint();
      }
      if (!practice && engine.points() > topScore) {
        topScore = engine.points();
        save("record", topScore);
        refresh();
      }
    },
    poll() {
      if (qs("#modal").open) return 0;
      const g = navigator.getGamepads?.()?.[0];
      const a = !!(g?.buttons[0]?.pressed || g?.buttons[9]?.pressed);
      const k =
        (g?.axes[0] < -0.4 || g?.buttons[14]?.pressed ? 1 : 0) |
        (g?.axes[0] > 0.4 || g?.buttons[15]?.pressed ? 2 : 0) |
        (a && !prevKey ? 4 : 0);
      prevKey = a;
      const text = g ? "Gamepad ●" : "Gamepad —";
      if (pad.textContent !== text) pad.textContent = text;
      return k;
    },
    close() {
      checkpoint();
      context?.close();
      if (bat) bat.onlevelchange = bat.onchargingchange = null;
    },
  };
}
function beacons() {
  let walls = new Set(get("walls", [3, 9, 10, 16, 23, 24, 25, 32, 38, 39, 40])),
    pos = 0,
    steps = 0,
    edit = false;
  popup(
    tr("Маяки", "Beacons"),
    `<p>${tr("Доберитесь до звезды за меньшее число ходов. В редакторе нажимайте на клетки, чтобы менять стены.", "Reach the star in fewer moves. Click tiles in edit mode to toggle walls.")}</p><div id="maze"></div><div class="wrap">${button("editMap", tr("Редактор", "Edit")) + button("restartMap", tr("Заново", "Restart")) + button("levelFile", "JSON")}</div><p id="mazeScore"></p>`,
  );
  const adjacent = (a, b) =>
    Math.abs((a % 7) - (b % 7)) +
      Math.abs(Math.floor(a / 7) - Math.floor(b / 7)) ===
    1;
  qs("#mazeScore").insertAdjacentHTML(
    "afterend",
    `<div class="experiment"><details><summary>${tr("Уровни и импорт", "Levels and import")}</summary>
  <input maxlength="40" id="levelName" placeholder="${tr("Название", "Name")}">
  ${button("saveLevel", tr("Сохранить уровень", "Save level"))}
  <select id="levels" aria-label="Levels"></select>${button("loadLevel", tr("Открыть", "Load"))}
  <input type="file" id="levelImport" accept=".json"><canvas width="140" height="140" id="levelPreview"></canvas>
  ${button("useLevel", tr("Применить", "Apply"))}<output id="levelResult"></output>
  </details>
  <label>${tr("Номер карты", "Seed")}<input id="mazeSeed" type="number" value="17"></label>
  <label>${tr("Длина решения", "Solution length")}<select id="mazeLength"><option>12–14</option><option>16–18</option><option>20–22</option><option>24–24</option></select></label>
  ${button("mazeGenerate", tr("Создать вместо текущей", "Replace with generated map"))}
  <p>${tr("В Robot откройте «Карта Retro», чтобы проехать по сохранённому лабиринту.", "Open Retro map in Robot to drive the saved maze.")}</p></div>`,
  );
  const possible = () => !!mazeSteps([...walls]);
  const levels = get("levels06", []).filter(
    (r) => r?.name && validMaze(r.walls),
  );
  const list = qs("#levels"),
    apply = qs("#useLevel");
  function show() {
    list.replaceChildren(
      ...levels.map(
        (r, i) => new Option(r.name + " · " + mazeSteps(r.walls), i),
      ),
    );
  }
  function use(v) {
    pos = steps = 0;
    edit = false;
    walls = new Set(v);
    if (save("walls", v)) qs("#saveLevel").dataset.unsaved = "false";
    qs("#editMap").textContent = tr("Редактор", "Edit");
    draw();
  }
  bind("#mazeGenerate", () => {
    const seed = qs("#mazeSeed").valueAsNumber;
    if (!Number.isSafeInteger(seed))
      return toast(tr("Введите целый номер", "Use an integer seed"));
    const [min, max] = qs("#mazeLength").value.split("–").map(Number);
    const next = seedMaze07(seed, min, max);
    if (
      next &&
      confirm(tr("Заменить текущую карту?", "Replace the current map?"))
    )
      use(next);
  });
  bind("#saveLevel", () => {
    const name = qs("#levelName").value.trim();
    if (!name || !possible())
      return toast(tr("Нужны имя и путь", "Name and path required"));
    const i = levels.findIndex((r) => r.name === name);
    if (i >= 0) levels.splice(i, 1);
    levels.unshift({ name, walls: [...walls] });
    levels.splice(500);
    if (save("levels06", levels)) qs("#saveLevel").dataset.unsaved = "false";
    show();
  });
  bind("#loadLevel", () => {
    if (list.value) use(levels[list.value].walls);
  });
  let candidate;
  apply.disabled = true;
  qs("#levelImport").onchange = async (e) => {
    const file = e.target.files[0],
      status = qs("#levelResult");
    apply.disabled = true;
    try {
      if (!file || file.size > 4096) throw Error();
      const v = JSON.parse(await file.text()).walls;
      if (
        !status.isConnected ||
        !qs("#modal").open ||
        file !== e.target.files[0]
      )
        return;
      if (!validMaze(v)) throw Error();
      const ctx = qs("#levelPreview").getContext("2d");
      for (let i = 0; i < 49; i++) {
        ctx.fillStyle = v.includes(i) ? "#183041" : "#91cba7";
        ctx.fillRect((i % 7) * 20, Math.floor(i / 7) * 20, 19, 19);
      }
      candidate = v;
      apply.disabled = false;
      status.textContent = "✓ min " + mazeSteps(v);
    } catch {
      status.textContent = tr(
        "Ошибка JSON или нет пути",
        "Invalid JSON or no path",
      );
    }
  };
  bind("#useLevel", () => use(candidate));
  show();
  function draw() {
    const result = pos === 48;
    qs("#maze").innerHTML = Array.from(
      { length: 49 },
      (_, i) =>
        `<button aria-label="${i}" class="${walls.has(i) ? "wall" : i === pos ? "piece" : ""}" ${edit ? (i === 0 || i === 48 ? "disabled" : "") : result || !adjacent(pos, i) || walls.has(i) ? "disabled" : ""}>${i === pos ? "●" : i === 48 ? "★" : ""}</button>`,
    ).join("");
    all("#maze button").forEach(
      (b, i) =>
        (b.onclick = () => {
          if (edit) {
            qs("#saveLevel").dataset.unsaved = "true";
            if (walls.has(i)) walls.delete(i);
            else walls.add(i);
          } else {
            pos = i;
            steps++;
          }
          draw();
        }),
    );
    const key = "maze-" + [...walls].sort((a, b) => a - b).join("-");
    if (result) save(key, Math.min(get(key, Infinity), steps));
    qs("#mazeScore").textContent =
      (result ? "★ " : "") +
      tr("Ходы ", "Moves ") +
      steps +
      tr(" · Рекорд ", " · Best ") +
      get(key, "—") +
      " · min " +
      (mazeSteps([...walls]) || "×");
  }
  bind("#restartMap", () => {
    pos = steps = 0;
    draw();
  });
  bind("#levelFile", () =>
    download("Beacons.json", JSON.stringify({ walls: [...walls] })),
  );
  bind("#editMap", () => {
    if (edit && !possible()) {
      qs("#mazeScore").textContent = tr("Нет пути до цели", "No path");
      return;
    }
    if (edit) {
      if (!save("walls", [...walls])) return;
      qs("#saveLevel").dataset.unsaved = "false";
    }
    edit = !edit;
    pos = steps = 0;
    qs("#editMap").textContent = edit
      ? tr("Сохранить", "Save")
      : tr("Редактор", "Edit");
    draw();
  });
  draw();
}
function validMaze(a) {
  return (
    Array.isArray(a) &&
    a.length <= 47 &&
    new Set(a).size === a.length &&
    a.every((k) => Number.isInteger(k) && k >= 1 && k < 48) &&
    mazeSteps(a) > 0
  );
}
function mazeSteps(walls) {
  const q = [[0, 0]],
    seen = new Set([0, ...walls]);
  for (const [i, n] of q) {
    if (i === 48) return n;
    for (const j of [i + 1, i - 1, i + 7, i - 7]) {
      if (j < 0 || j >= 49 || seen.has(j) || Math.abs((j % 7) - (i % 7)) > 1)
        continue;
      seen.add(j);
      q.push([j, n + 1]);
    }
  }
  return 0;
}
function frameSum(engine) {
  let sum = 0;
  for (const v of new Uint16Array(
    engine.memory.buffer,
    engine.pixels(),
    160 * 120,
  ))
    sum = (sum * 31 + v) >>> 0;
  return sum;
}
function testFlightC(sequence) {
  if (!/^[0-7]{1,36000}$/.test(sequence)) throw Error("1…36000");
  return `// Standalone ESP-IDF comparison target. Use alongside orbit.c.
#include <stdio.h>
#include "orbit.h"
static const char recording[] =
${sequence
  .match(/.{1,72}/g)
  .map((line) => '"' + line + '"')
  .join("\n")};
void app_main(void) {
  tick(0);
  for(unsigned i=0;i<sizeof recording-1;i++){
    tick(recording[i]-'0');
    uint16_t *f=pixels();
    uint32_t sum=0;
    for(int j=0;j<160*120;j++)sum=sum*31+f[j];
    printf("FRAME %u %c %lu\\n",i,recording[i],(unsigned long)sum);
  }
}
`;
}

// Three gates on alternate rows give lengths 12…24. Extra walls are only
// kept when BFS proves that the requested solution length is unchanged.
function seedMaze07(seed, min, max) {
  let value = seed >>> 0;
  const random = () =>
    (value = (Math.imul(1664525, value) + 1013904223) >>> 0) / 4294967296;
  const candidates = [];
  for (let a = 0; a <= 6; a++)
    for (let b = 0; b <= 6; b++)
      for (let c = 0; c <= 6; c++) {
        const length = 12 + a + Math.abs(a - b) + Math.abs(c - b) - c;
        if (length >= min && length <= max) candidates.push([a, b, c, length]);
      }
  if (!candidates.length) return null;
  const gates = candidates[Math.floor(random() * candidates.length)],
    walls = [];
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 7; i++)
      if (i !== gates[row]) walls.push(7 + 14 * row + i);
  for (let i = 1; i < 48; i++) {
    if (walls.includes(i) || random() > 0.32) continue;
    if (mazeSteps([...walls, i]) === gates[3]) walls.push(i);
  }
  return walls;
}

const Retro07 = (() => {
  const duration = (frames) => frames.reduce((n, f) => n + f.delay, 0);
  function at(frames, ms) {
    let t = ms % duration(frames);
    return frames.findIndex((f) => (t -= f.delay) < 0);
  }
  function score(source) {
    const events = source
      .trim()
      .split(/\s+/)
      .map((token) => {
        const ok = /^(\d{1,4})\/(\d{1,4})$/.exec(token);
        if (!ok || +ok[1] > 8000 || +ok[2] < 20 || +ok[2] > 2000)
          throw Error("Hz/ms · 0…8000 / 20…2000");
        return { hz: +ok[1], delay: +ok[2] };
      });
    if (events.length > 32 || duration(events) > 15000)
      throw Error("≤ 32 · 15 s");
    return events;
  }
  function header(frames, events) {
    return `#pragma once
#include <stdint.h>
/* 8x8 mask, high bit at left */
typedef struct { uint8_t rows[8]; uint16_t ms; } MangoFrame;
static const MangoFrame mango_frames[] = {
${frames.map((f) => "    {{" + f.rows.join(",") + "}," + f.delay + "}").join(",\n")}
};
static inline const MangoFrame *mango_at(uint32_t ms) {
    ms %= ${duration(frames)};
    unsigned i = 0;
    while (ms >= mango_frames[i].ms) {
        ms -= mango_frames[i].ms;
        ++i;
    }
    return &mango_frames[i];
}
static const uint16_t mango_hz_ms[][2] = {
${events.map((e) => "    {" + e.hz + "," + e.delay + "}").join(",\n")}
};
`;
  }
  function budget(bits, frames, counter, kHz, period) {
    const bytes = (n) => Math.ceil((n * bits) / 8);
    const full = bytes(320 * 240);
    const diff = (a, b) =>
      [...String(a).padStart(5, "0")].filter(
        (s, i) => s !== String(b).padStart(5, "0")[i],
      ).length;
    const changed = diff(counter, (counter + 1) % 100000);
    const dirty = changed * bytes(8 * 16);
    const missed = frames.flatMap((frame, i) =>
      (8 * full) / kHz > Math.min(frame.delay, period) ? [i + 1] : [],
    );
    return {
      full,
      dirty,
      changed,
      ms: (8 * full) / kHz,
      sprite: frames.length * bytes(64),
      palette: bits === 16 ? 0 : 2 * (1 << bits),
      missed,
    };
  }
  function glyphs(text, font) {
    return text.split("\n").flatMap((line) => {
      const [screen, ...parts] = line.split("=");
      const value = parts.length ? parts.join("=") : screen;
      const missing = [...new Set([...value].filter((c) => !font.includes(c)))];
      return missing.length ? [line + " → " + missing.join(" ")] : [];
    });
  }
  function editor() {
    popup(
      tr("Спрайты и звук", "Sprites and audio"),
      `<div class="experiment" id="spriteStudio">
    <div class="wrap"><canvas width="256" height="256" id="paint07"></canvas><canvas width="112" height="112" id="spritePreview"></canvas></div>
    <div class="wrap"><label>${tr("Кадр", "Frame")} <select id="spriteFrame"></select></label>
    <label>ms <input type="number" id="frameTime" min="20" max="2000"></label>
    ${button("spriteAdd", tr("Копия +", "Duplicate +"))}${button("spriteDrop", "−")}${button("spritePlay", "▶ / ■")}</div>
    <output id="spriteTime"></output>
    <details><summary>${tr("Связанные тайлы", "Linked tiles")}</summary>
    <p>${tr("Клик связывает клетку с выбранным кадром. Для независимого рисунка включите копирование.", "Click to link a cell to the selected frame. Check copy for an independent tile.")}</p>
    <label><input type="checkbox" id="detached07">${tr("Независимая копия", "Independent copy")}</label>
    <canvas id="tiles07" width="384" height="192"></canvas><output id="tileRefs07"></output></details>
    <details><summary>${tr("Память, шрифт и шина", "Memory, font and bus")}</summary>
    <div id="frameParams" class="dual">
    <label>bits/px<select id="depth07"><option>1</option><option>4</option><option>8</option><option selected>16</option></select></label>
    <label>SPI kHz<input type="number" id="bus07" min="1" value="20000"></label>
    <label>${tr("Период, мс", "Period, ms")}<input type="number" id="period07" min="1" value="33"></label>
    <label>${tr("Счёт", "Counter")}<input type="number" id="counter07" min="0" max="99999" value="19"></label>
    </div>
    <output id="frameCost07"></output>
    <label>${tr("Символы шрифта", "Font glyphs")}<input id="glyphs07" maxlength="4096" value="0123456789STAR PUEOVLINB+"></label>
    <label>${tr("Экран=текст · строка на экран", "Screen=text · one per line")}<textarea id="labels07" rows="4" maxlength="8192">Start=START
Pause=PAUSE
End=OVER
Score=BEST</textarea></label><output id="coverage07"></output>${button("saveFont07", tr("Сохранить тексты и шрифт", "Save labels and font"))}</details>
    <details><summary>${tr("Сигнал", "Sound cue")}</summary>
    <label>${tr("Гц/мс · пауза 0/мс", "Hz/ms · rest 0/ms")}<input id="melody07" value="440/180 0/100 660/270"></label>
    <canvas id="sound07" width="480" height="60"></canvas><output id="soundTime07"></output>
    ${button("listen07", "▶")}</details>
    <div class="wrap">${button("spriteKeep", tr("Сохранить кадры", "Save frames"))}${button("spriteC", tr("Кадры и сигнал · C", "Frames and cue · C"))}</div></div>`,
    );
    const stored = get("sprites07", []);
    const frames =
      Array.isArray(stored) &&
      stored.length > 0 &&
      stored.length <= 16 &&
      stored.every(
        (f) =>
          Number.isInteger(f?.delay) &&
          f.delay >= 20 &&
          f.delay <= 2000 &&
          Array.isArray(f.rows) &&
          f.rows.length === 8 &&
          f.rows.every((n) => Number.isInteger(n) && n >= 0 && n <= 255),
      )
        ? stored
        : [
            { rows: [8, 16, 60, 126, 126, 126, 60, 0], delay: 250 },
            { rows: [0, 8, 16, 60, 126, 126, 126, 60], delay: 250 },
          ];
    let index = 0,
      anim,
      context;
    const preview = qs("#spritePreview"),
      field = qs("#frameTime"),
      board = qs("#tiles07"),
      pane = qs("#paint07");
    const tiles = Array(8).fill(frames[0]);
    function draw(canvas, frame, x = 0, y = 0, size = canvas.width) {
      const c = canvas.getContext("2d");
      c.fillStyle = "#0c283c";
      c.fillRect(x, y, size, size);
      frame.rows.forEach((row, j) => {
        for (let i = 0; i < 8; i++) {
          c.fillStyle = row & (128 >> i) ? "#ffbd59" : "#193d52";
          c.fillRect(
            x + (i * size) / 8,
            y + (j * size) / 8,
            size / 8 - 1,
            size / 8 - 1,
          );
        }
      });
    }
    function redraw() {
      draw(pane, frames[index]);
      draw(preview, frames[index]);
      tiles.forEach((f, i) =>
        draw(board, f, (i % 4) * 96, Math.floor(i / 4) * 96, 96),
      );
      qs("#tileRefs07").textContent = tiles
        .map((f) => (frames.includes(f) ? "#" + (frames.indexOf(f) + 1) : "◇"))
        .join(" · ");
      qs("#spriteTime").textContent =
        frames.map((f) => f.delay).join(" + ") +
        " = " +
        duration(frames) +
        " ms";
    }
    function stats() {
      if (all("#frameParams input").some((e) => !e.value || !e.validity.valid))
        return (qs("#frameCost07").textContent = "—");
      const n = (id) => +qs("#" + id).value;
      const r = budget(
        n("depth07"),
        frames,
        n("counter07"),
        n("bus07"),
        n("period07"),
      );
      qs("#frameCost07").textContent =
        `320×240 · ${r.full} B · ${tr("спрайты", "sprites")} ${r.sprite} B · ${tr("палитра", "palette")} ${r.palette} B
${tr("Счёт +1 · изменено цифр", "Counter +1 · dirty digits")} ${r.changed} × 8×16 · ${r.dirty} / ${r.full} B
${tr("Полный кадр без накладных расходов", "Full frame excluding overhead")} ${r.ms.toFixed(2)} ms · ${tr("Не успеют кадры", "Late frames")} ${r.missed.join(", ") || "—"}`;
    }
    const savedFont = get("labels07", null);
    if (savedFont) {
      qs("#labels07").value = savedFont.text;
      qs("#glyphs07").value = savedFont.font;
    }
    bind("#saveFont07", () => {
      if (
        save("labels07", {
          text: qs("#labels07").value,
          font: qs("#glyphs07").value,
        })
      )
        toast("✓");
    });
    const coverage = () =>
      (qs("#coverage07").textContent =
        glyphs(qs("#labels07").value, qs("#glyphs07").value).join("\n") || "✓");
    qs("#glyphs07").oninput = qs("#labels07").oninput = coverage;
    qs("#frameParams").oninput = stats;
    function show() {
      const selector = qs("#spriteFrame");
      selector.replaceChildren(
        ...frames.map((_, i) => new Option("#" + (i + 1), i)),
      );
      selector.value = index;
      field.value = frames[index].delay;
      qs("#spriteDrop").disabled = frames.length === 1;
      qs("#spriteAdd").disabled = frames.length === 16;
      redraw();
      stats();
    }
    pane.onclick = (e) => {
      const i = Math.floor((e.offsetX / pane.clientWidth) * 8),
        j = Math.floor((e.offsetY / pane.clientHeight) * 8);
      if (i >= 8 || j >= 8) return;
      frames[index].rows[j] ^= 128 >> i;
      redraw();
    };
    board.onclick = (e) => {
      const i =
        Math.floor((e.offsetX / board.clientWidth) * 4) +
        4 * Math.floor((e.offsetY / board.clientHeight) * 2);
      if (i < 8)
        tiles[i] = qs("#detached07").checked
          ? structuredClone(frames[index])
          : frames[index];
      redraw();
    };
    qs("#spriteFrame").onchange = (e) => {
      index = +e.target.value;
      show();
    };
    field.onchange = () => {
      if (field.value && field.validity.valid)
        frames[index].delay = field.valueAsNumber;
      show();
    };
    bind("#spriteAdd", () => {
      frames.splice(index + 1, 0, structuredClone(frames[index]));
      index++;
      show();
    });
    bind("#spriteDrop", () => {
      frames.splice(index, 1);
      index = Math.min(index, frames.length - 1);
      show();
    });
    bind("#spriteKeep", () => {
      if (save("sprites07", frames)) toast("✓");
    });
    function stop() {
      cancelAnimationFrame(anim);
      anim = 0;
    }
    bind("#spritePlay", () => {
      if (anim) {
        stop();
        redraw();
        return;
      }
      if (gentleMode() && frames.some((f) => f.delay < 250))
        return toast(
          tr(
            "Щадящий режим · задайте 250 мс и более",
            "Gentle mode · choose 250 ms or longer",
          ),
        );
      const t0 = performance.now();
      function play(t) {
        if (
          !preview.isConnected ||
          !qs("#modal").open ||
          (gentleMode() && frames.some((f) => f.delay < 250))
        )
          return stop();
        draw(preview, frames[at(frames, Math.max(t - t0, 0))]);
        anim = requestAnimationFrame(play);
      }
      anim = requestAnimationFrame(play);
    });
    const gentleMode = () => !!get("prefs07", {}).gentle;
    function sheet() {
      const c = qs("#sound07").getContext("2d");
      c.fillStyle = "#132e40";
      c.fillRect(0, 0, 480, 60);
      try {
        const events = score(qs("#melody07").value);
        let time = 0;
        for (const e of events) {
          if (e.hz) {
            c.fillStyle = "#65d4b4";
            c.fillRect(
              (480 * time) / duration(events),
              52 - (42 * Math.log2(e.hz + 1)) / 13,
              (480 * e.delay) / duration(events),
              5,
            );
          }
          time += e.delay;
        }
        qs("#soundTime07").textContent = time + " ms";
        return events;
      } catch (e) {
        qs("#soundTime07").textContent = e.message;
        return null;
      }
    }
    qs("#melody07").oninput = sheet;
    bind("#listen07", () => {
      context?.close();
      const notes = sheet();
      if (!notes || !window.AudioContext) return;
      context = new AudioContext();
      let time = context.currentTime;
      for (const { hz, delay } of notes) {
        if (hz) {
          const osc = context.createOscillator(),
            gain = context.createGain();
          osc.frequency.value = hz;
          osc.connect(gain).connect(context.destination);
          gain.gain.setValueAtTime(0.025, time);
          gain.gain.linearRampToValueAtTime(0, time + delay / 1000);
          osc.start(time);
          osc.stop(time + delay / 1000);
        }
        time += delay / 1000;
      }
    });
    bind("#spriteC", () => {
      const notes = sheet();
      if (notes) download("mango_sprite.h", header(frames, notes));
      else toast(qs("#soundTime07").textContent);
    });
    qs("#modal").addEventListener(
      "close",
      () => {
        stop();
        context?.close();
      },
      { once: true },
    );
    show();
    coverage();
    sheet();
  }
  const levels = [
    [0, 1],
    [2, 0, 3],
    [3, 2, 0, 1],
    [1, 3, 0, 2, 3],
    [3, 0, 2, 3, 1, 0],
  ];
  function destination(bits) {
    return 2 * bits[0] + bits[1 + bits[0]];
  }
  function post() {
    popup(
      tr("Почтовые пути", "Postal routes"),
      `<div class="experiment">
    <p>${tr("Направьте первую посылку в станцию того же цвета и номера. Меняйте стрелки на развилках, затем отправьте. Ошибка возвращает в начало уровня.", "Route the first parcel to its matching station. Switch junctions, then dispatch. A mistake restarts this level.")}</p>
    <select id="postLevel" aria-label="Level">${levels.map((_, i) => `<option value="${i}">${tr("Уровень", "Level")} ${i + 1}</option>`).join("")}</select>
    <canvas id="mail07" width="500" height="260"></canvas>
    <div class="wrap">${[1, 2, 3].map((i) => button("branch" + i, "")).join("")}${button("dispatch07", tr("Отправить", "Dispatch"), "accent")}</div>
    <output id="mailResult"></output></div>`,
    );
    const c = qs("#mail07").getContext("2d"),
      colors = ["#ffc368", "#7dd8bf", "#f48f94", "#91beff"];
    const bits = [0, 0, 0];
    let delivered = 0;
    const letters = () => levels[+qs("#postLevel").value];
    function draw() {
      c.fillStyle = "#112e40";
      c.fillRect(0, 0, 500, 260);
      c.font = "bold 17px sans-serif";
      const parcel = (color, x, y) => {
        c.fillStyle = colors[color];
        c.fillRect(x - 18, y - 17, 36, 34);
        c.fillStyle = "#112e40";
        c.fillText(color + 1, x - 5, y + 6);
      };
      letters()
        .slice(delivered)
        .forEach((v, i) => parcel(v, 250 + 41 * i, 22));
      const track = (x, y, u, v, on) => {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(u, v);
        c.strokeStyle = on ? "#fff1c3" : "#507685";
        c.lineWidth = 5;
        c.stroke();
      };
      for (let i = 0; i < 2; i++) {
        track(250, 53, 125 + i * 250, 130, bits[0] === i);
        for (let j = 0; j < 2; j++) {
          const n = 2 * i + j;
          track(125 + i * 250, 130, 62 + n * 125, 228, destination(bits) === n);
          parcel(n, 62 + n * 125, 228);
        }
      }
      bits.forEach((b, i) => {
        c.fillStyle = "#fff";
        c.fillText(
          "ABC"[i],
          i === 0 ? 244 : i === 1 ? 119 : 369,
          i === 0 ? 63 : 129,
        );
        qs("#branch" + (i + 1)).textContent = "ABC"[i] + (b ? " ↘" : " ↙");
      });
      qs("#dispatch07").disabled = delivered === letters().length;
    }
    bits.forEach((_, i) =>
      bind("#branch" + (i + 1), () => {
        bits[i] ^= 1;
        draw();
      }),
    );
    qs("#postLevel").onchange = () => {
      delivered = 0;
      qs("#mailResult").textContent = "";
      draw();
    };
    bind("#dispatch07", () => {
      const valid = destination(bits) === letters()[delivered];
      delivered = valid ? delivered + 1 : 0;
      qs("#mailResult").textContent =
        (valid ? "✓ " : "× ") + delivered + " / " + letters().length;
      draw();
    });
    draw();
  }
  return {
    score,
    at,
    budget,
    glyphs,
    header,
    editor,
    post,
    destination,
    levels,
  };
})();
