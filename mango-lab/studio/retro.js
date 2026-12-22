function enhanceRetro(retro, draw) {
  const container = qs("aside");
  container.insertAdjacentHTML(
    "afterbegin",
    `<section class="info"><h2>${tr("Мои игры", "My games")}</h2>
 <div class="wrap">${button("gridGame", tr("Маяки", "Beacons"), "primary") + button("resume", tr("Продолжить рейс", "Resume flight"))}</div>
 <div class="pair"><span id="record"></span><span id="gamepad">Gamepad —</span></div>
 <label>${tr("Звук", "Sound")} <input id="vol" type="range" min="0" max="100" value="${get("volume", 0)}"></label>
 <label>${tr("Яркость", "Brightness")} <input id="light" type="range" min="30" max="100" value="${get("bright", 100)}"></label>
 <p id="battery"></p></section>`,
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
  bind("#gridGame", () => {
    if (retro(false).mode() === 1) qs("#play").click();
    beacons();
  });
  return {
    tick(engine, k) {
      if ((engine.mode() === 0 || engine.mode() === 3) && k & 4) input = [];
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
      if (engine.points() > topScore) {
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
  function possible() {
    const visited = new Set([0]);
    for (const v of visited)
      for (let i = 0; i < 49; i++)
        if (!walls.has(i) && adjacent(v, i)) visited.add(i);
    return visited.has(48);
  }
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
      get(key, "—");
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
