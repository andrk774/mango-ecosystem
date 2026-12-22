import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { strict as assert } from "node:assert";
import { gates, courses, clamp } from "../fpv/app/course.mjs";
const port = Number(process.env.FPV_TEST_PORT || 17891);
const origin = "http://127.0.0.1:" + port,
  endpoint = origin.replace("http", "ws") + "/race";
const dir = mkdtempSync(join(tmpdir(), "mango-race-"));
const child = spawn(process.execPath, ["dist/race.cjs"], {
  env: {
    ...process.env,
    FPV_SCORES: join(dir, "scores.json"),
    FPV_PORT: String(port),
    FPV_HOST: "127.0.0.1",
  },
});
child.stderr.pipe(process.stderr);
const abort = setTimeout(() => {
  child.kill();
  process.exit(1);
}, 85000);
try {
  await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("server exited");
    }),
  ]);
  assert(
    (await (await fetch(origin)).text()).includes("window.mangoRace=true"),
  );
  assert.equal((await fetch(origin + "/secret")).status, 404);
  const publish = async (name) => {
    const res = await fetch(origin + "/tracks.json", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ ...courses[0], name }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).id;
  };
  const first = await publish("A");
  for (let i = 1; i < 16; i++) await publish("Route " + i);
  assert.equal(await publish("A"), first);
  await publish("B");
  const shared = await (await fetch(origin + "/tracks.json")).json();
  assert.equal(shared.length, 16);
  assert.deepEqual(
    shared.slice(0, 2).map((r) => r.name),
    ["B", "A"],
  );
  assert.equal(shared.filter((r) => r.id === first).length, 1);
  assert.equal(
    shared.some((r) => r.name === "Route 1"),
    false,
  );
  console.log("Shared tracks, republication order and eviction OK");
  const bad = new WebSocket(endpoint, { origin: "http://example.org" });
  await once(bad, "error");
  assert(bad.readyState !== 1);
  const course = gates(courses[0]);
  const a = new WebSocket(endpoint, { origin }),
    b = new WebSocket(endpoint, { origin });
  const send = (ws, m) => ws.send(JSON.stringify(m));
  let joined = false,
    prev,
    requested = false;
  const result = new Promise((done, reject) => {
    for (const socket of [a, b]) socket.on("error", reject);
    a.on("message", (buf) => {
      const m = JSON.parse(buf);
      if (m.type === "error") reject(Error(m.message));
      if (m.type === "lobby" && !joined) {
        joined = true;
        send(b, { type: "join", name: "Second", code: m.code });
      }
      if (m.type === "lobby" && m.players.length === 2 && !requested) {
        requested = true;
        send(a, { type: "start" });
      }
      if (m.type === "state" && m.delay <= 0) {
        const p = m.players[0],
          g = course[p.pose[9]];
        if (g) {
          const [x, y, z] = p.pose;
          const v = (i) =>
            prev && p.time > prev.time
              ? (p.pose[i] - prev.pose[i]) / (p.time - prev.time)
              : 0;
          const steer = (d, s) => clamp(0.45 * d - 0.48 * s, -1, 1);
          send(a, {
            type: "input",
            sticks: [
              0,
              clamp((g.y - y) * 0.55, -1, 1),
              steer(g.x + g.dx * 1.9 - x, v(0)),
              steer(z - g.z - g.dz * 1.9, -v(2)),
            ],
          });
          prev = p;
        }
        if (!m.players[1].end)
          send(b, { type: "input", sticks: [0, -1, 0, 0] });
      }
      if (m.type === "results") done(m.players);
    });
  });
  await Promise.all([once(a, "open"), once(b, "open")]);
  send(a, { type: "create", name: "First", track: 0 });
  const players = await result;
  console.log(players.map((p) => [p.name, p.end, p.pose[9], p.time]));
  assert.equal(players[0].end, "finish");
  assert.equal(players[0].pose[9], 7);
  assert.equal(players[1].end, "Удар о препятствие");
} finally {
  clearTimeout(abort);
  child.kill();
  rmSync(dir, { recursive: true, force: true });
}
