// How a monkey holds a gun, procedural on top of the clips: the ready hold (two hands on a long gun, the gun on the
// aim), the carry (the gun across the chest, muzzle up, while sprinting, dashing or busy) and a reload's cant.
// MonkeyRig (actors/rig.ts) owns one GunHold. It allocates nothing. Duckov's version and the frames behind these
// poses: research/look/gun_hold/DUCKOV_HANDLING.md.
import * as THREE from "three";
import type { RigState } from "../contracts";
import { clamp, smooth } from "./rig-load";
import { Q, UP } from "./rig-math";

/** THE READY HOLD of a long gun (armed "long"). Two-bone IK puts the right hand on the grip, the gun level along the
 *  aim, and the left hand on the gun: at its support point under the fore-end when the arm reaches that far, else as
 *  far up the fore-end as it does reach (`foreMin`: no nearer the grip than this share of the way), the palm
 *  `cradle` under it and to its own side, the elbow out (`offElbowOut`). The chest blades
 *  `blade` rad so the left shoulder comes forward, as a shooter stands, which is also what brings the fore-end within
 *  the left arm's reach.
 *  Where the gun sits is squeezed between two measurements. tools/gunclip.mjs (Moo 2026-11-21: guns must not pass
 *  through the monkey): a monkey's chest is as deep as a stock is long, so the stock cannot sit in the shoulder; it
 *  runs past the right ribs, under the arm. tools/gunhold.mjs (Moo 2026-11-28: he held every long gun in one hand,
 *  out at his side like a cane): at `inward` -0.30 the fore-end was 0.3 to 0.67 u beyond the left hand in every
 *  state. So the gun rides as near the ribs as the clip check allows (nearer, the kick of a shot puts the stock in
 *  the hip), and the off arm, 0.56 u long, makes up the last of the distance by growing up to `stretch` times its
 *  size, which a cartoon arm can do unnoticed. In body units: shoulder + fwd x butt, down x drop, towards the chest
 *  x inward. */
export const LONG_HOLD = {
  butt: -0.3,
  drop: 0.12,
  inward: -0.25,
  blade: 0.75,
  elbowOut: -0.6,
  elbowDown: 1,
  offElbowOut: 0.8,
  cradle: 0.035,
  foreMin: 0.25,
  stretch: 1.2,
};
/** PISTOL HOLD: the "aim" clip brings a pistol up beside the cheek, and a monkey's head is wide enough that the gun's
 *  rear sat inside it (tools/gunclip.mjs). Both hands move together from where the clip puts them, by this much in
 *  body units: forward along the aim, down, and out to the gun side. `carry` is the same for the carry: the two hands
 *  drawn back to the chest, the muzzle up. The holds are reachable from ?dev as window.__ui.PISTOL_HOLD, LONG_HOLD
 *  and CARRY, to try values against tools/gunclip.mjs. */
export const PISTOL_HOLD = { fwd: 0.2, drop: 0.24, out: 0.12, carry: { fwd: 0.26, drop: 0.2, out: 0.12 } };
/** THE CARRY: where the gun goes when it is out but cannot be on the aim (sprinting, searching a crate, healing, the
 *  moment after a swap). Duckov carries the gun muzzle-up beside the head while its duck runs and drops the aim sync
 *  (DUCKOV_HANDLING.md "run"). A monkey's head is wider than its shoulders and hangs over its chest, so muzzle-up
 *  beside it is inside it (tools/gunclip.mjs: up to 0.23 u deep); ours is port arms, as upright as the head allows:
 *  both hands on a long gun, the grip in front of the right hip, the barrel up and across the chest.
 *  - `at`: the grip from the chest joint, in body units (forward, to the right, up).
 *  - `aim`, `pistolAim`: the barrel's direction in the body's frame.
 *  - `dash`: the same for a dash, when the body pitches forward over where port arms would be: the gun trails low at
 *    the right hip, in the gun hand alone.
 *  - `swing`: how far forward the grip bows out on its way between the aim, the carry and the dash's trail, so the
 *    stock goes round the belly and not through it.
 *  - `rateIn`, `rateOut`: how fast the gun leaves the aim and comes back, per second.
 *  - `reload`: a long gun's cant mid-reload, the muzzle swung across toward the off hand and lifted (rad), so a
 *    reload reads from the camera; that way round the stock swings out from the ribs, not into them. */
export const CARRY = {
  at: { fwd: 0.44, right: 0.14, up: -0.14 },
  aim: { right: -0.75, up: 0.28, fwd: 0.55 },
  pistolAim: { right: 0.05, up: 0.6, fwd: 0.8 },
  dash: { at: { fwd: 0.15, right: 0.42, up: -0.25 }, aim: { right: 0.1, up: -0.25, fwd: 0.95 } },
  swing: 0.22,
  rateIn: 11,
  rateOut: 18,
  reload: { turn: 0.45, lift: 0.06 },
};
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
  gq: new THREE.Quaternion(),
};
const IKM = new THREE.Matrix4();
/** a gun's own right (its barrel is +z, its top +y) */
const XR = new THREE.Vector3(1, 0, 0);
/** rotate a bone in world space so its direction `from` becomes `to` (weighted), then refresh its subtree's matrices */
function turnTo(b: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, w: number) {
  IKV.q.setFromUnitVectors(from, to);
  if (w < 1) IKV.q.slerp(IKV.pq.identity(), 1 - w);
  b.parent!.getWorldQuaternion(IKV.pq);
  b.getWorldQuaternion(IKV.wq);
  b.quaternion.copy(IKV.pq.invert().multiply(IKV.wq.premultiply(IKV.q)));
  b.updateMatrixWorld(true);
}

export class GunHold {
  /** 0..1: how far the gun is off the aim (the carry, a reload's cant). The sim reads the muzzle only at 0. */
  offAim = 0;
  private carryK = 0;
  private dashK = 0;
  private cantK = 0;
  private wellK = 0;
  /** how much of the carry's turn the gun takes this frame, and the carried gun's own orientation in the world */
  private turnK = 0;
  private carryQ = new THREE.Quaternion();
  /** where the grip would be with the gun on the aim, in the world: what a shot fired out of a carry starts from
   *  (core/raid-render.ts). Only kept up while offAim is above 0. */
  readyGrip = new THREE.Vector3();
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
  /** ease toward the carry (or back to the aim) and work out the carried gun's orientation. carry/dash: what the
   *  game asks for; long: a long gun is held; reload: a long gun's reload progress 0-1 or -1; bodyYaw: where the
   *  body faces; w: the hold's weight */
  step(
    carry: boolean,
    dash: boolean,
    long: boolean,
    reload: number,
    bodyYaw: number,
    w: number,
    dt: number,
    snap: boolean,
  ) {
    this.arms[0].scale.setScalar(1); // last frame's stretch
    const C = CARRY,
      to = carry || dash ? 1 : 0,
      ease = (from: number, goal: number, rate: number) =>
        snap ? goal : from + (goal - from) * (1 - Math.exp(-dt * rate));
    this.carryK = ease(this.carryK, to, to ? C.rateIn : C.rateOut);
    if (this.carryK < 1e-3 && !to) this.carryK = 0;
    this.dashK = long ? ease(this.dashK, dash ? 1 : 0, dash ? 25 : C.rateIn) : 0;
    // the cant keeps the gun model's own reload tilt company (combat/gunmodels.ts pose: in by 0.2, out from 0.75),
    // because that tilt dips the stock and the cant is what swings it clear of the hip; the off hand is at the
    // magazine well a little inside those times
    this.cantK = long && reload >= 0 ? smooth(0, 0.2, reload) * (1 - smooth(0.75, 1, reload)) : 0;
    this.wellK = long && reload >= 0 ? smooth(0, 0.14, reload) * (1 - smooth(0.7, 0.95, reload)) : 0;
    this.turnK = this.carryK * w;
    this.offAim = Math.max(this.turnK, this.cantK * w);
    if (this.turnK <= 0) return;
    // the barrel's direction in the body's frame, then the gun's frame around it (its top as near up as it gets)
    const a = long ? C.aim : C.pistolAim,
      d = C.dash.aim,
      k = this.dashK,
      z = IKV.d
        .set(-(a.right + (d.right - a.right) * k), a.up + (d.up - a.up) * k, a.fwd + (d.fwd - a.fwd) * k)
        .normalize(),
      x = IKV.n.crossVectors(UP, z).normalize(),
      y = IKV.e.crossVectors(z, x);
    this.carryQ.setFromRotationMatrix(IKM.makeBasis(x, y, z)).premultiply(Q.setFromAxisAngle(UP, bodyYaw));
  }
  /** the held gun's orientation in the world: level along aimYaw, turned to the carry and canted by a reload as far
   *  as each is on. With neither, exactly the level gun the game has always had. */
  aimGun(out: THREE.Quaternion, aimYaw: number) {
    out.setFromAxisAngle(UP, aimYaw);
    if (this.turnK > 0) out.slerp(this.carryQ, this.turnK);
    if (this.cantK > 0) {
      const R = CARRY.reload;
      out.multiply(Q.setFromAxisAngle(UP, R.turn * this.cantK)).multiply(Q.setFromAxisAngle(XR, -R.lift * this.cantK));
    }
    return out;
  }
  /** move both hands of the pistol hold by PISTOL_HOLD (toward its carry as far as the carry is on), keeping the grip
   *  they have on each other (w: the weight) */
  pistol(aimYaw: number, w: number) {
    const P = PISTOL_HOLD,
      k = this.carryK,
      fwd = P.fwd + (P.carry.fwd - P.fwd) * k,
      drop = P.drop + (P.carry.drop - P.drop) * k,
      out = P.out + (P.carry.out - P.out) * k;
    if (!fwd && !drop && !out) return;
    this.root.updateMatrixWorld(true);
    const ws = this.body.getWorldScale(IKV.s).x,
      Rt = IKV.r.set(-Math.cos(aimYaw), 0, Math.sin(aimYaw)), // the monkey's right
      move = IKV.f
        .set(Math.sin(aimYaw), 0, Math.cos(aimYaw))
        .multiplyScalar(fwd * ws)
        .addScaledVector(UP, -drop * ws)
        .addScaledVector(Rt, out * ws);
    if (this.offAim > 0)
      this.tips[1]
        .getWorldPosition(this.readyGrip)
        .addScaledVector(IKV.a.set(Math.sin(aimYaw), 0, Math.cos(aimYaw)), P.fwd * ws)
        .addScaledVector(UP, -P.drop * ws)
        .addScaledVector(Rt, P.out * ws);
    if (this.offAim > 0) this.withinReach(this.arms[1].getWorldPosition(IKV.u));
    for (const side of [1, 0]) {
      const target = this.tips[side].getWorldPosition(IKV.g).add(move),
        pole = IKV.p.copy(Rt).multiplyScalar(side ? LONG_HOLD.elbowOut : -LONG_HOLD.elbowOut);
      ik(this.arms[side], this.arms[side + 2], this.tips[side], target, pole.addScaledVector(UP, -1), w);
    }
  }
  /** a long gun: blade the chest, then IK the right hand to the grip and the left to the fore-end (aimYaw: the gun
   *  arm's yaw; bodyYaw: where the body faces; w: the hold's weight; kickBack: how far a shot has the gun back in the
   *  hand right now, which the off hand rides). step() comes first. */
  apply(s: RigState, aimYaw: number, bodyYaw: number, w: number, kickBack: number) {
    const H = s.hold!,
      L = LONG_HOLD,
      C = CARRY,
      ck = this.carryK,
      blade = L.blade * w * (1 - ck);
    this.chest.quaternion.premultiply(Q.setFromAxisAngle(UP, -blade)); // left shoulder forward
    this.neck.quaternion.premultiply(Q.setFromAxisAngle(UP, blade)); // the head keeps looking down the aim
    this.root.updateMatrixWorld(true);
    const F = IKV.f.set(Math.sin(aimYaw), 0, Math.cos(aimYaw)),
      Rt = IKV.r.set(-Math.cos(aimYaw), 0, Math.sin(aimYaw)); // the monkey's right
    const ws = this.body.getWorldScale(IKV.s).x,
      gs = H.scale * ws;
    // ready: the butt behind the right shoulder; the grip ahead of it by the stock's reach, below it by the bore height
    const sh = this.arms[1].getWorldPosition(IKV.v),
      grip = IKV.g
        .copy(sh)
        .addScaledVector(F, L.butt * ws + H.reach * gs)
        .addScaledVector(UP, -(L.drop * ws + H.bore * gs))
        .addScaledVector(Rt, -L.inward * ws);
    // the same grip from where the shoulder is when the chest is fully bladed, which a carry undoes
    const pivot = this.chest.getWorldPosition(IKV.a);
    this.readyGrip
      .copy(grip)
      .sub(sh)
      .add(
        IKV.u
          .copy(sh)
          .sub(pivot)
          .applyAxisAngle(UP, -L.blade * w * ck)
          .add(pivot),
      );
    this.withinReach(IKV.u);
    if (ck > 0) {
      const dk = this.dashK,
        a = C.at,
        d = C.dash.at,
        at = this.chest
          .getWorldPosition(IKV.a)
          .addScaledVector(IKV.u.set(Math.sin(bodyYaw), 0, Math.cos(bodyYaw)), (a.fwd + (d.fwd - a.fwd) * dk) * ws)
          .addScaledVector(
            IKV.v.set(-Math.cos(bodyYaw), 0, Math.sin(bodyYaw)),
            (a.right + (d.right - a.right) * dk) * ws,
          )
          .addScaledVector(UP, (a.up + (d.up - a.up) * dk) * ws);
      grip.lerp(at, ck).addScaledVector(IKV.u, C.swing * 4 * Math.max(ck * (1 - ck), ck * dk * (1 - dk)) * ws);
    }
    ik(
      this.arms[1],
      this.arms[3],
      this.tips[1],
      grip,
      IKV.p.copy(Rt).multiplyScalar(L.elbowOut).addScaledVector(UP, -L.elbowDown),
      w,
    );
    // the off hand on the gun as it is turned: the support point, or as far up the fore-end as the arm reaches;
    // mid-reload it drops to the magazine well under the receiver and comes back
    const gq = this.aimGun(IKV.gq, aimYaw),
      sup = this.foreEnd(IKV.t.copy(H.support).multiplyScalar(gs).applyQuaternion(gq), grip);
    // the palm cradles the fore-end from below and from its own side, and rides the gun back on a shot
    sup.add(IKV.u.set(L.cradle * ws, -L.cradle * ws, -kickBack * ws).applyQuaternion(gq));
    if (this.wellK > 0)
      sup.lerp(
        IKV.a
          .set(0, -0.18 * ws, 0.12 * ws)
          .applyQuaternion(gq)
          .add(grip),
        this.wellK,
      );
    ik(
      this.arms[0],
      this.arms[2],
      this.tips[0],
      sup,
      // its elbow out to its own side: bent in under the gun, the forearm lay along the fore-end and in it
      IKV.p.copy(Rt).multiplyScalar(-L.offElbowOut).addScaledVector(UP, -L.elbowDown),
      w * (1 - this.dashK), // through a dash the off arm is the dash clip's
      L.stretch,
    );
  }
  /** pull `readyGrip` in to what the gun arm reaches from `shoulder`, as the IK would: the aimed grip is where the
   *  hand gets to, not where it is sent */
  private withinReach(shoulder: THREE.Vector3) {
    const elbow = this.arms[3].getWorldPosition(IKV.E),
      reach =
        this.arms[1].getWorldPosition(IKV.A).distanceTo(elbow) + elbow.distanceTo(this.tips[1].getWorldPosition(IKV.T)),
      to = IKV.tt.copy(this.readyGrip).sub(shoulder),
      far = to.length();
    if (far > reach) this.readyGrip.copy(shoulder).addScaledVector(to, reach / far);
  }
  /** the off hand's place: `along` is the support point from the grip (world). Pulled back toward the grip, no
   *  further than LONG_HOLD.foreMin of the way, until the left arm reaches it, so the hand is on the gun and not in
   *  the air short of it. Returns the place in the world, in `along`. */
  private foreEnd(along: THREE.Vector3, grip: THREE.Vector3) {
    const sh = this.arms[0].getWorldPosition(IKV.A),
      reach =
        (sh.distanceTo(this.arms[2].getWorldPosition(IKV.E)) + IKV.E.distanceTo(this.tips[0].getWorldPosition(IKV.T))) *
        0.98 *
        LONG_HOLD.stretch;
    let k = 1;
    for (; k > LONG_HOLD.foreMin; k -= 0.05)
      if (IKV.tt.copy(along).multiplyScalar(k).add(grip).distanceTo(sh) <= reach) break;
    return along.multiplyScalar(Math.max(k, LONG_HOLD.foreMin)).add(grip);
  }
}

/** two-bone IK in world space: turns `upper` and `fore` so that `tip` (the hand socket, rigid with the forearm here)
 *  reaches `target` (clamped to the reach), the elbow bending toward `pole`. Weight w blends from the animated
 *  pose. stretch: the arm may grow to this many times its size to reach (1 = never). */
function ik(
  upper: THREE.Bone,
  fore: THREE.Bone,
  tip: THREE.Object3D,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  w: number,
  stretch = 1,
) {
  const A = upper.getWorldPosition(IKV.A),
    dir = IKV.d.subVectors(target, A),
    far = dir.length();
  const E0 = fore.getWorldPosition(IKV.E);
  let l1 = A.distanceTo(E0),
    l2 = E0.distanceTo(tip.getWorldPosition(IKV.T));
  if (l1 < 1e-5 || l2 < 1e-5) return;
  if (stretch > 1 && far > l1 + l2) {
    const grow = 1 + (Math.min(stretch, far / (l1 + l2) + 0.01) - 1) * w;
    upper.scale.setScalar(grow);
    upper.updateMatrixWorld(true);
    fore.getWorldPosition(E0);
    l1 *= grow;
    l2 *= grow;
  }
  const dist = clamp(far, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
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
