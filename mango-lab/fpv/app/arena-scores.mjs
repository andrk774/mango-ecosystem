import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { validName } from "./arena-rules.mjs";

const key = (name) => name.normalize().toLowerCase();
const rank = (a, b) =>
  b.points - a.points ||
  b.wins - a.wins ||
  b.finishes - a.finishes ||
  a.starts - b.starts ||
  a.name.localeCompare(b.name, "ru");

export function scoreboard(path) {
  const byName = new Map();
  let saved = true;
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (data.version !== 1 || !Array.isArray(data.pilots))
      throw Error("Unknown scoreboard format");
    for (const p of data.pilots) {
      if (
        !validName(p.name) ||
        ![p.points, p.wins, p.starts, p.finishes].every(Number.isSafeInteger) ||
        !Array.isArray(p.best) ||
        p.best.some((t) => t != null && !(Number.isFinite(t) && t > 0))
      )
        throw Error("Invalid pilot record");
      byName.set(key(p.name), p);
    }
  } catch (error) {
    // Never replace a file we couldn't read.
    if (error.code !== "ENOENT") throw error;
  }
  return {
    public() {
      return { saved, pilots: [...byName.values()].sort(rank) };
    },
    record(track, ranked, relay) {
      // Only server-simulated finishes can improve records. A relay counts as
      // one competitive start per member but never as a solo track record.
      for (const [i, result] of ranked.entries()) {
        for (const name of result.names) {
          const id = key(name);
          const pilot = byName.get(id) || {
            name,
            points: 0,
            starts: 0,
            finishes: 0,
            wins: 0,
            best: [],
          };
          byName.set(id, pilot);
          pilot.starts++;
          if (result.end !== "finish") continue;
          pilot.finishes++;
          if (i === 0) pilot.wins++;
          pilot.points += [5, 3, 2][i] ?? 1;
          if (!relay)
            pilot.best[track] = Math.min(
              pilot.best[track] ?? Infinity,
              result.time,
            );
        }
      }
      const tmp = path + "." + randomBytes(6).toString("hex") + ".tmp";
      try {
        writeFileSync(
          tmp,
          JSON.stringify({ version: 1, pilots: [...byName.values()] }),
          { flag: "wx", mode: 0o600 },
        );
        renameSync(tmp, path);
        saved = true;
      } catch (error) {
        console.error("Cannot save scoreboard", error.message);
        saved = false;
      }
    },
  };
}
