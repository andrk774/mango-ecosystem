// Discrete differential-drive model. No link from this simulator to Web Serial.
function robotWorld(script, maze = null) {
  const home = maze ? 10 : 76,
    goal = maze ? 70 : 5;
  popup(
    "Robot · " + tr("Симулятор", "Simulator"),
    `<p>${tr("Клетка 20 см. Нажмите на мини-карту, чтобы добавить препятствие. Датчик смотрит вперёд.", "20 cm cells. Tap map to toggle an obstacle. Sensor faces forward.")}</p><div id="scene"></div><div class="wrap"><canvas id="map" width="180" height="180"></canvas><div><select id="scenario"><option value="script">${tr("Маршрут", "Route")} · ${script}</option><option value="avoid">${tr("Объезд", "Avoid")}</option><option value="line">${tr("По линии", "Follow line")}</option><option value="home">${tr("К базе", "Return to base")}</option></select>
 <div class="wrap">${button("go3d", "▶", "accent") + button("stop3d", "■") + button("clear3d", "↺")}</div>
 <label>${tr("Рычаг", "Arm")} <input type="range" id="arm" min="0" max="80" value="15"></label></div></div><p id="sensor"></p>`,
  );
  qs("#sensor").insertAdjacentHTML(
    "afterend",
    `
    <div class="experiment">
    <div class="wrap">${button("one3d", tr("Шаг", "Step"))}${button("compare3d", "BFS / DFS")}
    <label>${tr("Очередь", "Queue")}<input type="range" min="0" max="0" value="0" id="front3d"></label></div>
    <output id="stats3d"></output>
    <details><summary>${tr("Калибровка и уклон", "Calibration and slope")}</summary>
    <p>${tr("Стрелка — план, оранжевая линия — путь с проскальзыванием. Расчёт устойчивости при высоте центра масс 9 см.", "The arrow shows the plan. Orange shows the path with slip. Stability assumes a 9 cm centre of mass.")}</p>
    <div class="dual">
    <label>${tr("Проезд, см", "Travel, cm")}<input id="cm3d" type="number" min="1" max="1000" value="100"></label>
    <label>${tr("Шаги", "Steps")}<input id="n3d" type="number" min="1" max="100" value="5"></label>
    <label>${tr("Покрытие", "Surface")}<select id="floor3d"><option value="1">${tr("Эталон", "Reference")}</option><option value=".9">${tr("Песок", "Sand")} −10%</option><option value=".7">${tr("Лёд", "Ice")} −30%</option></select></label>
    <label>${tr("Уклон", "Slope")} ° <input id="tilt3d" type="range" min="-55" max="55" value="0"></label>
    </div></details>
    <details><summary>${tr("Журнал UART и сортировка", "UART log and sorting")}</summary>
    <label>MOVE F / B / L / R / W <input id="board3d" type="file" accept=".txt,.log"></label>
    <p>${tr("Манипулятор. Стоя на базе, опустите рычаг до 10° для захвата, поднимите до 60° и разложите по признаку.", "Arm. At the base lower to 10° to pick up, raise to 60° and sort by property.")}</p>
    <select id="task3d"><option>${tr("Цвет", "Colour")}</option><option>${tr("Форма", "Shape")}</option></select>
    <div class="wrap"><strong id="item3d"></strong>${button("pickup3d", tr("Взять", "Pick up"))}${button("bin03d", "A")}${button("bin13d", "B")}</div><output id="sort3d"></output>
    </details></div>`,
  );
  const K = LabKit,
    box = qs("#scene"),
    canvas = qs("#map"),
    ctx = canvas.getContext("2d");
  const blocks = new Set(
    maze
      ? mazeGrid07(maze)
      : get("blocks", [13, 19, 29, 31, 33, 37, 45, 53, 63, 72]),
  );
  if (maze) {
    qs("#scenario").value = "avoid";
    qs("#map").insertAdjacentHTML(
      "afterend",
      `<label>${tr("Ширина робота, см", "Robot width, cm")} <input type="number" id="width07" min="1" max="99" value="17"><output id="fit07"></output></label>`,
    );
    qs("#width07").oninput = () => {
      const w = qs("#width07").valueAsNumber;
      const invalid = !(w > 0 && w < 20);
      qs("#fit07").textContent = invalid
        ? tr(
            "⚠ Клетка слишком узкая или ширина не задана",
            "⚠ Cell too narrow or missing width",
          )
        : tr(
            "Клетка 20 см. Поворот на месте требует 23,4 см.",
            "20 cm cell. Turning in place requires 23.4 cm.",
          );
      qs("#go3d").disabled = qs("#one3d").disabled = invalid;
      if (invalid) stop("STOP");
    };
  }
  const line = maze
    ? robotSearch(home, goal, (i, j) => j >= 0 && j < 81 && !blocks.has(j)).path
    : [76, 67, 58, 49, 50, 51, 52, 43, 34, 25, 16, 15, 14, 5];
  let render,
    cam,
    world,
    body,
    arm,
    timer,
    obstacles,
    geoms = [],
    mats = [],
    loc = home,
    heading = 0,
    frame = 0,
    count = 0,
    track = [home],
    mode = "",
    object;
  const movement = [];
  const dirs = [-9, 1, 9, -1];
  const x = (n) => (n % 9) - 4,
    z = (n) => Math.floor(n / 9) - 4;
  function place(parent, w, h, d, c, a, b, f, cylinder = false) {
    const geo = cylinder
        ? new K.CylinderGeometry(w, w, h, 24)
        : new K.BoxGeometry(w, h, d),
      mat = new K.MeshStandardMaterial({ color: c, roughness: 0.65 });
    const obj = new K.Mesh(geo, mat);
    geoms.push(geo);
    mats.push(mat);
    obj.position.set(a, b, f);
    parent.add(obj);
    return obj;
  }
  try {
    render = new K.WebGLRenderer({ antialias: true, alpha: true });
    render.setSize(552, 255);
    box.append(render.domElement);
    cam = new K.PerspectiveCamera(41, 552 / 255, 0.1, 100);
    cam.position.set(5, 10, 12);
    cam.lookAt(0, 0, 0);
    world = new K.Scene();
    world.add(new K.HemisphereLight(0xfaffff, 0x9da6ab, 2));
    const light = new K.DirectionalLight(0xffebc3, 2.1);
    light.position.set(1, 6, 3);
    world.add(light);
    place(world, 9, 0.12, 9, 0x1d394a, 0, -0.09, 0);
    world.add(new K.GridHelper(9, 9, 0x80aaac, 0x426676));
    for (const n of line) place(world, 0.3, 0.02, 0.3, 0xffcf6a, x(n), 0, z(n));
    obstacles = Array.from({ length: 81 }, (_, i) =>
      place(world, 0.9, 0.75, 0.9, 0xb16643, x(i), 0.37, z(i)),
    );
    place(world, 0.9, 0.08, 0.9, 0x33cbaa, x(home), 0.04, z(home));
    if (maze) place(world, 0.9, 0.08, 0.9, 0xffae33, x(goal), 0.04, z(goal));
    body = new K.Group();
    world.add(body);
    place(body, 0.61, 0.26, 0.78, 0xf9af2a, 0, 0.25, 0);
    place(body, 0.5, 0.12, 0.38, 0x0c8678, 0, 0.44, 0.12);
    for (const dx of [-1, 1]) {
      const tire = place(
        body,
        0.24,
        0.15,
        1,
        0x101820,
        0.35 * dx,
        0.24,
        0,
        true,
      );
      tire.rotation.z = Math.PI / 2;
      place(body, 0.1, 0.12, 0.08, 0xaffff6, 0.16 * dx, 0.37, -0.42);
    }
    arm = new K.Group();
    arm.position.set(0, 0.47, -0.1);
    body.add(arm);
    place(arm, 0.1, 0.1, 0.55, 0xff783d, 0, 0, -0.25);
    object = [
      place(arm, 0.105, 0.18, 1, 0xff9138, 0, 0, -0.62, true),
      place(arm, 0.19, 0.19, 0.19, 0x4b9df5, 0, 0, -0.62),
      place(arm, 0.105, 0.18, 1, 0x4b9df5, 0, 0, -0.62, true),
      place(arm, 0.19, 0.19, 0.19, 0xff9138, 0, 0, -0.62),
    ];
  } catch {
    box.textContent = tr(
      "WebGL недоступен. Режим карты.",
      "WebGL unavailable. Map mode.",
    );
  }
  function possible(i, j) {
    return (
      j >= 0 &&
      j < 81 &&
      Math.abs(x(i) - x(j)) + Math.abs(z(i) - z(j)) === 1 &&
      !blocks.has(j)
    );
  }
  function distance() {
    let i = loc,
      n = 0;
    while (possible(i, i + dirs[heading])) {
      i += dirs[heading];
      n++;
    }
    return n * 20;
  }
  function refresh() {
    for (let i = 0; i < 81; i++) {
      ctx.fillStyle = blocks.has(i)
        ? "#b06444"
        : i === home
          ? "#29b58c"
          : track.includes(i)
            ? "#218995"
            : line.includes(i)
              ? "#ac9754"
              : "#1c354a";
      ctx.fillRect((i % 9) * 20, Math.floor(i / 9) * 20, 19, 19);
    }
    if (search) {
      const { v, front } = search.frames[+qs("#front3d").value];
      for (const j of [v, ...front]) {
        ctx.fillStyle = j === v ? "#cf619b" : "#749bf7";
        ctx.fillRect((j % 9) * 20 + 3, Math.floor(j / 9) * 20 + 3, 13, 13);
      }
      qs("#stats3d").textContent =
        search.label + " · #" + v + " → [" + front.join(", ") + "]";
    } else qs("#stats3d").textContent = "";
    const a = -Math.PI / 2 + (heading * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo((loc % 9) * 20 + 10, Math.floor(loc / 9) * 20 + 10);
    ctx.arc(
      (loc % 9) * 20 + 10,
      Math.floor(loc / 9) * 20 + 10,
      Math.min(100, distance() + 10),
      a - 0.25,
      a + 0.25,
    );
    ctx.fillStyle = "#9bfdda66";
    ctx.fill();
    ctx.font = "bold 17px sans-serif";
    if (maze) {
      ctx.fillStyle = "#fff";
      ctx.fillText("★", 142, 154);
    }
    ctx.fillStyle = "white";
    ctx.fillText(
      ["↑", "→", "↓", "←"][heading],
      (loc % 9) * 20 + 2,
      Math.floor(loc / 9) * 20 + 15,
    );
    const slope = +qs("#tilt3d").value;
    const travel =
      (qs("#cm3d").valueAsNumber / qs("#n3d").valueAsNumber) *
      +qs("#floor3d").value;
    // The white arrow follows the nominal cell plan. Replay calibrated travel
    // independently so changes to slip can be inspected at the same step.
    const slip = +qs("#floor3d").value;
    if (
      Number.isFinite(travel) &&
      travel > 0 &&
      (slip !== 1 || travel !== 20)
    ) {
      let px = (home % 9) * 20 + 10,
        py = Math.floor(home / 9) * 20 + 10,
        yaw = 0;
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (const op of movement) {
        const delta = (op === "F" ? 1 : op === "B" ? -1 : 0) * travel;
        yaw += (((op === "R" ? 1 : op === "L" ? -1 : 0) * Math.PI) / 2) * slip;
        px += Math.sin(yaw) * delta;
        py -= Math.cos(yaw) * delta;
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = ctx.fillStyle = "#f89741";
      ctx.stroke();
      ctx.fillRect(px - 2, py - 2, 5, 5);
    }
    qs("#sensor").textContent =
      tr("До преграды ", "Clearance ") +
      distance() +
      " cm · " +
      (Number.isFinite(travel) && travel > 0
        ? (count * travel).toFixed(1)
        : "—") +
      " cm · " +
      mode +
      " · #" +
      frame +
      " · x " +
      (loc % 9) +
      " y " +
      Math.floor(loc / 9) +
      " · " +
      heading * 90 +
      "° · 17 × 16 cm · R↻ 11.7 cm · " +
      slope +
      "° " +
      (Math.abs(Math.tan((slope * Math.PI) / 180) * 9) < 8
        ? tr("устойчив", "stable")
        : tr("риск опрокидывания", "tipping risk"));
    if (!body || !arm) return;
    obstacles.forEach((o, i) => (o.visible = blocks.has(i)));
    world.rotation.x = (slope * Math.PI) / 180;
    body.position.set(x(loc), 0, z(loc));
    body.rotation.y = (-heading * Math.PI) / 2;
    arm.rotation.x = (+qs("#arm").value * Math.PI) / 180;
    render.render(world, cam);
  }
  function stop(msg = "") {
    clearInterval(timer);
    timer = null;
    mode = msg;
    refresh();
  }
  let search,
    recording = "";
  bind("#compare3d", () => {
    stop();
    search = robotSearch(loc, goal, possible);
    const dfs = robotSearch(loc, goal, possible, true);
    const stat = (r) =>
      (r.path.length ? r.path.length - 1 : "×") + " / " + r.frames.length;
    search.label =
      tr("Шаги / просмотрено", "Steps / expanded") +
      " · BFS " +
      stat(search) +
      " · DFS " +
      stat(dfs);
    qs("#front3d").max = search.frames.length - 1;
    qs("#front3d").value = 0;
    refresh();
  });
  for (const id of ["front3d", "tilt3d", "cm3d", "n3d", "floor3d"])
    qs("#" + id).oninput = refresh;
  qs("#board3d").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 65536) throw Error("64 kB");
      const ops = [...(await file.text()).matchAll(/^MOVE ([FBLRW])\r?$/gm)]
        .map((a) => a[1])
        .join("");
      if (!canvas.isConnected || !qs("#modal").open) return;
      if (!ops || ops.length > 120) throw Error("MOVE · 1…120");
      recording = ops;
      const select = qs("#scenario");
      if (!qs("#scenario [value=log]")) select.add(new Option("UART", "log"));
      select.value = "log";
      qs("#clear3d").click();
      stop("UART " + ops);
    } catch (err) {
      toast(err.message);
    }
  };
  const items = ["🟠", "🟦", "🔵", "🟧"];
  let sorted = 0,
    caught = false;
  function sorter() {
    const task = qs("#task3d").selectedIndex;
    qs("#item3d").textContent = (items[sorted] ?? "✓") + (caught ? " ↑" : "");
    for (let i = 0; i < 2; i++)
      qs("#bin" + i + "3d").textContent = (task ? ["●", "■"] : ["🟠", "🔵"])[i];
    qs("#sort3d").textContent = sorted + " / " + items.length;
    object?.forEach((v, i) => (v.visible = caught && i === sorted));
    refresh();
  }
  qs("#task3d").onchange = () => {
    sorted = 0;
    caught = false;
    sorter();
  };
  bind("#pickup3d", () => {
    if (loc !== home || +qs("#arm").value > 10 || sorted >= items.length)
      return stop(home + " · ≤ 10°");
    caught = true;
    sorter();
  });
  for (let i = 0; i < 2; i++)
    bind("#bin" + i + "3d", () => {
      if (!caught || loc !== home || +qs("#arm").value < 60)
        return stop(home + " · ↑ 60°");
      if (
        (qs("#task3d").selectedIndex
          ? sorted % 2
          : +[1, 2].includes(sorted)) !== i
      )
        return stop("×");
      sorted++;
      caught = false;
      sorter();
    });
  sorter();
  if (maze) qs("#width07").oninput();
  function toward(goal) {
    return robotSearch(loc, goal, possible).path[1];
  }
  function step() {
    search = undefined;
    if (frame >= 120) return stop("■");
    const scene = qs("#scenario").value;
    let op = (scene === "log" ? recording : script)[frame];
    if (scene !== "script" && scene !== "log") {
      let target;
      if (scene === "avoid") target = toward(goal);
      if (scene === "home") target = toward(home);
      if (scene === "line" && line.includes(loc))
        target = line[line.indexOf(loc) + 1];
      if (target === undefined)
        return stop(loc === (scene === "home" ? home : goal) ? "✓" : "■");
      const turn = (dirs.indexOf(target - loc) - heading + 4) % 4;
      op = turn === 0 ? "F" : turn === 3 ? "L" : "R";
    }
    if (!op) return stop("✓");
    if (op === "F" || op === "B") {
      const j = loc + dirs[heading] * (op === "B" ? -1 : 1);
      if (!possible(loc, j)) return stop("STOP");
      loc = j;
      track.push(j);
      count++;
    } else heading = (heading + (op === "R" ? 1 : op === "L" ? 3 : 0)) % 4;
    frame++;
    movement.push(op);
    refresh();
  }
  canvas.onclick = (e) => {
    if (timer || maze) return;
    const i =
      Math.floor((e.offsetX / canvas.clientWidth) * 9) +
      9 * Math.floor((e.offsetY / canvas.clientHeight) * 9);
    if ([home, loc].includes(i) || i > 80) return;
    search = undefined;
    if (blocks.has(i)) blocks.delete(i);
    else blocks.add(i);
    save("blocks", [...blocks]);
    refresh();
  };
  qs("#arm").oninput = refresh;
  bind("#one3d", () => {
    stop();
    step();
  });
  bind("#go3d", () => {
    stop();
    frame = 0;
    timer = setInterval(step, qs("#scenario").value === "log" ? 600 : 340);
    step();
  });
  bind("#stop3d", () => stop());
  qs("#scenario").onchange = () => {
    frame = 0;
    stop();
  };
  bind("#clear3d", () => {
    search = undefined;
    loc = home;
    count = heading = frame = 0;
    track = [loc];
    movement.length = 0;
    stop();
  });
  qs("#modal").addEventListener(
    "close",
    () => {
      clearInterval(timer);
      geoms.forEach((x) => x.dispose());
      mats.forEach((x) => x.dispose());
      render?.dispose();
      render?.forceContextLoss();
    },
    { once: true },
  );
  refresh();
}

function mazeGrid07(walls) {
  const border = Array.from({ length: 81 }, (_, i) => i).filter(
    (i) => i < 9 || i >= 72 || i % 9 === 0 || i % 9 === 8,
  );
  return [...border, ...walls.map((i) => 10 + (i % 7) + 9 * Math.floor(i / 7))];
}
