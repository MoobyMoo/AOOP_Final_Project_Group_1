import {
  AI_PRESETS,
  armedChance,
  rollRaidVisitors,
  shotYaws,
  spendEnemyRound,
  enemyRounds,
  factionHostile,
  protectFactionHit,
  factionGear,
} from "./factions";
import { GUNS } from "../combat/guns";
import { noRounds } from "../combat/calibers";
import { own, instanceId, itemType, withCount } from "../loot/instances";
import { unitKeys, quantity, stackLimit } from "../loot/stacks";
import { seedEnemyInventory, bodyContents, bodyName } from "../loot/bodies";
import { migrate } from "../core/save";
import { beginRaid, checkpointRaid, settleRaid, identifySave, asRounds } from "../core/settlement";
import { parseInst } from "../loot/equipment";
import { demoSpawns, regionVisitors, REGION_ROSTERS, DEMO_MAP, setRaidMap, raidMapId } from "./encounters";
import { DESTINATIONS } from "../core/deployment";
import { mulberry32 } from "../loot/tables";

let checks = 0;
function check(value: unknown, message: string): asserts value {
  checks++;
  if (!value) throw new Error(message);
}
const armor = { head: own("guard_helmet"), body: own("guard_plate"), face: null, back: null, ears: null };
const armorId = instanceId(armor.body!);
check(protectFactionHit(armor, 20, false) === 10, "hired vest applies existing armour formula");
check(
  instanceId(armor.body!) === armorId && parseInst(armor.body!)!.dur === 90,
  "armour wear preserves owned identity",
);
check(
  protectFactionHit(armor, 14, true) === 8 && parseInst(armor.head!)!.dur === 93,
  "helmet protects and wears only for head hits",
);
check(AI_PRESETS.hired.hp >= 130 && AI_PRESETS.hired.hp <= 180, "merc HP in the derived ordinary 121-240 p10-p90 band");
check(
  AI_PRESETS.hired.scatter === 0.35 && AI_PRESETS.hired.reaction === 0.2 && AI_PRESETS.hired.shotDelay === 0.2,
  "merc uses source medians",
);
check(GUNS.zapper.sound.set === "zapper", "Zapper uses its authored ray-gun sound, not the pistol layers");
const pirateGear = factionGear("pirate", 2, armor),
  bandanaGear = factionGear("pirate", 3, armor);
check(
  pirateGear.head === "tricorn" && bandanaGear.head === "pirate_bandana",
  "Rum Runner hats vary between the two authored models",
);
check(
  pirateGear.face === "eyepatch" && pirateGear.body === "pirate_coat",
  "pirates wear the authored eyepatch and coat",
);
const pirate = {
  kind: "bandit" as const,
  down: false,
  gear: pirateGear,
  carry: [] as string[],
  stolen: [] as string[],
};
seedEnemyInventory(pirate, () => 0.9, { weapon: "pipe_dream", pockets: ["cutlass"] });
pirate.down = true;
check(
  ["tricorn", "eyepatch", "pirate_coat", "cutlass", "pipe_dream", "ammo_shell"].every((type) =>
    bodyContents(pirate).some((item) => itemType(item) === type),
  ),
  "pirate drops every worn piece, its firearm, backup blade and matching shells",
);
// body names follow the faction first (armed enemies all wear the bandit rig), then the kind, then the animal
const named = (kind: string, faction?: string, extra: { tag?: string; fauna?: string } = {}) =>
  bodyName({ kind, armed: faction ? { faction } : null, ...extra });
check(
  named("bandit", "wild") === "Armed wild monkey" &&
    named("wild") === "Wild monkey" &&
    named("bandit") === "Peel Gang bandit",
  "armed wild monkeys are not searched as Peel Gang bandits",
);
check(
  named("bandit", "hired") === "Hired Gun" && named("bandit", "pirate") === "Rum Runner",
  "Hired Guns and Rum Runners keep their names",
);
check(
  named("wild", undefined, { fauna: "boar" }) === "Boar" &&
    named("wild", undefined, { fauna: "croc" }) === "Crocodile" &&
    named("bandit", undefined, { tag: "plantation-foreman" }) === "Foreman Knucklebark",
  "animals and the foreman by name",
);
check(armedChance("checkpoint") < armedChance("plantation") && armedChance("coast") < 0.15, "danger increases inland");
const absent = rollRaidVisitors(() => 0.99),
  present = rollRaidVisitors(() => 0);
check(absent.pirateAt === null && !absent.alien, "visitors can be absent");
check(present.pirateAt === 110 && present.pirates === 3 && present.alien, "inclusive lower timing/count bounds");
const upper = rollRaidVisitors(() => 0.5499);
check(
  upper.pirateAt !== null && upper.pirateAt >= 110 && upper.pirateAt <= 210 && upper.pirates <= 4,
  "landing roll within the authored bounds",
);
check(
  factionHostile("pirate", "wild") &&
    factionHostile("hired", "pirate") &&
    !factionHostile("hired", "wild") &&
    !factionHostile("pirate", "pirate"),
  "pirates fight island factions but not their landing party",
);
// Regions own their factions (LORE.md; G1.5 row 55): the demo map is our Ground Zero. Every demo destination is on it.
check(
  DEMO_MAP === "ground-zero" && DESTINATIONS.every((destination) => destination.map === "ground-zero"),
  "every demo destination loads Ground Zero",
);
const demo = REGION_ROSTERS["ground-zero"];
check(
  !demo.pirateLanding && !demo.hiredLookout && demo.saucer === "teaser" && demo.pirateShip,
  "demo roster: no landing, no lookout sniper, saucer and ship are teasers",
);
check(
  REGION_ROSTERS["smugglers-reef"].pirateLanding && REGION_ROSTERS["crash-site"].saucer === "zapper",
  "the later regions keep the switches that turn the factions back on",
);
setRaidMap(undefined);
check(raidMapId() === "ground-zero", "a raid with no map is Ground Zero");
setRaidMap("smugglers-reef");
check(raidMapId() === "smugglers-reef", "a raid takes its destination map");
setRaidMap(undefined);
const counts = { pirates: 0, aliens: 0, snipers: 0, reefPirates: 0, crashZappers: 0, keptSnipers: 0 };
const withLookout = { ...demo, hiredLookout: true };
for (let seed = 0; seed < 1000; seed++) {
  const visitors = rollRaidVisitors(mulberry32(seed));
  if (visitors.pirateAt !== null) counts.pirates++;
  if (visitors.alien) counts.aliens++;
  const demoVisitors = regionVisitors(mulberry32(seed));
  check(demoVisitors.pirateAt === null, "no pirate landing in any demo raid");
  check(
    demoVisitors.alien && !demoVisitors.zapper && demoVisitors.ship,
    "demo: the saucer is always a quiet landmark with no Zapper; the ship is always offshore",
  );
  const reef = regionVisitors(mulberry32(seed), REGION_ROSTERS["smugglers-reef"]);
  check(
    reef.pirateAt === visitors.pirateAt && !reef.alien,
    "Smuggler's Reef lands the same rolled party and has no saucer",
  );
  if (reef.pirateAt !== null) counts.reefPirates++;
  const crash = regionVisitors(mulberry32(seed), REGION_ROSTERS["crash-site"]);
  check(
    crash.pirateAt === null && crash.zapper === visitors.alien && crash.alien === visitors.alien,
    "the crash site keeps the rare Zapper pod",
  );
  if (crash.zapper) counts.crashZappers++;
  const encounters = demoSpawns(mulberry32(seed));
  check(
    encounters.spawns.filter((spawn) => spawn.group === "hired-office").length === 2,
    "office pair is stable across seeds",
  );
  check(
    encounters.spawns.every((spawn) => spawn.faction !== "hired" || spawn.group === "hired-office"),
    "demo Hired Guns stand only on the foreman's turf (the office pair)",
  );
  check(
    !encounters.spawns.some((spawn) => (spawn as { faction?: string }).faction === "pirate"),
    "no Rum Runners in the demo population",
  );
  if (encounters.spawns.some((spawn) => spawn.group === "hired-lookout")) counts.snipers++;
  const kept = demoSpawns(mulberry32(seed), withLookout);
  if (kept.spawns.some((spawn) => spawn.group === "hired-lookout")) counts.keptSnipers++;
  const strip = (list: typeof kept.spawns) => JSON.stringify(list.filter((spawn) => spawn.group !== "hired-lookout"));
  check(strip(kept.spawns) === strip(encounters.spawns), "switching the lookout off leaves every other roll unchanged");
}
check(
  counts.pirates >= 400 && counts.pirates <= 700 && counts.aliens >= 50 && counts.aliens <= 110,
  "seeded event frequency stays inside the authored bands",
);
check(
  counts.reefPirates === counts.pirates && counts.crashZappers === counts.aliens,
  "the regions that turn them on keep the authored frequencies",
);
check(counts.snipers === 0, "no lookout sniper in the demo");
check(
  counts.keptSnipers >= 300 && counts.keptSnipers <= 400,
  "lone sniper remains an occasional encounter where a region turns it on",
);
const legacy = asRounds({ ammo45: 10, ammo_rifle: 4, ammo_shell: 0, ammo_sniper: 2 });
check(
  legacy.ammo45 === 10 && legacy.ammo_rifle === 4 && legacy.ammo_sniper === 2 && legacy.ammo_plasma === 0,
  "four-caliber journals retain ammunition after plasma migration",
);
const still = shotYaws(GUNS.kingpin45, AI_PRESETS.wild, 0, false, () => 0.9)[0];
const running = shotYaws(GUNS.kingpin45, AI_PRESETS.wild, 0, true, () => 0.9)[0];
check(Math.abs(running / still - 4) < 1e-9, "running target multiplies AI scatter by four");
check(
  shotYaws(GUNS.coconut_cracker, AI_PRESETS.pirate, 0, false, () => 0.5).length === GUNS.coconut_cracker.pellets,
  "shotguns retain their projectile budget",
);
for (const gun of [
  "pocket_change",
  "kingpin45",
  "peel_sprayer",
  "cash_flow",
  "contraband_carbine",
  "bean_counter",
  "pipe_dream",
  "coconut_cracker",
  "zapper",
]) {
  check(!!GUNS[gun], `gun exists: ${gun}`);
  const enemy = { kind: "wild" as const, down: false, carry: [] as string[], stolen: [] as string[] };
  seedEnemyInventory(enemy, () => 0.9, { weapon: gun, pockets: [] });
  check(
    enemy.carry.some((inst) => itemType(inst) === gun),
    `${gun}: owned equipped weapon`,
  );
  check(enemyRounds(enemy.carry, GUNS[gun]) > 0, `${gun}: matching-caliber ammunition`);
  check(!enemy.carry.some((inst) => itemType(inst) === "boomerang"), "gunner invents no boomerang");
  const original = unitKeys(enemy.carry).sort().join(),
    count = enemyRounds(enemy.carry, GUNS[gun]);
  check(
    enemy.carry.every((inst) => quantity(inst) <= stackLimit(inst)),
    "enemy ammo overflow splits at its capacity",
  );
  const spent = spendEnemyRound(enemy.carry, GUNS[gun]);
  check(
    !!spent &&
      enemyRounds(enemy.carry, GUNS[gun]) === count - 1 &&
      unitKeys([...enemy.carry, spent])
        .sort()
        .join() === original,
    "firing preserves every unit of partial-stack provenance",
  );
  enemy.down = true;
  const first = [...bodyContents(enemy)];
  check(bodyContents(enemy).join() === first.join() && first.every(instanceId), "body is owned and never rerolls");
}
const save = identifySave(migrate({}));
let raid = beginRaid(save, "enemy-ammo", [], save.gear);
const gun = GUNS.zapper,
  carry = [own("zapper"), withCount(own(gun.caliber), 3)];
const consumed: string[] = [];
const snapshot = () => ({
  pack: [] as string[],
  gear: save.gear,
  guns: save.guns,
  world: [...carry],
  consumed: [...consumed],
  ammo: { ...save.ammo },
  x: 0,
  z: 90,
  elapsed: 200,
});
raid = checkpointRaid(raid, snapshot());
consumed.push(spendEnemyRound(carry, gun)!);
raid = checkpointRaid(raid, snapshot());
check(raid.activeRaid?.spentRounds?.ammo_plasma === 1, "enemy plasma expenditure reaches per-caliber journal");
raid = settleRaid(raid, "hatch", 2);
const rounds = raid.settlements!.at(-1)!.rounds;
check(
  rounds.before.ammo_plasma === rounds.after.ammo_plasma + rounds.spent.ammo_plasma + rounds.abandoned.ammo_plasma,
  "enemy ammo conserves at settlement",
);
check(noRounds().ammo_plasma === 0, "new caliber is included in zero and migration defaults");
console.log(`PASS ${checks} faction, loadout, scatter and settlement checks`);
