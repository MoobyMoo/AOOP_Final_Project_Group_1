// The Banana Express sends you (Moo, 2026-11-28: "for the teleporter the animation doesnt make sense he should be
// disintegrated like the new tech... not just phase thru the pipes like its nothing"). The brass office mail tube is a
// matter transmitter: the hero walks in through the door (round to its mouth first, never through the glass), turns
// to face out, the door seals, a ring of light scans him, he comes apart from the head down into banana-yellow motes
// (actors/dissolve.ts), the motes swirl up the glass into the tube's mouth, and a thunk and a puff come out where
// the pipe meets the wall. Nothing passes through the pod: the body stays on the pad inside the glass and every mote
// stays inside it and under the cap (tools/launchcheck.mjs steps the sequence and checks both).
// The raid's half is actors/dissolve.ts materialize (main.ts goRaid).
import * as THREE from "three";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { burst, squash, tween, easeInOut } from "../../fx";
import { localPlayer } from "../core/players";
import { DIS_H, Motes, dissolver, type Dissolver } from "../actors/dissolve";
import { POD_DOOR_OPEN, POD_GAUGE_REST, POD_PAD, type Pod } from "./dispatch";
import { bunkerScene, camShot, pp, room } from "./bunker-state";
import { VAULT_BODY_R } from "./vault-walk";

/** the pod's glass and tube, measured on the vault kit's vault_pod (glass radius 1.0 from 0.44 to 2.76 up; the cap
 *  narrows to the tube's mouth, 0.36 across, by 3.3) */
const POD_GLASS_R = 1.0,
  POD_MOUTH_Y = 3.3;
/** where the hero lines up in front of the door before stepping in (the door opens on the pod's +z side and its open
 *  leaf reaches 1.92 forward of the axis), and the lane beside the pod he comes forward along first if he launched from
 *  its side (its plinth is 1.5 across) */
const DOOR_MOUTH = { x: POD_PAD.x, z: POD_PAD.z + 2.45 },
  SIDE_LANE = 2.0;
/** the plinth's step: 1.5 out from the axis, PAD_Y high; the hero is up on it before his body reaches its rim */
const PLINTH_R = 1.5;
/** walking pace in and out of the pod (u/s), each beat's length (s) */
const WALK = 3.4;
const SEAL_S = 0.3,
  SCAN_S = 0.45,
  DISSOLVE_S = 0.8,
  RISE_S = 0.4;
/** where the pipe meets the back wall: the thunk's puff */
const PUFF = new THREE.Vector3(POD_PAD.x, 4.4, POD_PAD.z - 1.55);
const AMBER = new THREE.Color("#ffb648").multiplyScalar(2.4),
  READY = new THREE.Color("#7dff8a").multiplyScalar(2.2);

/** the close shot the send plays in (the vault's camShot, as Double or Nothing uses it): the pod's middle, from nearer
 *  and lower than play, so the body shows under the cap and the BANANA EXPRESS band */
const SHOT = { focus: new THREE.Vector3(POD_PAD.x, 1.3, POD_PAD.z), dist: 17, pitch: 32, inS: 0.9 };
let motes: Motes | null = null,
  ring: THREE.Mesh | null = null,
  beam: THREE.Mesh | null = null,
  dis: Dissolver | null = null;
/** a soft column of light inside the glass while it scans and sends */
function beamCol() {
  if (beam) return beam;
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ffe27a").multiplyScalar(1.6),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  beam = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, POD_MOUTH_Y - POD_PAD.y, 32, 1, true), m);
  beam.position.set(POD_PAD.x, (POD_MOUTH_Y + POD_PAD.y) / 2, POD_PAD.z);
  beam.name = "pod_beam";
  beam.visible = false;
  return beam;
}
const beamTo = (o: number) => {
  const b = beamCol();
  if (!b.parent) bunkerScene.add(b);
  (b.material as THREE.MeshBasicMaterial).opacity = o;
  b.visible = o > 0.005;
};
function scanRing() {
  if (ring) return ring;
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ffe27a").multiplyScalar(2.4),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.64, 40), m);
  ring.rotation.x = -Math.PI / 2;
  ring.name = "pod_scan";
  ring.visible = false;
  return ring;
}
/** the motes live in the vault's scene, made once */
const podMotes = () => (motes ??= new Motes());

/** one leg of the walk in, at walking pace with the gait playing; then `next` */
function walkTo(x: number, z: number, next: () => void) {
  const from = pp.clone(),
    to = new THREE.Vector3(x, 0, z),
    d = from.distanceTo(to);
  if (d < 0.05) return next();
  room.face = Math.atan2(to.x - from.x, to.z - from.z);
  room.walk = WALK;
  tween(
    d / WALK,
    (k) => {
      pp.lerpVectors(from, to, k);
      // a step up onto the plinth: up as his front crosses its rim, on it once his centre is 0.1 past the edge
      const r = Math.hypot(pp.x - POD_PAD.x, pp.z - POD_PAD.z) - VAULT_BODY_R;
      room.lift = POD_PAD.y * (1 - THREE.MathUtils.smoothstep(r, PLINTH_R - 0.25, PLINTH_R + 0.15));
    },
    () => {
      room.walk = 0;
      next();
    },
  );
}
/** the send, from Launch to the curtain (home/vault-launch.ts calls it after the 0.5 s Duckov delay) */
export function podSend(p: Pod, curtain: () => void) {
  const me = localPlayer();
  // round to the door's mouth: forward along the pod's side first if he stands beside it, never across the glass
  const beside = Math.abs(pp.x - POD_PAD.x) > 1.5 && pp.z < DOOR_MOUTH.z - 0.3,
    lane = POD_PAD.x + Math.sign(pp.x - POD_PAD.x) * SIDE_LANE;
  sfx("step");
  camShot.focus.copy(SHOT.focus);
  camShot.dist = SHOT.dist;
  camShot.pitch = SHOT.pitch;
  camShot.yaw = null;
  tween(SHOT.inS, (k) => (camShot.w = easeInOut(k)));
  const stepIn = () => walkTo(POD_PAD.x, POD_PAD.z, seal),
    toMouth = () => walkTo(DOOR_MOUTH.x, DOOR_MOUTH.z, stepIn);
  if (beside) walkTo(lane, DOOR_MOUTH.z, toMouth);
  else toMouth();
  function seal() {
    const f0 = room.face,
      f1 = f0 + Math.atan2(Math.sin(-f0), Math.cos(-f0));
    sfx("door");
    tween(SEAL_S, (k) => {
      room.face = f0 + (f1 - f0) * easeInOut(k);
      p.door.rotation.y = POD_DOOR_OPEN * (1 - easeInOut(k));
      p.gauge.rotation.z = POD_GAUGE_REST - k * 0.8;
    });
    (p.lamp.material as THREE.MeshBasicMaterial).color.copy(AMBER);
    tween(0.01, () => {}, scan, SEAL_S * 0.6);
  }
  function scan() {
    const r = scanRing();
    if (!r.parent) bunkerScene.add(r);
    r.visible = true;
    sfx("whirr");
    tween(
      SCAN_S,
      (k) => {
        // up the body and back down to the shoulders
        const y = k < 0.7 ? (k / 0.7) * DIS_H : DIS_H - ((k - 0.7) / 0.3) * 0.5;
        r.position.set(POD_PAD.x, POD_PAD.y + y, POD_PAD.z);
        (r.material as THREE.MeshBasicMaterial).opacity = Math.sin(Math.min(1, k * 1.1) * Math.PI) * 0.9 + 0.1;
        beamTo(0.08 * k);
        p.gauge.rotation.z = POD_GAUGE_REST - 0.8 - k * 1.0;
      },
      () => {
        r.visible = false;
        dissolve();
      },
    );
  }
  function dissolve() {
    dis = dissolver(me.rig.root);
    const m = podMotes();
    if (!m.points.parent) bunkerScene.add(m.points);
    m.start("up", POD_PAD.x, POD_PAD.z, POD_MOUTH_Y, POD_GLASS_R - 0.15);
    sfx("rare", 0.45); // the shimmer of a rare find: he is coming apart into something precious
    let last = 0;
    const feet = POD_PAD.y;
    tween(
      DISSOLVE_S + RISE_S,
      (k) => {
        const t = k * (DISSOLVE_S + RISE_S),
          dt = Math.max(0, t - last),
          kd = easeInOut(Math.min(1, t / DISSOLVE_S));
        last = t;
        dis!.set(kd, feet);
        // the shader's front (actors/charmat.ts): the height where (1 - h) * 0.75 meets kd * 1.08 less half a cube
        const front = feet + DIS_H * THREE.MathUtils.clamp(1 - (kd * 1.08 - 0.125) / 0.75, 0, 1);
        if (kd < 1) m.shed(6, front);
        beamTo(
          0.08 + 0.06 * Math.sin(Math.min(1, t / DISSOLVE_S) * Math.PI) - (0.08 * Math.max(0, t - DISSOLVE_S)) / RISE_S,
        );
        m.update(dt);
        p.gauge.rotation.z = POD_GAUGE_REST - 1.8 - kd * 1.2;
        (p.lamp.material as THREE.MeshBasicMaterial).color.copy(Math.sin(t * 40) > 0 ? AMBER : READY);
      },
      thunk,
    );
  }
  function thunk() {
    sfx("thunk");
    sfx("dash");
    squash(p.root, 0.06, 0.25);
    G.stage.trauma = 0.2;
    burst(PUFF, 18, "#f3ead6", 1.0);
    burst(PUFF, 8, "#ffd84a", 0.7, 0.6);
    (p.lamp.material as THREE.MeshBasicMaterial).color.copy(READY);
    tween(0.01, () => {}, curtain, 0.15);
  }
}
/** put the hero and the pod back (entering or leaving the vault, the jammed-pod refund): whole, door open */
export function podReset(p: Pod | null) {
  dis?.end();
  dis = null;
  motes?.stop();
  if (ring) ring.visible = false;
  if (beam) beam.visible = false;
  camShot.w = 0;
  room.walk = 0;
  if (!p) return;
  p.door.rotation.y = POD_DOOR_OPEN;
  p.gauge.rotation.z = POD_GAUGE_REST;
  (p.lamp.material as THREE.MeshBasicMaterial).color.copy(READY);
}
/** for the pipe check: the hero's distance from the pod's axis and every live mote's reach (tools/launchcheck.mjs) */
export function podExtent() {
  const m = motes?.extent() ?? { r: 0, y: -Infinity };
  return { hero: Math.hypot(pp.x - POD_PAD.x, pp.z - POD_PAD.z), heroY: room.lift, motesR: m.r, motesY: m.y };
}
