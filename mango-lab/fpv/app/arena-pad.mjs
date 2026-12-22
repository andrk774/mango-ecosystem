// This page runs on the second device. Keep it independent of WebGL and of
// the main game bundle so a basic phone only has to load a few kilobytes.
function setupPad() {
  const form = document.querySelector("form"),
    code = document.querySelector("#code"),
    status = document.querySelector("#status"),
    submit = document.querySelector("button"),
    pads = [...document.querySelectorAll(".pad")],
    sticks = [0, 0, 0, 0];
  let socket, timer;
  function reset(i) {
    const el = pads[i];
    el.pointer = null;
    el.firstElementChild.style.cssText = "";
    sticks[i * 2] = sticks[i * 2 + 1] = 0;
  }
  function neutral() {
    reset(0);
    reset(1);
  }
  window.addEventListener("blur", neutral);
  window.addEventListener("pagehide", neutral);
  document.addEventListener("visibilitychange", neutral);
  for (const [i, el] of pads.entries()) {
    const move = (event) => {
      if (event.pointerId !== el.pointer) return;
      const r = el.getBoundingClientRect();
      const axis = (n) => Math.min(1, Math.max(-1, (n / r.width - 0.5) / 0.38));
      const x = axis(event.clientX - r.left),
        y = axis(event.clientY - r.top);
      sticks[2 * i] = x;
      sticks[2 * i + 1] = -y;
      el.firstElementChild.style.cssText =
        "left:" + (50 + x * 35) + "%;top:" + (50 + y * 35) + "%";
    };
    el.onpointerdown = (event) => {
      if (el.pointer != null || !form.hidden) return;
      el.pointer = event.pointerId;
      el.setPointerCapture(event.pointerId);
      move(event);
    };
    el.onpointermove = move;
    el.onpointerup =
      el.onpointercancel =
      el.onlostpointercapture =
        (event) => {
          if (event.pointerId === el.pointer) reset(i);
        };
    el.oncontextmenu = (event) => event.preventDefault();
  }
  form.onsubmit = (event) => {
    event?.preventDefault();
    if (submit.disabled) return;
    const value = code.value.trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(value)) {
      status.textContent = "Нужны 8 знаков с экрана игры";
      return;
    }
    submit.disabled = true;
    status.textContent = "Подключение…";
    socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/race",
    );
    socket.onopen = () =>
      socket.send(JSON.stringify({ type: "pad", code: value }));
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type !== "paired") return;
      form.hidden = true;
      status.textContent = "Подключено · Стики активны";
      timer = setInterval(() => {
        if (socket.readyState === 1 && socket.bufferedAmount < 2048)
          socket.send(JSON.stringify({ type: "input", sticks }));
      }, 25);
    };
    socket.onclose = () => {
      neutral();
      clearInterval(timer);
      status.textContent = "Нет связи · Получите новый код в игре";
      form.hidden = false;
      submit.disabled = false;
    };
  };
  if (/^#[0-9A-F]{8}$/.test(location.hash)) {
    code.value = location.hash.slice(1);
    history.replaceState(null, "", "/pad");
    form.requestSubmit();
  }
}

export const controllerHTML = `<!DOCTYPE html><html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0d2529"><title>Пульт · Mango FPV</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;align-content:space-evenly;overflow:hidden;overscroll-behavior:none;font:600 clamp(13px,2.6vmin,19px) system-ui,sans-serif;background:radial-gradient(ellipse at bottom,#143d43,#0b2126);color:#e2f0ee;text-align:center;user-select:none;-webkit-user-select:none}
strong{font-size:1.3em;color:#ff925f}
#status{margin:.3em 0;color:#82efcd}
input,button{font:inherit;border:1px solid #ffffff38;border-radius:12px;padding:.55em .8em}
button{background:#ff763e;color:#0d2529}
input{width:9em;background:#112f35;color:white;text-transform:uppercase;user-select:text}
main{display:flex;justify-content:space-around;touch-action:none;padding-bottom:2em}
.pad{width:min(41vw,55dvh);aspect-ratio:1;border:2px solid #82efcd88;border-radius:50%;background:linear-gradient(#ffffff55,#ffffff55) center/1px 100% no-repeat,linear-gradient(90deg,#ffffff55,#ffffff55) center/100% 1px no-repeat,#08242a;position:relative;touch-action:none;-webkit-touch-callout:none}
b{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#ff925f;width:27%;aspect-ratio:1;border-radius:50%;box-shadow:0 0 1em #ff925f66;pointer-events:none}
#right b{background:#82efcd;box-shadow:0 0 1em #82efcd66}
span{position:absolute;left:0;bottom:-1.9em;width:100%}
</style></head><body>
<header><strong>Mango FPV · Пульт</strong><div id="status" role="status">Введите код из меню «Сеть»</div>
<form><input id="code" maxlength="8" autocomplete="off" aria-label="Код пульта" placeholder="Код пульта" required> <button>Связать</button></form></header>
<main><div id="left" class="pad"><b></b><span>Газ · Поворот</span></div><div id="right" class="pad"><b></b><span>Крен · Тангаж</span></div></main>
<script>(${setupPad.toString()})();</script></body></html>`;
