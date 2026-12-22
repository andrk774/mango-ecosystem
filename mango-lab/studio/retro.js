function enhanceRetro(retro, draw) {
  const container = qs("aside");
  container.insertAdjacentHTML(
    "afterbegin",
    `<section class="info"><h2>${tr("Мои игры", "My games")}</h2>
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
      engine.tick(+c);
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
      engine.tick(k);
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
  </details></div>`,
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
    save("walls", v);
    qs("#editMap").textContent = tr("Редактор", "Edit");
    draw();
  }
  bind("#saveLevel", () => {
    const name = qs("#levelName").value.trim();
    if (!name || !possible())
      return toast(tr("Нужны имя и путь", "Name and path required"));
    const i = levels.findIndex((r) => r.name === name);
    if (i >= 0) levels.splice(i, 1);
    levels.unshift({ name, walls: [...walls] });
    levels.splice(500);
    save("levels06", levels);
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
    if (edit) save("walls", [...walls]);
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
