import { $, panel, note, download, close } from "./ui.mjs";
import pkg from "../../package.json" with { type: "json" };
const version = pkg.version;
let upgrade = "",
  install;
async function check() {
  if (
    !/^https?:$/.test((window.studioHost?.location ?? location).protocol) ||
    location.hostname.endsWith("androidplatform.net")
  )
    return "Обновления доступны при запуске через сервер.";
  try {
    const r = await fetch("/version.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw Error();
    const { fpv } = await r.json();
    if (!/^\d+\.\d+\.\d+$/.test(fpv)) throw Error();
    if (fpv.localeCompare(version, "en", { numeric: true }) > 0) {
      upgrade = fpv;
      return "На сервере доступна версия " + fpv + ". Обновите страницу.";
    }
    return "Версия актуальна для этого сервера.";
  } catch {
    return "Сервер версий недоступен.";
  }
}
export async function setupPortable() {
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    install = e;
  });
  if (
    !window.studioHost &&
    window.mangoRace &&
    "serviceWorker" in navigator &&
    window.isSecureContext
  ) {
    const tag = document.createElement("link");
    tag.rel = "manifest";
    tag.href = "/fpv.webmanifest";
    document.head.append(tag);
    try {
      await navigator.serviceWorker.register("/fpv-sw.js");
    } catch {
      note("Офлайн-кэш недоступен");
    }
  }
  if (!navigator.onLine) return;
  const msg = await check();
  if (upgrade) note(msg);
}
export function toolsMenu() {
  panel(
    "Инструменты",
    `<div class="rack"><button data-act="cinema">Графика и FPV</button><button data-act="settings">Управление</button><button data-act="tips">Как летать</button></div>
 <div class="tiny">Оборудование</div><div class="rack"><button data-act="phone">Телефон-пульт</button><button data-act="telemetry">Экран ESP32</button><button data-act="timing">Таймер ESP32</button></div>
 <div class="tiny">Mango FPV · ${version} Preview</div><p id="version">Для установки запустите сервер гонок на 127.0.0.1 и выберите «Установить» в меню совместимого браузера.</p><div class="rack">${install ? '<button id="install">Установить</button>' : ""}<button id="updates">Проверить обновления</button></div>`,
  );
  if (!window.studioHost) {
    $("#version").insertAdjacentHTML(
      "beforebegin",
      '<button id="migrate">Экспорт в Mango Studio</button>',
    );
    $("#migrate").onclick = () => {
      const fpv = {};
      try {
        for (const k of [
          "custom",
          "model",
          "records",
          "selected",
          "controls",
          "visual",
          "coach",
          "diploma",
          "laps",
          "nick",
          "stage",
          "school",
          "logbook",
          "builds",
          "draft",
          "groups",
        ]) {
          const raw = localStorage.getItem("fpv1." + k);
          if (raw !== null) fpv[k] = JSON.parse(raw);
        }
        download(
          "Mango-FPV.json",
          JSON.stringify({ format: "mango-studio", version: 1, lab: {}, fpv }),
        );
      } catch {
        note("Не удалось прочитать сохранения");
      }
    };
  } else
    $("#version").textContent =
      "Установка доступна через настройки Mango Studio.";
  if ($("#install"))
    $("#install").onclick = () => {
      install.prompt();
      install = null;
      close();
    };
  $("#updates").onclick = async () => {
    const t = $("#version");
    t.textContent = await check();
  };
}
let recorder;
export function stopMovie() {
  if (recorder && recorder.state !== "inactive") recorder.stop();
  recorder = null;
  $("#movie").textContent = "WebM";
}
export function movie(replay) {
  if (recorder) {
    stopMovie();
    return false;
  }
  let stream;
  try {
    if (
      !window.MediaRecorder ||
      !MediaRecorder.isTypeSupported("video/webm") ||
      !$("#sky").captureStream
    )
      throw Error();
    stream = $("#sky").captureStream(30);
    const parts = [];
    const current = new MediaRecorder(stream, {
      mimeType: "video/webm",
      videoBitsPerSecond: 3500000,
    });
    recorder = current;
    recorder.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    recorder.onstop = () => {
      if (recorder === current) stopMovie();
      stream.getTracks().forEach((t) => t.stop());
      if (parts.length)
        download("Mango-Replay.webm", new Blob(parts, { type: "video/webm" }));
      else note("Не удалось получить запись");
    };
    recorder.start(1000);
    $("#movie").textContent = "Стоп";
    replay.playing = true;
    replay.speed = 1;
    $("#speed").textContent = "1×";
    return true;
  } catch {
    stream?.getTracks().forEach((t) => t.stop());
    recorder = null;
    note("Запись WebM недоступна в этом браузере");
    return false;
  }
}
export function photo() {
  $("#sky").toBlob((blob) => {
    if (blob) download("Mango-FPV.png", blob);
  }, "image/png");
}
