// Build the distributable first with node tools/fpv.cjs.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import WebSocket from "ws";
import { clamp, courses, gates } from "../fpv/app/course.mjs";
import { canStart, legIndex, validSticks } from "../fpv/app/arena-rules.mjs";
import { scoreboard } from "../fpv/app/arena-scores.mjs";

assert(
  !canStart("relay", 3) &&
    canStart("relay", 4) &&
    !canStart("relay", 5) &&
    canStart("relay", 6),
);
assert(!canStart("tournament", 2) && canStart("tournament", 3));
assert.deepEqual(
  Array.from({ length: 8 }, (_, i) => legIndex(i, 7, 3)),
  [0, 0, 0, 1, 1, 2, 2, 2],
);
assert(!validSticks([0, 0, 0, 1.1]) && !validSticks([0, 0, NaN, 0]));
const port = String(process.env.FPV_ARENA_TEST_PORT || 17892);
const origin = "http://127.0.0.1:" + port;
const dir = mkdtempSync(join(tmpdir(), "mango-arena-"));
const path = join(dir, "scores.json");
const sockets = new Set();
let child;
async function start() {
  child = spawn(process.execPath, ["dist/race.cjs"], {
    env: {
      ...process.env,
      FPV_PORT: port,
      FPV_HOST: "127.0.0.1",
      FPV_SCORES: path,
    },
  });
  child.stderr.pipe(process.stderr);
  await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Server exited");
    }),
  ]);
}
async function stop() {
  for (const ws of sockets) ws.terminate();
  sockets.clear();
  if (child && child.exitCode == null && !child.signalCode) {
    child.kill();
    await once(child, "exit");
  }
}
function client(first) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/race", { origin });
  sockets.add(ws);
  const queue = [];
  const send = (m) => ws.send(JSON.stringify(m));
  ws.on("open", () => send(first));
  ws.on("message", (data) => queue.push(JSON.parse(data)));
  async function wait(type, predicate = () => true, timeout = 12000) {
    const deadline = Date.now() + timeout;
    while (true) {
      while (queue.length) {
        const next = queue.shift();
        if (next.type === type && predicate(next)) return next;
        if (next.type === "error") throw Error(next.message);
      }
      if (ws.readyState > 1)
        throw Error("Connection ended waiting for " + type);
      if (Date.now() >= deadline) throw Error("Timeout waiting for " + type);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  return { ws, wait, send, input: (sticks) => send({ type: "input", sticks }) };
}
const request = async (route) => (await fetch(origin + route)).json();
const down = [0, -1, 0, 0];
async function testPairing() {
  assert((await (await fetch(origin + "/pad")).text()).includes("Код пульта"));
  const desktop = client({ type: "receiver" });
  const { code } = await desktop.wait("pair");
  const phone = client({ type: "pad", code });
  await phone.wait("paired");
  await desktop.wait("paired");
  await client({ type: "pad", code }).wait("error");
  phone.input([0, 0, 20, 0]);
  phone.input(down);
  assert.deepEqual((await desktop.wait("input")).sticks, down);
  const closed = once(desktop.ws, "close");
  phone.ws.close();
  await closed;
  console.log("One-use controller pairing, input validation, disconnect OK");
}
async function testTournament() {
  const password = "private room";
  const a = client({
    type: "create",
    format: "tournament",
    track: 0,
    name: "A",
    password,
  });
  const { code, token } = await a.wait("lobby");
  const rooms = await request("/rooms.json");
  assert(rooms.some((r) => r.code === code && r.locked));
  assert(!JSON.stringify(rooms).includes(password));
  assert(!JSON.stringify(rooms).includes(token));
  await client({ type: "join", name: "B", code }).wait("error");
  await client({ type: "watch", name: "C", code, password: "wrong" }).wait(
    "error",
  );
  await client({ type: "resume", code, token: "000" }).wait("error");
  const b = client({ type: "join", name: "B", code, password });
  const seat = await b.wait("lobby");
  b.ws.terminate();
  await a.wait("lobby", (m) => m.players.some((p) => p.away));
  const resumed = client({ type: "resume", code, token: seat.token });
  assert.equal((await resumed.wait("lobby")).you, seat.you);
  const c = client({ type: "join", name: "C", code, password });
  await a.wait("lobby", (m) => m.players.length === 3);
  a.send({ type: "start" });
  assert.equal((await a.wait("start")).phase, "qualification");
  const spectator = client({ type: "watch", name: "Watcher", code, password });
  const watch = await spectator.wait("lobby");
  assert(watch.viewer && watch.players.length === 3);
  assert.equal((await spectator.wait("start")).phase, "qualification");
  resumed.ws.terminate();
  const replacement = client({ type: "resume", code, token: seat.token });
  assert.equal((await replacement.wait("lobby")).you, seat.you);
  assert.equal((await replacement.wait("start")).phase, "qualification");
  const until = async (type) => {
    await spectator.wait(
      "state",
      (m) => {
        if (m.delay <= 0)
          for (const pilot of [a, replacement, c]) pilot.input(down);
        return m.players.every((p) => p.end);
      },
      18000,
    );
    return spectator.wait(type);
  };
  const final = await until("start");
  assert.equal(final.phase, "final");
  assert.equal(final.qualifiers.length, 3);
  const results = await until("results");
  assert.equal(results.players.length, 3);
  assert(results.players[2].end.includes("Квалификация"));
  assert(!results.players.some((p) => p.name === "Watcher"));
  console.log(
    "Locked room, spectator, lobby and in-flight resume, qualifiers and final OK",
  );
}
async function testRelay() {
  const first = client({
    type: "create",
    format: "relay",
    name: "Relay 1",
    track: 0,
  });
  const { code } = await first.wait("lobby");
  const crew = [first];
  for (let i = 2; i <= 4; i++) {
    const p = client({ type: "join", name: "Relay " + i, code });
    await p.wait("lobby");
    crew.push(p);
  }
  const lobby = await first.wait("lobby", (m) => m.players.length === 4);
  first.send({ type: "start" });
  assert.equal((await first.wait("start")).phase, "relay");
  const course = gates(courses[0]);
  let prev,
    switched = false;
  const deadline = Date.now() + 75000;
  while (Date.now() < deadline) {
    const {
      players: [p, q],
    } = await first.wait("state", (m) => m.delay <= 0);
    assert.equal(p.names.length, 2);
    assert.equal(q.names.length, 2);
    const g = course[p.pose[9]];
    if (!g || p.end) break;
    const driver = p.pose[9] >= 4 ? 2 : 0;
    assert.equal(p.driver, lobby.players[driver].id);
    if (driver === 2) switched = true;
    const [x, y, z] = p.pose;
    const v = (i) =>
      prev && p.time > prev.time
        ? (p.pose[i] - prev.pose[i]) / (p.time - prev.time)
        : 0;
    const steer = (d, s) => clamp(0.45 * d - 0.48 * s, -1, 1);
    crew[driver].input([
      0,
      clamp((g.y - y) * 0.55, -1, 1),
      steer(g.x + g.dx * 1.9 - x, v(0)),
      steer(z - g.z - g.dz * 1.9, -v(2)),
    ]);
    crew[2 - driver].input(down);
    if (!q.end) crew[1].input(down);
    prev = p;
  }
  const result = await first.wait("results");
  assert(switched);
  assert.equal(result.players[0].end, "finish");
  assert.equal(result.players[1].end, "Удар о препятствие");
  console.log(
    "Two relay teams, actual control transfer at gate 4 and server finish OK",
  );
}
try {
  const board = scoreboard(join(dir, "records.json"));
  for (const time of [12, 10, 11])
    board.record(0, [{ names: ["Лена"], end: "finish", time }], false);
  assert.equal(board.public().pilots[0].best[0], 10);
  await start();
  const share = (body, country = origin) =>
    fetch(origin + "/tracks.json", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: country },
      body: JSON.stringify(body),
    });
  assert.equal((await share(courses[0], "https://example.org")).status, 403);
  assert.equal((await share({})).status, 422);
  assert.equal(
    (await share({ ...courses[0], objects: [["wall", 0, 28, 5, 1, 7, 0]] }))
      .status,
    422,
  );
  const { id } = await (await share(courses[0])).json();
  assert(id);
  assert.deepEqual(await request("/tracks.json?id=" + id), courses[0]);
  assert.deepEqual(await (await share(courses[0])).json(), { id });
  assert.equal((await request("/tracks.json")).length, 1);
  await testPairing();
  await Promise.all([testTournament(), testRelay()]);
  const results = await request("/scores.json");
  assert(results.saved);
  assert(!results.pilots.some((p) => p.name === "Watcher"));
  assert.equal(results.pilots.length, 7);
  assert.equal(results.pilots.filter((p) => p.points === 5).length, 2);
  assert(results.pilots.every((p) => !p.best.length));
  assert(!readFileSync(path, "utf8").includes("private room"));
  await stop();
  await start();
  assert.deepEqual(await request("/scores.json"), results);
  assert.deepEqual(await request("/rooms.json"), []);
  assert.deepEqual(await request("/tracks.json"), []);
  console.log("Persistent server pilot ranking after restart OK");
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
