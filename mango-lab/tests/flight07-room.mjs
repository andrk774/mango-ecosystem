// Run after building dist/race.cjs. Uses a temporary trusted test certificate.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { request } from "node:https";
import WebSocket from "ws";
import { setTimeout as wait } from "node:timers/promises";

const root = mkdtempSync(join(tmpdir(), "flight07-tls-"));
const port = Number(process.env.FPV_TLS_TEST_PORT || 19715),
  domain = "arena.test",
  host = domain + ":" + port;
const origin = "https://" + host;
const key = join(root, "server.key"),
  cert = join(root, "server.crt");
const sockets = [];
let server;
try {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=" + domain,
      "-addext",
      "subjectAltName=DNS:" + domain,
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  server = spawn(process.execPath, ["dist/race.cjs"], {
    env: {
      ...process.env,
      FPV_HOST: "127.0.0.1",
      FPV_PORT: String(port),
      FPV_TLS_NAME: domain,
      FPV_TLS_KEY: key,
      FPV_TLS_CERT: cert,
      FPV_SCORES: join(root, "scores.json"),
    },
  });
  server.stderr.pipe(process.stderr);
  const ready = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("TLS startup failed");
    }),
  ]);
  assert(ready[0].toString().includes(origin));
  const tls = {
    servername: domain,
    ca: readFileSync(cert),
    headers: { Host: host, Origin: origin },
  };
  function fetch(path, data) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          ...tls,
          method: data ? "POST" : "GET",
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            res.statusCode === 200
              ? resolve(Buffer.concat(chunks).toString())
              : reject(Error("HTTP " + res.statusCode)),
          );
        },
      );
      if (data) {
        req.setHeader("Content-Type", "application/json");
        req.setHeader("Content-Length", Buffer.byteLength(data));
      }
      req.on("error", reject);
      req.end(data);
    });
  }
  assert.match(await fetch("/"), /window\.mangoRace=true/);
  assert.match(await fetch("/pad"), /wss:\/\//);
  const track = JSON.parse(
    await fetch(
      "/tracks.json",
      JSON.stringify({ name: "Sprint demo", map: 0, points: [[0, 3.5, 18]] }),
    ),
  ).id;
  function client(data) {
    const ws = new WebSocket("wss://127.0.0.1:" + port + "/race", {
      ...tls,
      origin,
    });
    sockets.push(ws);
    const queue = [],
      send = (x) => ws.send(JSON.stringify(x));
    ws.on("open", () => send(data));
    ws.on("message", (x) => queue.push(JSON.parse(x)));
    return {
      send,
      async next(type, check = () => true) {
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
          while (queue.length) {
            const event = queue.shift();
            if (event.type === type && check(event)) return event;
            if (event.type === "error") throw Error(event.message);
          }
          await wait(10);
        }
        throw Error("No event " + type);
      },
    };
  }
  const receiver = client({ type: "receiver" });
  const pad = client({ type: "pad", code: (await receiver.next("pair")).code });
  await pad.next("paired");
  await receiver.next("paired");
  pad.send({ type: "input", sticks: [0, 0, 0, 1] });
  assert.equal((await receiver.next("input")).sticks[3], 1);
  const first = client({
    type: "create",
    name: "One",
    category: "Sprint",
    track,
  });
  const { code } = await first.next("lobby");
  assert.match(
    (
      await client({ type: "join", name: "Two", category: "Pico", code }).next(
        "error",
      )
    ).message,
    /Sprint/,
  );
  const other = client({ type: "join", name: "Two", category: "Sprint", code });
  await first.next("lobby", (m) => m.players.length === 2);
  first.send({ type: "start" });
  await first.next("state", (m) => {
    if (m.delay <= 0)
      for (const p of [first, other])
        p.send({ type: "input", sticks: [0, -1, 0, 0] });
    return m.players.every((p) => p.end);
  });
  assert.equal((await first.next("results")).category, "Sprint");
  assert.deepEqual(
    JSON.parse(await fetch("/scores.json")).pilots.map((p) => p.category),
    ["Sprint", "Sprint"],
  );
  console.log(
    "Verified trusted test domain, HTTPS game/pad/map, WSS pairing, class enforcement and server results",
  );
} finally {
  sockets.forEach((s) => s.terminate());
  if (server && server.exitCode == null) {
    server.kill();
    await once(server, "exit");
  }
  rmSync(root, { recursive: true, force: true });
}
