import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { validName, ranks, classes } from "./arena-rules.mjs";

const key = (name, category = "Scout") =>
  category + "/" + name.normalize().toLowerCase();
const rank = (a, b) =>
  b.points - a.points ||
  b.wins - a.wins ||
  b.finishes - a.finishes ||
  a.starts - b.starts ||
  a.name.localeCompare(b.name, "ru");

export function scoreboard(
  path,
  season = process.env.FPV_SEASON || new Date().toISOString().slice(0, 7),
) {
  let archive = [],
    tournaments = [];
  const byName = new Map();
  let saved = true;
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (data.version !== 1 || !Array.isArray(data.pilots))
      throw Error("Unknown scoreboard format");
    if (Array.isArray(data.archive)) archive = data.archive.slice(0, 12);
    if (Array.isArray(data.tournaments))
      tournaments = data.tournaments.slice(0, 64);
    for (const p of data.pilots) {
      if (
        !validName(p.name) ||
        ![p.points, p.wins, p.starts, p.finishes].every(Number.isSafeInteger) ||
        !Array.isArray(p.best) ||
        p.best.some((t) => t != null && !(Number.isFinite(t) && t > 0))
      )
        throw Error("Invalid pilot record");
      if (p.category != null && !Object.hasOwn(classes, p.category))
        throw Error("Invalid class");
      byName.set(key(p.name, p.category), p);
    }
    if (typeof data.season === "string" && season !== data.season) {
      archive.unshift({
        season: data.season,
        pilots: [...byName.values()].sort(rank),
      });
      archive = archive.slice(0, 12);
      byName.clear();
    }
  } catch (error) {
    // Never replace a file we couldn't read.
    if (error.code !== "ENOENT") throw error;
  }
  return {
    public() {
      return {
        saved,
        season,
        archive,
        tournaments,
        pilots: [...byName.values()].sort(rank),
      };
    },
    record(track, ranked, relay, bracket, category = "Scout") {
      const places = ranks(ranked);
      if (bracket) {
        const { event, phase, course } = bracket;
        let entry = tournaments.find((b) => b.event === event);
        if (!entry) {
          entry = { event, course, category, date: Date.now() };
          tournaments.unshift(entry);
          tournaments.splice(64);
        }
        entry[phase] = ranked.map(({ name, time, end }, i) => ({
          place: places[i],
          name,
          time,
          end,
        }));
      }
      // Only server-simulated finishes can improve records. A relay counts as
      // one competitive start per member but never as a solo track record.
      for (const [i, result] of ranked.entries()) {
        for (const name of result.names) {
          const id = key(name, category);
          const pilot = byName.get(id) || {
            name,
            category,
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
          if (places[i] === 1) pilot.wins++;
          pilot.points += [5, 3, 2][places[i] - 1] ?? 1;
          if (!relay && Number.isInteger(track))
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
          JSON.stringify({
            version: 1,
            season,
            archive,
            tournaments,
            pilots: [...byName.values()],
          }),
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
