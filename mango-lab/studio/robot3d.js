// Discrete differential-drive model. No link from this simulator to Web Serial.
function robotWorld(script) {
  popup(
    "Robot · " + tr("Симулятор", "Simulator"),
    `<p>${tr("Клетка 20 см. Нажмите на мини-карту, чтобы добавить препятствие. Датчик смотрит вперёд.", "20 cm cells. Tap map to toggle an obstacle. Sensor faces forward.")}</p><div id="scene"></div><div class="wrap"><canvas id="map" width="180" height="180"></canvas><div><select id="scenario"><option value="script">${tr("Маршрут", "Route")} · ${script}</option><option value="avoid">${tr("Объезд", "Avoid")}</option><option value="line">${tr("По линии", "Follow line")}</option><option value="home">${tr("К базе", "Return to base")}</option></select>
 <div class="wrap">${button("go3d", "▶", "accent") + button("stop3d", "■") + button("clear3d", "↺")}</div>
 <label>${tr("Рычаг", "Arm")} <input type="range" id="arm" min="0" max="80" value="15"></label></div></div><p id="sensor"></p>`,
  );
  const K = LabKit,
    box = qs("#scene"),
    canvas = qs("#map"),
    ctx = canvas.getContext("2d");
  const blocks = new Set(
    get("blocks", [13, 19, 29, 31, 33, 37, 45, 53, 63, 72]),
  );
  const line = [76, 67, 58, 49, 50, 51, 52, 43, 34, 25, 16, 15, 14, 5];
  let render,
    cam,
    world,
    body,
    arm,
    timer,
    obstacles,
    geoms = [],
    mats = [],
    loc = 76,
    heading = 0,
    frame = 0,
    count = 0,
    track = [76],
    mode = "";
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
    place(world, 0.9, 0.08, 0.9, 0x33cbaa, 0, 0.04, 4);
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
        : i === 76
          ? "#29b58c"
          : track.includes(i)
            ? "#218995"
            : line.includes(i)
              ? "#ac9754"
              : "#1c354a";
      ctx.fillRect((i % 9) * 20, Math.floor(i / 9) * 20, 19, 19);
    }
    ctx.font = "bold 17px sans-serif";
    ctx.fillStyle = "white";
    ctx.fillText(
      ["↑", "→", "↓", "←"][heading],
      (loc % 9) * 20 + 2,
      Math.floor(loc / 9) * 20 + 15,
    );
    qs("#sensor").textContent =
      tr("До преграды ", "Clearance ") +
      distance() +
      " cm · " +
      count * 20 +
      " cm · " +
      mode;
    if (!body || !arm) return;
    obstacles.forEach((o, i) => (o.visible = blocks.has(i)));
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
  function toward(goal) {
    const q = [[loc]],
      seen = new Set([loc]);
    for (const path of q) {
      const v = path.at(-1);
      if (v === goal) return path[1];
      for (const k of dirs)
        if (possible(v, v + k) && !seen.has(v + k)) {
          seen.add(v + k);
          q.push([...path, v + k]);
        }
    }
  }
  function step() {
    if (frame >= 120) return stop("■");
    const scene = qs("#scenario").value;
    let op = script[frame++];
    if (scene !== "script") {
      let target;
      if (scene === "avoid") target = toward(5);
      if (scene === "home") target = toward(76);
      if (scene === "line" && line.includes(loc))
        target = line[line.indexOf(loc) + 1];
      if (target === undefined)
        return stop(loc === (scene === "home" ? 76 : 5) ? "✓" : "■");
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
    refresh();
  }
  canvas.onclick = (e) => {
    if (timer) return;
    const i =
      Math.floor((e.offsetX / canvas.clientWidth) * 9) +
      9 * Math.floor((e.offsetY / canvas.clientHeight) * 9);
    if ([76, loc].includes(i) || i > 80) return;
    if (blocks.has(i)) blocks.delete(i);
    else blocks.add(i);
    save("blocks", [...blocks]);
    refresh();
  };
  qs("#arm").oninput = refresh;
  bind("#go3d", () => {
    stop();
    frame = 0;
    timer = setInterval(step, 340);
    step();
  });
  bind("#stop3d", () => stop());
  qs("#scenario").onchange = () => stop();
  bind("#clear3d", () => {
    loc = 76;
    count = heading = frame = 0;
    track = [loc];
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
