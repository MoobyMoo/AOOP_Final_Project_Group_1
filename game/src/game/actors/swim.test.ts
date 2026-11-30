// Self-test for the sea (actors/swim.ts): npm run test:swim. Pure logic on Swimmer objects, no browser: the drain and
// its sprint doubling, drowning and the bonk at 0 HP, the rip current's push toward land, the hard stop, the ship's
// keep-out, the bot kept on land, and two swimmers side by side keeping separate states (no global hero).
import {
  createSwimEvents,
  updateSwim,
  canBeAt,
  waterAt,
  shipDist,
  swimSpeed,
  swimY,
  shoreOf,
  type Swimmer,
} from "./swim";
import { createSwimState } from "./swim-state";
import { SWIM } from "./swim-data";
import { RUM_SHIP_ANCHOR, SHIP_KEEP } from "../ai/ship-anchor";
import { edgeDist } from "../world/grid-outline";
import { walkable } from "../world/grid-core";
import { SEA_Y } from "../world/terrain-height";
import { SEA_Z } from "../world/map/outline";
import { SWIM_DEPTH } from "../world/terrain";

const SHELF_Z = SEA_Z + 1.5;
const DEEP_Z = SEA_Z + 6.5;
let checks = 0;
function check(value: unknown, message: string): asserts value {
  checks++;
  if (!value) throw new Error(message);
}
const near = (a: number, b: number, eps: number) => Math.abs(a - b) <= eps;
function swimmer(x: number, z: number, bot = false): Swimmer {
  return { pp: { x, y: 0, z }, stamina: 100, staminaDelay: 0, hp: 100, alive: true, bot };
}
/** step a swimmer for t seconds at 60 Hz */
function run(b: Swimmer, s: ReturnType<typeof createSwimState>, t: number, sprint = false) {
  const ev = createSwimEvents();
  let damage = 0;
  let hint = false;
  let drowned = false;
  for (let i = 0; i < Math.round(t * 60); i++) {
    updateSwim(b, s, 1 / 60, sprint, false, ev);
    damage += ev.damage;
    hint ||= ev.hint;
    drowned ||= ev.drowned;
  }
  return { damage, hint, drowned };
}

// the hatch bay: the beach at (2, 101), the waterline near SEA_Z, deep water past SEA_Z + 5
const beach = waterAt(2, 101);
check(beach.state === "dry" && walkable(2, 101), "the beach is dry land");
const shelf = waterAt(2, SHELF_Z);
check(shelf.state === "wade", `the shelf is wading water (depth ${shelf.depth.toFixed(2)})`);
const deep = waterAt(2, DEEP_Z);
check(deep.state === "swim", `past the drop is deep water (depth ${deep.depth.toFixed(2)})`);
check(canBeAt(2, SHELF_Z, false) && canBeAt(2, DEEP_Z, false), "a swimmer can wade and swim off the beach");
check(!canBeAt(2, DEEP_Z, true), "the bot never leaves the land");
check(swimSpeed({ ...createSwimState(), state: "wade" }, false) === SWIM.wadeMul, "wading is 0.7x");
check(swimY({ ...createSwimState(), state: "swim" }, -2) === SEA_Y - SWIM.float, "a swimmer floats over deep water");

// the drain: 3.5/s paddling, doubled sprint-paddling (Duckov's underwater doubling)
{
  const a = swimmer(2, DEEP_Z);
  const sa = createSwimState();
  run(a, sa, 2);
  check(near(100 - a.stamina, SWIM.drain * 2, 0.2), `paddling drains ${SWIM.drain}/s (lost ${100 - a.stamina})`);
  const b = swimmer(2, DEEP_Z);
  const sb = createSwimState();
  run(b, sb, 2, true);
  check(near(100 - b.stamina, SWIM.sprintDrain * 2, 0.2), `sprint-paddling drains ${SWIM.sprintDrain}/s`);
  check(a.hp === 100 && b.hp === 100 && !sa.drowning, "nothing hurts while there is breath left");
}
// drowning: out of breath in deep water, HP drains at SWIM.drown, and at 0 the swimmer is lost to the sea
{
  const a = swimmer(2, DEEP_Z);
  const s = createSwimState();
  a.stamina = 0.01;
  const r = run(a, s, 1);
  check(s.drowning && near(r.damage, SWIM.drown, 0.3), `drowning drains ${SWIM.drown} HP/s (took ${r.damage})`);
  a.hp = 3;
  const end = run(a, s, 1);
  check(end.drowned && !a.alive && s.lost && a.hp === 0, "drowning to 0 HP bonks the swimmer out, lost to the sea");
}
// recovery: on the shelf the drowning stops
{
  const a = swimmer(2, SHELF_Z);
  const s = createSwimState();
  a.stamina = 0;
  s.drowning = true;
  const r = run(a, s, 1);
  check(!s.drowning && r.damage === 0, "on the shelf the drowning stops");
}
// the rip current: far out it carries a swimmer back toward the land, with a one-time hint
{
  const z = 111 + SWIM.rip1 + 0.5;
  const a = swimmer(2, z);
  const s = createSwimState();
  check(canBeAt(2, z, false), "the start point is inside the hard stop");
  const r = run(a, s, 1.5);
  check(a.pp.z < z - 2, `the current pushes back toward the land (${z} -> ${a.pp.z.toFixed(2)})`);
  check(r.hint && s.hinted, "the rip hint fires once");
  check(!run(a, s, 0.5).hint, "and only once");
  check(!canBeAt(2, 111 + SWIM.ripMax + 1, false), "nothing is past the hard stop");
}
// the anchored ship: nobody is ever inside its keep-out, and the current runs off it
{
  const a = RUM_SHIP_ANCHOR;
  check(!canBeAt(a.x, a.z, false), "a swimmer can never be aboard the ship");
  check(shipDist(a.x, a.z) === 0 && !canBeAt(a.x + 2, a.z, false), "nor within its keep-out");
  const px = a.x - Math.cos(a.yaw) * (SHIP_KEEP.r + 1);
  const pz = a.z + Math.sin(a.yaw) * (SHIP_KEEP.r + 1);
  if (canBeAt(px, pz, false)) {
    const b = swimmer(px, pz);
    const s = createSwimState();
    run(b, s, 1);
    check(shipDist(b.pp.x, b.pp.z) > SHIP_KEEP.r + 1, "the current pushes a swimmer off the ship's keel");
  }
}
// two swimmers keep separate states: one drowning does not touch the other (no global hero)
{
  const a = swimmer(2, 118.5);
  const b = swimmer(2, 113.5);
  const sa = createSwimState();
  const sb = createSwimState();
  a.stamina = 0;
  run(a, sa, 0.5);
  run(b, sb, 0.5);
  check(sa.drowning && !sb.drowning && b.hp === 100 && a.hp < 100, "two swimmers keep their own states");
}
// loot washes up: from deep water the shore point is on walkable land
{
  const q = shoreOf(2, 118.5);
  check(walkable(q.x, q.z) && edgeDist(q.x, q.z) > 0, "an item dropped in the sea washes up on land");
}
// Moo, 2026-11-28: "when we get into certain places it keeps replaying the same animation with a lot of splashes".
// Idling at the swim line must not flip swim <-> wade every step (each flip replays the dive, its splash and the float)
{
  let edge = SHELF_Z;
  while (edge < DEEP_Z && waterAt(2, edge).depth <= SWIM_DEPTH) edge += 0.01;
  check(edge < DEEP_Z, "the bay has a swim line between the shelf and the drop");
  const a = swimmer(2, edge + 0.02);
  const s = createSwimState();
  const ev = createSwimEvents();
  let entries = 0,
    exits = 0;
  for (let i = 0; i < 240; i++) {
    a.pp.z = edge + (i % 2 ? 0.03 : -0.03); // bobbing on the line, 4 s
    updateSwim(a, s, 1 / 60, false, true, ev);
    if (ev.entered) entries++;
    if (ev.left) exits++;
  }
  check(entries <= 1 && exits === 0, `the swim line doesn't flicker (entered ${entries}x, left ${exits}x)`);
  // and a real climb out still ends the swim
  a.pp.z = SHELF_Z;
  updateSwim(a, s, 1 / 60, false, true, ev);
  check(s.state === "wade" && ev.left, "walking up onto the shelf leaves the water");
}
console.log(`Swim self-test: PASS (${checks} checks; wade, swim, drain, drown, recover, rip, ship, bot, per-swimmer)`);
