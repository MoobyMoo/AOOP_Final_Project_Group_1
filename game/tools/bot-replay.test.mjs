// With no arguments, play two prepared raids twice. Two matrix directories check all 18 raids instead.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';

const run = promisify(execFile);
const prepared = 'g0.8-s3.json';

async function replay() {
  const parent = process.env.BOT_OUT ?? 'playlogs';
  await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(join(parent, 'replay-'));
  await run(process.execPath, ['tools/botrun.mjs', '2', '4', '0.8', '3'], {
    env: { ...process.env, BOT_ROUTE: 'prepared', BOT_OUT: dir },
    maxBuffer: 8 * 1024 * 1024,
  });
  return dir;
}

async function trace(dir, file) {
  const campaign = JSON.parse(await readFile(join(dir, file), 'utf8'));
  assert.equal(campaign.complete, true);
  const raids = campaign.raids.map(({ settlement, ...raid }) => {
    const { id, ...outcome } = settlement;
    assert.ok(id);
    return { ...raid, settlement: outcome };
  });
  return { build: campaign.build, raids, monitor: campaign.monitor };
}

const dirs = process.argv.slice(2);
const matrix = dirs.length > 0;
if (!matrix) dirs.push(await replay(), await replay());
assert.equal(dirs.length, 2, 'supply both completed matrix directories');
for (const file of matrix ? ['g0.3-s1.json', 'g0.5-s2.json', prepared, 'g0.8-s4.json'] : [prepared]) {
  const first = await trace(dirs[0], file);
  const second = await trace(dirs[1], file);
  assert.deepEqual(second.raids, first.raids, `${file} same-seed raid outcomes and combat logs`);
  assert.deepEqual(second.monitor, first.monitor, `${file} same movement, HP, ammunition and boss states`);
  assert.deepEqual(second.build, first.build, 'same executable and sources');
}
console.log('PASS same-seed gameplay and monitor traces replayed exactly');
