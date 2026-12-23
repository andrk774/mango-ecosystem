import {
  GraduationCap,
  Wrench,
  Radio,
  Trophy,
  SlidersHorizontal,
  Maximize,
  Play,
  CircleHelp,
  Timer,
  Camera,
  Pause,
  X,
  Volume2,
  VolumeX,
  MapPin,
  Flag,
  Route,
  Plus,
  ChevronRight,
  Mountain,
  Gauge,
  Battery,
  ArrowUpFromLine,
  Check,
  Joystick,
} from "lucide";
import { start } from "./course.mjs";
const icons = {
  GraduationCap,
  Wrench,
  Radio,
  Trophy,
  SlidersHorizontal,
  Maximize,
  Play,
  CircleHelp,
  Timer,
  Camera,
  Pause,
  X,
  Volume2,
  VolumeX,
  MapPin,
  Flag,
  Route,
  Plus,
  ChevronRight,
  Mountain,
  Gauge,
  Battery,
  ArrowUpFromLine,
  Check,
  Joystick,
};
export const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)];
export const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const icon = (key, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[
    key
  ][2]
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${v}"`)
          .join(" ")}/>`,
    )
    .join("")}</svg>`;
export const sheet = $("#sheet");
let cleanup, onDismiss;
function unsaved() {
  return !!window.studioDirty?.();
}
if (typeof window !== "undefined" && !window.studioHost)
  window.addEventListener("beforeunload", (e) => {
    if (unsaved()) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
export function close() {
  cleanup?.();
  cleanup = null;
  onDismiss = null;
  sheet.close();
  $("#content").replaceChildren();
}
export function panel(title, body, finalize, onClose) {
  cleanup?.();
  cleanup = finalize;
  onDismiss = onClose;
  $("#content").innerHTML =
    `<div class="row"><h2>${escape(title)}</h2><button id="dismiss" class="plain" aria-label="Закрыть">${icon("X")}</button></div>${body}`;
  $("#dismiss").onclick = () => {
    // Returning from the 3D editor passes the working draft to its parent.
    if (onDismiss) return onDismiss();
    if (
      unsaved() &&
      !confirm(
        document.documentElement.lang === "en"
          ? "Close without saving changes?"
          : "Закрыть без сохранения изменений?",
      )
    )
      return;
    close();
  };
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.oncancel = (e) => {
  e.preventDefault();
  $("#dismiss").click();
};
let toast;
export function note(text) {
  const n = $("#notice");
  n.textContent = text;
  n.hidden = false;
  clearTimeout(toast);
  toast = setTimeout(() => (n.hidden = true), 3000);
}
export function read(key, def) {
  try {
    if (globalThis.studioHost) return globalThis.studioHost.get(key, def);
    return JSON.parse(localStorage.getItem("fpv1." + key)) ?? def;
  } catch {
    return def;
  }
}
export function write(key, data) {
  try {
    if (globalThis.studioHost) {
      if (!globalThis.studioHost.put(key, data)) throw Error("storage");
    } else localStorage.setItem("fpv1." + key, JSON.stringify(data));
    return true;
  } catch {
    note("Браузер не сохранил данные. Проверьте свободное место");
    return false;
  }
}
export function download(name, data) {
  if (globalThis.studioHost) return globalThis.studioHost.download(name, data);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function mapCanvas(
  el,
  points,
  selected,
  pose,
  ghost,
  remotes,
  underlay,
) {
  const ctx = el.getContext("2d"),
    scale = el.width / 112;
  ctx.setTransform(scale, 0, 0, scale, el.width / 2, el.height / 2);
  ctx.clearRect(-56, -56, 112, 112);
  ctx.fillStyle = "#092930dc";
  ctx.fillRect(-56, -56, 112, 112);
  underlay?.(ctx);
  ctx.lineWidth = 0.28;
  ctx.strokeStyle = "#a2d1d122";
  ctx.beginPath();
  for (let k = -50; k <= 50; k += 10) {
    ctx.moveTo(-56, k);
    ctx.lineTo(56, k);
    ctx.moveTo(k, -56);
    ctx.lineTo(k, 56);
  }
  ctx.stroke();
  ctx.strokeStyle = "#78b1ae";
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(start[0], start[2]);
  for (const [x, , z] of points) ctx.lineTo(x, z);
  ctx.stroke();
  const dot = ([x, , z], color, r) => {
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(x, z, r, 0, Math.PI * 2);
    ctx.fill();
  };
  dot(start, "#68ffe0", 2.3);
  points.forEach((p, i) => {
    dot(
      p,
      selected === i ? "#ff743d" : i < selected && pose ? "#579c98" : "#e3f3ee",
      selected === i ? 3.7 : pose ? 1.85 : 3,
    );
    if (!pose) {
      ctx.fillStyle = "#0c292d";
      ctx.textAlign = "center";
      ctx.font = "bold 3.7px sans-serif";
      ctx.fillText(i + 1, p[0], p[2] + 1.35);
    }
  });
  if (ghost) dot(ghost, "#56e5ff", 2.5);
  if (remotes) for (const r of remotes.values()) dot(r, "#ff61c1", 2.8);
  if (pose) {
    const [x, , z, a, b, c, d] = pose;
    ctx.translate(x, z);
    ctx.rotate(-Math.atan2(2 * (a * c + b * d), 1 - 2 * (a * a + b * b)));
    ctx.fillStyle = "#ffde53";
    ctx.strokeStyle = "#071d21";
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4, 4);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
