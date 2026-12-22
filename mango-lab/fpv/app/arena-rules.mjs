// Shared by the server and the network menu.
export const formats = {
  race: "Гонка",
  tournament: "Турнир",
  squads: "Командная гонка",
  relay: "Эстафета",
};
export const phases = {
  race: "Гонка",
  squads: "Командная гонка",
  qualification: "Квалификация",
  final: "Финал",
  relay: "Эстафета",
};
export const teams = ["Янтарь", "Бирюза"];
export const canStart = (format, n) =>
  format === "relay" || format === "squads"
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

export function teamStandings(players) {
  return teams
    .map((team, i) => {
      const results = players
        .filter((p) => p.team === i && p.end === "finish")
        .sort((a, b) => a.time - b.time)
        .slice(0, 2);
      return {
        team,
        time: results.length < 2 ? null : results[0].time + results[1].time,
        names: results.map((p) => p.name),
      };
    })
    .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
}
export function splitDelta(p, q) {
  const i = Math.min(p.splits?.length || 0, q.splits?.length || 0) - 1;
  if (i < 0) return "";
  const diff = q.splits[i] - p.splits[i];
  return ` №${i + 1} ${diff > 0 ? "+" : ""}${diff.toFixed(2)} с`;
}
export function protocolCSV(players, events) {
  const quote = (s) =>
    '"' +
    String(s)
      .replace(/^(\s*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  return (
    "\ufeffrank,pilot,time_s,result,splits_s\r\n" +
    players
      .map((p, i) =>
        [
          i + 1,
          quote(p.name),
          p.time.toFixed(3),
          quote(p.end),
          quote(p.splits.map((t) => t.toFixed(3)).join(" ")),
        ].join(","),
      )
      .join("\r\n") +
    "\r\n\r\nutc,phase,pilot,event\r\n" +
    events
      .map((e) =>
        [
          new Date(e.stamp).toISOString(),
          quote(e.phase),
          quote(e.name),
          quote(e.note),
        ].join(","),
      )
      .join("\r\n")
  );
}
