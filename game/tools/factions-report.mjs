import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const root = process.env.FACTION_EVIDENCE ?? "playlogs/encounters-2026-11-16";
const read = async (path) => JSON.parse(await readFile(`${root}/${path}`, "utf8"));
const matrix = await read("matrix/G1_PACING.json");
const regression = await read("regression/CAMP_REGRESSION.json");
const boss = await read("boss/BOSS_MATRIX.json");
const input = await read("input/results.json");
const live = await read("live/results.json");
const encounters = await read("bot-encounters/results.json");
for (const data of [regression, boss, input, live, encounters]) assert.deepEqual(data.build, matrix.build);
assert.equal(matrix.rows.length, 18);
assert.equal(regression.completed, 12);
assert.equal(boss.rows.length, 23);
assert.ok(matrix.gates.every((gate) => gate.pass));
assert.ok(Object.values(boss.gates).every((gate) => gate.pass));
assert.deepEqual(regression.errors, []);
assert.deepEqual(regression.softlocks, []);
assert.deepEqual(
  encounters.results.map((result) => result.faction),
  ["wild", "hired", "pirate"],
);
assert.ok(encounters.results.every((result) => result.alive && result.hp > 0 && result.errors.length === 0));
const regressionRaids = [],
  regressionWallMs = [];
for (const seed of [1, 2]) {
  const campaign = await read(`regression/g0.5-s${seed}.json`);
  assert.ok(campaign.complete && campaign.raids.length === 6);
  assert.deepEqual(campaign.build, matrix.build);
  regressionRaids.push(...campaign.raids);
  regressionWallMs.push(campaign.config.wallClockMs);
}
const rows = [...matrix.rows, ...regressionRaids];
const regressionSummary = {
  completed: regression.completed,
  errors: regression.errors,
  softlocks: regression.softlocks,
  wallClockMs: regressionWallMs,
  ledgers: regression.itemLedgers.map((ledger) => ({
    raidId: ledger.raidId,
    reason: ledger.reason,
    before: ledger.before.length,
    after: ledger.after.length,
    consumed: ledger.consumed.length,
    abandoned: ledger.abandoned.length,
    missing: ledger.missing,
    unexpected: ledger.unexpected,
    duplicates: ledger.duplicates,
    rounds: ledger.rounds,
  })),
};
const deaths = {},
  damage = {},
  shots = { wild: 0, hired: 0, pirate: 0 };
let landings = 0;
for (const row of rows) {
  const log = row.factions;
  if (log.deathCause) deaths[log.deathCause] = (deaths[log.deathCause] ?? 0) + 1;
  for (const [cause, value] of Object.entries(log.damage)) damage[cause] = (damage[cause] ?? 0) + value;
  for (const faction of Object.keys(shots)) shots[faction] += log.shots[faction];
  landings += log.landings;
}
const checks = {};
for (const name of [
  "ai",
  "save",
  "settlement",
  "sim",
  "tsc",
  "bot-self",
  "pacing-input",
  "economy-input",
  "input",
  "live",
]) {
  const text = await readFile(`${root}/${name}.log`, "utf8");
  assert.ok(!/AssertionError|TimeoutError|error TS\d|FAIL/.test(text), `${name} has no failed check`);
  checks[name] = {
    sha256: createHash("sha256").update(text).digest("hex"),
    results: text.split("\n").filter((line) => /PASS|checks passed|Base gate|Gate:/.test(line)),
  };
}
const assets = Object.fromEntries(
  await Promise.all(
    ["public/models/build/factions.glb", "public/models/guns/zapper.glb"].map(async (path) => [
      path,
      createHash("sha256")
        .update(await readFile(path))
        .digest("hex"),
    ]),
  ),
);
const summary = {
  generated: new Date().toISOString(),
  mergedMaster: "780ff88",
  build: matrix.build,
  scope:
    "18 full-population matrix raids, 12 camp regressions, 23 isolated boss fights, three isolated armed bot encounters, real-input and live-AI fixtures. Small deterministic regression samples, not population win rates.",
  gates: matrix.gates,
  regression: regressionSummary,
  matrixRaids: matrix.rows.map((row) => ({
    greed: row.greed,
    seed: row.botSeed,
    raid: row.raid,
    seconds: row.t,
    humanSeconds: row.humanSeconds,
    how: row.how,
    bossEngaged: row.bossEngaged,
    bossState: row.bossState,
    ammo: row.ammo,
    kills: row.kills,
    killsBy: row.log.killsBy,
    usefulFound: row.usefulFound,
    factions: row.factions,
  })),
  boss: { gates: boss.gates, rows: boss.rows },
  fullRaids: { count: rows.length, deaths, damage, shots, landings },
  botEncounters: encounters.results,
  checks,
  assets,
  localEvidence: root,
  art: "Fable faction GLBs, pirate wearables and cutlasses, authored boat/chest and saucer/pod sockets, searchable R-1 panel and emissive eye, Zapper GLB/icon/audio. Existing Guard Helmet and Guard Plate remain the Hired Guns kit; a separate livery is a later art item.",
};
await mkdir(".lavish/factions-assets", { recursive: true });
await writeFile("research/duckov-re/FACTIONS_VERIFICATION.json", JSON.stringify(summary, null, 2) + "\n");
const escape = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const gateRows = matrix.gates
  .map(
    (gate) =>
      `<tr><td>${escape(gate.name)}</td><td class="${gate.pass ? "pass" : "fail"}">${gate.pass ? "PASS" : "FAIL"}</td><td>${escape(gate.measured)}</td></tr>`,
  )
  .join("");
const deathRows = Object.entries(deaths)
  .map(([cause, count]) => `<tr><td>${escape(cause)}</td><td>${count}</td></tr>`)
  .join("");
const shotRows = Object.entries(shots)
  .map(([faction, count]) => `<tr><td>${escape(faction)}</td><td>${count}</td></tr>`)
  .join("");
const parameters = [
  ["HP", "130 / 150 / 180", 48, 150, 80],
  ["Damage factor", "1 / 1.275 / 1.85", 0.8, 1.275, 1],
  ["Scatter factor", "0.315 / 0.35 / 0.585", 0.65, 0.35, 0.6],
  ["Reaction, s", "0.1 / 0.2 / 0.835", 0.475, 0.2, 0.475],
  ["Shot delay, s", "0.15 / 0.2 / 0.32", 0.35, 0.2, 0.35],
  ["Sight, units", "15 / 17 / 18", 15, 18, 15],
  ["Sight angle, degrees", "100 / 100 / 360", 100, 100, 120],
  ["Hearing factor", "0.825 / 1 / 1.14", 1, 1.1, 1],
]
  .map((values) => `<tr>${values.map((value) => `<td>${value}</td>`).join("")}</tr>`)
  .join("");
const bars = [
  ["Checkpoint / coast", 8],
  ["Other eligible wild", 18],
  ["Plantation wild", 42],
  ["Lookout elite", 35],
  ["Pirate event", 55],
  ["Saucer", 8],
];
const chart = bars
  .map(
    ([label, value], index) =>
      `<text x="0" y="${index * 37 + 17}">${label}</text><rect x="176" y="${index * 37 + 4}" width="${value * 5.7}" height="20" rx="3" fill="var(--chart-1)"/><text x="${184 + value * 5.7}" y="${index * 37 + 19}">${value}%</text>`,
  )
  .join("");
const images = [
  ["gunner", "Real mouse KO and exact gun / caliber-ammo loot"],
  ["pirates", "Rum Runner longboat and searchable treasure"],
  ["robot", "R-1 panel, two Factory Parts and a Spring"],
  ["alien", "Sealed saucer pod, Zapper and plasma cells"],
]
  .map(
    ([name, caption]) =>
      `<figure><a href="factions-assets/${name}.jpg"><img src="factions-assets/${name}.jpg" alt="${caption}" loading="lazy"></a><figcaption>${caption}</figcaption></figure>`,
  )
  .join("");
const passed = matrix.gates.filter((gate) => gate.pass).length;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bananaville faction verification</title><style>
:root{color-scheme:light;--foreground:#292e27;--muted-foreground:#596354;--card:#f5f5ed;--border:#d4dacb;--success:#286737;--destructive:#a8322a;--chart-1:#477548;--radius:12px;--font-sans:system-ui,sans-serif;--font-mono:ui-monospace,monospace}*{box-sizing:border-box}html,body{margin:0;background:transparent;color:var(--foreground);font-family:var(--font-sans)}main{max-width:100%;margin:0}h1{font-size:clamp(1.8rem,5vw,2.7rem);line-height:1.05;margin:10px 0}h2{font-size:1.3rem;margin:28px 0 10px}p{line-height:1.55}small,.muted{color:var(--muted-foreground)}.eyebrow{font-size:.76rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:18px 0}.metric,.panel{padding:16px;border-radius:var(--radius);background:var(--card)}.metric strong{display:block;font-size:1.7rem}.metric span{font-size:.78rem}.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:.83rem}th,td{text-align:left;padding:10px 7px;border-bottom:1px solid var(--border);vertical-align:top}th{font-weight:750}.pass{color:var(--success);font-weight:800}.fail{color:var(--destructive);font-weight:800}.split{display:grid;grid-template-columns:1fr 1fr;gap:14px}svg{display:block;width:100%;height:230px;font-size:13px;fill:var(--foreground)}figure{margin:0}img{width:100%;height:auto;border-radius:var(--radius);display:block}figcaption{font-size:.8rem;line-height:1.45;margin:7px 0 17px}code{font-family:var(--font-mono);overflow-wrap:anywhere;font-size:.82em}details{padding:12px 0}summary{cursor:pointer;font-weight:700}a{color:var(--success)}@media(max-width:520px){.split{grid-template-columns:1fr}.metrics{gap:5px}.metric{padding:10px}.metric strong{font-size:1.4rem}}
</style></head><body><main>
<p class="eyebrow">Bananaville / systems verification / November 16, 2026</p><h1>Armed encounters,<br>owned loot.</h1><p>Master 780ff88 is merged. Wild gunners, Hired Guns and the Rum Runner landing use the arsenal. R-1 and the saucer are searchable secrets, with Fable's authored models, pirate kit and Zapper. Cartoon KOs only.</p>
<div class="metrics"><div class="metric"><strong>${passed}/${matrix.gates.length}</strong><span>campaign gates</span></div><div class="metric"><strong>30</strong><span>full-population raids</span></div><div class="metric"><strong>${landings}</strong><span>natural pirate landings</span></div></div>
<p class="muted">Small deterministic regression samples. Boss arenas and supplied-kit tactical fixtures are reported separately, never counted as ordinary campaign wins.</p>
<h2>Danger increases inland</h2><div class="panel"><svg viewBox="0 0 580 230" role="img" aria-label="Authored chances: checkpoint and coast 8%, other wild 18%, plantation wild 42%, lookout elite 35%, pirate event 55%, saucer 8%">${chart}</svg></div><p>Arming percentages apply only to eligible wild monkeys and bandits. Two office mercs always guard the safe. The lookout elite is an additional, occasional sniper.</p>
<h2>Source bands and chosen AI parameters</h2><p>Elite bands are p10 / median / p90 across 14 ordinary Duckov presets with HP 121–240. They are a derived comparison, not a universal authored mercenary tier.</p><div class="scroll"><table><thead><tr><th>Parameter</th><th>Duckov elite band</th><th>Wild</th><th>Hired</th><th>Pirate</th></tr></thead><tbody>${parameters}</tbody></table></div><p>Running targets multiply scatter by four. Memory is 5 / 8 / 5 seconds; bursts are 3 / 3 / 1 shots. Radio takes 0.4 seconds. Wild reloads take 1.35× normal time; sniper glint lasts at least 0.7 seconds. Gun intervals still bound the rate of fire.</p>
<h2>Campaign gates</h2><div class="scroll"><table><thead><tr><th>Gate</th><th>Result</th><th>Measured</th></tr></thead><tbody>${gateRows}</tbody></table></div><p>Only the authorized boss-route ceiling changes to 450 human-estimated seconds. Ordinary pacing stays 180–360 seconds. Other gate thresholds are unchanged. Useful finds measure generated loot, not successful collection or delivery. Bot policy strafes armed enemies, keeps moving while healing under fire and avoids unrelated passive elites on every route. Prepared long-range targeting does not turn non-attacking ordinary roamers into rifle targets. Mercenary stats are not reduced. The idle monitor counts confirmed combat damage as progress; firing without damage cannot hide a stationary stall. Its 20-second idle and 900-second hard raid limits remain.</p><p>Camp regressions complete ${regression.completed}/12 full raids with no errors or softlocks. Separate boss arenas pass ${boss.gates.avoidance.count}/${boss.gates.avoidance.total} avoidance cases, ${boss.gates.greedyBonks.bonks}/${boss.gates.greedyBonks.engaged} greedy bonks and ${boss.gates.preparedWin.wins}/${boss.gates.preparedWin.total} prepared full clears.</p>
<h2>Deaths and actual faction fire</h2><div class="split"><div><table><thead><tr><th>Death cause, 30 raids</th><th>Count</th></tr></thead><tbody>${deathRows}</tbody></table></div><div><table><thead><tr><th>Faction shots, 30 raids</th><th>Triggers</th></tr></thead><tbody>${shotRows}</tbody></table></div></div><p>The isolated prepared bot survived the merc pair with ${encounters.results.find((result) => result.faction === "hired").hp} HP; ${encounters.results.find((result) => result.faction === "hired").enemies.filter((enemy) => !enemy.down).length} mercs remained standing. That fixture supplies a rifle, armour, 125 HP and three smoothies. It checks survival, not a mandatory win: after at least 20 simulated seconds and actual enemy fire, it can finish on verified disengagement beyond 24 units when every surviving enemy is returning or patrolling. The 75-second simulated upper boundary remains. Ordinary campaigns avoid unprovoked elites. Live-AI fixtures separately verify radio, reload cover and one owned round per trigger.</p>
<h2>Visitor timing and ownership</h2><p>At raid start, pirates roll a 55% chance and a landing time uniformly between 110 and 210 seconds. Dial warns 12 seconds before 3–4 pirates land at Exile Beach. One fights with a cutlass; the others carry Pipe Dreams and Coconut Crackers with backup cutlasses. All wear Fable's pirate kit. The real longboat chest never blocks or unregisters an extraction. R-1 always has two Factory Parts and a Spring. Its authored panel opens, and its eye flashes during the quiet counting gag. The saucer appears in 8% of raids; its pod holds one authored Zapper and 12 plasma cells.</p><p>Enemies drop their actual gun, worn gear, remaining matching-caliber rounds and carried or stolen items. Loaded rounds are an earmarked subset of owned ammunition. Reloading cannot mint rounds. Settlement checks conserve item IDs and each caliber, including migrated four-caliber saves.</p>
<h2>Real-input captures</h2><div class="split">${images}</div><p>Chromium at <code>/usr/bin/chromium</code>, isolated port 5357. KO uses real mouse input; searches use E and the actual Take searched button. Development hooks only place fixtures and schedule visitors. Tests also verify the full 12-second warning and unchanged extraction registrations.</p>
<details><summary>Reproduce and inspect evidence</summary><p><code>npx tsc --noEmit</code>, <code>npm run test:ai</code>, <code>npm run test:save</code>, <code>npm run test:settlement</code>, <code>npm run sim</code>. Campaigns: <code>tools/botrun.mjs --matrix</code>, <code>--report</code>, <code>--camp-regression</code>, <code>--boss-matrix</code>. Inputs: <code>tools/factions-input.mjs</code>, <code>tools/factions-live.mjs</code>, <code>tools/factions-bot.mjs</code>, <code>tools/pacingcheck.mjs</code>.</p><p>Build <code>${escape(matrix.build.entry)}</code><br>SHA-256 <code>${matrix.build.sha256}</code></p><p>Committed summary: <code>research/duckov-re/FACTIONS_VERIFICATION.json</code>. Raw local logs, journals and original PNGs: <code>${escape(root)}</code>. Primary-source mapping and encounter coordinates: <code>research/duckov-re/FACTIONS_PORT.md</code>.</p></details>
<p class="muted">Lavish CLI is unavailable on this host. This saved HTML is verified with Chromium instead; no Lavish feedback session is claimed.</p>
</main></body></html>`;
await writeFile(".lavish/factions-encounters.html", html);
console.log(
  `Wrote faction report: ${passed}/${matrix.gates.length} gates, ${rows.length} full raids, ${landings} landings.`,
);
