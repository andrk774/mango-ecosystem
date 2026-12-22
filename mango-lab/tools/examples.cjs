const fs = require("node:fs"),
  path = require("node:path"),
  flow = require("../flow/compiler.js");
for (const board of ["dev", "s3"]) {
  const p = flow.make(board),
    name = board === "dev" ? "Light" : "LightS3";
  const dir = path.join(__dirname, "../flow/", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + ".ino"), flow.compile(p));
  fs.writeFileSync(
    path.join(dir, name + ".json"),
    JSON.stringify(p, null, 2) + "\n",
  );
}
