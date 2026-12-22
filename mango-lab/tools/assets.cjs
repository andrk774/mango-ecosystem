const fs = require("node:fs");
fs.mkdirSync("dist", { recursive: true });
require("esbuild").buildSync({
  entryPoints: ["studio/vendor.js"],
  bundle: true,
  minify: true,
  globalName: "LabKit",
  format: "iife",
  outfile: "dist/vendor.js",
  legalComments: "inline",
  target: "es2022",
});
