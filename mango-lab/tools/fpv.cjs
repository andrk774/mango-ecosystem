const fs = require("node:fs"),
  esbuild = require("esbuild");
fs.mkdirSync("dist", { recursive: true });
const read = (path) => fs.readFileSync(path, "utf8");
const notices = ["three", "lucide", "rapier", "qr", "manrope", "ws"]
  .map((key) => key + "\n" + read("docs/licenses/" + key + ".txt"))
  .join("\n")
  .replaceAll("*/", "* /");
const style =
  "/*!\n" +
  notices +
  "\n*/\n" +
  read("fpv/style.css").replace(/\/\*(LATIN|CYRILLIC)\*\//g, (_, lang) =>
    fs
      .readFileSync(
        `node_modules/@fontsource-variable/manrope/files/manrope-${lang.toLowerCase()}-wght-normal.woff2`,
      )
      .toString("base64"),
  );
const bundle = esbuild.buildSync({
  metafile: true,
  entryPoints: ["fpv/app/game.mjs"],
  bundle: true,
  minify: true,
  write: false,
  target: "es2022",
});
const script = bundle.outputFiles[0].text;
const modules = Object.fromEntries(
  Object.entries(Object.values(bundle.metafile.outputs)[0].inputs).map(
    ([key, v]) => [key, v.bytesInOutput],
  ),
);
fs.writeFileSync("dist/fpv-modules.json", JSON.stringify(modules, null, 2));
const html = read("fpv/shell.html")
  .replace("/*STYLE*/", () => style)
  .replace("/*SCRIPT*/", () => script.replace(/<\/script/gi, "<\\/script"));
for (const file of ["Mango-FPV.html", "dist/fpv.html"])
  fs.writeFileSync(file, html);
if (fs.existsSync("fpv/server.mjs"))
  esbuild.buildSync({
    entryPoints: ["fpv/server.mjs"],
    bundle: true,
    platform: "node",
    banner: { js: "/*!\n" + notices + "\n*/" },
    target: "node20",
    format: "cjs",
    outfile: "dist/race.cjs",
    external: ["bufferutil", "utf-8-validate"],
    minify: true,
  });
console.log("Mango FPV", html.length);
const fpv = require("../package.json").version;
const icons = [192, 512].map((size) => {
  const src = "/icon-" + size + ".png";
  fs.copyFileSync("studio" + src, "dist" + src);
  return { src, sizes: size + "x" + size, type: "image/png" };
});
fs.writeFileSync(
  "dist/fpv.webmanifest",
  JSON.stringify({
    name: "Mango FPV",
    short_name: "FPV",
    start_url: "/",
    display: "standalone",
    theme_color: "#102834",
    background_color: "#102834",
    icons,
  }),
);
fs.writeFileSync("dist/version.json", JSON.stringify({ fpv, studio: fpv }));
fs.writeFileSync(
  "dist/fpv-sw.js",
  read("fpv/fpv-sw.js").replace(
    "/*HASH*/",
    require("node:crypto")
      .createHash("sha256")
      .update(html)
      .digest("hex")
      .slice(0, 18),
  ),
);
