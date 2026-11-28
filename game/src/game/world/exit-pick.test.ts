// The raid's random ways out (npm run test:exits): Duckov's draw over our sites, seeded and fixed per raid, the
// tutorial's near hatch, the co-op host's list winning on the guest, and every site reachable from every landing.
import type { BuildingDef } from "../contracts";
import manifest from "../../../public/models/build/manifest.json";
import { ENTRIES } from "./map/level";
import { EXIT_ROLL, EXIT_SITES } from "./map/exit-sites";
import { chooseRaidExits, pickExitSites } from "./exit-pick";
import { MSG, decodeJson, encodeJson } from "../net/protocol";
import { initGrid } from "./grid";
import { walkable } from "./grid-core";
import { path } from "./grid-path";
import { mulberry32 } from "../loot/tables";
import { lintReport } from "./grid-lint";
import { CONTAINER_SOCKETS, CRATES } from "./map/grove";

let passed = 0;
function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  passed++;
}
const SEEDS = Array.from({ length: 400 }, (_, i) => (Math.imul(i + 1, 2654435761) + 13) >>> 0);
const ids = new Set(EXIT_SITES.map((s) => s.id));
const dist = (id: string, from: { x: number; z: number }) => {
  const s = EXIT_SITES.find((q) => q.id === id)!;
  return Math.hypot(s.at[0] - from.x, s.at[1] - from.z);
};

// the draw itself
for (const e of ENTRIES) {
  const from = { x: e.x, z: e.z };
  const nearest = [...EXIT_SITES].sort((a, b) => dist(a.id, from) - dist(b.id, from));
  const shut = nearest.length - Math.round(nearest.length * EXIT_ROLL.farShare);
  const seen = new Set<string>();
  for (const seed of SEEDS) {
    const a = chooseRaidExits({ host: null, tutorial: false, seed, from });
    const b = chooseRaidExits({ host: null, tutorial: false, seed, from });
    check(a.join() === b.join(), `${e.id}: the same seed opens the same exits`);
    check(a.length >= EXIT_ROLL.min && a.length <= EXIT_ROLL.max, `${e.id}: ${a.length} exits open`);
    check(new Set(a).size === a.length && a.every((id) => ids.has(id)), `${e.id}: distinct authored sites`);
    for (let i = 0; i < shut; i++)
      check(!a.includes(nearest[i].id), `${e.id}: the nearest ${shut} site(s) never open (Duckov's farthest 80%)`);
    for (const id of a) seen.add(id);
  }
  check(seen.size === EXIT_SITES.length - shut, `${e.id}: over ${SEEDS.length} raids every other site opens`);
}
{
  const from = { x: ENTRIES[0].x, z: ENTRIES[0].z };
  const sets = new Set(SEEDS.map((seed) => chooseRaidExits({ host: null, tutorial: false, seed, from }).join()));
  check(sets.size >= 15, `raids differ: ${sets.size} different sets over ${SEEDS.length} seeds`);
  const rng = mulberry32(99);
  const one = pickExitSites(EXIT_SITES, from, rng, { min: 1, max: 1, farShare: 0.8 });
  check(one.length === 1 && one[0] !== "hatch", "a 1..1 roll (Ground Zero's) opens one far site");
}
// the tutorial raid: Barney's hatch and nothing else
for (const seed of SEEDS.slice(0, 20)) {
  const t = chooseRaidExits({ host: null, tutorial: true, seed, from: { x: 0, z: 0 } });
  check(t.join() === "hatch", "the tutorial raid opens the hatch only");
}
// co-op: the host's list crosses the wire in the raid start and wins on the guest, even on a guest's tutorial save
// and from the guest's own landing spot
for (const seed of SEEDS.slice(0, 50)) {
  const hostFrom = { x: ENTRIES[1].x, z: ENTRIES[1].z };
  const hostExits = chooseRaidExits({ host: null, tutorial: false, seed, from: hostFrom });
  const msg = decodeJson<{ seed: number; exits: string[] }>(encodeJson(MSG.RAID, { seed, exits: hostExits }));
  const guest = chooseRaidExits({ host: msg.exits, tutorial: true, seed: msg.seed, from: { x: -80, z: 98 } });
  check(guest.join() === hostExits.join(), "the guest opens exactly the host's exits");
}
// every site stands on open ground and is reachable from every landing with the doors and walls shut
const prefabs = manifest.groups.prefab.assets;
initGrid((p) => JSON.parse(prefabs[p.k.slice(9) as keyof typeof prefabs].def) as BuildingDef);
for (const s of EXIT_SITES) {
  check(walkable(s.at[0], s.at[1]), `${s.id} stands on walkable ground`);
  for (const e of ENTRIES)
    check(path(e.x, e.z, s.at[0], s.at[1]).length > 0, `${s.id} is reachable from ${e.id} with every gate shut`);
}
const lint = lintReport().errors.filter((e) => EXIT_SITES.some((s) => e.includes(s.id)));
check(!lint.length, `the grid lint finds every site reachable on a fresh raid: ${lint.join("; ")}`);
// a ring clear of every crate, so standing in it never fights a search for E
for (const s of EXIT_SITES)
  for (const c of [...CRATES, ...CONTAINER_SOCKETS])
    check(Math.hypot(c.x - s.at[0], c.z - s.at[1]) >= 3, `${s.id} stands 3 u+ from the crate at ${c.x}, ${c.z}`);
console.log(`exit-pick: ${passed} checks passed`);
