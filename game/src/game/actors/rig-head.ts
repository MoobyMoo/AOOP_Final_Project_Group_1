// A monkey's head steadying, procedural on top of the clips. MonkeyRig (actors/rig.ts) owns one. It allocates nothing.
import * as THREE from "three";
import { RIG_TUNE } from "./rig-tune";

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
