// How an enemy's body looks each frame: its clip and pose from its state, the gun in its hands, the dizzy stars
// over a KO'd body. Out of ai/enemies.ts (code-health C).
import * as THREE from "three";
import { G, type Enemy } from "../core/state";
import { ENEMY } from "../combat/weapons";
import { poseBoss } from "./bosspose";
import { bossBrains } from "./senses";

/** the dizzy stars over a KO'd body: one shared geometry and material (made once, warmed with the raid), so a KO
 *  uploads nothing new (PERF_PLAN follow-up 10) */
const KO_STAR = { geo: new THREE.OctahedronGeometry(0.11), mat: new THREE.MeshBasicMaterial({ color: "#ffd84a" }) };
export function koStars() {
  const stars = new THREE.Group();
  stars.name = "body-stars";
  for (let index = 0; index < 3; index++) {
    const star = new THREE.Mesh(KO_STAR.geo, KO_STAR.mat);
    const angle = (index * Math.PI * 2) / 3;
    star.position.set(Math.cos(angle) * 0.45, 0, Math.sin(angle) * 0.45);
    stars.add(star);
  }
  return stars;
}
const poseScr = { support: new THREE.Vector3(), socket: new THREE.Quaternion(), turn: new THREE.Quaternion() };
const UP = new THREE.Vector3(0, 1, 0);
const longHold = { support: poseScr.support, reach: 0, bore: 0.3, scale: 0.7 };
export function poseRig(e: Enemy, dt: number) {
  const r = e.rig;
  r.root.position.copy(e.p);
  r.root.rotation.y = e.face;
  const boss = bossBrains.get(e);
  if (boss) {
    if (e.down) r.root.visible = true;
    poseBoss(e, boss);
    return;
  }
  let action: string,
    at = 0;
  const sp = Math.hypot(e.vel.x, e.vel.z);
  switch (e.state) {
    case "down":
      action = "defeat";
      at = Math.min(1, e.downT / 0.9);
      r.root.visible = true;
      break;
    case "windup":
      action = e.kind === "brute" ? "windup" : e.kind === "wild" ? "throw" : "melee";
      at =
        1 -
        Math.max(0, e.t) /
          (e.kind === "brute" ? ENEMY.brute.wind : e.kind === "wild" ? ENEMY.wild.wind : ENEMY.bandit.wind);
      at *= e.kind === "brute" ? 0.6 : 0.3;
      break;
    case "slam":
      action = "slam";
      at = 0.6 + (1 - Math.max(0, e.t) / 0.25) * 0.4;
      break;
    case "swipe":
      action = "melee";
      at = 0.3 + (1 - Math.max(0, e.t) / 0.3) * 0.7;
      break;
    case "throwing":
      action = "throw";
      at = 0.3 + (1 - Math.max(0, e.t) / 0.2) * 0.7;
      break;
    case "sleep":
      action = "sleep";
      break;
    case "roar":
      action = "windup";
      at = 0.5;
      break;
    case "aim":
      action = "windup";
      at = 0.3;
      break;
    case "charge":
      action = "charge";
      break;
    case "stunned":
      action = "stunned";
      break;
    default:
      action = sp > 0.3 ? (e.kind === "brute" || e.kind === "sleeper" ? "walk" : "run") : "idle";
  }
  const armed = e.armed,
    view = armed?.view,
    blade = !!armed?.blade?.visible,
    long = !blade && view?.hold === "two" && !!view.support;
  let hold: typeof longHold | null = null;
  if (long) {
    view!.root.worldToLocal(view!.support!.getWorldPosition(poseScr.support));
    longHold.reach = view!.stockReach ?? 0;
    hold = longHold;
  }
  if (armed && !e.down) {
    action =
      e.state === "reload"
        ? "reload"
        : e.state === "cutlass"
          ? "melee"
          : armed.fireT < 1
            ? "fire"
            : sp > 0.3
              ? "run"
              : "idle";
    at = e.state === "cutlass" ? 1 - Math.max(0, e.t) / 0.6 : e.state === "reload" ? 0.5 : armed.fireT;
  }
  r.pose({
    time: G.time + e.id,
    speed: sp,
    moveYaw: e.face,
    faceYaw: e.face,
    action: action as never,
    actionT: at,
    armed: armed && !blade ? (long ? "long" : "pistol") : "none",
    hold,
    flash: e.flash > 0 ? 1 : 0,
  });
  if (view && !e.down) {
    r.root.updateMatrixWorld(true);
    const socket = r.sockets.handR.getWorldQuaternion(poseScr.socket);
    const turn = r.aimGun ? r.aimGun(poseScr.turn, e.face) : poseScr.turn.setFromAxisAngle(UP, e.face);
    view.root.quaternion.copy(socket.invert()).multiply(turn);
    view.root.scale.setScalar(0.7);
  }
  void dt;
}
