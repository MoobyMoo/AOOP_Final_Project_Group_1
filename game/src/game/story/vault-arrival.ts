// Someone moves into the vault (code-health D, split from story/vault.ts; research/look/vault/PROGRESSION.md): they
// walk in from the pod, the camera eases in, their station drops into its alcove as they reach it, and they say their
// line. A bot skips the scene.
import * as THREE from "three";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { markArrived, type Mover } from "../core/quests";
import { ARRIVAL_ROW_Z, DOOR } from "../home/catalog";
import { arrivalOf } from "../core/arrivals";
import { Arrival, CamShot, vs } from "./vault-cast";
import { bark } from "./vault-barks";

/** walking pace down the vault (u/s, quicker for a far alcove so no walk runs past WALK_MAX seconds: an arrival is a
 *  short beat), the seconds after the station lands, the camera's ease in and out (s) */
export const WALK_SPEED = 2.6;
const WALK_MAX = 3.5;
const HOLD = 2.4;
const CAM_IN = 0.6;
const CAM_OUT = 0.6;
const BARK_AFTER = 0.35;
/** the camera over the walk: distance and pitch (degrees) */
const ARRIVE_CAM = { dist: 15, pitch: 46 };
export const arrivalPlaying = () => !!vs.arrival;
/** is this alcove's station still waiting for its owner to walk up to it (home/bunker.ts hides it until then) */
export const stationWaiting = (id: string) => !!vs.arrival && vs.arrival.id === id && !vs.arrival.dropped;
/** the scene: the round door's wheel turns, they walk in from the foot of the hatch stairs along the open row in front
 *  of the arrival corner to their alcove; their station drops into it as they reach it (drop()); one line; then
 *  control comes back (done()). The camera eases over to watch. Plays once per save: quests.seen. Only the home scene
 *  of the player it belongs to waits on it; nothing in a raid does */
export function playArrival(id: Mover, cam: CamShot, drop: () => void, done: () => void) {
  if (vs.arrival) return false;
  const w = vs.placed.find((p) => p.id === id);
  if (!w) {
    markArrived(G.save, id);
    save(G.save);
    done();
    return false;
  }
  const to = w.at.clone(),
    door = new THREE.Vector3(DOOR.x, 0, DOOR.z);
  const turn = new THREE.Vector3(DOOR.x, 0, ARRIVAL_ROW_Z),
    last = new THREE.Vector3(to.x, 0, ARRIVAL_ROW_Z);
  const path = [door, turn, last, to.clone()];
  let walk = 0;
  for (let k = 1; k < path.length; k++) walk += path[k].distanceTo(path[k - 1]);
  const wheel = w.rig.root.parent?.getObjectByName("door_wheel") ?? null;
  const speed = Math.max(WALK_SPEED, walk / WALK_MAX);
  vs.arrival = {
    id,
    t: 0,
    walk: walk / speed,
    speed,
    path,
    to,
    who: w,
    wheel,
    dropped: false,
    barked: false,
    cam,
    drop,
    done,
  };
  w.rig.root.position.copy(door);
  w.at.copy(door);
  sfx("door");
  return true;
}
/** the camera's weight: eases in, holds, eases out at the end */
function camWeight(a: Arrival) {
  const end = a.walk + HOLD,
    out = a.t > end - CAM_OUT ? Math.max(0, (end - a.t) / CAM_OUT) : 1;
  return Math.min(1, a.t / CAM_IN) * out;
}
/** advance the scene (home/bunker.ts, every sim step while it plays) */
export function stepArrival(dt: number) {
  const a = vs.arrival;
  if (!a) return;
  a.t += dt;
  const k = Math.min(1, a.t / Math.max(0.1, a.walk));
  a.cam.w = camWeight(a);
  a.cam.focus
    .copy(a.path[0])
    .lerp(a.to, Math.min(1, k * 1.1))
    .setY(0.9);
  a.cam.dist = ARRIVE_CAM.dist;
  a.cam.pitch = ARRIVE_CAM.pitch;
  a.cam.yaw = null;
  if (!a.dropped && a.t >= a.walk) land(a);
  if (a.dropped && !a.barked && a.t >= a.walk + BARK_AFTER) {
    a.barked = true;
    if (a.who) bark(a.who, arrivalOf(a.id).line);
    sfx("ui");
  }
  if (a.t >= a.walk + HOLD) finishArrival();
}
/** they reach the alcove: in place, facing out, and the station lands */
function land(a: Arrival) {
  a.dropped = true;
  if (a.who) {
    a.who.rig.root.position.copy(a.to);
    a.who.at.copy(a.to);
    a.who.rig.root.rotation.y = a.who.yaw;
  }
  a.drop();
}
/** end it now (it finished, or you left the vault): marked as seen either way */
export function finishArrival() {
  const a = vs.arrival;
  if (!a) return;
  vs.arrival = null;
  a.cam.w = 0;
  if (!a.dropped) a.drop();
  markArrived(G.save, a.id);
  save(G.save);
  a.done();
}
