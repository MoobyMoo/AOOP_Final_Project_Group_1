// The sea (2026-11-16, Moo: "can we also make it so we can get into the ocean and start drowning if we go too far?").
// The new coast's water is a place you can go, with a shape the player reads at a glance:
//   wading   over the shelf (terrain.ts SHELF: a turquoise band off every beach): 0.7x speed, no sprint, splashes;
//   swimming past the drop, where the water turns deep blue: a slow paddle, guns and briefcase put away, no healing,
//            stamina drains steadily, doubled while sprint-paddling (Duckov's underwater doubling, swim-data.ts);
//   drowning when stamina is gone in deep water: HP drains until you reach the shelf. At 0 HP it is an ordinary
//            bonk-out (the pouch rule and the settlement as for any bonk), the slip reading "Swept out to sea";
//   the rip  past rip0 u from the waterline a current pushes you back toward land, and off the anchored ship's keel,
//            so nobody can reach the ship or swim off the map. A one-time hint says so.
// Everything here works on a Swimmer and its own SwimState, never on a global hero (CODE_STANDARDS 6): the hero is one
// swimmer (actors/player.ts); a co-op player would be another. Enemies, animals and the bot never leave the land.
import { waterCell } from "../world/grid";
import { edgeDist } from "../world/grid-outline";
import { walkable } from "../world/grid-core";
import { SWIM_DEPTH } from "../world/terrain";
import { waterDepth, SEA_Y } from "../world/terrain-height";
import { RUM_SHIP_ANCHOR, SHIP_KEEP } from "../ai/ship-anchor";
import { tuneObject } from "../core/tune";
import type { EdgeKind } from "../world/map/types";
import { SWIM, SWIM_RANGES } from "./swim-data";
import { cosmeticRandom } from "../core/rngs";

tuneObject("swim", SWIM, SWIM_RANGES, { note: "the sea: wading, swimming, drowning, the rip (actors/swim-data.ts)" });

type WaterState = "dry" | "wade" | "swim";
/** someone who can be in the water: the fields the sea reads and changes (the hero's G has them all) */
export type Swimmer = {
  pp: { x: number; y: number; z: number };
  stamina: number;
  staminaDelay: number;
  hp: number;
  alive: boolean;
  /** the bot keeps to the land (Sol's pacing gates assume it never swims) */
  bot: boolean;
};
/** one swimmer's water state, kept per swimmer */
export type SwimState = {
  state: WaterState;
  depth: number;
  /** u past the waterline (< 0 on land) */
  out: number;
  drowning: boolean;
  drownT: number;
  /** the rip hint was shown this raid */
  hinted: boolean;
  /** drowned: the raid ends as "Swept out to sea" */
  lost: boolean;
  gaspT: number;
  glubT: number;
  wakeT: number;
};
/** what one step did, for the caller to report (HUD, sounds, the raid log): reused, never reallocated */
export type SwimEvents = {
  entered: boolean;
  left: boolean;
  breathless: boolean;
  hint: boolean;
  damage: number;
  drowned: boolean;
  glub: boolean;
  gasp: boolean;
  wake: number;
};

export function createSwimState(): SwimState {
  return {
    state: "dry",
    depth: 0,
    out: 0,
    drowning: false,
    drownT: 0,
    hinted: false,
    lost: false,
    gaspT: 0,
    glubT: 0,
    wakeT: 0,
  };
}
export function resetSwim(s: SwimState) {
  Object.assign(s, createSwimState());
}
export function createSwimEvents(): SwimEvents {
  return {
    entered: false,
    left: false,
    breathless: false,
    hint: false,
    damage: 0,
    drowned: false,
    glub: false,
    gasp: false,
    wake: 0,
  };
}
function clearEvents(e: SwimEvents) {
  e.entered = false;
  e.left = false;
  e.breathless = false;
  e.hint = false;
  e.damage = 0;
  e.drowned = false;
  e.glub = false;
  e.gasp = false;
  e.wake = 0;
}

// ---------------------------------------------------------------- where the water is
const edgeInfo = { kind: "jungle" as EdgeKind | "cave" };
const here = { depth: 0, out: 0, state: "dry" as WaterState };
/** the water at a point: depth, u past the waterline and what that means. Returns a shared scratch object */
export function waterAt(x: number, z: number) {
  here.depth = waterDepth(x, z);
  here.out = -edgeDist(x, z, edgeInfo);
  here.state = here.depth > SWIM_DEPTH ? "swim" : here.depth > SWIM.wade ? "wade" : "dry";
  return here;
}
/** distance from a point to the anchored ship's keel line; the nearest keel point is left in `keel` */
const keel = { x: 0, z: 0 };
export function shipDist(x: number, z: number) {
  const a = RUM_SHIP_ANCHOR;
  const dx = Math.sin(a.yaw);
  const dz = Math.cos(a.yaw);
  const t = Math.max(-SHIP_KEEP.half, Math.min(SHIP_KEEP.half, (x - a.x) * dx + (z - a.z) * dz));
  keel.x = a.x + dx * t;
  keel.z = a.z + dz * t;
  return Math.hypot(x - keel.x, z - keel.z);
}
/** can a swimmer be at (x, z): on the land, or in the sea by a coast inside the rip's hard stop and off the ship */
export function canBeAt(x: number, z: number, bot: boolean) {
  if (walkable(x, z)) return true;
  if (bot || !waterCell(x, z)) return false;
  const d = edgeDist(x, z, edgeInfo);
  if (edgeInfo.kind !== "coast" && edgeInfo.kind !== "river") return false;
  if (shipDist(x, z) < SHIP_KEEP.r) return false;
  // the wet sand between the outline and the waterline counts too
  return -d < SWIM.ripMax && (waterDepth(x, z) > 0 || -d < 3);
}
/** the nearest land to a point in the sea, up the shore's slope: dropped items wash up here (no loot in the sea) */
export function shoreOf(x: number, z: number): { x: number; z: number } {
  for (let n = 0; n < 60 && !walkable(x, z); n++) {
    const e = 0.6;
    const gx = edgeDist(x + e, z) - edgeDist(x - e, z);
    const gz = edgeDist(x, z + e) - edgeDist(x, z - e);
    const l = Math.hypot(gx, gz) || 1;
    x += (gx / l) * 0.5;
    z += (gz / l) * 0.5;
  }
  return { x, z };
}
/** a swimmer's speed multiplier in the water it is in */
export function swimSpeed(s: SwimState, sprinting: boolean) {
  if (s.state === "swim") return sprinting ? SWIM.sprintSwimMul : SWIM.swimMul;
  return s.state === "wade" ? SWIM.wadeMul : 1;
}
/** a swimmer's height: on the bottom while wading, floating while swimming */
export function swimY(s: SwimState, ground: number) {
  return s.state === "swim" ? Math.max(ground, SEA_Y - SWIM.float) : ground;
}

// ---------------------------------------------------------------- one step
/** once per sim step, after the swimmer moved: reads the water, drains, drowns and pushes. Fills `ev` */
export function updateSwim(b: Swimmer, s: SwimState, dt: number, sprinting: boolean, moving: boolean, ev: SwimEvents) {
  clearEvents(ev);
  const w = waterAt(b.pp.x, b.pp.z);
  const was = s.state;
  s.state = w.state;
  s.depth = w.depth;
  s.out = w.out;
  ev.entered = s.state === "swim" && was !== "swim";
  ev.left = was === "swim" && s.state !== "swim";
  if (s.state !== "swim") s.drowning = false;
  if (s.state === "swim") drain(b, s, dt, sprinting, ev);
  if (s.drowning && b.alive) drown(b, s, dt, ev);
  if (s.state !== "dry") ripCurrent(b, s, dt, w.out, ev);
  if (s.state !== "dry" && b.alive) wake(s, dt, moving, ev);
}
function drain(b: Swimmer, s: SwimState, dt: number, sprinting: boolean, ev: SwimEvents) {
  b.stamina = Math.max(0, b.stamina - (sprinting ? SWIM.sprintDrain : SWIM.drain) * dt);
  b.staminaDelay = Math.max(b.staminaDelay, 0.5); // no recovery while paddling
  if (b.stamina > 0 || s.drowning) return;
  s.drowning = true;
  s.drownT = 0;
  ev.breathless = true;
}
function drown(b: Swimmer, s: SwimState, dt: number, ev: SwimEvents) {
  s.drownT += dt;
  ev.damage = Math.min(b.hp, SWIM.drown * dt);
  b.hp -= ev.damage;
  s.glubT -= dt;
  if (s.glubT <= 0) {
    s.glubT = 0.55 + cosmeticRandom() * 0.3;
    ev.glub = true;
  }
  s.gaspT -= dt;
  if (s.gaspT <= 0) {
    s.gaspT = 1.6 + cosmeticRandom() * 0.6;
    ev.gasp = true;
  }
  if (b.hp > 0) return;
  b.alive = false;
  s.lost = true;
  ev.drowned = true;
}
/** the current toward the land past rip0, and off the anchored ship's keel */
function ripCurrent(b: Swimmer, s: SwimState, dt: number, out: number, ev: SwimEvents) {
  if (out > SWIM.rip0) {
    const k = Math.min(1, (out - SWIM.rip0) / (SWIM.rip1 - SWIM.rip0));
    const e = 0.6;
    const gx = edgeDist(b.pp.x + e, b.pp.z) - edgeDist(b.pp.x - e, b.pp.z);
    const gz = edgeDist(b.pp.x, b.pp.z + e) - edgeDist(b.pp.x, b.pp.z - e);
    const l = Math.hypot(gx, gz) || 1;
    push(b, gx / l, gz / l, SWIM.ripSpeed * k * k * dt); // up the distance field: toward the land
    hint(s, ev);
  }
  if (s.state !== "swim") return;
  const sd = shipDist(b.pp.x, b.pp.z);
  if (sd >= SWIM.shipRip) return;
  const k = Math.min(1, (SWIM.shipRip - sd) / (SWIM.shipRip - SHIP_KEEP.r - 0.8));
  const l = sd || 1;
  push(b, (b.pp.x - keel.x) / l, (b.pp.z - keel.z) / l, SWIM.ripSpeed * 1.15 * k * dt);
  hint(s, ev);
}
function push(b: Swimmer, ux: number, uz: number, d: number) {
  const nx = b.pp.x + ux * d;
  const nz = b.pp.z + uz * d;
  if (!canBeAt(nx, nz, b.bot)) return;
  b.pp.x = nx;
  b.pp.z = nz;
}
function hint(s: SwimState, ev: SwimEvents) {
  if (s.hinted) return;
  s.hinted = true;
  ev.hint = true;
}
/** a ring behind a moving swimmer, a slow one round one treading water: ev.wake is its size (0 = none this step) */
function wake(s: SwimState, dt: number, moving: boolean, ev: SwimEvents) {
  s.wakeT -= dt;
  if (s.wakeT > 0) return;
  s.wakeT = moving ? (s.state === "swim" ? 0.22 : 0.3) : 0.9;
  ev.wake = moving ? 0.5 : 0.8;
}
/** the blue edge for a swimmer, 0..1: drowning, or nearly out of breath in deep water */
export function drownTint(b: Swimmer, s: SwimState) {
  if (s.drowning) return Math.min(1, 0.45 + s.drownT * 0.25);
  if (s.state === "swim" && b.stamina < 25) return ((25 - b.stamina) / 25) * 0.3;
  return 0;
}
