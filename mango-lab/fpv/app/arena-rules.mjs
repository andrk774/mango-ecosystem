// Shared by the server and the network menu.
export const formats = {
  race: "Гонка",
  tournament: "Турнир",
  relay: "Эстафета",
};
export const phases = {
  race: "Гонка",
  qualification: "Квалификация",
  final: "Финал",
  relay: "Эстафета",
};
export const teams = ["Янтарь", "Бирюза"];
export const canStart = (format, n) =>
  format === "relay"
    ? n === 4 || n === 6
    : n >= (format === "tournament" ? 3 : 2);
export const validName = (s) =>
  typeof s === "string" &&
  s.trim().length > 0 &&
  s.length <= 16 &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s);
export const validSticks = (v) =>
  Array.isArray(v) &&
  v.length === 4 &&
  v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1);

// Legs end at whole gates. The final gate remains credited to the last pilot.
export function legIndex(gatesPassed, gates, size) {
  return Math.min(size - 1, Math.floor((gatesPassed * size) / gates));
}

export function place(a, b) {
  if (a.end === "finish" || b.end === "finish")
    return a.end === b.end ? a.time - b.time : a.end === "finish" ? -1 : 1;
  return b.pose[9] - a.pose[9] || b.time - a.time;
}
