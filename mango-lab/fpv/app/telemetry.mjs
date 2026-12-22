import { $, panel, note } from "./ui.mjs";

// ESP32 is a spectator. Only a fixed display identifier is read from USB.
const encoder = new TextEncoder();
let link;
let connecting = false;

function render(message) {
  const button = $("#oledConnect");
  if (!button) return;
  button.disabled = !navigator.serial || connecting;
  button.textContent = link ? "Отключить" : "Подключить";
  $("#oledState").textContent =
    message ||
    (!navigator.serial
      ? "Откройте игру в Chrome или Edge на компьютере через localhost или HTTPS."
      : connecting
        ? "Проверяем экран…"
        : link
          ? "Подключено. Закройте окно и начните полёт."
          : "Порт закрыт");
}

async function identify(port) {
  const reader = port.readable.getReader();
  const decoder = new TextDecoder();
  const timeout = setTimeout(() => reader.cancel().catch(() => {}), 5000);
  let partial = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      const lines = (partial + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      partial = lines.pop().slice(-64);
      if (lines.some((line) => line.trim() === "MANGO-OLED 1")) return true;
      if (lines.some((line) => line.trim() === "OLED ERROR")) return false;
    }
  } finally {
    clearTimeout(timeout);
    reader.releaseLock();
  }
}

async function connect(button) {
  if (connecting || link) return;
  let port,
    message,
    release,
    opened = false;
  connecting = true;
  render();
  try {
    port = await navigator.serial.requestPort();
    if (!button.isConnected) return;
    release = window.studioHost?.claimPort?.(port);
    await port.open({ baudRate: 115200 });
    opened = true;
    if (!(await identify(port))) {
      message =
        "Экран не ответил. Проверьте прошивку MangoTelemetry, питание и провода OLED.";
      return;
    }
    if (!button.isConnected) return;
    const writer = port.writable.getWriter();
    link = { port, writer, release, busy: false, last: -Infinity };
    port.addEventListener("disconnect", lost);
  } catch (e) {
    message =
      e.name === "NotFoundError"
        ? "Порт не выбран"
        : "Проверьте кабель и закройте программы, которые занимают порт.";
  } finally {
    if (!link) {
      if (opened) await port.close().catch(() => {});
      release?.();
    }
    connecting = false;
    render(message);
  }
}

export async function disconnect() {
  if (!link) return;
  const { port, writer, release } = link;
  link = null;
  port.removeEventListener("disconnect", lost);
  writer.releaseLock();
  render();
  await port.close().catch(() => {});
  release?.();
}

function lost() {
  if (!link) return;
  disconnect();
  note("Связь с экраном ESP32 потеряна");
}
window.addEventListener("pagehide", disconnect);

export function telemetry() {
  panel(
    "Экран ESP32",
    `<p>Подключите по USB плату с прошивкой MangoTelemetry и экраном SSD1306. На нём будут видны скорость, высота, заряд, время и пройденные ворота в полёте и повторе.</p>
    <p>ESP32 DevKit · 3,3 В · OLED 128 × 64 · SDA 21 · SCL 22 · 0x3C. Используйте отдельную плату от таймера Mango Gate.</p>
    <button class="orange" id="oledConnect"></button>
    <p id="oledState" role="status"></p>
    <small>При закрытии окна экран останется подключён. Для отключения вернитесь сюда. Передаются только показатели симулятора.</small>`,
  );
  const button = $("#oledConnect");
  button.onclick = () => (link ? disconnect() : connect(button));
  render();
}

export function sendTelemetry(p, time, total) {
  const active = link;
  if (!active || active.busy) return;
  const now = performance.now();
  if (now - active.last < 100) return;
  const fields = [time * 1000, p[7] * 3.6, p[1] * 10, p[8] * 100, p[9], total];
  if (!fields.every(Number.isFinite)) return;
  const line =
    "F1," + fields.map((n) => Math.max(0, Math.round(n))).join(",") + "\n";
  active.busy = true;
  active.last = now;
  active.writer
    .write(encoder.encode(line))
    .catch(() => {
      if (link === active) lost();
    })
    .finally(() => {
      active.busy = false;
    });
}
