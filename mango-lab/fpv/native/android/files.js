// Android WebView has no blob download manager. The game clicks detached
// links, so a listener on document alone would miss those downloads.
(() => {
  document.querySelector('[data-act="full"]')?.setAttribute("hidden", "");
  window.addEventListener(
    "message",
    (event) => {
      if (event.data !== "mango-files" || !event.ports.length) return;
      const port = event.ports[0];
      const click = HTMLAnchorElement.prototype.click;
      let file,
        offset,
        saving = false;
      HTMLAnchorElement.prototype.click = async function () {
        if (!this.download || !/^(blob:|data:)/.test(this.href))
          return click.call(this);
        if (saving) return alert("Дождитесь сохранения предыдущего файла");
        saving = true;
        try {
          file = await (await fetch(this.href)).blob();
          offset = 0;
          port.postMessage("open:" + this.download);
        } catch {
          saving = false;
          alert("Не удалось открыть файл для сохранения");
        }
      };
      port.onmessage = ({ data }) => {
        if (data !== "next") {
          file = null;
          saving = false;
          return;
        }
        if (offset >= file.size) return port.postMessage("end");
        const chunk = file.slice(offset, offset + 256 * 1024);
        offset += chunk.size;
        const reader = new FileReader();
        reader.onload = () =>
          port.postMessage("data:" + reader.result.split(",")[1]);
        reader.onerror = () => port.postMessage("error");
        reader.readAsDataURL(chunk);
      };
    },
    { once: true },
  );
})();
