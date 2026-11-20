import type { BuildingDef } from "../contracts";
import { BOSS_ENCOUNTER } from "../world/layout";
import manifest from "../../../public/models/build/manifest.json";
import { initGrid } from "../world/grid";
import { path, pathLength } from "../world/grid-path";
import { walkable } from "../world/grid-core";
import { POI } from "../world/map/grove";
import { BOSS } from "../ai/bossdata";
import { PLAYER } from "../combat/weapons";
import { CRATE_TABLES, PRICES, mulberry32, rollCrate, rollEnemyDrop, type LootContext } from "./tables";
import { isUseful, itemDef } from "./items";
import { demoRaidLoot, DEMO_ROUTES, upgradePacing } from "./demo-economy";
import { CATALOG } from "../home/facilities";
import { defOf } from "../home/facilities-place";
import { FIRST_ROUTE } from "../home/route";
import { itemType } from "./instances";
import { rollContainer } from "./containers";
import { DESTINATIONS } from "../core/deployment";
import { selectContainers } from "./sockets";
import { econSim } from "./econ-sim";

function assert(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function fresh(): LootContext {
  return { raid: 0, cratesOpened: 0, usefulFound: 0, emptyStreak: 0, ammoFound: 0, orderNeeds: [] };
}

function verifyLoot() {
  for (let seed = 0; seed < 200; seed++)
    assert(
      selectContainers(mulberry32(seed)).filter((socket) => socket.type === "ammo").length >= 4,
      "selected raid keeps four authored ammo stops",
    );
  for (const tier of ["wood", "green", "gold"] as const) {
    const table = CRATE_TABLES[tier];
    assert(
      Math.abs(Object.values(table.items).reduce((sum, chance) => sum + chance, 0) - 1) < 1e-9,
      `${tier}: normalized probabilities`,
    );
    assert(table.empty <= { wood: 0.15, green: 0.05, gold: 0 }[tier], `${tier}: empty budget`);
    assert(
      Object.values(table.items).every((probability) => probability >= 0 && probability <= 1),
      `${tier}: probability ranges`,
    );
    const before = rollCrate(tier, fresh(), mulberry32(123));
    const original = table.items;
    table.items = Object.fromEntries(Object.entries(original).reverse());
    const after = rollCrate(tier, fresh(), mulberry32(123));
    table.items = original;
    assert(JSON.stringify(before) === JSON.stringify(after), `${tier}: table-order independence`);
    const ctx = fresh();
    const first = rollCrate(tier, ctx, () => 0);
    assert(
      first.some((id) => isUseful(id, ctx)),
      `${tier}: first crate useful guarantee`,
    );
    const second = rollCrate(tier, ctx, () => 0);
    const third = rollCrate(tier, ctx, () => 0);
    assert(second.length > 0 || third.length > 0, `${tier}: consecutive empty protection`);
  }
  const guarantee = { ...fresh(), cratesOpened: 3 };
  assert(
    rollCrate("wood", guarantee, () => 0).some((id) => isUseful(id, guarantee)),
    "fourth crate useful guarantee",
  );
  const ammo = { ...fresh(), cratesOpened: 7 };
  rollCrate("wood", ammo, () => 0);
  assert(ammo.ammoFound >= 8, "eighth crate ammo floor");
  const vault = { ...fresh(), fixed: "vault" as const };
  assert(rollCrate("wood", vault, () => 0).includes("att_mag_ext"), "first vault mag");
  assert(!rollCrate("gold", vault, () => 0).includes("att_mag_ext"), "owned vault mag is not duplicated");
  assert(rollCrate("wood", { ...fresh(), fixed: "key" }, () => 0).includes("vine_key"), "fixed key");
  assert(
    rollCrate("gold", { ...fresh(), fixed: "vault" }, () => 0).some(
      (id) => id === "warden_vest" || id === "warden_helmet",
    ),
    "vault equipment",
  );
  assert(rollCrate("wood", { ...fresh(), fixed: "radio" }, () => 0).includes("radio_headset"), "radio shack equipment");
  assert(rollEnemyDrop("sleeper", fresh(), () => 0).includes("banana_idol"), "Sleeper trophy");
  const enemyCtx = fresh();
  rollEnemyDrop("brute", enemyCtx, () => 0.5);
  assert(enemyCtx.cratesOpened === 0, "enemy rolls are not crate openings");
  const carried = ["brass_compass", "old_gear"];
  assert(
    carried.every((id) => rollEnemyDrop("bandit", { ...fresh(), carried }, () => 0.99).includes(id)),
    "bandits retain carried items",
  );
  const supplied = { ...fresh(), ammoFound: 16, cratesOpened: 8 };
  assert(
    rollCrate("wood", supplied, () => 0).includes("ammo45") && supplied.ammoFound >= 24,
    "ammo floor continues beyond the old 16-round cap",
  );
  const enemySupply = { ...fresh(), ammoFound: 32 };
  assert(
    rollEnemyDrop("wild", enemySupply, () => 0).includes("ammo45") && enemySupply.ammoFound === 40,
    "enemy ammo remains ammunition beyond the old cap",
  );
  console.log("Loot self-test: PASS (normalization, ordering, guarantees, sockets, enemy accounting)");
}

// guns in the loot (combat/guns.ts, loot/containers.ts): how often a weapon crate or a safe hands one out, by tier
{
  const rng = mulberry32(99),
    n = 100_000,
    per: Record<string, number> = {};
  let guns = 0;
  for (let i = 0; i < n; i++)
    for (const id of rollContainer("weapon", rng))
      if (itemDef(id).kind === "gun") {
        guns++;
        per[itemDef(id).rarity] = (per[itemDef(id).rarity] ?? 0) + 1;
      }
  let safe = 0;
  for (let i = 0; i < n; i++) safe += rollContainer("safe", rng).filter((id) => itemDef(id).kind === "gun").length;
  console.log(
    `Guns: ${((guns / n) * 100).toFixed(1)} per 100 weapon crates (${Object.entries(per)
      .map(([t, c]) => `${t} ${((c / n) * 100).toFixed(2)}`)
      .join(", ")}); ${((safe / n) * 100).toFixed(2)} per 100 safes`,
  );
}
const prefabs = manifest.groups.prefab.assets;
initGrid((placed) => JSON.parse(prefabs[placed.k.slice(9) as keyof typeof prefabs].def) as BuildingDef);
for (const spawn of BOSS_ENCOUNTER.spawns)
  assert(walkable(spawn.x, spawn.z), "boss and escorts spawn on walkable ground");
assert(
  path(BOSS_ENCOUNTER.x, BOSS_ENCOUNTER.z, BOSS_ENCOUNTER.retreat.x, BOSS_ENCOUNTER.retreat.z).length > 0,
  "arena has an accessible retreat route",
);
// no leash (Moo, 2026-11-20): once he has seen you he hunts you for the raid, so the way out is to outrun him to an
// extract. A hero who breaks off at his swipe reach and runs the walkable route from his yard to the hatch, sprinting
// whenever stamina allows (walking while it recovers), must get there before he does at his fastest (phase 3)
{
  const route = path(BOSS_ENCOUNTER.x, BOSS_ENCOUNTER.z, POI.hatch.x, POI.hatch.z);
  assert(route.length > 0, "a route from his yard to the hatch exists");
  const length = pathLength(route, BOSS_ENCOUNTER.x, BOSS_ENCOUNTER.z);
  const hero = sprintTime(length);
  const boss = (length + BOSS.swipe.reach) / Math.max(...BOSS.speed);
  const times = `${hero.toFixed(1)} s vs ${boss.toFixed(1)} s`;
  assert(hero < boss, `a sprinting hero beats the hunting foreman to the hatch (${times})`);
  console.log(`Hunt: yard to hatch ${length.toFixed(0)} u; a sprinting hero vs the foreman ${times}`);
}
/** seconds to cover `distance` sprinting while stamina lasts, walking while it recovers (PLAYER.stamina, Duckov 6.3) */
function sprintTime(distance: number) {
  const s = PLAYER.stamina;
  let stamina = s.max,
    rest = 0,
    sprinting = true,
    covered = 0,
    t = 0;
  const dt = 0.02;
  while (covered < distance) {
    if (sprinting && stamina <= 0) {
      sprinting = false;
      rest = 0;
    }
    if (!sprinting && stamina >= s.sprintStart) sprinting = true;
    covered += (sprinting ? PLAYER.sprint : PLAYER.speed) * dt;
    if (sprinting) stamina -= s.sprintDrain * dt;
    else if ((rest += dt) >= s.delay) stamina = Math.min(s.max, stamina + s.recover * dt);
    t += dt;
  }
  return t;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
}

verifyLoot();
console.log(
  "10,000 seeded demo raids per route. Proposed wave-2 route budgets; six hatch / eight cove / nine boss containers. Spawn-time body possessions included, no death roll. Optimistic best sale slots, no combat costs or survival model. Not a route/time verification.",
);
console.log("Route Slots Mean Median P10 P90 Rounds Min Containers");
const demoResults = new Map<string, ReturnType<typeof demoRaidLoot>[]>();
for (const route of Object.keys(DEMO_ROUTES) as (keyof typeof DEMO_ROUTES)[]) {
  const raids = Array.from({ length: 10_000 }, (_, seed) => demoRaidLoot(seed, route));
  demoResults.set(route, raids);
  for (const slots of [8, 10] as const) {
    const values = raids.map((result) => (slots === 8 ? result.value8 : result.value10));
    console.log(
      `${route} ${slots} ${mean(values).toFixed(1)} ${percentile(values, 0.5)} ${percentile(values, 0.1)} ${percentile(values, 0.9)} ${mean(raids.map((result) => result.rounds)).toFixed(2)} ${Math.min(...raids.map((result) => result.rounds))} ${DEMO_ROUTES[route].length}`,
    );
  }
}
const hatch = demoResults.get("hatch")!;
const median8 = percentile(
  hatch.map((result) => result.value8),
  0.5,
);
const median10 = percentile(
  hatch.map((result) => result.value10),
  0.5,
);
const { affordable, firstTwo, raids: raidsToAll, bought } = upgradePacing(median8, median10);
const pass = affordable === 1 && median8 < firstTwo && raidsToAll === 4 && bought === 3;
console.log(`Prices: ${JSON.stringify(PRICES)}`);
console.log(
  `Economy gate: ${pass ? "PASS" : "FAIL"} | first hatch median ${median8}; affordable upgrades ${affordable}; all three in ${raidsToAll} median raids (pack growth included).`,
);
assert(pass, "economy pacing gate");

// The vault (G1.5 row 17; research/look/vault/PROGRESSION.md): what building it costs against the same median income.
// The first build is the workbench (15 and 2 planks), so the upgrade gate above holds: a median first raid still buys
// the first upgrade after it. The rest is a choice against the upgrades: the catalog plus all three upgrades should
// take a handful of median raids, the paid levels on top no more than the demo's ten. The plantation fare stays small.
// the factory lines are paced by net worth (loot/econ-sim.ts), not by this first-hour catalog
const DEMO_CATALOG = CATALOG.filter((def) => !def.netWorth);
function raidsFor(total: number) {
  let balance = 0,
    raids = 0;
  while (balance < total && raids < 100) {
    balance += raids === 0 ? median8 : median10;
    raids++;
  }
  return raids;
}
function baseGate() {
  const first = defOf("bench")!,
    mag = PRICES.upgrades.mag[0];
  const catalog = DEMO_CATALOG.reduce((sum, def) => sum + def.cost * def.maxCount, 0);
  const levels = DEMO_CATALOG.reduce((sum, def) => sum + (def.levels ?? []).reduce((a, l) => a + l.cost, 0), 0);
  const upgrades = Object.values(PRICES.upgrades).reduce((sum, list) => sum + list.reduce((a, b) => a + b, 0), 0);
  const raids = raidsFor(catalog + upgrades),
    all = raidsFor(catalog + levels + upgrades);
  const fare = Math.max(...DESTINATIONS.map((dest) => dest.cost));
  const cheapUseful = Math.min(...CATALOG.filter((def) => def.cost > 0 && !def.decor).map((def) => def.cost));
  const firstOk = first.cost + mag <= median8,
    cheapOk = cheapUseful <= median8 - mag + median10;
  const ok = firstOk && raids <= 8 && all <= 10 && fare <= median8 * 0.15 && cheapOk;
  console.log(
    `Base: ${CATALOG.map((def) => `${def.id} ${def.cost}${def.maxCount > 1 ? `x${def.maxCount}` : ""}`).join(", ")}`,
  );
  console.log(
    [
      `Base gate: ${ok ? "PASS" : "FAIL"} | first build ${first.cost} + first upgrade ${mag} within a first raid ` +
        `${median8}`,
      `catalog ${catalog} + upgrades ${upgrades} in ${raids} median raids; with levels ${levels} in ${all}`,
      `plantation fare ${fare} = ${((100 * fare) / median8).toFixed(0)}% of a first raid`,
      `cheapest useful facility ${cheapUseful} affordable by raid 2.`,
    ].join("; "),
  );
  assert(ok, "base economy gate");
}
/** a material's mean count per hatch raid (rolled: optimistic, a pack carries 8-10 things) */
function meanPerRaid(id: string) {
  const rolls = hatch.map((result) => result.items);
  return rolls.reduce((sum, items) => sum + items.filter((item) => itemType(item) === id).length, 0) / rolls.length;
}
/** raids to roll a bill's slowest material (the Printing Plate is a job's reward, never rolled) */
function billRaids(mats: Record<string, number>) {
  const each = Object.entries(mats).map(([m, n]) => (m === "printing_plate" ? 0 : n / Math.max(1e-6, meanPerRaid(m))));
  return Math.max(...each);
}
// materials (DUCKOV_YOUTUBE_PAIN.md theme 1, DUCKOV_PLAYER_PAIN.md #3): every demo bill is reachable in 1-3 hatch raids
// and the fixed route covers the first build
function materialsGate() {
  const first = defOf("bench")!;
  type Bill = { mats: Record<string, number> };
  const level = (id: string) => (l: Bill, k: number) => ({ id: `${id} L${k + 2}`, mats: l.mats });
  const bills = DEMO_CATALOG.flatMap((def) => [
    { id: def.id, mats: def.mats },
    ...(def.levels ?? []).map(level(def.id)),
  ]);
  const slow = bills.filter((b) => billRaids(b.mats) > 3),
    slowest = Math.max(...bills.map((b) => billRaids(b.mats)));
  const route = FIRST_ROUTE.filter((stop) => stop.item === "plank").reduce((sum, stop) => sum + stop.n, 0);
  const ok = !slow.length && route >= (first.mats.plank ?? 0);
  const shown = [
    "plank",
    "vine_rope",
    "spring",
    "old_gear",
    "scrap_tin",
    "paper",
    "ink",
    "empty_bottle",
    "honey_pot",
    "coconut",
  ];
  console.log(`Materials: per hatch raid ${shown.map((id) => `${id} ${meanPerRaid(id).toFixed(2)}`).join(", ")}`);
  const over = slow.length ? ` (over 3: ${slow.map((b) => b.id).join(", ")})` : "";
  console.log(
    [
      `Materials gate: ${ok ? "PASS" : "FAIL"} | ${bills.length} demo bills, slowest ${slowest.toFixed(1)} raids${over}`,
      `the route's ${route} planks cover the workbench's ${first.mats.plank}.`,
    ].join("; "),
  );
  assert(ok, "materials gate");
}
baseGate();
materialsGate();

// Progression v0.2 (LORE.md "bananas are power"): net worth, the factory, the market, gambling and lockboxes
econSim(demoResults);
