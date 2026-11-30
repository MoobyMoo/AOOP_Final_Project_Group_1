// How enemies get around: walking a path on the nav grid (goTo), the long walk of a hunt (huntGo), stepping
// round a body in the way, getting unstuck, patrolling, and whether a point is on this machine's screen. Out of
// ai/enemies.ts (code-health C); the kinds (ai/enemy-kinds.ts) and the boss's body use these.
import * as THREE from "three";
import { G, V, flat, type Enemy, simRandom } from "../core/state";
import { portalOpen } from "../world/map/grove";
import { path as findPath, pathLength, straightWalk } from "../world/grid-path";
import { bodyPath, bodyWalk } from "../world/grid-body";
import { NAV_PROF, navProfReplan } from "../world/nav-prof";
import { walkable, gates, PAD } from "../world/grid-core";
import { openDoorForEnemy } from "../world/buildings";
import { bodyLane } from "./bosstells";
import { landNear, newUnstick, portalFor, wedged, type Unstick } from "./bosshunt";

// scratch vectors for the per-frame AI (PERF_PLAN follow-ups 5 and 10: no allocation per enemy per frame)
export const scr = { screen: new THREE.Vector3(), want: new THREE.Vector3(), tp: new THREE.Vector3() };
export const onScreen = (p: THREE.Vector3) => {
  const v = scr.screen
    .copy(p)
    .setY(p.y + 1)
    .project(G.stage.camera);
  return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.92 && v.z < 1;
};
/** a straight line you can walk on the exact colliders (straightWalk also wants open 1 u nav cells, which a pocket by
 *  sandbags or crates does not have) */
function openWalk(ax: number, az: number, bx: number, bz: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
  for (let k = 1; k <= n; k++) if (!walkable(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return false;
  return true;
}
// precomputed 8 pocket probe offsets around a blocked target (radius 1.2 u)
const POCKET_X = Array.from({ length: 8 }, (_, i) => Math.cos((i / 8) * Math.PI * 2) * 1.2);
const POCKET_Z = Array.from({ length: 8 }, (_, i) => Math.sin((i / 8) * Math.PI * 2) * 1.2);
/** walk toward a point along the nav grid. `far` (a hunter across the map, ai/bosshunt.ts) searches the whole map and
 *  re-plans less often, since a long route changes little between plans */
export function goTo(e: Enemy, tx: number, tz: number, speed: number, dt: number, far = false) {
  if (e.state !== "patrol" && e.state !== "return")
    for (const door of gates) {
      if (
        door.kind === "door" &&
        !door.locked &&
        !door.open &&
        Math.hypot(door.x - e.p.x, door.z - e.p.z) < 2.4 &&
        openDoorForEnemy(door.id)
      ) {
        e.path = [];
        e.repath = 0;
      }
    }
  const radius = e.rig.bounds.radius * 0.8;
  const wide = radius > PAD;
  e.repath -= dt;
  if (e.repath <= 0 || (!wide && !e.path.length)) {
    e.repath = (far ? HUNT_NAV.repath : 0.45) + simRandom() * 0.2;
    const nodes = far ? HUNT_NAV.nodes : 6000;
    const ex = e.p.x,
      ez = e.p.z;
    const plan = (x: number, z: number, limit: number) =>
      wide ? bodyPath(ex, ez, x, z, limit, radius) : findPath(ex, ez, x, z, limit);
    const isStraight = wide ? bodyWalk(ex, ez, tx, tz, radius) : straightWalk(ex, ez, tx, tz);
    e.path = isStraight ? [{ x: tx, z: tz }] : plan(tx, tz, nodes);
    let pocketEntry = false,
      pocketCalls = 0,
      doorEntry = false,
      doorCalls = 0;
    // the target can stand where you can walk but its 1 u nav cell is blocked (against sandbags or a crate): A* then
    // ends at the nearest open cell, often on the far side of the cover, and the chaser waits there forever (G1.5-12
    // bot softlock). Aim at an open spot beside the target that has a clear straight walk to it instead.
    const end = e.path[e.path.length - 1];
    if (
      !wide &&
      e.state !== "patrol" &&
      e.state !== "return" &&
      Math.hypot(ex - tx, ez - tz) > 1.0 &&
      (!end || Math.hypot(end.x - tx, end.z - tz) > 0.9)
    ) {
      pocketEntry = true;
      let best = Infinity;
      for (let i = 0; i < 8; i++) {
        const x = tx + POCKET_X[i],
          z = tz + POCKET_Z[i];
        // triangle inequality: any route from (ex,ez) to (x,z) has cost >= straight-line distance
        if (Math.hypot(x - ex, z - ez) >= best + 1e-9) continue;
        if (!walkable(x, z) || !openWalk(x, z, tx, tz)) continue;
        const canOpen = openWalk(ex, ez, x, z);
        if (!canOpen) pocketCalls++;
        const via = canOpen ? [{ x, z }] : findPath(ex, ez, x, z, 3000),
          last = via[via.length - 1];
        // (a pocket narrower than a nav cell: walk the last bit straight)
        if (!last || (Math.hypot(last.x - x, last.z - z) > 0.6 && !openWalk(last.x, last.z, x, z))) continue;
        const cost = pathLength(via, ex, ez) + Math.hypot(last.x - x, last.z - z);
        if (cost < best) {
          best = cost;
          e.path = [...via, { x, z }, { x: tx, z: tz }];
        }
      }
    }
    if (!e.path.length && e.state !== "patrol" && e.state !== "return") {
      doorEntry = true;
      let best = Infinity;
      for (const door of gates) {
        if (door.kind !== "door" || door.locked || door.open || flat(e.p, door) >= 16) continue;
        const doorToTarget = Math.hypot(door.x - tx, door.z - tz);
        if (doorToTarget >= best + 1e-9) continue;
        for (const side of [-1, 1]) {
          const x = door.x + door.nx * side * 1.3,
            z = door.z + door.nz * side * 1.3;
          // path() can snap a blocked goal up to 3.2 u away, so bound approach length conservatively
          const minApproach = Math.max(0, Math.hypot(x - ex, z - ez) - 3.25);
          if (minApproach + doorToTarget >= best + 1e-9) continue;
          doorCalls++;
          const approach = plan(x, z, 6000);
          const cost = pathLength(approach, ex, ez) + doorToTarget;
          if (approach.length && cost < best) {
            best = cost;
            e.path = approach;
          }
        }
      }
    }
    if (NAV_PROF) navProfReplan(far, isStraight, pocketEntry, pocketCalls, doorEntry, doorCalls);
  }
  const w = e.path[0];
  if (!w) {
    e.vel.multiplyScalar(0.8);
    return;
  }
  const d = Math.hypot(w.x - e.p.x, w.z - e.p.z);
  const next = e.path[1];
  if (d < 0.5 && (!wide || !next || d < 0.16 || bodyWalk(e.p.x, e.p.z, next.x, next.z, radius))) {
    e.path.shift();
    if (wide && next) e.vel.set(0, 0, 0);
    return;
  }
  const want = scr.want.set(((w.x - e.p.x) / d) * speed, 0, ((w.z - e.p.z) / d) * speed);
  e.vel.lerp(want, Math.min(1, dt * 8));
  e.face = Math.atan2(e.vel.x, e.vel.z);
}
/** a hunter's long walk: the A* node budget for a route across the whole map (the overworld is ~57,000 cells), how
 *  often it re-plans past `farFrom` u, how close to a cave mouth counts as taking it */
const HUNT_NAV = { nodes: 60000, repath: 1.1, farFrom: 24, mouth: 1.6 } as const;
const huntScr = { goal: { x: 0, z: 0 }, from: { x: 0, z: 0 } };
const unsticks = new WeakMap<Enemy, Unstick>();
/** the foreman and his crew on the hunt (ai/bosshunt.ts): through the cave you took, to the nearest land when you're
 *  swimming (the path goes round by the bridge), and along his path when he wedges on something off screen */
export function huntGo(e: Enemy, tx: number, tz: number, speed: number, dt: number) {
  const goal = huntScr.goal;
  huntScr.from.x = e.p.x;
  huntScr.from.z = e.p.z;
  goal.x = tx;
  goal.z = tz;
  const mouth = portalFor(huntScr.from, goal, portalOpen);
  if (mouth && Math.hypot(mouth.from.x - e.p.x, mouth.from.z - e.p.z) < HUNT_NAV.mouth) {
    e.p.x = mouth.to.x; // through the cave, as you went
    e.p.z = mouth.to.z;
    e.path = [];
    e.repath = 0;
    return;
  }
  if (mouth) {
    goal.x = mouth.from.x;
    goal.z = mouth.from.z;
  } else if (!landNear(goal, huntScr.from, goal)) return;
  goTo(e, goal.x, goal.z, speed, dt, flat(e.p, goal) > HUNT_NAV.farFrom);
  unwedge(e, goal, dt);
}
/** after a walk step toward `goal`: no headway for a while (ai/bosshunt.ts wedged) and he steps along his path off
 *  screen or to one side on it */
export function unwedge(e: Enemy, goal: { x: number; z: number }, dt: number) {
  let u = unsticks.get(e);
  if (!u) unsticks.set(e, (u = newUnstick()));
  if (!wedged(u, e.p, goal, dt)) return;
  const next = e.path[0];
  const radius = e.rig.bounds.radius * 0.8;
  const clear = next && (radius > PAD ? bodyWalk(next.x, next.z, next.x, next.z, radius) : walkable(next.x, next.z));
  if (next && clear && !onScreen(e.p)) {
    // never seen to jump: only off screen
    e.p.x = next.x;
    e.p.z = next.z;
    e.path.shift();
  } else if (!sidestep(e, goal)) e.repath = 0;
}
/** on screen and wedged on something the 1 u nav grid lets through (a rock his body catches on): a step to one side
 *  his whole body can take, then on to the goal. Before the charge lane check he got loose by charging into it and
 *  stunning himself; without a sidestep he stood (bosshunt sea run, 11.7 s) */
const SIDESTEP = { out: [2.5, 4] as const, back: 0.5, hold: 1.5 };
function sidestep(e: Enemy, goal: { x: number; z: number }) {
  const dx = goal.x - e.p.x,
    dz = goal.z - e.p.z,
    d = Math.hypot(dx, dz) || 1;
  const fx = dx / d,
    fz = dz / d,
    reach = e.rig.bounds.radius * 0.8;
  for (const r of SIDESTEP.out)
    for (const side of [1, -1]) {
      const x = e.p.x + fz * r * side - fx * SIDESTEP.back,
        z = e.p.z - fx * r * side - fz * SIDESTEP.back;
      if (!walkable(x, z) || !bodyLane(null, e.p, { x, z }, reach) || !bodyLane(null, { x, z }, goal, reach)) continue;
      e.path = [
        { x, z },
        { x: goal.x, z: goal.z },
      ];
      e.repath = SIDESTEP.hold;
      return true;
    }
  return false;
}
export function patrol(e: Enemy, dt: number, speed: number) {
  if (e.t <= 0) {
    e.t = 1.5 + simRandom() * 2.5;
    const a = simRandom() * 6.28;
    e.path = [];
    e.lastSeen = V(e.home.x + Math.cos(a) * 3, e.home.z + Math.sin(a) * 3);
  }
  if (e.lastSeen && flat(e.p, e.lastSeen) > 0.6 && walkable(e.lastSeen.x, e.lastSeen.z))
    goTo(e, e.lastSeen.x, e.lastSeen.z, speed, dt);
  else e.vel.multiplyScalar(0.85);
}
