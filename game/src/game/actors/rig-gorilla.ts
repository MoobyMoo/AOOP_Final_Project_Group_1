// The gorilla rig (the Foreman and the brutes): his gait, his fume, his clips on the shared CharRig. Split from
// actors/rig.ts (code-health C).
import * as THREE from "three";
import type { RigState, EnemyStyle } from "../contracts";
import { setRegion, shade } from "./charmat";
import { mulberry } from "./look";
import { CLIP_INFO } from "./clipinfo";
import { Model, clamp, smooth } from "./rig-load";
import { CharRig, PA, PC, blend, frac, sample } from "./rig-char";
import { GAIT_LEN, Q, UP, wrap } from "./rig-math";
// ---------------------------------------------------------------- gorilla (brute, the Sleeper)
// Same system: locomotion blend (idle <-> knuckle-walk, stride-matched) + attack layer (hurt) + full-body states.
// windup / slam / charge / stunned / sleep / defeat are full-body: rearing up moves the hips, so the legs must follow.
const G_FULL: Record<string, string> = {
  windup: "windup",
  slam: "slam",
  charge: "charge",
  stunned: "stunned",
  sleep: "sleep",
  defeat: "defeat",
};
/** the foreman's calm and fuming skin tones (GorillaRig.fume); scratch colours keep the blend allocation-free */
const FUME = {
  skin: [new THREE.Color("#38343f"), new THREE.Color("#7a2a26")],
  skin2: [new THREE.Color("#8a8496"), new THREE.Color("#d0645a")],
} as const;
const fumeTmp = new THREE.Color();
function fumeMix(pair: readonly [THREE.Color, THREE.Color], k: number): string {
  return "#" + fumeTmp.copy(pair[0]).lerp(pair[1], k).getHexString();
}
export class GorillaRig extends CharRig {
  private phase = 0;
  private yaw = 0;
  private headB: THREE.Bone;
  private neckB: THREE.Bone;
  constructor(model: Model, style: EnemyStyle) {
    super(model, /^(root|hips|thigh|shin|foot)/);
    const rng = mulberry(style.seed * 7919 + 13),
      boss = style.kind === "sleeper",
      size = (boss ? 1.26 : 1) * (1 + (rng() - 0.5) * (boss ? 0.04 : 0.16));
    this.scale = size;
    this.body.scale.setScalar(size);
    this.bounds = { radius: 0.9 * size, height: 2.9 * size };
    const fur = shade(boss ? "#3d3a4a" : "#4f4a58", (rng() - 0.5) * 0.08),
      p = this.pal;
    setRegion(p, "fur", fur);
    setRegion(p, "fur2", boss ? "#b9b4c4" : shade(fur, 0.08));
    setRegion(p, "skin", shade(fur, -0.07));
    setRegion(p, "skin2", shade(fur, 0.14, 0.8));
    setRegion(p, "vest", "#7a3142");
    setRegion(p, "vest2", "#ecdfc2");
    setRegion(p, "mask", "#7a4ea0");
    this.headB = this.bone("head");
    this.neckB = this.bone("neck");
    this.setParts(boss ? ["body", "face", "vest", "sleepmask", "chain"] : ["body", "face"]);
  }
  /** the Plantation boss (Fable's boss_plates; the boss_helmet stays off so the bare head reads as the crit target, and
   *  the plates are the 30% body mitigation in ai/boss.ts, not extra armor) */
  dressBoss() {
    const size = 1.35;
    this.scale = size;
    this.body.scale.setScalar(size);
    this.bounds = { radius: 0.9 * size, height: 2.9 * size };
    const p = this.pal;
    setRegion(p, "fur", "#454050");
    setRegion(p, "fur2", "#565062");
    setRegion(p, "skin", "#38343f");
    setRegion(p, "skin2", "#8a8496");
    this.setParts(["body", "face", "boss_plates"]);
  }
  /** phase 3 (ai/bossfight.ts platesOff): the armour is gone, the bare body is what you shoot */
  shedPlates() {
    this.setParts(["body", "face"]);
  }
  private fumeK = -1;
  private prevClip: string | null = null;
  /** eyes shut: asleep and dizzy all the way, the KOs as he goes over */
  private eyesShut(clip: string, u: number) {
    if (clip === "sleep" || clip === "stunned") return 1;
    if (clip === "defeat") return smooth(0.4, 0.6, u);
    if (clip === "defeat_boss") return smooth(0.55, 0.81, u);
    return 0;
  }
  /** phase 3 (ai/bossfight.ts): skin flushes toward brick red as he loses his temper */
  fume(k: number) {
    if (Math.abs(k - this.fumeK) < 0.01) return;
    this.fumeK = k;
    setRegion(this.pal, "skin", fumeMix(FUME.skin, k));
    setRegion(this.pal, "skin2", fumeMix(FUME.skin2, k));
  }
  pose(s: RigState) {
    const nb = this.nb,
      dt = this.tick(s),
      snap = dt < 0,
      h = snap ? 0 : Math.min(dt, 1 / 30),
      act = s.action as string,
      fullClip = G_FULL[act];
    this.yaw = snap ? s.moveYaw : this.yaw + wrap(s.moveYaw - this.yaw) * (1 - Math.exp(-dt * 9));
    this.body.rotation.y = this.yaw - this.root.rotation.y;
    const wMove = smooth(0.2, 1.2, s.speed),
      rate = clamp(s.speed / GAIT_LEN.gorillaWalk, 0.5, 2.4);
    this.phase = snap ? s.time * rate : this.phase + dt * rate;
    sample(this.clip("idle"), frac(s.time / 2.6 + this.seed), PA, nb);
    if (wMove > 0.001) {
      sample(this.clip("walk"), frac(this.phase), PC, nb);
      blend(PA, PC, wMove, nb, null);
    }
    this.attack.set(act === "hurt" ? this.clip("hurt") : null, clamp(s.actionT, 0, 1), dt);
    this.attack.apply(nb, this.upper);
    const explicit = s.clip !== undefined;
    if (explicit) this.full.set(s.clip ? this.clip(s.clip) : null, clamp(s.actionT, 0, 1), dt, false, s.blend ?? -1);
    else {
      const loop = act === "charge" || act === "stunned" || act === "sleep";
      const u = loop ? frac(s.time / CLIP_INFO[act].dur + this.seed) : clamp(s.actionT, 0, 1);
      this.full.set(fullClip ? this.clip(fullClip) : null, u, dt, act === "slam");
    }
    this.full.apply(nb, null);
    this.write();
    const look = clamp(wrap(s.faceYaw - this.yaw), -0.7, 0.7) * (1 - this.full.weight);
    if (look !== 0) {
      this.neckB.quaternion.premultiply(Q.setFromAxisAngle(UP, look * 0.4));
      this.headB.quaternion.premultiply(Q.setFromAxisAngle(UP, look * 0.6));
    }
    const pound = explicit
      ? s.clip === "slam" && this.prevClip !== "slam"
      : act === "slam" && s.actionT >= 0.6 && (this.prevAct !== "slam" || this.prevAT < 0.6);
    this.prevClip = explicit ? (s.clip ?? null) : null;
    this.squashStep(s, h, pound);
    const mi = this.mesh.morphTargetInfluences!;
    mi[0] = Math.max(this.blink(s.time), this.eyesShut(explicit ? (s.clip ?? "idle") : act, s.actionT));
    this.flash(s.flash);
  }
}
