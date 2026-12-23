const StudioAccess = (() => {
  const options = () => get("prefs06", {});
  const date = (t) =>
    Number.isFinite(+t) && Math.abs(t) < 8.64e15
      ? new Date(+t).toLocaleString(locale === "en" ? "en-GB" : "ru-RU")
      : "—";
  const number = (n, precision) =>
    Number.isFinite(+n)
      ? Number(n).toLocaleString(locale === "en" ? "en-GB" : "ru-RU", {
          minimumFractionDigits: precision ?? 0,
          maximumFractionDigits: precision ?? 2,
        })
      : "—";
  const unit = (n, label, precision) =>
    number(n, precision) +
    " " +
    tr(
      { V: "В", mA: "мА", mm: "мм", h: "ч", m: "м", hPa: "гПа", kWh: "кВт·ч" }[
        label
      ] ?? label,
      label,
    );
  let gl, observer;
  function support() {
    if (Studio07.safe) gl = false;
    if (gl === undefined) {
      try {
        const ctx = document.createElement("canvas").getContext("webgl2");
        gl = !!ctx;
        ctx?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        gl = false;
      }
    }
    return {
      WebGL2: gl,
      WebAssembly: !!window.WebAssembly,
      WebSerial: !!navigator.serial,
      Audio: !!(window.AudioContext || window.webkitAudioContext),
    };
  }
  function configure() {
    const flags = options(),
      nav = Catalog.state().hidden ?? [];
    qs("main .hub").insertAdjacentHTML(
      "beforeend",
      `<div class="columns vCenter"><section class="cardBox">
 <h2>${tr("Доступность", "Accessibility")}</h2>
 ${[
   ["large", "Крупные кнопки", "Large controls"],
   ["left", "Стики для левши", "Mirror sticks"],
   ["contrast", "Контраст трасс", "Colour-safe courses"],
   ["captions", "Подписи предупреждений", "Warning captions"],
 ]
   .map(
     ([k, r, e]) =>
       `<label class="checkLine"><input id="access${k[0].toUpperCase() + k.slice(1)}" type="checkbox" data-flag="${k}" ${flags[k] ? "checked" : ""}>${tr(r, e)}</label>`,
   )
   .join("")}
 <label>${tr("Темп речи", "Speech rate")} <input id="speechRate" type="range" step=".1" min=".5" max="2" value="${Number(flags.speechRate) || 1}"><output id="rateValue">${number(flags.speechRate ?? 1)}</output></label>
 <p>${Object.entries(support())
   .map(([k, v]) => k + (v ? " ✓" : " —"))
   .join(" · ")}</p>
 ${button("diagnostic", tr("Локальная диагностика", "Local diagnostics"))}</section>
 <section class="cardBox"><h2>${tr("Видимые разделы", "Navigation")}</h2><div class="navChecks">${studios
   .filter(([k]) => !["Home", "Settings"].includes(k))
   .map(
     ([k]) =>
       `<label class="checkLine"><input type="checkbox" data-nav="${k}" ${nav.includes(k) ? "" : "checked"}>${navLabel(k)}</label>`,
   )
   .join("")}</div></section></div>`,
    );
    for (const c of all("[data-nav]"))
      c.onchange = () => {
        Catalog.patch({
          hidden: all("[data-nav]:not(:checked)").map((el) => el.dataset.nav),
        });
        qs("#tab" + c.dataset.nav).hidden = !c.checked;
      };
    for (const c of all("[data-flag]"))
      c.onchange = () => {
        save("prefs06", { ...options(), [c.dataset.flag]: c.checked });
        apply();
      };
    qs("#speechRate").oninput = (e) => {
      const speechRate = e.target.valueAsNumber;
      qs("#rateValue").value = number(speechRate);
      save("prefs06", { ...options(), speechRate });
    };
    bind("#diagnostic", () => {
      const data = {
        app: "Mango Studio",
        version: "/*VERSION*/",
        mode: location.protocol === "file:" ? "offline" : "server",
        language: locale === "en" ? "en" : "ru",
        ...support(),
        indexedDB: !!window.indexedDB,
        volatile: !!guestStore || !!memoryStore.size,
        display: innerWidth < 640 ? "compact" : "wide",
      };
      popup(
        tr("Отчёт остаётся на устройстве", "Local report"),
        `<pre id="diagnosticText">${esc(JSON.stringify(data, null, 2))}</pre>${button("diagSave", "JSON")}`,
      );
      bind("#diagSave", () =>
        download("mango-diagnostics.json", JSON.stringify(data, null, 2)),
      );
    });
  }
  function flight() {
    const f = qs("#flightFrame"),
      prefs = options();
    const lifetime = new AbortController(),
      opts = { signal: lifetime.signal },
      previous = finish;
    let fallback;
    finish = () => {
      lifetime.abort();
      clearTimeout(fallback);
      previous();
    };
    f.addEventListener(
      "load",
      () => {
        const d = f.contentDocument,
          canvas = d?.querySelector("#sky");
        if (!canvas) return;
        const style = d.createElement("style");
        style.textContent = `:focus-visible{outline:3px solid #ffc43b!important;outline-offset:-3px}
 @media(prefers-reduced-motion:reduce){*,*:before,*:after{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
 ${prefs.large ? "button,input,select{min-height:46px!important;white-space:normal!important}" : ""}
 ${prefs.contrast ? "#sky,#radar,.course svg,#editor svg{filter:url(#courseContrast)} #objective,#target{border:2px solid #ffe92b!important}" : ""}`;
        d.head.append(style);
        if (prefs.contrast)
          d.body.insertAdjacentHTML(
            "beforeend",
            '<svg width="0" height="0" style="position:absolute"><filter id="courseContrast" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".8 .35 0 0 0 .34 .66 0 0 0 0 .25 1 0 0 0 0 0 1 0"/></filter></svg>',
          );
        canvas.addEventListener(
          "webglcontextlost",
          (e) => {
            e.preventDefault();
            if (!f.isConnected) return;
            toast(
              tr(
                "Графика приостановлена. Восстанавливаю WebGL…",
                "Restoring WebGL…",
              ),
            );
            clearTimeout(fallback);
            fallback = setTimeout(() => {
              if (f.isConnected && !f.contentWindow.studioDirty?.()) route();
            }, 4200);
          },
          opts,
        );
        canvas.addEventListener(
          "webglcontextrestored",
          () => {
            clearTimeout(fallback);
            if (f.isConnected)
              toast(tr("Графика восстановлена", "Graphics restored"));
          },
          opts,
        );
      },
      opts,
    );
  }
  function apply() {
    document.documentElement.classList.toggle("gloves", !!options().large);
  }
  function enter(name) {
    apply();
    observer?.disconnect();
    if (name === "Settings") configure();
    if (name === "FPV") flight();
    const required = {
      FPV: ["WebGL2", "Audio"],
      Flow: ["WebSerial"],
      Robot: ["WebGL2", "WebSerial"],
      Devices: ["WebSerial"],
      Retro: ["WebAssembly", "Audio"],
    }[name];
    if (required) {
      const unavailable = required.filter((k) => !support()[k]);
      if (unavailable.length)
        toast(
          tr("Недоступно на устройстве · ", "Unavailable · ") +
            unavailable.join(", "),
        );
    }
    const announce = () => {
      for (const el of all(
        "#status,#log,#ports,#flashLog,#uartInfo,#restoreFeedback,#buildStatus,#buildInfo,#usbStatus,#usbList",
      ))
        if (!el.hasAttribute("aria-live"))
          el.setAttribute("aria-live", "polite");
    };
    announce();
    if (["Flow", "Devices", "Robot"].includes(name)) {
      observer = new MutationObserver((changes) => {
        if (
          changes.some((c) =>
            Array.from(c.addedNodes).some((n) => n.nodeType === 1),
          )
        )
          announce();
      });
      observer.observe(main, { childList: true, subtree: true });
    }
  }
  return { enter, date, number, unit, options, support };
})();
