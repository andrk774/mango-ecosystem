import { invitationStatus } from "./app/reachability.mjs";
import { sharedTracks } from "./shared.mjs";
const share = sharedTracks();
import http from "node:http";
import https from "node:https";
import { isIPv4 } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { Flight, loadPhysics, stepSize } from "./app/physics.mjs";
import { courses, presets, fmt } from "./app/course.mjs";
import { scoreboard } from "./app/arena-scores.mjs";
import { controllerHTML } from "./app/arena-pad.mjs";
import {
  formats,
  classes,
  ranks,
  validName,
  validSticks,
  canStart,
  legIndex,
  teams,
  place,
  teamStandings,
} from "./app/arena-rules.mjs";

let host = process.env.FPV_HOST || "127.0.0.1",
  port = Number(process.env.FPV_PORT || 8791);
if (
  !isIPv4(host) ||
  !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host)
)
  throw Error("Use a loopback or private local IPv4 address of one interface");
const source = typeof __dirname === "string" ? __dirname : "dist";
const page = readFileSync(resolve(source, "fpv.html"), "utf8").replace(
  "<script>",
  "<script>window.mangoRace=true;",
);
const scores = scoreboard(
  resolve(process.env.FPV_SCORES || "mango-scores.json"),
);
const rooms = new Map(),
  pairings = new Map();
const assets = new Map();
for (const [file, mime] of Object.entries({
  "fpv.webmanifest": "application/manifest+json",
  "fpv-sw.js": "text/javascript",
  "icon-192.png": "image/png",
  "icon-512.png": "image/png",
  "version.json": "application/json",
})) {
  const path = resolve(source, file);
  if (existsSync(path)) assets.set("/" + file, [mime, readFileSync(path)]);
}
let studio;
const standalone = typeof module === "undefined" || require.main === module;
const secure =
  standalone &&
  !!(
    process.env.FPV_TLS_CERT ||
    process.env.FPV_TLS_KEY ||
    process.env.FPV_TLS_NAME
  );
const domain = (secure && process.env.FPV_TLS_NAME) || host;
if (
  secure &&
  (!process.env.FPV_TLS_CERT ||
    !process.env.FPV_TLS_KEY ||
    !/^[a-z0-9.-]{1,253}$/i.test(domain))
)
  throw Error("Set FPV_TLS_CERT, FPV_TLS_KEY and optional FPV_TLS_NAME");
const protocol = secure ? "https://" : "http://";
const authority = () =>
  secure ? domain + (port === 443 ? "" : ":" + port) : host + ":" + port;
const allowed = (req) =>
  req.headers.host === authority() ||
  (studio && req.headers.host === "localhost:" + port);
const server = secure
  ? https.createServer({
      cert: readFileSync(process.env.FPV_TLS_CERT),
      key: readFileSync(process.env.FPV_TLS_KEY),
      minVersion: "TLSv1.2",
    })
  : http.createServer();
server.on("request", (req, res) => {
  function serve(mime, data) {
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
    });
    res.end(data);
  }
  if (allowed(req) && req.url.startsWith("/tracks.json"))
    return share(req, res, serve);
  if (allowed(req) && req.method === "GET") {
    if (!studio && req.url === "/")
      return serve("text/html; charset=utf-8", page);
    if (req.url === "/pad")
      return serve("text/html; charset=utf-8", controllerHTML);
    if (!studio && assets.has(req.url)) return serve(...assets.get(req.url));
    if (req.url === "/invite-check.json")
      return serve(
        "application/json",
        JSON.stringify({ status: invitationStatus(host, wss.clients) }),
      );
    if (req.url === "/rooms.json") {
      const list = [...rooms.values()]
        .filter((r) => !r.done)
        .map((r) => ({
          code: r.code,
          track: r.track,
          courseName: r.course.name,
          format: r.format,
          category: r.category,
          phase: r.phase,
          locked: !!r.password,
          pilots: pilots(r).length,
          viewers: r.group.filter((p) => p.viewer).length,
        }));
      return serve("application/json", JSON.stringify(list));
    }
    if (req.url === "/scores.json")
      return serve("application/json", JSON.stringify(scores.public()));
  }
  if (studio)
    return studio(req, res).catch(() => {
      res.writeHead(500);
      res.end();
    });
  res.writeHead(404);
  res.end();
});
const wss = new WebSocketServer({
  server,
  path: "/race",
  maxPayload: 512,
  perMessageDeflate: false,
  verifyClient: ({ req, origin }) =>
    allowed(req) && origin === protocol + req.headers.host,
});

const zero = [0, 0, 0, 0],
  grace = 20000;
const random = (bytes) => randomBytes(bytes).toString("hex").toUpperCase();
function codeFor(map, bytes) {
  let code;
  do {
    code = random(bytes);
  } while (map.has(code));
  return code;
}
const pilots = (room) => room.group.filter((p) => !p.viewer);
function send(p, data) {
  if (
    p.ws.readyState === 1 &&
    (p.ws.bufferedAmount < 40000 || data.type !== "state")
  )
    p.ws.send(JSON.stringify(data));
}
function event(room, p, note) {
  const records = room.events;
  records.push({
    stamp: Date.now(),
    phase: room.phase || "lobby",
    name: p.name,
    note,
  });
  if (records.length > 500) records.shift();
}
function signal(p) {
  return {
    id: p.id,
    name: p.name,
    ms: p.ms ?? null,
    loss: p.probes ? Math.round((100 * (p.lost || 0)) / p.probes) : 0,
    last: p.lastSync ?? null,
  };
}
function lobby(room, only) {
  const players = pilots(room).map(({ id, name, until }) => ({
    id,
    name,
    away: !!until,
  }));
  for (const p of only ? [only] : room.group)
    send(p, {
      type: "lobby",
      you: p.id,
      token: p.token,
      viewer: p.viewer,
      code: room.code,
      owner: players[0]?.id,
      track: room.track,
      course: typeof room.track === "string" ? room.course : undefined,
      format: room.format,
      category: room.category,
      locked: !!room.password,
      phase: room.phase,
      players,
      viewers: room.group.length - players.length,
    });
}
function announce(room, p) {
  send(p, {
    type: "start",
    phase: room.phase,
    qualifiers: room.qualifiers,
    finalists: room.finalists,
    delay: room.start - performance.now(),
    loading: !!room.wait,
    needsReady: room.wait?.has(p.id) || false,
  });
}
function start(room, racers, phase) {
  room.phase = phase;
  if (room.sync) {
    room.wait = new Set(racers.map((p) => p.id));
    room.loading = performance.now();
  }
  room.start = performance.now() + (phase === "final" ? 8000 : 3000);
  room.next = room.start;
  room.last = 0;
  const relay = phase === "relay";
  const crews = relay
    ? teams.map((_, i) => racers.filter((p, k) => k % 2 === i))
    : racers.map((p) => [p]);
  room.entries = crews.map((crew, i) => ({
    crew,
    id: crew[0].id,
    name: relay ? teams[i] : crew[0].name,
    team: room.format === "squads" ? i % 2 : undefined,
    flight: new Flight(room.course, presets[classes[room.category]]),
    frames: [],
  }));
  for (const e of room.entries) {
    // The authoritative simulation uses the same conservative boxes as solo flight.
    e.flight.addObstacles(room.course.objects);
    e.frames.push([0, ...e.flight.pose()]);
    event(room, e, "Стартовый список");
  }
  for (const p of room.group) {
    p.sticks = zero;
    announce(room, p);
  }
}
function free(room) {
  for (const e of room.entries || []) e.flight.dispose();
  room.entries = null;
}
function dispose(room) {
  rooms.delete(room.code);
  free(room);
  for (const p of room.group) {
    p.room = null;
    p.ws.close();
  }
}
function leave(p) {
  const room = p.room;
  if (!room) return;
  event(room, p, "Выход");
  room.wait?.delete(p.id);
  p.room = null;
  room.group = room.group.filter((q) => q !== p);
  if (!room.start) {
    if (!pilots(room).length) dispose(room);
    else lobby(room);
  } else if (!room.group.length) dispose(room);
}
function driver(entry) {
  const { flight: f, crew } = entry;
  return crew[legIndex(f.index, f.gates.length, crew.length)];
}
function snapshot(e) {
  return {
    id: e.id,
    name: e.name,
    names: e.crew.map((p) => p.name),
    ids: e.crew.map((p) => p.id),
    driver: driver(e).id,
    model: driver(e).id,
    pose: e.flight.pose(),
    time: e.flight.t,
    splits: e.flight.splits,
    team: e.team,
    end: e.flight.end,
  };
}
function complete(room, players, now) {
  players.sort(place);
  const positions = ranks(players, stepSize);
  players.forEach((p, i) => (p.rank = positions[i]));
  scores.record(
    room.track,
    players,
    room.format === "relay",
    room.format === "tournament"
      ? { event: room.event, phase: room.phase, course: room.course.name }
      : null,
    room.category,
  );
  room.replays.push({
    phase: room.phase,
    players: room.entries.map((e) => ({
      name: e.name,
      time: e.flight.t,
      splits: e.flight.splits,
      frames: e.frames,
    })),
  });
  free(room);
  if (room.phase === "qualification") {
    const finalists = players
      .map((result) => room.group.find((p) => p.id === result.id))
      .filter(Boolean)
      .slice(0, 2);
    if (finalists.length === 2) {
      room.qualifiers = players;
      room.finalists = finalists.map((p) => p.name);
      return start(room, finalists, "final");
    }
  }
  if (room.qualifiers) {
    for (const q of room.qualifiers)
      if (!players.some((p) => p.id === q.id)) {
        players.push({
          ...q,
          rank: players.length + 1,
          end: "Квалификация · " + (q.end === "finish" ? fmt(q.time) : q.end),
        });
      }
  }
  room.done = {
    type: "results",
    category: room.category,
    event: room.event,
    players,
    events: room.events,
    replays: room.replays,
    teams: room.format === "squads" ? teamStandings(players) : undefined,
    owner: pilots(room)[0]?.id,
    track: room.track,
    course: typeof room.track === "string" ? room.course : undefined,
  };
  room.expiry = now + grace;
  for (const p of room.group) send(p, room.done);
}
function nextRelayModel(room, e) {
  const previous = e.flight;
  const f = new Flight(room.course, presets[classes[room.category]]);
  f.addObstacles(room.course.objects);
  // Keep timing and spatial continuity at the gate. Each pilot flies
  // a fresh model, with its own battery, motors, controller and damage.
  for (const k of ["t", "index", "splits", "heading"]) f[k] = previous[k];
  f.pos.copy(previous.pos);
  f.rot.copy(previous.rot);
  f.vel.copy(previous.vel);
  f.body.setTranslation(f.pos, true);
  f.body.setRotation(f.rot, true);
  f.body.setLinvel(f.vel, true);
  f.body.setAngvel(previous.body.angvel(), true);
  previous.dispose();
  e.flight = f;
  const p = driver(e);
  p.sticks = zero;
  event(room, p, "Новый этап · передача на воротах №" + f.index);
}
function simulate(room, now) {
  if (room.done) {
    if (now >= room.expiry) dispose(room);
    return;
  }
  for (const p of room.group) if (p.until && now >= p.until) leave(p);
  if (!room.start || !room.entries) {
    if (now - room.created > 900000) dispose(room);
    return;
  }
  if (room.wait) {
    if (room.wait.size) {
      if (now - room.loading > 90000) {
        for (const p of room.group)
          send(p, {
            type: "error",
            message: "Участники не подтвердили готовность за 90 секунд.",
          });
        dispose(room);
      }
      return;
    }
    room.wait = null;
    room.start = room.next = now + 3000;
    for (const p of room.group) send(p, { type: "countdown" });
  }
  while (room.next <= now) {
    for (const e of room.entries) {
      if (e.flight.end) continue;
      const p = driver(e),
        index = e.flight.index;
      if (!p.room) e.flight.end = "Отключение";
      else e.flight.step(p.until || now - p.seen > 500 ? zero : p.sticks);
      if (e.flight.index !== index)
        event(room, p, "Ворота №" + e.flight.index + " · " + fmt(e.flight.t));
      if (!e.flight.end && driver(e) !== p) nextRelayModel(room, e);
      if (e.flight.end)
        event(
          room,
          p,
          (e.flight.end === "finish" ? "Финиш" : e.flight.end) +
            " · " +
            fmt(e.flight.t),
        );
      if (
        (Math.round(e.flight.t / stepSize) % 24 === 0 || e.flight.end) &&
        e.flight.t > e.frames.at(-1)[0]
      ) {
        e.frames.push([
          e.flight.t,
          ...e.flight.pose().map((v) => +v.toFixed(4)),
        ]);
      }
    }
    room.next += stepSize * 1000;
  }
  if (now - room.last < 32) return;
  room.last = now;
  const players = room.entries.map(snapshot);
  const connections = pilots(room).map(signal);
  for (const p of room.group)
    send(p, { type: "state", players, delay: room.start - now, connections });
  if (players.every((p) => p.end)) complete(room, players, now);
}

wss.on("connection", (ws, req) => {
  const peer = req.socket.remoteAddress;
  ws.external = isIPv4(peer) && peer !== host && !peer.startsWith("127.");
  ws.on("error", () => ws.terminate());
  if (wss.clients.size > 48) return ws.close();
  let p = { ws, id: random(6), sticks: zero, seen: 0 };
  const idle = setTimeout(() => {
    if (!p.room && !p.partner) ws.close();
  }, 120000);
  let since = performance.now(),
    count = 0;
  function fail(message) {
    send(p, { type: "error", message });
    ws.close();
  }
  ws.alive = true;
  ws.on("pong", (payload) => {
    if (p.probe && payload.toString() === String(p.probe)) {
      p.ms = Math.round(performance.now() - p.probe);
      p.probe = 0;
      p.lastSync = Date.now();
    }
    ws.alive = true;
  });
  ws.probePilot = () => {
    if (p.probe) p.lost = (p.lost || 0) + 1;
    p.probes = (p.probes || 0) + 1;
    p.probe = performance.now();
    ws.ping(String(p.probe));
  };
  ws.on("close", () => {
    clearTimeout(idle);
    if (p.ws !== ws) return;
    if (p.pairCode && pairings.get(p.pairCode) === p)
      pairings.delete(p.pairCode);
    if (p.partner) p.partner.ws.close();
    if (!p.room) return;
    p.sticks = zero;
    p.until = performance.now() + grace;
    event(p.room, p, "Потеря связи");
    if (p.room.wait && p.room.entries.some((e) => e.crew.includes(p)))
      p.room.wait.add(p.id);
    if (!p.room.start) lobby(p.room);
  });
  ws.on("message", (payload, binary) => {
    const now = performance.now();
    if (p.ws !== ws || ws.readyState !== 1) return;
    if (now - since >= 1000) {
      since = now;
      count = 0;
    }
    if (++count > 100 || binary) return ws.close();
    let m;
    try {
      m = JSON.parse(payload);
    } catch {
      return ws.close();
    }
    if (!m || typeof m !== "object") return ws.close();
    if (p.partner || p.pairCode) {
      if (p.pad && m.type === "input" && validSticks(m.sticks))
        send(p.partner, { type: "input", sticks: m.sticks });
      return;
    }
    if (!p.room) {
      if (m.type === "receiver") {
        p.pairCode = codeFor(pairings, 4);
        pairings.set(p.pairCode, p);
        return send(p, { type: "pair", code: p.pairCode });
      }
      if (m.type === "pad") {
        const receiver = pairings.get(m.code);
        if (!receiver || receiver.ws.readyState !== 1)
          return fail("Код недоступен. Создайте новый.");
        pairings.delete(m.code);
        p.pad = true;
        p.partner = receiver;
        receiver.partner = p;
        send(receiver, { type: "paired" });
        return send(p, { type: "paired" });
      }
      if (m.type === "resume") {
        const room = rooms.get(m.code),
          old = room?.group.find((q) => q.token === m.token);
        if (
          !old ||
          typeof m.token !== "string" ||
          (old.until && now >= old.until)
        )
          return fail("Сеанс истёк. Подключитесь к комнате заново.");
        const previous = old.ws;
        p = old;
        p.ws = ws;
        p.until = 0;
        event(room, p, "Переподключение");
        p.sticks = zero;
        previous.close(4001, "Resumed in another connection");
        if (room.done) return send(p, room.done);
        lobby(room, room.start ? p : null);
        if (room.start) announce(room, p);
        return;
      }
      if (!["create", "join", "watch"].includes(m.type) || !validName(m.name))
        return fail("Проверьте имя");
      p.name = m.name.trim();
      p.viewer = m.type === "watch";
      const password = m.password ?? "";
      if (typeof password !== "string" || password.length > 32)
        return fail("Допустимо до 32 символов пароля");
      if (m.type === "create") {
        if (rooms.size >= 48) return fail("Все комнаты заняты");
        const course = Number.isInteger(m.track)
          ? courses[m.track]
          : typeof m.track === "string"
            ? share.get(m.track)
            : null;
        if (!course) return fail("Нет такой трассы");
        const category = m.category ?? "Scout";
        if (typeof category !== "string" || !Object.hasOwn(classes, category))
          return fail("Неизвестный класс");
        p.category = category;
        const format = m.format ?? "race";
        if (typeof format !== "string" || !Object.hasOwn(formats, format))
          return fail("Нет такого формата");
        const code = codeFor(rooms, 3);
        p.room = {
          track: m.track,
          course,
          category,
          events: [],
          event: random(12),
          replays: [],
          sync: m.sync === true,
          code,
          created: now,
          group: [],
          password,
          format,
        };
        rooms.set(code, p.room);
      } else {
        const room = rooms.get(m.code);
        if (
          !room ||
          room.done ||
          room.group.length >= 16 ||
          (!p.viewer && (room.start || pilots(room).length >= 6))
        )
          return fail("Комната недоступна. Попробуйте войти зрителем.");
        if (room.password !== password) return fail("Проверьте пароль комнаты");
        if (
          !p.viewer &&
          pilots(room).some(
            (q) =>
              q.name.normalize().toLowerCase() ===
              p.name.normalize().toLowerCase(),
          )
        )
          return fail("Выберите другое имя. Этот пилот уже в комнате.");
        p.category = m.category ?? "Scout";
        if (!p.viewer && p.category !== room.category)
          return fail("Выберите класс " + room.category);
        p.room = room;
      }
      p.token = random(16);
      p.room.group.push(p);
      event(p.room, p, p.viewer ? "Зритель" : "Вход");
      lobby(p.room, p.room.start ? p : null);
      if (p.room.start) announce(p.room, p);
      return;
    }
    const r = p.room;
    if (m.type === "leave") {
      leave(p);
      return ws.close();
    }
    if (p.viewer || r.done) return;
    if (
      m.type === "ready" &&
      r.wait &&
      m.phase === r.phase &&
      r.wait.delete(p.id)
    ) {
      event(r, p, "Готов");
      return;
    }
    if (m.type === "start" && !r.start) {
      const list = pilots(r);
      if (
        list[0] === p &&
        canStart(r.format, list.length) &&
        (r.format !== "relay" || r.course.points.length >= list.length / 2) &&
        list.every((q) => !q.until && q.category === r.category)
      )
        start(r, list, r.format === "tournament" ? "qualification" : r.format);
    }
    if (
      m.type === "input" &&
      r.start &&
      validSticks(m.sticks) &&
      r.entries.some((e) => driver(e) === p)
    ) {
      p.sticks = m.sticks;
      p.seen = now;
    }
  });
});
// Share the race routes with the loopback-only compiler. Never serve the
// compiler on FPV_HOST, even if a LAN address is configured for race mode.
export function startStudio(localPort, handle) {
  host = "127.0.0.1";
  port = localPort;
  studio = handle;
  return startServer();
}
if (standalone) startServer();
async function startServer() {
  await loadPhysics();
  setInterval(() => {
    const now = performance.now();
    for (const room of rooms.values()) simulate(room, now);
  }, 8);
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.probePilot();
      }
    }
  }, 5000);
  server.listen(port, host, () =>
    console.log(
      `Mango ${studio ? "Studio" : "FPV"} ${protocol}${authority()}/`,
    ),
  );
}
