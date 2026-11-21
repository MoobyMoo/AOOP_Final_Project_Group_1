// A monkey's long-gun hold and its head steadying, both procedural on top of the clips. MonkeyRig (actors/rig.ts)
// owns one of each. Split from rig.ts's MonkeyRig (code-health D). They allocate nothing.
import * as THREE from "three";
import type { RigState } from "../contracts";
import { clamp } from "./rig-load";
import { Q, UP } from "./rig-math";
import { RIG_TUNE } from "./rig-tune";

/** LONG-GUN HOLD (armed "long"). Procedural on top of the "aim" layer: two-bone IK puts the right hand on the grip,
 *  the gun level along the aim, and the left hand on the gun's support point (under the fore-end; clamped to the
 *  arm's reach). The chest blades `blade` rad so the left shoulder comes forward, as a shooter stands. Mid-reload the
 *  left hand goes to the well.
 *  Where the gun sits (Moo 2026-11-21: guns must not pass through the monkey; measured by tools/gunclip.mjs): the
 *  first hold put the butt in the shoulder (butt 0.02, inward 0.05), but a monkey's chest is as deep as a stock is
 *  long, so the stock ran through the chest and out of the back. Now the gun rides outside the gun arm, beside the
 *  body: `inward` is negative (outboard of the shoulder), `butt` negative (the butt behind the shoulder, past the
 *  arm), the elbow tucked in (`elbowOut` negative) so the forearm stays off the stock. In body units:
 *  shoulder + fwd x butt, down x drop, towards the chest x inward. The dash is a full-body clip that throws
 *  both arms back, which put a long gun through the head: `dashKeep` is how much of the hold stays on through it. */
export const LONG_HOLD = {
  butt: -0.35,
  drop: 0.06,
  inward: -0.3,
  blade: 0.42,
  elbowOut: -0.6,
  elbowDown: 1,
  dashKeep: 0.5,
};
/** PISTOL HOLD: the "aim" clip brings a pistol up beside the cheek, and a monkey's head is wide enough that the gun's
 *  rear sat inside it (tools/gunclip.mjs). Both hands move together from where the clip puts them, by this much in
 *  body units: forward along the aim, down, and out to the gun side. Both holds are reachable from ?dev as
 *  window.__ui.PISTOL_HOLD and window.__ui.LONG_HOLD, to try values against tools/gunclip.mjs. */
export const PISTOL_HOLD = { fwd: 0.2, drop: 0.24, out: 0.12 };
/** IK scratch (no allocation in pose) */
const IKV = {
  f: new THREE.Vector3(),
  r: new THREE.Vector3(),
  s: new THREE.Vector3(),
  a: new THREE.Vector3(),
  g: new THREE.Vector3(),
  p: new THREE.Vector3(),
  t: new THREE.Vector3(),
  A: new THREE.Vector3(),
  E: new THREE.Vector3(),
  T: new THREE.Vector3(),
  d: new THREE.Vector3(),
  n: new THREE.Vector3(),
  e: new THREE.Vector3(),
  tt: new THREE.Vector3(),
  u: new THREE.Vector3(),
  v: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  pq: new THREE.Quaternion(),
  wq: new THREE.Quaternion(),
};
/** rotate a bone in world space so its direction `from` becomes `to` (weighted), then refresh its subtree's matrices */
function turnTo(b: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, w: number) {
  IKV.q.setFromUnitVectors(from, to);
  if (w < 1) IKV.q.slerp(IKV.pq.identity(), 1 - w);
  b.parent!.getWorldQuaternion(IKV.pq);
  b.getWorldQuaternion(IKV.wq);
  b.quaternion.copy(IKV.pq.invert().multiply(IKV.wq.premultiply(IKV.q)));
  b.updateMatrixWorld(true);
}

export class LongGunHold {
  constructor(
    private root: THREE.Object3D,
    private body: THREE.Object3D,
    private chest: THREE.Bone,
    private neck: THREE.Bone,
    /** upperarm L/R, forearm L/R */
    private arms: THREE.Bone[],
    /** the hand sockets (IK end points) L, R */
    private tips: THREE.Object3D[],
  ) {}
  /** move both hands of the pistol hold by PISTOL_HOLD, keeping the grip they have on each other (w: the weight) */
  pistol(aimYaw: number, w: number) {
    const P = PISTOL_HOLD;
    if (!P.fwd && !P.drop && !P.out) return;
    this.root.updateMatrixWorld(true);
    const ws = this.body.getWorldScale(IKV.s).x,
      Rt = IKV.r.set(-Math.cos(aimYaw), 0, Math.sin(aimYaw)), // the monkey's right
      move = IKV.f
        .set(Math.sin(aimYaw), 0, Math.cos(aimYaw))
        .multiplyScalar(P.fwd * ws)
        .addScaledVector(UP, -P.drop * ws)
        .addScaledVector(Rt, P.out * ws);
    for (const side of [1, 0]) {
      const target = this.tips[side].getWorldPosition(IKV.g).add(move),
        pole = IKV.p.copy(Rt).multiplyScalar(side ? LONG_HOLD.elbowOut : -LONG_HOLD.elbowOut);
      ik(this.arms[side], this.arms[side + 2], this.tips[side], target, pole.addScaledVector(UP, -1), w);
    }
  }
  /** blade the chest, then IK the right hand to the grip and the left to the support (aimYaw: the gun arm's yaw;
   *  reload: the reload's progress 0-1, or -1; w: the hold's weight) */
  apply(s: RigState, aimYaw: number, reload: number, w: number) {
    const H = s.hold!,
      L = LONG_HOLD;
    this.chest.quaternion.premultiply(Q.setFromAxisAngle(UP, -L.blade * w)); // left shoulder forward
    this.neck.quaternion.premultiply(Q.setFromAxisAngle(UP, L.blade * w)); // the head keeps looking down the aim
    this.root.updateMatrixWorld(true);
    const yaw = aimYaw,
      F = IKV.f.set(Math.sin(yaw), 0, Math.cos(yaw)),
      Rt = IKV.r.set(-Math.cos(yaw), 0, Math.sin(yaw)); // the monkey's right
    const ws = this.body.getWorldScale(IKV.s).x,
      gs = H.scale * ws;
    // the butt in the right shoulder pocket; the grip ahead of it by the stock's reach, below it by the bore height
    const sh = this.arms[1].getWorldPosition(IKV.a);
    const grip = IKV.g
      .copy(sh)
      .addScaledVector(F, L.butt * ws + H.reach * gs)
      .addScaledVector(UP, -(L.drop * ws + H.bore * gs))
      .addScaledVector(Rt, -L.inward * ws);
    ik(
      this.arms[1],
      this.arms[3],
      this.tips[1],
      grip,
      IKV.p.copy(Rt).multiplyScalar(L.elbowOut).addScaledVector(UP, -L.elbowDown),
      w,
    );
    // the off hand: the support point on the gun (the gun is levelled along the aim at the grip by core/raid.ts);
    // mid-reload it drops to the magazine well under the receiver and comes back
    const sup = IKV.t.copy(H.support).multiplyScalar(gs).applyAxisAngle(UP, yaw).add(grip);
    if (reload >= 0) {
      const k = Math.sin(Math.PI * clamp(reload / 0.85, 0, 1));
      sup.lerp(
        IKV.a
          .copy(grip)
          .addScaledVector(F, 0.12 * ws)
          .addScaledVector(UP, -0.18 * ws),
        k,
      );
    }
    ik(
      this.arms[0],
      this.arms[2],
      this.tips[0],
      sup,
      IKV.p.copy(Rt).multiplyScalar(-L.elbowOut).addScaledVector(UP, -L.elbowDown),
      w,
    );
  }
}

/** two-bone IK in world space: turns `upper` and `fore` so that `tip` (the hand socket, rigid with the forearm here)
 *  reaches `target` (clamped to the reach), the elbow bending toward `pole`. Weight w blends from the animated
 *  pose. */
function ik(
  upper: THREE.Bone,
  fore: THREE.Bone,
  tip: THREE.Object3D,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  w: number,
) {
  const A = upper.getWorldPosition(IKV.A),
    E0 = fore.getWorldPosition(IKV.E),
    T0 = tip.getWorldPosition(IKV.T);
  const l1 = A.distanceTo(E0),
    l2 = E0.distanceTo(T0);
  if (l1 < 1e-5 || l2 < 1e-5) return;
  const dir = IKV.d.subVectors(target, A),
    dist = clamp(dir.length(), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  dir.normalize();
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1),
    sinA = Math.sqrt(1 - cosA * cosA);
  const perp = IKV.n.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0);
  perp.normalize();
  const E = IKV.e
      .copy(A)
      .addScaledVector(dir, l1 * cosA)
      .addScaledVector(perp, l1 * sinA),
    T = IKV.tt.copy(A).addScaledVector(dir, dist);
  turnTo(upper, IKV.u.subVectors(E0, A).normalize(), IKV.v.subVectors(E, A).normalize(), w);
  const E1 = fore.getWorldPosition(IKV.E),
    T1 = tip.getWorldPosition(IKV.T);
  turnTo(fore, IKV.u.subVectors(T1, E1).normalize(), IKV.v.subVectors(T, E1).normalize(), w);
}

const HQ = { par: new THREE.Quaternion(), root: new THREE.Quaternion(), rel: new THREE.Quaternion() };

export class HeadSteady {
  private sm = new THREE.Quaternion();
  private on = false; // the stabilised head, in the character's frame

  constructor(
    private head: THREE.Bone,
    private body: THREE.Object3D,
  ) {}
  /** Head stabilisation (Moo 2026-11-15: "even walking sideways the head shakes too much, the player would get dizzy").
   *  The head's rotation, measured in the character's own frame, follows its animated target through a low-pass
   *  (time constant ~70 ms): gait jiggle at 3-7 Hz is cut to about a third while looks and aim turns still arrive.
   *  Full-body clips (dash, defeat) and big jumps bypass it so it never lags a deliberate pose. */
  step(fullWeight: number, dt: number, snap: boolean) {
    const head = this.head,
      par = head.parent;
    if (!par) return;
    par.updateWorldMatrix(true, false);
    par.getWorldQuaternion(HQ.par);
    this.body.getWorldQuaternion(HQ.root); // the facing frame (root turns with movement)
    HQ.rel.copy(HQ.root).invert().multiply(HQ.par).multiply(head.quaternion); // target, character frame
    const bypass =
      snap || RIG_TUNE.headSteady <= 0 || !this.on || fullWeight > 0.05 || dt <= 0 || HQ.rel.angleTo(this.sm) > 0.6;
    if (bypass) this.sm.copy(HQ.rel);
    else this.sm.slerp(HQ.rel, 1 - Math.exp(-dt * RIG_TUNE.headSteady));
    this.on = true;
    head.quaternion.copy(HQ.par).invert().multiply(HQ.root).multiply(this.sm); // back to the bone's parent space
  }
}
