// Raid loot in the world: crates, typed containers and knocked-out bodies you search with E, and items lying on the
// ground as their own models that you pick up with E (G1.5 rows 04+, 18, 27).
//  - Search (POLISH_FINDINGS 1; Sol's loot/search.ts): a container opens after its own delay, then reveals one item at
//    a time (1 s, 1.5 s rare, 2 s epic, times the gear's search factor). Walking away pauses it; coming back resumes
//    the same session. Bodies hold what the enemy wore and carried (loot/bodies.ts), searched the same way.
//  - E opens the shared looting screen (ui/lootview.ts openLoot, UI v3) on the lootable's session: it reveals one item
//    at a time only while it is open and keeps the items list and the session in step. The bot can't use a screen: with
//    G.bot set the world runs the same session itself and tosses each revealed item onto the ground for it to pick up.
//  - Ground items (loot/ground.ts): Duckov's toss when something is dropped, at rest when it is placed, E to pick up
//    the selected one (the nearest within reach, drawn with a warm rim). A full pack never deletes loot: the find stays
//    on the ground and E swaps it for your cheapest loose item (rule 20).
import * as THREE from "three";
import { G, flat, type Crate, type Enemy, simRandom } from "../core/state";
import { itemDef } from "./items";
import { bodySearch } from "./bodies";
import { take } from "./search";
import { groundHeight } from "../world/terrain-height";
import { los } from "../world/grid";
import { walkable } from "../world/grid-core";
import { stepThrow, poseModel } from "./ground";

export const containerType = (crate: Crate) => crate.type;
export const packValue = (hero: Player) => hero.pack.reduce((a, id) => a + itemDef(id).value, 0);
export const currentSearch = (hero: Player) => hero.searching;

/** the supply balloon's gondola is a container too (gold-tier contents, searched in the looting screen like any
 *  other) */
export function addSupplyCrate(x: number, z: number, obj: THREE.Object3D) {
  const c: Crate = {
    id: lootRun.nid++,
    x,
    z,
    tier: "gold",
    fixed: "supply",
    obj,
    opened: false,
    search: 0,
    items: null,
    kind: "crate",
    label: "supply gondola",
    note: "Crashed bandit supply balloon",
    r: 1.1,
  };
  G.crates.push(c);
  addMark(c, new THREE.Vector3(x, groundHeight(x, z) + 1.9, z), "#ff7a5a");
  return c;
}

// ---------------------------------------------------------------- bodies (row 18)
/** a knocked-out enemy becomes a searchable body where it fell (it stays down with its stars, ai/enemies.ts) */
export function dropLoot(e: Enemy) {
  const session = bodySearch(e);
  const name =
    e.tag === "plantation-foreman"
      ? "the foreman"
      : { wild: "the wild monkey", bandit: "the bandit", brute: "the brute", sleeper: "the Sleeper" }[e.kind];
  const c: Crate = {
    id: lootRun.nid++,
    x: e.p.x,
    z: e.p.z,
    tier: "wood",
    fixed: "body",
    obj: e.rig.root,
    opened: !session || !session.slots.length,
    search: 0,
    items: null,
    kind: "body",
    enemy: e,
    session,
    label: name,
    r: 0.5,
  };
  G.crates.push(c);
  // Moo, 2026-11-29: "once we loot the body it should show something else". A body with loot wears the crates'
  // "unsearched" chevron (warm white, its own colour); looting it clears the chevron and stops its KO stars
  // (ai/enemies.ts), so a looted body reads differently from a fresh one
  if (!c.opened) addMark(c, new THREE.Vector3(e.p.x, groundHeight(e.p.x, e.p.z) + 1.25, e.p.z), BODY_MARK);
}
/** the chevron colour over a body with loot left: warm white, apart from every container type's colour */
const BODY_MARK = "#fff1d6";

/** pickups within r of the player, nearest first (for the lead's nearby-items list) */
const nearbyPickups = (hero: Player, r = 3) =>
  G.pickups.filter((p) => p.landed && flat(p.p, hero.pp) < r).sort((a, b) => flat(a.p, hero.pp) - flat(b.p, hero.pp));
/** the pickups on the ground: the toss, then rest (the shared world: once per step) */
export function updatePickups(dt: number) {
  for (const p of G.pickups) {
    p.t += dt;
    if (p.land !== undefined) p.land += dt;
    if (p.v) stepThrow(p, dt);
  }
}
/** per render frame: pose every ground item (the viewer's selected one drawn with a warm rim) */
export function renderLoot(viewer: Player, dt: number) {
  for (const p of G.pickups) poseModel(p.obj, p.p, p.land, p === viewer.selectedPickup, dt);
}
/** the old entry point: k of n items around a point. Placed at rest on open ground in reach of the point */
export function spawnPickup(hero: Player, id: string, from: THREE.Vector3, k = 0, n = 1, n2?: number) {
  // dropped by you (the loot screen's Drop: from your own position): Duckov's toss along your aim, not a placement
  if (n === 1 && k === 0 && G.scene === "raid" && flat(from, hero.pp) < 0.3)
    return dropItem(hero, id, from.clone().setY(hero.pp.y + 1), hero.aimYaw, n2);
  let a = (k / Math.max(1, n)) * Math.PI * 2 + simRandom(),
    r = 1.2 + simRandom() * 0.5,
    tx = from.x,
    tz = from.z;
  for (let t = 0; t < 12; t++) {
    tx = from.x + Math.cos(a) * r;
    tz = from.z + Math.sin(a) * r;
    if (walkable(tx, tz) && los(from.x, from.z, tx, tz)) break;
    a += 2.4;
    if (t % 3 === 2) r = Math.max(0.9, r - 0.2);
    if (t === 11) {
      tx = hero.pp.x;
      tz = hero.pp.z;
    }
  }
  return placeItem(id, tx, tz, n2);
}

export function setBotHealingReserve(hero: Player, healing: number) {
  hero.botHealingReserve = Math.max(0, healing);
}

export function setBotPlanNeeds(hero: Player, needs: Readonly<Record<string, number>>) {
  hero.botPlanNeeds = needs;
}

// the looting screen's hook (loot/lootables.ts)
import { bindLootApi } from "./lootables";
import type { Player } from "../core/state";
import { localPlayer } from "../core/players";
import { ammoHooks } from "../core/state";
import { roundsHooks, setPackRounds } from "./rounds";
import { lootRun } from "./raidloot-state";
import { addMark, placeItem } from "./crates";
import { beginSearch, dropItem, endSearch, fits, giveItem, nearestCrate, sessionOf, transferItem } from "./loot-search";

/** Hand the loot screen its raid-side calls (searching, giving, moving items). Called once by main.ts at boot, in its
 *  fixed order (it used to run when this module loaded) */
export function initRaidLoot() {
  roundsHooks.spill = (hero, inst) => dropItem(hero, inst, hero.pp.clone().setY(hero.pp.y + 1), hero.aimYaw);
  ammoHooks.set = setPackRounds;
  // the loot screen is this machine's: it acts for the local player
  bindLootApi({
    session: (c) => sessionOf(localPlayer(), c),
    begin: (c) => beginSearch(localPlayer(), c),
    end: () => endSearch(localPlayer()),
    current: () => currentSearch(localPlayer()),
    nearest: () => nearestCrate(localPlayer()),
    fits: (item) => fits(localPlayer(), item),
    give: (item) => giveItem(localPlayer(), item),
    transfer: (item) => transferItem(localPlayer(), item),
    take,
    nearby: (r) => nearbyPickups(localPlayer(), r).map((p) => ({ item: p.item, x: p.p.x, z: p.p.z, id: p.id })),
  });
}
