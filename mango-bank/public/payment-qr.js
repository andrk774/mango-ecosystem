"use strict";

// Only typed Mango drafts. Never follow a link or initiate a payment from a QR.
function readPaymentQr(text) {
  const match = /^mango:transfer\?to=([a-z][a-z0-9_.-]{1,39})(?:&amount=(\d{1,8}(?:\.\d{1,2})?))?$/.exec(text);
  if (!match) throw Error("Нужен QR-код учебного перевода Mango Bank.");
  const [, to, amount = ""] = match;
  if (amount) money(amount);
  return { to, amount };
}

async function renderPaymentQr(canvas, { to, amount = "" }) {
  const text = "mango:transfer?to=" + to +
    (amount ? "&amount=" + amount.replace(",", ".") : "");
  const draft = readPaymentQr(text);
  if (draft.to !== to) throw Error("Проверьте логин.");
  const { encode } = await import("./vendor/qr-codec.js");
  const rows = encode(text, "raw", { border: 4, scale: 1 });
  const unit = 8;
  canvas.width = canvas.height = rows.length * unit;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "white";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = "#141f3a";
  rows.forEach((row, y) => row.forEach((dot, x) => {
    if (dot) pen.fillRect(x * unit, y * unit, unit, unit);
  }));
  canvas.classList.add("pay-qr-code");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "QR учебного перевода для @" + to);
}

function openPaymentQr(onDraft) {
  dialog(
    "Перевод по QR-коду",
    '<section class="pay-qr">' +
      '<p>Код считывается на устройстве. Вы сможете проверить получателя и сумму в черновике.</p>' +
      '<video hidden muted playsinline aria-label="Предпросмотр камеры"></video>' +
      '<button type="button" class="primary">Включить камеру</button>' +
      '<button type="button" class="secondary">Выбрать фото</button>' +
      '<input hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label="Фотография QR-кода">' +
      '<small role="status">PNG, JPEG или WebP до 12 МБ.</small>' +
      '<details><summary>Ввести код вручную</summary>' +
      '<label>Код Mango Bank<input name="code" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="mango:transfer?to=anna"></label>' +
      '<button class="primary" type="submit">Заполнить черновик</button></details>' +
    '</section>',
    "",
    ({ code }) => finish(code),
  );
  const root = modal.querySelector(".pay-qr"),
    camera = root.querySelector("button"),
    file = root.querySelector("input[type=file]"),
    video = root.querySelector("video"),
    status = root.querySelector("[role=status]"),
    error = modal.querySelector("[role=alert]"),
    lifetime = new AbortController(),
    canvas = document.createElement("canvas"),
    pen = canvas.getContext("2d", { willReadFrequently: true });
  let generation = 0, timer;
  const current = (id) => id === generation && modal.open && root.isConnected;
  const stopTracks = (stream) => stream?.getTracks().forEach((t) => t.stop());
  function stop() {
    generation++;
    clearTimeout(timer);
    stopTracks(video.srcObject);
    video.srcObject = null;
    video.hidden = true;
    camera.textContent = "Включить камеру";
    canvas.width = canvas.height = 0;
    error.textContent = status.textContent = "";
  }
  async function finish(text) {
    stop();
    let draft;
    try {
      draft = readPaymentQr(text);
    } catch (e) {
      error.textContent = e.message;
      return;
    }
    close();
    try {
      await onDraft(draft);
    } catch (e) {
      fail(e);
    }
  }
  // A login timeout or another action can replace the dialog without closing it.
  const observer = new MutationObserver(() => {
    if (root.isConnected && modal.open) return;
    observer.disconnect();
    lifetime.abort();
    stop();
  });
  observer.observe(modal, { childList: true, attributes: true, attributeFilter: ["open"] });
  window.addEventListener("pagehide", stop, { signal: lifetime.signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  }, { signal: lifetime.signal });

  function scan(source, decode, limit) {
    const w = source.videoWidth || source.width, h = source.videoHeight || source.height;
    if (!w || !h) return;
    const scale = Math.min(1, limit / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    try {
      pen.drawImage(source, 0, 0, canvas.width, canvas.height);
      return decode(pen.getImageData(0, 0, canvas.width, canvas.height));
    } catch {
      // A camera frame may become unavailable during a device switch.
      return undefined;
    }
  }
  root.querySelector(".secondary").onclick = () => {
    stop();
    file.click();
  };
  file.onchange = async () => {
    stop();
    const image = file.files[0], id = generation;
    file.value = "";
    if (!image) return;
    if (image.size > 12 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(image.type)) {
      error.textContent = "Выберите PNG, JPEG или WebP до 12 МБ.";
      return;
    }
    status.textContent = "Читаем код…";
    let bitmap;
    try {
      const { decode } = await import("./vendor/qr-codec.js");
      if (!current(id)) return;
      bitmap = await createImageBitmap(image);
      if (!current(id)) return;
      const text = scan(bitmap, decode, 1600);
      if (text === undefined) throw Error();
      await finish(text);
    } catch {
      if (!current(id)) return;
      stop();
      error.textContent = "Не удалось прочитать QR-код. Выберите чёткое фото или введите код вручную.";
    } finally {
      bitmap?.close();
    }
  };

  camera.onclick = async () => {
    const wasRunning = !video.hidden;
    stop();
    if (wasRunning) return;
    const id = generation;
    if (!navigator.mediaDevices?.getUserMedia) {
      error.textContent = "Камера недоступна. Откройте кабинет по HTTPS, выберите фото или введите код вручную.";
      return;
    }
    video.hidden = false;
    camera.textContent = "Остановить камеру";
    status.textContent = "Разрешите доступ к камере.";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: "environment" } },
      });
      if (!current(id)) return stopTracks(stream);
      video.srcObject = stream;
      await video.play();
      const { decode } = await import("./vendor/qr-codec.js");
      if (!current(id)) return;
      status.textContent = "Поместите один QR-код целиком в кадр.";
      const tick = () => {
        if (!current(id)) return;
        if (!stream.active) {
          stop();
          error.textContent = "Камера отключена. Попробуйте снова или выберите фото.";
          return;
        }
        const text = scan(video, decode, 960);
        if (text !== undefined) return finish(text);
        timer = setTimeout(tick, 180);
      };
      tick();
    } catch {
      if (!current(id)) return;
      stop();
      error.textContent = "Не удалось включить камеру. Проверьте разрешение браузера или выберите фото.";
    }
  };
}
