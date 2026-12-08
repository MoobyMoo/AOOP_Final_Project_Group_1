// A raid's crates and loose loot: the containers chosen and filled at raid start (setupCrates), the loose items on the
// ground, the pickups' models and the quality marks over unsearched crates. Split from loot/raidloot.ts (code-health
// C).
import * as THREE from "three";
import { G, type Crate, type Pickup, simRandom } from "../core/state";
import { itemDef } from "./items";
import { CONTAINERS, demoContainerType, type ContainerType } from "./containers";
import { PLACED, START, UNDER_X } from "../world/layout";
import { inDemo } from "../world/map/grove";
import { selectSockets, selectContainers } from "./sockets";
import { groundHeight } from "../world/terrain-height";
import { block } from "../world/grid-block";
import { crate as crateKit, container as containerKit, satchel as satchelKit } from "../world/kit_build";
import * as K from "../world/kit_build";
import { mergePieces, popMaterials } from "../world/kitutil";
import { popIn } from "../../fx";
import { takeModel, releaseModel, hullResolution } from "./ground";
import { own, withCount } from "./instances";
import { storyForced } from "../story/raid-items";
import { lootRun } from "./raidloot-state";
import { addContainerEmblem, containerMarker } from "./container-marker";

/** type colours for the readability mark (kit_build container(): slate-blue weapon, straw food, olive ammo, teal parts,
 *  coral medical) */
const TYPE_COLOR: Record<ContainerType, string> = {
  weapon: "#7fa6ff",
  food: "#ffd36a",
  ammo: "#c8d96a",
  parts: "#6fe0d2",
  medical: "#ff8f7a",
  lunchbox: "#ffd36a",
  toolbox: "#6fe0d2",
  medcabinet: "#ff8f7a",
  safe: "#f0c45a",
  trash: "#b7a98a",
  sack: "#e3c48a",
  jacket: "#d9b37a",
};
export const marks: { c: Crate; m: THREE.Object3D; y: number }[] = [];
const markMats = new Map<string, THREE.Material>();
/** the readability mark over a container (parts.mark): a small chevron in its type colour, near you and while
 *  unsearched */
export function addMark(c: Crate, at: THREE.Vector3, color: string, type?: ContainerType) {
  lootRun.markGeo ??= new THREE.ConeGeometry(0.16, 0.3, 4).rotateX(Math.PI);
  const mat =
    markMats.get(color) ??
    markMats
      .set(
        color,
        new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.92, depthWrite: false }),
      )
      .get(color)!;
  const m = type ? containerMarker(type, color) : new THREE.Mesh(lootRun.markGeo, mat);
  m.position.copy(at);
  m.renderOrder = 9;
  m.visible = false;
  G.stage.scene.add(m);
  marks.push({ c, m, y: at.y });
}
/** a typed container's readability mark at its model's mark point (a stand-in without one: over its top) */
function markContainer(c: Crate, b: ReturnType<typeof containerKit>, type: ContainerType) {
  c.obj.updateMatrixWorld(true);
  const at = (b.parts.mark ?? b.parts.root).getWorldPosition(new THREE.Vector3());
  at.y += 0.25;
  if (!b.parts.mark) at.y = new THREE.Box3().setFromObject(c.obj).max.y + 0.35;
  addMark(c, at, TYPE_COLOR[type], type);
  addContainerEmblem(c.obj, type, TYPE_COLOR[type]);
}
export function setupCrates() {
  for (const c of G.crates) if (c.kind !== "body") c.obj.removeFromParent();
  G.crates = [];
  for (const p of G.pickups) releaseModel(p.obj, p.key ?? "");
  G.pickups = [];
  for (const k of marks) { k.m.removeFromParent(); if (k.m instanceof THREE.Sprite) k.m.material.dispose(); }
  marks.length = 0;
  for (const hero of G.players) {
    hero.searching = null;
    hero.selectedPickup = null;
  }
  hullResolution(G.stage.renderer.domElement.clientWidth || 1920, G.stage.renderer.domElement.clientHeight || 1080);
  const placeContainerObj = (
    b: ReturnType<typeof crateKit>,
    s: { x: number; z: number; y?: number; in?: string; yaw?: number },
  ) => {
    const obj = mergePieces(b.pieces, true, true);
    obj.add(b.parts.root);
    popMaterials(obj);
    obj.userData.lid = b.parts.lid;
    const host = s.in ? PLACED.find((p) => p.id === s.in) : undefined;
    obj.position.set(s.x, groundHeight(s.x, s.z) + (s.y ?? 0), s.z);
    obj.rotation.y = s.yaw ?? (host ? (host.yaw ?? 0) + Math.floor(simRandom() * 2) * Math.PI : simRandom() * 6.28);
    G.stage.scene.add(obj);
    return obj;
  };
  // generic crates: the fixed rewards (the watchtower key crate in the demo) and, with the north open, its tiered
  // sockets
  for (const s of selectSockets(G.rng)) {
    const obj = placeContainerObj(crateKit(s.tier, { variant: lootRun.nid }), s);
    block(s.x, s.z, 0.6, true);
    const type = !s.fixed ? demoContainerType(s) : undefined;
    G.crates.push({
      id: lootRun.nid++,
      x: s.x,
      z: s.z,
      tier: s.tier,
      fixed: s.fixed,
      obj,
      opened: false,
      search: 0,
      items: null,
      kind: "crate",
      type,
      label: s.fixed === "key" ? "the gang's strongbox" : `${s.tier} crate`,
      r: 0.6,
    });
  }
  // typed containers (G1.5-27): their own models, lids and readability marks
  for (const s of selectContainers(G.rng, storyForced())) {
    const b = containerKit(s.type);
    const obj = placeContainerObj(b, s);
    const box = new THREE.Box3().setFromObject(obj),
      r = Math.max(0.45, Math.min(0.75, Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.42));
    if (!s.wall) block(s.x, s.z, r, true); // a wall cabinet hangs above the floor: nothing to walk into
    const c: Crate = {
      id: lootRun.nid++,
      x: s.x,
      z: s.z,
      tier: s.type === "weapon" ? "green" : "wood",
      obj,
      opened: false,
      search: 0,
      items: null,
      kind: "container",
      type: s.type,
      label: CONTAINERS[s.type].label,
      socket: s.id,
      note: s.note[0].toUpperCase() + s.note.slice(1),
      r,
    };
    G.crates.push(c);
    markContainer(c, b, s.type);
  }
  looseItems();
  // your satchel from the last bonk-out: recoverable once (Duckov corpse rule, CODE_FINDINGS 4.2)
  const sat = G.save.satchel;
  if (sat) {
    const obj = mergePieces(satchelKit().pieces, true, true);
    obj.position.set(sat.x, groundHeight(sat.x, sat.z), sat.z);
    G.stage.scene.add(obj);
    const c: Crate = {
      id: lootRun.nid++,
      x: sat.x,
      z: sat.z,
      tier: "wood",
      fixed: "satchel",
      obj,
      opened: false,
      search: 0,
      items: [...sat.items],
      kind: "crate",
      label: "your lost gear",
      r: 0.4,
    };
    G.crates.push(c);
    addMark(c, new THREE.Vector3(sat.x, groundHeight(sat.x, sat.z) + 1.0, sat.z), "#ffd84a");
  }
}
/** the starter case (Moo, 2026-11-29: "at the outside of the hatch always have a weapon box"): every raid a weapon case
 *  stands beside where you arrive, with a plain Kingpin and a stack of .45, so a monkey bonked out of every gun is
 *  never sent out unarmed (Duckov Ground Zero's fixed Starter surface: a TT-33 and rusty ammo at 100%,
 *  INVENTORY_WEAPONS_PARITY.md A). Both are worth nothing at the Fence, so it is not a farm */
const STARTER_CASE = { gun: "kingpin", rounds: 16 } as const;
/** set the starter case down at (x, z), its lid facing yaw (core/raid.ts, beside the arrival point) */
export function placeStarterCase(x: number, z: number, yaw: number) {
  const b = containerKit("weapon"),
    obj = mergePieces(b.pieces);
  obj.add(b.parts.root);
  obj.userData.lid = b.parts.lid;
  obj.position.set(x, groundHeight(x, z), z);
  obj.rotation.y = yaw;
  G.stage.scene.add(obj);
  block(x, z, 0.6, true);
  const c: Crate = {
    id: lootRun.nid++,
    x,
    z,
    tier: "green",
    fixed: "starter",
    obj,
    opened: false,
    search: 0,
    items: [own(STARTER_CASE.gun), own(`ammo45~${STARTER_CASE.rounds}`)],
    kind: "container",
    type: "weapon",
    label: "the starter case",
    note: "A Kingpin and rounds, every raid",
    r: 0.6,
  };
  G.crates.push(c);
  markContainer(c, b, "weapon");
}
// ---------------------------------------------------------------- ground items
export function makePickup(item: string, x: number, y: number, z: number, n?: number): Pickup {
  item = own(item);
  if (n !== undefined && itemDef(item).kind === "ammo") item = withCount(item, n);
  const { obj, key } = takeModel(item);
  obj.rotation.y = simRandom() * Math.PI * 2;
  G.stage.scene.add(obj);
  const p: Pickup = { id: lootRun.nid++, item, p: new THREE.Vector3(x, y, z), obj, vy: 0, landed: false, t: 0, n, key };
  G.pickups.push(p);
  return p;
}
/** place an item at rest (procedural loot: the supply drop, a spawn): random yaw, on open ground you can walk to */
export function placeItem(item: string, x: number, z: number, n?: number, y = groundHeight(x, z)) {
  const p = makePickup(item, x, y, z, n);
  p.landed = true;
  p.land = 1;
  popIn(p.obj);
  return p;
}
/** loose finds lying on things (the population pass; Duckov's loose-loot spawners): a seeded handful each raid on the
 *  tops of crates, barrels, benches and sack piles in the slice. Each sits on the top it is on (a ray down onto the
 *  drawn piece), so nothing floats */
const LOOSE_ON = new Set([
  "crate_wood",
  "crate_wood_b",
  "crate_green",
  "barrel_wood",
  "barrel_rust",
  "barrel_teal",
  "log_bench",
  "log_bench_b",
  "sack_pile",
]);
const LOOSE_POOL: Record<string, number> = {
  banana: 4,
  coconut: 3,
  bandage: 3,
  scrap_tin: 3,
  vine_rope: 2,
  spring: 2,
  ammo45: 2,
  plank: 1,
  honey_pot: 1,
  smoothie: 1,
  banana_notes: 1,
};
const LOOSE_PER_RAID = 12;
/** the height of a piece's top above its origin (its model's bounds; the world chunks keep no CPU copy to ray-cast) */
const tops = new Map<string, number>();
const topOf = (k: string) => {
  let t = tops.get(k);
  if (t === undefined) {
    const box = new THREE.Box3();
    for (const q of K.asset(k).pieces) {
      q.geo.computeBoundingBox();
      box.union(q.geo.boundingBox!);
    }
    t = box.max.y;
    tops.set(k, t);
  }
  return t;
};
function looseItems() {
  const spots = PLACED.filter(
    (p) => LOOSE_ON.has(p.k) && inDemo(p.x, p.z) && p.x < UNDER_X && Math.hypot(p.x - START.x, p.z - START.z) > 20,
  );
  const total = Object.values(LOOSE_POOL).reduce((a, b) => a + b, 0),
    pick = () => {
      let r = simRandom() * total;
      for (const [id, w] of Object.entries(LOOSE_POOL)) {
        r -= w;
        if (r < 0) return id;
      }
      return "banana";
    };
  for (let n = 0; n < LOOSE_PER_RAID && spots.length; n++) {
    const p = spots.splice(Math.floor(simRandom() * spots.length), 1)[0],
      ox = (simRandom() - 0.5) * 0.25,
      oz = (simRandom() - 0.5) * 0.25;
    // on level ground only: a prop settled onto a slope tilts its top (dress.ts settle)
    if (
      Math.abs(groundHeight(p.x + 0.6, p.z) - groundHeight(p.x - 0.6, p.z)) +
        Math.abs(groundHeight(p.x, p.z + 0.6) - groundHeight(p.x, p.z - 0.6)) >
      0.06
    ) {
      n--;
      continue;
    }
    placeItem(pick(), p.x + ox, p.z + oz, undefined, groundHeight(p.x, p.z) - 0.04 + topOf(p.k) * (p.s ?? 1) - 0.025);
  }
}
