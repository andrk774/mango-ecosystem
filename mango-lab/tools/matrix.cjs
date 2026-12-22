const G = require("../flow/graph"),
  fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const root = path.resolve(process.env.OUT || "out", "matrix");
for (const [name, b] of Object.entries(G.boards)) {
  if (!b.fqbn || (process.argv[2] && process.argv[2] !== name)) continue;
  const p = G.make(name);
  if (name === "dev") {
    for (const [i, row] of [
      ["dht", "threshold", "pixels"],
      ["humidity", "oled"],
      ["pressure", "debug"],
      ["touch", "servo"],
      ["timer", "motor"],
    ].entries())
      G.line(p, row, i + 1);
  }
  if (name === "dev") p.nodes.find((n) => n.type === "motor").pins = [16, 17];
  const dir = path.join(root, name, "Matrix");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "Matrix.ino"), G.compile(p));
  const proc = spawnSync(
    "arduino-cli",
    [
      "compile",
      "-j",
      "3",
      "--fqbn",
      b.fqbn,
      "--output-dir",
      path.dirname(dir),
      dir,
    ],
    { stdio: "inherit" },
  );
  console.log(name, proc.status);
  if (proc.status !== 0) process.exitCode = 1;
}
