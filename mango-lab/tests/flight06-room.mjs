// Run with a fresh local dist/race.cjs. No connection beyond loopback.
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
const origin = "http://127.0.0.1:" + (process.env.FPV_PORT || 8791);
const connections = [];
async function connect(first) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/race", { origin });
  connections.push(ws);
  const events = [];
  ws.on("message", (raw) => events.push(JSON.parse(raw)));
  const send = (data) => ws.send(JSON.stringify(data));
  const wait = async (type, predicate = () => true) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      while (events.length) {
        const m = events.shift();
        if (m.type === type && predicate(m)) return m;
        if (m.type === "error") throw Error(m.message);
      }
      await delay(15);
    }
    throw Error("Timeout " + type);
  };
  await once(ws, "open");
  send(first);
  return { events, send, wait };
}
try {
  const track = {
    name: "Flight 06",
    points: [[0, 3.5, 20]],
    map: 0,
    gateSize: 2,
    objects: [["wall", 13, 4, 5, 1, 5, 0]],
  };
  const published = await fetch(origin + "/tracks.json", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(track),
  });
  assert.equal(published.status, 200);
  const { id } = await published.json();
  const bad = await connect({
    type: "create",
    track: "dead",
    sync: true,
    name: "Test",
  });
  await bad.wait("error");
  const first = await connect({
    type: "create",
    format: "tournament",
    track: id,
    sync: true,
    name: "First",
  });
  const { code, course } = await first.wait("lobby");
  assert.deepEqual(course, track);
  const pilots = [];
  for (const name of ["A", "B", "C"]) {
    const client = await connect({ type: "join", code, name });
    const { you } = await client.wait("lobby");
    pilots.push({ ...client, id: you });
  }
  first.send({ type: "leave" });
  const host = pilots[0];
  await host.wait("lobby", (m) => m.owner === host.id);
  host.send({ type: "start" });
  for (const phase of ["qualification", "final"]) {
    const ready = [];
    for (const p of pilots) {
      const start = await p.wait("start");
      assert.equal(start.phase, phase);
      assert(start.loading);
      if (start.needsReady) ready.push(p);
    }
    assert.equal(ready.length, phase === "final" ? 2 : 3);
    for (const p of ready.slice(1)) p.send({ type: "ready", phase });
    await delay(300);
    assert(!host.events.some((m) => ["state", "countdown"].includes(m.type)));
    ready[0].send({ type: "ready", phase });
    await host.wait("countdown");
    await host.wait("state", (m) => {
      assert.equal(m.connections.length, 3);
      if (m.delay <= 0)
        for (const p of ready) p.send({ type: "input", sticks: [0, -1, 0, 0] });
      return m.players.every((v) => v.end);
    });
  }
  const results = await host.wait("results");
  assert.equal(results.owner, host.id);
  assert.equal(results.events.filter((v) => v.note === "Готов").length, 5);
  assert.equal(results.replays.length, 2);
  assert(
    results.replays.every((r) => r.players.every((p) => p.frames.length > 2)),
  );
  assert(
    (await (await fetch(origin + "/scores.json")).json()).tournaments.some(
      (b) => b.course === track.name && b.final.length === 2,
    ),
  );
  console.log(
    "Checked map, new owner, readiness, slow pilot, judge replays and saved final OK",
  );
} finally {
  for (const ws of connections) ws.close();
}
