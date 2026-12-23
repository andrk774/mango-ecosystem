// Local build and optional assistant. Never accept a sketch, path or shell command.
const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const execFile = require("node:util").promisify(
  require("node:child_process").execFile,
);
const Graph = require("../flow/graph");
const FlowLab = require("../studio/engineering07");
const port = Number(process.env.MANGO_PORT || 8790);
const files = {
  "/version.json": "application/json",
  "/fpv.html": "text/html; charset=utf-8",
  "/index.html": "text/html; charset=utf-8",
  "/manifest.webmanifest": "application/manifest+json",
  "/sw.js": "text/javascript",
  "/icon-192.png": "image/png",
  "/icon-512.png": "image/png",
};
async function localText({ text }) {
  const model = process.env.MANGO_OLLAMA_MODEL;
  if (!model || typeof text !== "string" || text.length > 16000)
    throw Error("MANGO_OLLAMA_MODEL · 16 KB");
  const r = await fetch("http://127.0.0.1:11434/api/generate", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({
      model,
      prompt: text,
      stream: false,
      options: { num_predict: 800 },
    }),
  });
  if (!r.ok) throw Error("Ollama HTTP " + r.status);
  return { advice: String((await r.json()).response || "").slice(0, 5000) };
}

async function preflight(fqbn, code, env) {
  async function info(...args) {
    try {
      return JSON.parse(
        (
          await execFile("arduino-cli", [...args, "--json"], {
            env,
            timeout: 30000,
            maxBuffer: 32 * 1024 * 1024,
          })
        ).stdout,
      );
    } catch (e) {
      throw Error(
        e.code === "ENOENT"
          ? "arduino-cli not found"
          : "arduino-cli " +
              args.join(" ") +
              " · " +
              String(e.stderr || e.message).slice(-300),
      );
    }
  }
  const core = fqbn.split(":").slice(0, 2).join(":");
  const cli = (await info("version")).VersionString;
  const installed = (await info("core", "list")).platforms?.find(
    (x) => x.id === core,
  )?.installed_version;
  if (!installed) throw Error(core + " not installed");
  const libs =
    (await info("lib", "list")).installed_libraries?.map((x) => x.library) ||
    [];
  const names = {
    "Adafruit_BME280.h": "Adafruit BME280 Library",
    "Adafruit_FT6206.h": "Adafruit FT6206 Library",
    "DHT.h": "DHT sensor library",
    "Servo.h": "Servo",
    "OneWire.h": "OneWire",
    "DallasTemperature.h": "DallasTemperature",
    "Adafruit_SSD1306.h": "Adafruit SSD1306",
    "Adafruit_ST7789.h": "Adafruit ST7735 and ST7789 Library",
    "Adafruit_GFX.h": "Adafruit GFX Library",
    "Adafruit_NeoPixel.h": "Adafruit NeoPixel",
  };
  const needed = Object.entries(names)
    .filter(([header]) => code.includes("<" + header + ">"))
    .map(([, name]) => name);
  const missing = needed.filter((name) => !libs.some((x) => x.name === name));
  if (missing.length)
    throw Error("Libraries not installed · " + missing.join(", "));
  return {
    cli,
    core,
    installed,
    libraries: needed.map((name) => [
      name,
      libs.find((x) => x.name === name).version,
    ]),
  };
}
async function build(p) {
  return compile("Flow", p.board, Graph.compile(p));
}
async function accessory({ name }) {
  if (!["MangoTelemetry", "MangoGate"].includes(name))
    throw Error("Unknown device");
  const directory = path.join(__dirname, "../fpv/timer", name);
  let code = await fs.readFile(path.join(directory, name + ".ino"), "utf8");
  if (name === "MangoTelemetry") {
    const header = await fs.readFile(path.join(directory, "Frame.h"), "utf8");
    code = code.replace('#include "Frame.h"', () =>
      header.replace("#pragma once", ""),
    );
  }
  return compile(name, "dev", code);
}
async function compile(
  name,
  board,
  code,
  includeSymbols = false,
  clean = false,
) {
  const fqbn = Graph.boards[board].fqbn;
  if (!fqbn) throw Error("Export only");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mango-flow-"));
  try {
    const src = path.join(dir, name),
      out = path.join(dir, "out");
    await fs.mkdir(src);
    await fs.writeFile(path.join(src, name + ".ino"), code);
    let log, toolchain;
    try {
      const { GEMINI_API_KEY, ...env } = process.env;
      if (clean) env.ARDUINO_BUILD_CACHE_PATH = path.join(dir, "cache");
      toolchain = await preflight(fqbn, code, env);
      const res = await execFile(
        "arduino-cli",
        [
          "compile",
          ...(clean
            ? ["--clean", "--build-path", path.join(dir, "build")]
            : []),
          "-j",
          "2",
          "--fqbn",
          fqbn,
          "--output-dir",
          out,
          src,
        ],
        { timeout: 240000, maxBuffer: 1024 * 1024, env },
      );
      log = res.stdout;
    } catch (e) {
      throw Error(
        e.code === "ENOENT"
          ? "arduino-cli not found"
          : String(e.stderr || e.message || "Build timeout").slice(-2400),
      );
    }
    const ext =
      board === "nano" ? "hex" : board === "d1" ? "bin" : "merged.bin";
    const file = name + ".ino." + ext;
    const image = await fs.readFile(path.join(out, file));
    const app =
      ext === "merged.bin"
        ? await fs.readFile(path.join(out, name + ".ino.bin"))
        : null;
    const hash = (v) =>
      require("node:crypto").createHash("sha256").update(v).digest("hex");
    const partitions = app ? FlowLab.partitions(image.subarray(0x8000)) : [];
    const ota = app ? FlowLab.otaSpace(partitions, app.length) : null;
    const symbols = app
      ? await fs.readFile(path.join(out, name + ".ino.elf"))
      : null;
    const memory = {
      flash: Number(log.match(/Sketch uses (\d+)/i)?.[1]) || null,
      ram: Number(log.match(/Global variables use (\d+)/i)?.[1]) || null,
    };
    return {
      log: log.slice(-2000),
      memory,
      manifest: {
        name,
        file,
        at: new Date().toISOString(),
        board,
        fqbn,
        code,
        toolchain,
        memory,
        sha256: hash(image),
        appSha256: app ? hash(app) : null,
        partitions,
        ota,
        symbolsSha256: symbols ? hash(symbols) : null,
      },
      // The ESP ROM exposes MD5 for checking flash transfers. The manifest
      // independently identifies the local build by SHA-256.
      romChecksum: app
        ? require("node:crypto").createHash("md5").update(image).digest("hex")
        : undefined,
      ota: ota?.ok ? app.toString("base64") : undefined,
      file,
      data: image.toString("base64"),
      symbols: includeSymbols ? symbols?.toString("base64") : undefined,
    };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
async function assist({ text, photo }) {
  require("../flow/privacy.js")(text);
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Error("GEMINI_API_KEY · провайдер не настроен");
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw Error("GEMINI_MODEL");
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      model +
      ":generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify(Graph.cloudBody(text, photo)),
    },
  );
  if (!r.ok) throw Error("Gemini · HTTP " + r.status);
  const response = await r.json();
  const { advice, chain } = JSON.parse(
    response.candidates[0].content.parts[0].text,
  );
  if (typeof advice !== "string") throw Error("Gemini JSON");
  let graph = null;
  if (
    Array.isArray(chain) &&
    chain.length >= 2 &&
    chain.length <= 8 &&
    chain.every((t) => typeof t === "string" && Object.hasOwn(Graph.def, t))
  ) {
    try {
      const p = Graph.make("dev", chain);
      Graph.validate(p);
      graph = p;
    } catch {}
  }
  return {
    advice: advice.slice(0, 5000),
    graph,
    tokens: response.usageMetadata?.totalTokenCount,
  };
}
let busy = false;
async function handle(req, res) {
  const host = req.headers.host;
  const send = (status, data, type = "application/json") => {
    res.writeHead(status, {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
    });
    res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };
  if (!["127.0.0.1:" + port, "localhost:" + port].includes(host))
    return send(403, {});
  const file = req.url === "/" ? "/index.html" : req.url;
  if (req.method === "GET" && Object.hasOwn(files, file)) {
    const data = await fs.readFile(path.join(__dirname, "../dist", file));
    // Only this server has the WebSocket endpoints. Static hosting also works.
    return send(
      200,
      file === "/index.html"
        ? Buffer.from(
            data
              .toString()
              .replace("<body class=studio>", "<body class=studio data-arena>"),
          )
        : data,
      files[file],
    );
  }
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json" ||
    ![
      "/compile",
      "/compile-clean",
      "/compile-symbols",
      "/accessory",
      "/assistant",
      "/local-text",
    ].includes(file)
  )
    return send(403, {});
  if (busy) return send(429, { error: "Busy" });
  busy = true;
  try {
    let bytes = 0,
      parts = [];
    for await (const data of req) {
      bytes += data.length;
      if (bytes > (file === "/assistant" ? 3000000 : 100000))
        return send(413, { error: "Size limit" });
      parts.push(data);
    }
    const input = JSON.parse(Buffer.concat(parts));
    const run = {
      "/compile": build,
      "/compile-clean": async (p) =>
        (await compile("Flow", p.board, Graph.compile(p), false, true))
          .manifest,
      "/compile-symbols": (p) =>
        compile("Flow", p.board, Graph.compile(p), true),
      "/local-text": localText,
      "/assistant": assist,
      "/accessory": accessory,
    }[file];
    send(200, await run(input));
  } catch (e) {
    send(400, { error: e.message.slice(0, 2500) });
  } finally {
    busy = false;
  }
}
if (require.main === module)
  require("../dist/race.cjs").startStudio(port, handle);
module.exports = { handle, build };
