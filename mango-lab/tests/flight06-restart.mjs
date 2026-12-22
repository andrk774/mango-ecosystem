// Run after building dist/race.cjs. Use disposable scores, never the live file.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "mango-tournament-"));
const port = process.env.FPV_TOURNAMENT_TEST_PORT || "17893";
const env = {
  ...process.env,
  FPV_PORT: port,
  FPV_HOST: "127.0.0.1",
  FPV_SCORES: join(dir, "scores.json"),
};
const get = async (path) =>
  (
    await fetch("http://127.0.0.1:" + port + path, {
      headers: { Connection: "close" },
    })
  ).json();
async function run(create) {
  const server = spawn(process.execPath, ["dist/race.cjs"], { env });
  server.stderr.pipe(process.stderr);
  try {
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => {
        throw Error("Server exited");
      }),
    ]);
    if (create) {
      const test = spawn(process.execPath, ["tests/flight06-room.mjs"], {
        env,
        stdio: "inherit",
      });
      assert.equal((await once(test, "exit"))[0], 0);
    } else assert.deepEqual(await get("/rooms.json"), []);
    const { saved, tournaments } = await get("/scores.json");
    assert(saved);
    assert.equal(tournaments.length, 1);
    assert.equal(tournaments[0].qualification.length, 3);
    assert.equal(tournaments[0].final.length, 2);
    return tournaments;
  } finally {
    if (server.exitCode === null && server.kill()) await once(server, "exit");
  }
}
try {
  const bracket = await run(true);
  assert.deepEqual(await run(false), bracket);
  console.log(
    "Tournament qualification and final restored after server restart",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
