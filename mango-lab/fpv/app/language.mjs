// Translate exact UI strings only. Keep editable values, code and pilot names intact.
import terms from "../../studio/terms.json";
const lang =
  window.studioHost?.locale ??
  (() => {
    try {
      return localStorage.getItem("fpv1.language");
    } catch {
      return null;
    }
  })();
export const english = lang === "en";
export const flightLocale = english ? "en-GB" : "ru-RU";
document.documentElement.lang = english ? "en" : "ru";
if (english) translateFlight(document);
function translateFlight(doc) {
  const translate = (s) => {
    if (Object.hasOwn(terms, s.trim()))
      return s.replace(s.trim(), () => terms[s.trim()]);
    if (!/[а-яё]/i.test(s)) return s;
    return s
      .replace(/^Высота ворот №(\d+)$/, "Gate height #$1")
      .replace(
        /^Для (\w+) нужен диаметр (.+)″\.$/,
        "$1 requires a diameter of $2″.",
      )
      .replace(
        /^Для (\w+) нужна батарея (.+)S\.$/,
        "$1 requires a $2S battery.",
      )
      .replace(
        /^(\w+) поддерживает до (\d+) моторов и (\d+)S\.$/,
        "$1 supports up to $2 motors and $3S.",
      )
      .replace(/^(\d+)( ворота| ворот)$/, "$1 gates")
      .replace(/^(\d+) м · (\d+) ворот[а]?$/, "$1 m · $2 gates")
      .replace(/^([0-9.,]+) м$/, "$1 m")
      .replace(/^(\d+ \/ )США$/, "$1USA")
      .replace(/^(\d+ \/ )АЛЬПЫ$/, "$1ALPS")
      .replace(/^(\d+ \/ )МОЯ$/, "$1CUSTOM")
      .replace(/^Выбрано (\d+)$/, "Selected $1");
  };
  doc.title = translate(doc.title);
  function visit(n) {
    if (n.nodeType === 3) {
      if (
        !n.parentElement ||
        n.parentElement.closest(
          "script,style,input,textarea,pre,code,#name,#pilotTag,[contenteditable],[translate=no]",
        )
      )
        return;
      const value = translate(n.data);
      if (value !== n.data) n.data = value;
    } else if (n.nodeType === 1) {
      for (const k of ["title", "aria-label", "placeholder"])
        if (n.hasAttribute(k)) {
          const text = n.getAttribute(k);
          const label = translate(text);
          if (label !== text) n.setAttribute(k, label);
        }
      for (const c of n.childNodes) visit(c);
    }
  }
  visit(doc.body);
  const observer = new MutationObserver((changes) => {
    for (const c of changes)
      if (c.type === "characterData") visit(c.target);
      else if (c.type === "attributes") {
        const key = c.attributeName,
          old = c.target.getAttribute(key);
        if (old && translate(old) !== old)
          c.target.setAttribute(key, translate(old));
      } else for (const n of c.addedNodes) visit(n);
  });
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ["title", "aria-label", "placeholder"],
  });
  doc.defaultView.addEventListener("pagehide", () => observer.disconnect(), {
    once: true,
  });
}
