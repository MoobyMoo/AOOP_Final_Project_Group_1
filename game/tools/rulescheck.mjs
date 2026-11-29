// One rule, one place (research/code-health/AUDIT.md section 6, CODE_STANDARDS 3-4): each game rule below has a
// single home, and everything else reads it. This check fails when a copy creeps back in: a tool that types the
// numbers out again, a list that drifts from its source, or player-facing words that no longer match the number
// they describe. Each failure names the home to edit instead.
//   npm run test:rules
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { rolldown } from "rolldown";

// the live data, bundled from src (some modules read location.search when they load)
const entry = `
  export { CALIBERS, CALIBER_IDS, AMMO_BUNDLE } from "./src/game/combat/calibers";
  export { AMMO_STACKS } from "./src/game/loot/stack-data";
  export { GUNS, GUN_IDS, GLB_GUN_IDS, KIT_GUN_IDS } from "./src/game/combat/guns";
  export { PLAYER, HEART_HP, HEALS, MED_HEALS } from "./src/game/combat/weapons";
  export { BOSS } from "./src/game/ai/bossdata";
  export { AI_PRESETS } from "./src/game/ai/factions";
  export { CLIP_INFO } from "./src/game/actors/clipinfo";
  export { POI, START, STORY_READS } from "./src/game/world/map/grove";
  export { SEA_Z } from "./src/game/world/map/outline";
  export { BOSS_ENCOUNTER } from "./src/game/world/map/boss-encounter";
  export { EXIT_DEFS } from "./src/game/world/extraction";
  export { TIERS, TIER_REVEAL } from "./src/game/loot/tiers";
`;
const bundle = await rolldown({
  input: "rules-entry",
  platform: "node",
  logLevel: "silent",
  plugins: [
    {
      name: "rules-entry",
      resolveId: (id) => (id === "rules-entry" ? id : undefined),
      load: (id) => (id === "rules-entry" ? entry : undefined),
    },
  ],
});
const { output } = await bundle.generate({ format: "esm", codeSplitting: false });
await bundle.close();
globalThis.location ??= { search: "" };
const D = await import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString("base64")}`);

const read = (file) => readFileSync(file, "utf8");
const failures = [];
let checks = 0;
function check(ok, rule, detail) {
  checks++;
  if (!ok) failures.push(`${rule}: ${detail}`);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tracked = (...globs) =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", ...globs], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
/** files (other than the rule's home) whose text matches a pattern */
const copiesOf = (re, files, home) => files.filter((file) => file !== home && re.test(read(file)));
const code = tracked("src/*.ts", "tools/*.mjs", "tools/*.js").filter((file) => file !== "tools/rulescheck.mjs");

// ---- 0. the game camera: render/camera-data.ts GAME_CAMERA. The raid once kept its own default pitch and overwrote
// the stage's every frame, so a change to the stage's number never reached play (2026-11-28)
const cameraCopies = copiesOf(/"(pitch|dist)"\)?\s*(\?\?|,\s*game \?)\s*\d/, tracked("src/game/*.ts"), "");
check(
  !cameraCopies.length,
  "game camera",
  `a default typed beside ?pitch or ?dist in ${cameraCopies}: read render/camera-data.ts GAME_CAMERA`,
);
// ---- 1. the boss's yard: ai/bossdata.ts BOSS.yard
check(
  D.BOSS_ENCOUNTER.radius === D.BOSS.yard &&
    /\n {2}radius: BOSS\.yard,\n/.test(read("src/game/world/map/boss-encounter.ts")),
  "boss yard",
  "world/map/boss-encounter.ts BOSS_ENCOUNTER.radius must read BOSS.yard",
);

// ---- 2. boss HP: ai/bossdata.ts BOSS.hp. The bot's self-test fixtures read it (tools/botrun.mjs)
const bossHpCopy = new RegExp(`\\bhp: (450|800|${D.BOSS.hp})\\b`);
for (const file of copiesOf(bossHpCopy, code, "src/game/ai/bossdata.ts"))
  check(false, "boss hp", `${file} types out an old or current boss HP; read BOSS.hp (ai/bossdata.ts)`);

// ---- 3. the gun roster: combat/guns.ts GUNS, and KIT_GUN_IDS for the kit-built models
const kit = D.KIT_GUN_IDS;
const icons = read("src/game/ui/icons.ts");
const iconIds = [...icons.slice(icons.indexOf("ICON_IDS")).matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
check(
  kit.every((id) => iconIds.includes(id)),
  "gun roster",
  `ui/icons.ts ICON_IDS lacks ${kit.filter((id) => !iconIds.includes(id))}`,
);
check(
  read("src/game/loot/ground-models.ts").includes("const GUN_GLBS = KIT_GUN_IDS;"),
  "gun roster",
  "loot/ground-models.ts GUN_GLBS must be KIT_GUN_IDS",
);
const looks = read("src/game/combat/gun-placeholders.ts");
const lookBlock = looks.slice(looks.indexOf("const KIT_LOOKS"), looks.indexOf("};", looks.indexOf("const KIT_LOOKS")));
const lookIds = [...lookBlock.matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]);
check(same(lookIds, kit), "gun roster", `combat/gun-placeholders.ts KIT_LOOKS has ${lookIds}, not ${kit}`);
const roster = read("tools/blender/guns/roster.py");
const order = JSON.parse(roster.match(/^ORDER = (\[[^\]]*\])/m)[1]);
const glb = [...D.GLB_GUN_IDS].sort();
check(same([...order].sort(), glb), "gun roster", `tools/blender/guns/roster.py ORDER is ${order}, not GLB_GUN_IDS`);
const manifest = Object.keys(JSON.parse(read("tools/blender/guns/manifest.json")));
check(
  same([...manifest].sort(), glb),
  "gun roster",
  `tools/blender/guns/manifest.json lists ${manifest}, not GLB_GUN_IDS`,
);
const sheet = read("tools/blender/guns/sheet_guns.py").match(/^ROSTER = \{.*$/m)[0];
const sheetIds = [...sheet.matchAll(/: \("(\w+)", "[^"]*"\)/g)].map((m) => m[1]);
check(
  sheetIds.length > 0 && sheetIds.every((id) => D.GUN_IDS.includes(id)),
  "gun roster",
  `tools/blender/guns/sheet_guns.py ROSTER names ${sheetIds.filter((id) => !D.GUN_IDS.includes(id))}, not in GUNS`,
);

// ---- 4. calibers: combat/calibers.ts CALIBERS
for (const id of D.CALIBER_IDS) {
  const stack = D.AMMO_STACKS[id];
  check(
    stack?.pickup === D.CALIBERS[id].stack && stack?.limit === D.CALIBERS[id].maxStack,
    "calibers",
    `loot/stack-data.ts AMMO_STACKS.${id} must come from CALIBERS`,
  );
}
for (const file of copiesOf(/\bammo45: 8, ammo_rifle: 15\b/, code, "src/game/combat/calibers.ts"))
  check(false, "calibers", `${file} copies the pickup table; read CALIBERS[type].stack (combat/calibers.ts)`);
for (const file of copiesOf(/(type )?Caliber = "ammo45"/, code, "src/game/combat/calibers.ts"))
  check(false, "calibers", `${file} declares the Caliber union again; import it from combat/calibers.ts`);

// ---- 5. the .45 bundle: combat/calibers.ts AMMO_BUNDLE; the vault's words say its size
check(
  read("src/game/home/station-shop.ts").includes(`<b>${D.AMMO_BUNDLE.rounds} rounds of .45</b>`),
  "the .45 bundle",
  `home/station-shop.ts's Ammo row must read "${D.AMMO_BUNDLE.rounds} rounds of .45" (AMMO_BUNDLE.rounds)`,
);
for (const file of copiesOf(/\bammo45 \+= \d|\brounds \+= \d/, code, null))
  check(
    false,
    "the .45 bundle",
    `${file} adds a literal bundle of rounds; use AMMO_BUNDLE.rounds (combat/calibers.ts)`,
  );
const press = read("src/game/home/vault-layout.ts").match(/\{ id: "rounds8".*$/m)[0];
const pressN = Number(press.match(/\bn: (\d+)/)[1]);
check(
  press.includes(`name: "${pressN} rounds of .45"`),
  "the .45 bundle",
  "home/vault-layout.ts rounds8: name and n disagree",
);

// ---- 6. player HP, the heart upgrade, start ammo: combat/weapons.ts PLAYER, HEART_HP, KINGPIN.startAmmo
check(
  read("src/game/home/station-bench.ts").includes(`"${D.HEART_HP} more max HP"`),
  "heart upgrade",
  `home/station-bench.ts's Banana Breakfast row must say "${D.HEART_HP} more max HP" (HEART_HP)`,
);
const state = read("src/game/core/state.ts");
check(
  state.includes(`    hp: ${D.PLAYER.hp},\n    maxHp: ${D.PLAYER.hp},`),
  "player HP",
  `core/state.ts's createPlayer must start hp and maxHp at PLAYER.hp (${D.PLAYER.hp})`,
);
for (const file of copiesOf(/\b25 \* [A-Za-z.]*heart\b/, code, "src/game/combat/weapons.ts"))
  check(false, "heart upgrade", `${file} multiplies hearts by a literal; use HEART_HP (combat/weapons.ts)`);

// ---- 7. exits and the dwell: world/extraction.ts ExitId and EXIT_DEFS
for (const file of copiesOf(/"hatch" \| "raft" \| "tunnel" \| "boat"/, code, "src/game/world/extraction.ts"))
  check(false, "exit ids", `${file} retypes the exit union; use ExitId (world/extraction.ts)`);
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const dwell = D.EXIT_DEFS.hatch.dwellSeconds;
check(
  read("src/game/core/quests-barney.ts").includes(`Stand in it and count to ${WORDS[dwell]}.`),
  "extraction dwell",
  `core/quests-barney.ts's hatch line must say "count to ${WORDS[dwell]}" (EXIT_DEFS.hatch.dwellSeconds = ${dwell})`,
);
check(
  read("src/game/loot/storyitems.ts").includes(`The hatch ring wants ${WORDS[dwell]} seconds`),
  "extraction dwell",
  `loot/storyitems.ts's ring note must say "${WORDS[dwell]} seconds"`,
);

// ---- 8. the hatch: world/map/grove-data.ts HATCH (POI.hatch); START and the brass plate are placed from it
const near = (p, q, dx, dz) => Math.abs(p.x - q.x - dx) < 1e-9 && Math.abs(p.z - q.z - dz) < 1e-9;
check(
  near(D.START, D.POI.hatch, 2.5, -4.6) && near(D.STORY_READS.brassPlate, D.POI.hatch, -2.1, 0.4),
  "hatch",
  "START and STORY_READS.brassPlate moved apart from the hatch; place them from HATCH (world/map/grove-data.ts)",
);
for (const file of copiesOf(/-10\.1, 102\.4|"[^"\n]*@-8,102"/, code, "src/game/world/map/grove-data.ts"))
  check(false, "hatch", `${file} types out the hatch's position; read POI.hatch or STORY_READS`);

// ---- 9. rarity colours: loot/tiers.ts TIERS, written once for CSS in ui/rarity.css
const rarity = read("src/game/ui/rarity.css");
for (const tier of Object.values(D.TIERS))
  check(
    rarity.includes(`--rar-${tier.key}: ${tier.color};`),
    "rarity colours",
    `ui/rarity.css --rar-${tier.key} must be ${tier.color} (TIERS)`,
  );
for (const file of tracked("src/*.css").filter((file) => file !== "src/game/ui/rarity.css"))
  check(!/--rar-[a-z]+\s*:/.test(read(file)), "rarity colours", `${file} defines --rar-*; they live in ui/rarity.css`);

// ---- 10. the heal items: combat/weapons.ts HEALS, MED_HEALS
const healing = Object.keys(D.HEALS).filter((id) => D.HEALS[id].heal > 0);
check(
  same([...D.MED_HEALS].sort(), healing.sort()),
  "heal items",
  `MED_HEALS (${D.MED_HEALS}) must be the HEALS that heal (${healing})`,
);
const healSet = (text) =>
  [...text.matchAll(/\["(\w+)", "(\w+)", "(\w+)"\]/g)].some(
    (m) => new Set(m.slice(1)).size === 3 && m.slice(1).every((id) => D.MED_HEALS.includes(id)),
  );
// (game code only: a tool fixture holding one of each heal is scenario data)
const game = code.filter((file) => file.startsWith("src/"));
for (const file of game.filter((file) => file !== "src/game/combat/weapons.ts" && healSet(read(file))))
  check(false, "heal items", `${file} types out the heal list; use MED_HEALS (combat/weapons.ts)`);

// ---- 11. Kingpin reload 1.2 s and wild reload x1.35: combat/guns.ts, actors/clipinfo.ts, ai/factions.ts
check(
  D.CLIP_INFO.reload.dur === D.GUNS.kingpin45.reload,
  "reload clip",
  `actors/clipinfo.ts reload.dur (${D.CLIP_INFO.reload.dur}) must match GUNS.kingpin45.reload (${D.GUNS.kingpin45.reload})`,
);
check(
  D.AI_PRESETS.wild.reloadScale === 1.35 && !read("src/game/ai/gunners.ts").includes("1.35"),
  "wild reload",
  "ai/gunners.ts must read preset.reloadScale from AI_PRESETS (ai/factions.ts), not a literal 1.35",
);

// ---- 12. search reveal times: loot/tiers.ts TIER_REVEAL, reused by loot/containers.ts
check(
  D.TIER_REVEAL.length > 0 && read("src/game/loot/containers.ts").includes("QUALITY_SEARCH_SECONDS = TIER_REVEAL"),
  "search reveal",
  "loot/containers.ts QUALITY_SEARCH_SECONDS must alias TIER_REVEAL (loot/tiers.ts)",
);

// ---- 13. indoors: world/buildings-live.ts INDOOR_FADE_PAD, INDOOR_ACOUSTIC_PAD, inAnyHouse
const acoustics = read("src/game/combat/acoustics.ts");
check(
  acoustics.includes("inAnyHouse(") && !acoustics.includes("insideHouse(h, v, 0.1)"),
  "indoors",
  "combat/acoustics.ts must call inAnyHouse(..., INDOOR_ACOUSTIC_PAD) from world/buildings-live.ts",
);

// ---- 14. canFire / canReload: combat/trigger.ts shared by actors/player.ts and the bot
check(
  read("src/game/actors/player.ts").includes("canFire(") &&
    read("src/game/core/bot-combat.ts").includes("canReload(") &&
    read("src/game/core/bot-raid.ts").includes("canReload("),
  "fire and reload gates",
  "actors/player.ts and core/bot-{combat,raid}.ts must use canFire/canReload from combat/trigger.ts",
);

// ---- 15. caliber and gun display names: combat/calibers.ts, loot/shortnames.ts, home/station-shop.ts
const shortnames = read("src/game/loot/shortnames.ts");
for (const id of D.CALIBER_IDS)
  check(
    shortnames.includes(`${id}:`),
    "display names",
    `loot/shortnames.ts must carry a short label for caliber ${id} (CALIBERS)`,
  );
check(
  read("src/game/home/station-shop.ts").includes(`rounds of ${D.CALIBERS.ammo45.short}`),
  "display names",
  `home/station-shop.ts ammo row must name ${D.CALIBERS.ammo45.short} (CALIBERS.ammo45.short)`,
);

// ---- 16. melee stamina gate: combat/weapons.ts PLAYER.stamina.meleeMin
check(
  D.PLAYER.stamina.meleeMin > 0 &&
    read("src/game/actors/player.ts").includes("PLAYER.stamina.meleeMin") &&
    !/\bstamina < 4\b/.test(read("src/game/actors/player.ts")),
  "melee stamina gate",
  "actors/player.ts must read PLAYER.stamina.meleeMin (combat/weapons.ts), not literal 4",
);

// ---- 17. the waterline: world/map/outline.ts SEA_Z
check(
  D.SEA_Z === 112 &&
    read("src/game/world/storyprops.ts").includes("SEA_Z") &&
    read("src/game/world/map/sites.ts").includes("SEA_Z") &&
    read("src/game/actors/swim.test.ts").includes("SEA_Z"),
  "waterline",
  "storyprops.ts, sites.ts and swim.test.ts must place coastal coordinates from SEA_Z (world/map/outline.ts)",
);

for (const failure of failures) console.log(`FAIL ${failure}`);
console.log(`rules: ${checks} checks, ${failures.length} failures`);
process.exitCode = failures.length ? 1 : 0;
