// With no arguments, play two prepared raids twice. Two matrix directories check all campaigns and gate verdicts.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { campaignFile, incompleteCampaign, matrix as configs } from "./botmatrix.mjs";
import { join } from "node:path";

const run = promisify(execFile);
const prepared = "g0.8-s3.json";

async function replay() {
  const parent = process.env.BOT_OUT ?? "playlogs";
  await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(join(parent, "replay-"));
  await run(process.execPath, ["tools/botrun.mjs", "2", "4", "0.8", "3"], {
    env: { ...process.env, BOT_ROUTE: "prepared", BOT_OUT: dir },
    maxBuffer: 8 * 1024 * 1024,
  });
  return dir;
}

async function trace(dir, file, allowTimeout) {
  const campaign = JSON.parse(await readFile(join(dir, file), "utf8"));
  const timedOut = allowTimeout && incompleteCampaign(campaign);
  assert.ok(campaign.complete || timedOut);
  const raids = campaign.raids.map(({ settlement, ...raid }) => {
    const { id, ...outcome } = settlement;
    assert.ok(id);
    return { ...raid, settlement: outcome };
  });
  const { pack, searches, ...terminal } = campaign.current;
  return { build: campaign.build, raids, monitor: campaign.monitor, terminal: timedOut ? terminal : null };
}

const dirs = process.argv.slice(2);
const matrix = dirs.length > 0;
if (!matrix) dirs.push(await replay(), await replay());
assert.equal(dirs.length, 2, "supply both completed matrix directories");
for (const file of matrix ? configs.map(campaignFile) : [prepared]) {
  const first = await trace(dirs[0], file, matrix);
  const second = await trace(dirs[1], file, matrix);
  assert.deepEqual(second.raids, first.raids, `${file} same-seed raid outcomes and combat logs`);
  assert.deepEqual(second.monitor, first.monitor, `${file} same movement, HP, ammunition and boss states`);
  assert.deepEqual(second.terminal, first.terminal, `${file} same last recorded state before timeout`);
  assert.deepEqual(second.build, first.build, "same executable and sources");
}
if (matrix) {
  const [first, second] = await Promise.all(
    dirs.map(async (dir) => JSON.parse(await readFile(join(dir, "G1_PACING.json"), "utf8"))),
  );
  assert.deepEqual(second.gates, first.gates, "same matrix gate results and measurements");
  assert.deepEqual(second.pool, first.pool, "same 16-seed prepared clear pool");
}
console.log("PASS same-seed gameplay and monitor traces replayed exactly");
