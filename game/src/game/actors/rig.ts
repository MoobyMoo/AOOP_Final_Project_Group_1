// Rig v2: characters built in Blender (tools/blender/*.py -> public/models/*.glb) and posed here.
// Armature, zones and part names are documented in tools/blender/README.md (keep them stable: other meshes get
// rigged to this skeleton).
//
// - preloadCharacters() loads the GLBs once; createRig() is synchronous after that.
// - Every character is ONE skinned mesh: the chosen part meshes (ears, eyes, torso, suit front...) are merged per
//   part combination and cached, so instances with the same parts share geometry. Colour comes from a per-instance
//   palette material (charmat.ts): a Look change is a uniform write plus bone/morph values.
// - Clips are pre-sampled at 30 fps into flat tables shared by all instances. pose() keeps no clock of its own:
//   clip times come from state.time / state.actionT, and fades, springs and the stride phase advance by the delta
//   of state.time between calls. It allocates nothing.
//
// Animation system (our build of the mechanism Duckov's CharacterAnimationControl uses: blend tree + hand state +
// attack layer + dash state + procedural aim/recoil):
//   1 locomotion   idle <-> 2D directional blend of walk/run (forward), runBack, strafeL, strafeR. Inputs: speed and
//                  the move direction in the facing frame (moveYaw - body yaw). The body faces faceYaw. The cycle
//                  rate is speed / stride length of the blend (GAIT_LEN), so planted feet do not slide.
//   2 hand state   by RigState.armed: none | pistol ("aim": right hand out, two-hand hold) | briefcase ("carry");
//                  during action "reload" the layer plays the reload clip instead (gun drops, left-hand mag swap).
//   3 attack       fire / melee / throw / hurt / use on the spine and up, ramped in 0.08 s and out 0.12 s; the legs
//                  keep the locomotion blend.
//   4 full body    roll (dash), defeat, cheer override everything for their duration (actionT).
//   5 procedural   gun-arm aim toward faceYaw at 360 deg/s, recoil kick, head look, chin-up, blink, brow expression,
//                  tail and ear springs driven by the body's own motion, squash on roll landings and hits, hurt flash.
import * as THREE from "three";
import type { Rig, RigState, RigAction, MonkeyLook, EnemyStyle, Gear, WearSlot } from "../contracts";
import { preloadWearables, instWearable } from "./wearables";
import { monkeyEnemy } from "./look";
import { enemyGear, visualGear } from "../loot/equipment";
import { CLIP_INFO } from "./clipinfo";
import { Model, ST, clamp, loadModel, smooth } from "./rig-load";
import { CharRig, Layer, PA, Spring, frac, spring } from "./rig-char";
import { GorillaRig } from "./rig-gorilla";
import { Q, UP, XA, ZA, wrap } from "./rig-math";
import { MonkeyWear } from "./rig-wear";
import { MonkeyGait } from "./rig-gait";
import { GunHold } from "./rig-hold";
import { HeadSteady } from "./rig-head";
import { KICK_PLAIN, RIG_TUNE } from "./rig-tune";

/** actions the rigs can play beyond the contract's RigAction (report: contracts.ts lacks these) */
export type RigActionX = RigAction | "use" | "cheer";
export { CLIP_INFO, RIG_TUNE };
const MODELS: { monkey?: Model; gorilla?: Model } = {};
let loading: Promise<void> | null = null;

/** load every character asset once. Await this at boot, before the first createRig(). */
export function preloadCharacters(base = `${import.meta.env.BASE_URL}models/`): Promise<void> {
  loading ??= Promise.all([
    loadModel(base + "monkey.glb", 2.6).then((m) => {
      MODELS.monkey = m;
    }),
    loadModel(base + "gorilla.glb", 4.2).then((m) => {
      MODELS.gorilla = m;
    }),
    preloadWearables(base + "wearables.glb"),
  ]).then(() => undefined);
  return loading;
}
// ---------------------------------------------------------------- monkey (player, wild, bandit)
const M_ATTACK: Record<string, string> = { fire: "fire", melee: "melee", throw: "throw", hurt: "hurt", use: "use" };
const M_FULL: Record<string, string> = { roll: "roll", defeat: "defeat", cheer: "cheer" };
const TW_MAX = 1.3; // the gun arm can lead or trail the body by up to ~75 deg

class MonkeyRig extends CharRig {
  private wear: MonkeyWear;
  private gait: MonkeyGait;
  private hold: GunHold;
  private steady: HeadSteady;
  private hand = new Layer(0.12, 0.14);
  private aimMask: Float32Array;
  private aimK = 0;
  private yaw = 0;
  private aimYaw = 0;
  private briefcase: THREE.Object3D | null = null;
  private handProp: THREE.Object3D | null = null;
  private propBack = 0;
  private spine: THREE.Bone;
  private chest: THREE.Bone;
  private neck: THREE.Bone;
  private head: THREE.Bone;
  private earL: THREE.Bone;
  private earR: THREE.Bone;
  private tail: THREE.Bone[];
  private hipsI: number;
  private hipsY = 0;
  private tSway: Spring = { x: 0, v: 0 };
  private tSway2: Spring = { x: 0, v: 0 };
  private tLift: Spring = { x: 0, v: 0 };
  private ear: Spring = { x: 0, v: 0 };
  private arms: THREE.Bone[]; // upperarm L/R, forearm L/R
  private dashK = 0; // dash pose weight
  private longK = 0; // long-gun hold weight
  constructor(model: Model, style: MonkeyLook | EnemyStyle) {
    super(model, /^(root|hips|thigh|shin|foot)/);
    this.aimMask = new Float32Array(this.nb);
    model.names.forEach((n, i) => {
      this.aimMask[i] = /^(chest|shoulder|upperarm|forearm|hand|thumb|sk_hand)/.test(n) ? 1 : n === "spine" ? 0.6 : 0;
    });
    this.spine = this.bone("spine");
    this.chest = this.bone("chest");
    this.neck = this.bone("neck");
    this.head = this.bone("head");
    this.earL = this.bone("ear_L");
    this.earR = this.bone("ear_R");
    this.tail = [1, 2, 3, 4, 5].map((i) => this.bone("tail" + i));
    this.hipsI = model.bi.hips;
    this.arms = ["upperarm_L", "upperarm_R", "forearm_L", "forearm_R"].map((n) => this.bone(n));
    const tips = [this.bone("sk_hand_L"), this.bone("sk_hand_R")]; // the hand sockets (IK end points) L, R
    const spec = "kind" in style ? monkeyEnemy(style) : null;
    this.wear = new MonkeyWear(
      {
        pal: this.pal,
        sockets: this.sockets,
        model,
        root: this.root,
        head: this.head,
        earL: this.earL,
        earR: this.earR,
        matsFor: (key) => this.matsFor(key),
        setParts: (names) => this.setParts(names),
      },
      spec,
    );
    this.gait = new MonkeyGait(model.clips, this.nb, this.seed);
    this.hold = new GunHold(this.root, this.body, this.chest, this.neck, this.arms, tips);
    this.steady = new HeadSteady(this.head, this.body);
    this.scale = spec?.scale ?? 1;
    this.body.scale.setScalar(this.scale);
    this.bounds = { radius: 0.45 * this.scale, height: 2.0 * this.scale };
    this.setLook(spec ? spec.look : (style as MonkeyLook));
    if (spec) {
      const es = style as EnemyStyle;
      this.setGear(visualGear(enemyGear(es.seed, es.kind))); // what it wears is what it drops (loot/equipment.ts)
      if (spec.hand) {
        this.handProp = instWearable(spec.hand, this.matsFor("prop"));
        this.bone("sk_hand_R").add(this.handProp);
      }
    } else {
      this.briefcase = instWearable("prop_briefcase", this.matsFor("prop"));
      this.briefcase.visible = false;
      this.bone("sk_hand_R").add(this.briefcase);
    }
  }
  setLook(look: MonkeyLook) {
    this.wear.setLook(look);
  }
  /** Wear this gear (MonkeyWear.setGear: slots hold equipment instances, "id" or "id#durability") */
  setGear(gear: Gear) {
    this.wear.setGear(gear);
  }
  knockOff(slot: WearSlot): THREE.Object3D | null {
    return this.wear.knockOff(slot);
  }
  aimGun(out: THREE.Quaternion, aimYaw: number) {
    return this.hold.aimGun(out, aimYaw);
  }
  get offAim() {
    return this.hold.offAim;
  }
  get readyGrip() {
    return this.hold.readyGrip;
  }
  pose(s: RigState) {
    const nb = this.nb,
      dt = this.tick(s),
      snap = dt < 0,
      h = snap ? 0 : Math.min(dt, 1 / 30),
      act = s.action as string;
    // the dash (action "roll", G1.5 row 14): plays a "dash" clip when monkey.glb has one, else a procedural ninja lean
    // over the run cycle (below). The old front-flip "roll" clip is no longer used.
    const dashing = act === "roll",
      dashClip = dashing && this.model.clips.dash ? "dash" : undefined;
    // in deep water the stroke owns the body: no upper-body flinch over it (the flash and the squash still show)
    const fullClip = dashing ? dashClip : M_FULL[act],
      atkClip = (s.swim ?? 0) > 0 ? undefined : M_ATTACK[act];
    // ---- facing: the body faces faceYaw (eased); the gun arm chases it at aimRate so it never snaps
    let yawRate = 0;
    if (snap) {
      this.yaw = s.faceYaw;
      this.aimYaw = s.faceYaw;
    } else {
      const prev = this.yaw,
        st = RIG_TUNE.aimRate * dt;
      this.yaw += wrap(s.faceYaw - this.yaw) * (1 - Math.exp(-dt * (fullClip || dashing ? 26 : 13)));
      this.aimYaw += clamp(wrap(s.faceYaw - this.aimYaw), -st, st);
      yawRate = dt > 0 ? wrap(this.yaw - prev) / dt : 0;
    }
    this.body.rotation.y = this.yaw - this.root.rotation.y;
    // ---- locomotion: 2D directional blend in the facing frame, cycle rate matched to the stride
    const gait = this.gait;
    gait.locomotion(s, dt, snap, this.yaw);
    const ca = gait.ca,
      sa = gait.sa,
      wMove = gait.wMove;
    const hipsY = PA[this.hipsI * ST + 1],
      vy = h > 0 ? (hipsY - this.hipsY) / h : 0;
    this.hipsY = hipsY;
    // ---- hand state: what is held decides the arm pose; a reload takes the layer over
    const long = s.armed === "long" && !!s.hold;
    this.hand.set(
      act === "reload" && !long
        ? this.clip("reload")
        : s.armed === "pistol" || long
          ? this.clip("aim")
          : s.armed === "briefcase"
            ? this.clip("carry")
            : null,
      act === "reload" ? clamp(s.actionT, 0, 1) : 0,
      dt,
    );
    this.hand.apply(nb, this.aimMask);
    const swimK = gait.swim(s, dt, snap);
    // ---- attack layer (spine and up) and the full-body state (roll, defeat)
    this.attack.set(atkClip ? this.clip(atkClip) : null, clamp(s.actionT, 0, 1), dt);
    this.attack.apply(nb, this.upper);
    this.full.set(
      fullClip ? this.clip(fullClip) : null,
      act === "cheer" ? frac(s.time / CLIP_INFO.cheer.dur + this.seed) : clamp(s.actionT, 0, 1),
      dt,
      dashing,
    );
    this.full.apply(nb, null);
    this.write();
    // ---- procedural: gun-arm aim, head look, chin up, tail, ears, recoil
    const free = 1 - this.full.weight;
    this.aimK +=
      ((s.armed === "pistol" || s.armed === "long" ? 1 : 0) - this.aimK) * (snap ? 1 : 1 - Math.exp(-dt * 10));
    const twist = clamp(wrap(this.aimYaw - this.yaw), -TW_MAX, TW_MAX) * this.aimK * free;
    if (twist !== 0) {
      this.spine.quaternion.premultiply(Q.setFromAxisAngle(UP, twist * 0.35));
      this.chest.quaternion.premultiply(Q.setFromAxisAngle(UP, twist * 0.65));
    }
    const look = (clamp(wrap(s.faceYaw - this.yaw), -0.8, 0.8) - twist) * free,
      up = RIG_TUNE.headUp * free * (1 - swimK); // the swim clips carry their own chin-up
    this.neck.quaternion.premultiply(Q.setFromAxisAngle(UP, look * 0.4)).multiply(Q.setFromAxisAngle(XA, -up * 0.4));
    this.head.quaternion.premultiply(Q.setFromAxisAngle(UP, look * 0.6)).multiply(Q.setFromAxisAngle(XA, -up * 0.6));
    // tail: a follow-through chain (two springs in series) dragged by turning, side-stepping and the hop; ears wobble
    if (h > 0) {
      spring(this.tSway, clamp(-yawRate * 0.11 - sa * wMove * 0.22, -0.55, 0.55), 13, 0.42, h);
      spring(this.tSway2, this.tSway.x * 1.5, 9, 0.38, h);
      spring(this.tLift, clamp(-vy * 0.13 - ca * wMove * 0.1, -0.35, 0.35), 15, 0.4, h);
      spring(this.ear, clamp(-vy * 0.22, -0.45, 0.45), 19, 0.3, h);
    } else {
      this.tSway.x =
        this.tSway.v =
        this.tSway2.x =
        this.tSway2.v =
        this.tLift.x =
        this.tLift.v =
        this.ear.x =
        this.ear.v =
          0;
    }
    for (let i = 0; i < 5; i++) {
      const t = this.tail[i],
        far = i >= 2;
      t.quaternion.multiply(Q.setFromAxisAngle(ZA, (far ? this.tSway2.x : this.tSway.x) * 0.4 * free));
      t.quaternion.multiply(
        Q.setFromAxisAngle(XA, (i > 0 ? this.wear.curl : 0) + this.tLift.x * (far ? 0.55 : 0.3) * free),
      );
    }
    const ew = this.wear.gearObj.ears ? 0 : this.ear.x; // a headset pins the ears
    this.earL.quaternion.multiply(Q.setFromAxisAngle(ZA, ew));
    this.earR.quaternion.multiply(Q.setFromAxisAngle(ZA, -ew));
    // procedural dash pose (until the "dash" clip lands): upper body pitched forward over the hips, head kept up to
    // look ahead, both arms swept back (ninja run). In fast (0.04 s), out over 0.12 s into the skid. Positive X tips a
    // bone's +Y toward its +Z (forward).
    this.dashK = snap
      ? dashing && !dashClip
        ? 1
        : 0
      : this.dashK + ((dashing && !dashClip ? 1 : 0) - this.dashK) * (1 - Math.exp(-dt * (dashing ? 25 : 9)));
    if (this.dashK > 0.002) {
      const k = this.dashK;
      this.spine.quaternion.multiply(Q.setFromAxisAngle(XA, 0.42 * k));
      this.chest.quaternion.multiply(Q.setFromAxisAngle(XA, 0.2 * k));
      this.neck.quaternion.multiply(Q.setFromAxisAngle(XA, -0.28 * k));
      this.head.quaternion.multiply(Q.setFromAxisAngle(XA, -0.22 * k));
      this.arms[0].quaternion.multiply(Q.setFromAxisAngle(XA, -1.05 * k));
      this.arms[1].quaternion.multiply(Q.setFromAxisAngle(XA, -0.95 * k));
      this.arms[2].quaternion.multiply(Q.setFromAxisAngle(XA, -0.3 * k));
      this.arms[3].quaternion.multiply(Q.setFromAxisAngle(XA, -0.3 * k));
    }
    this.steady.step(this.full.weight, dt, snap);
    // recoil: fast out, slower recover (Duckov: back 20/s, recover 8/s). The shooter rocks back from the waist by the
    // gun's weight of kick, before the hold, so the arms and the gun go back with the shoulders and the gun stays level
    const ft = act === "fire" ? s.actionT * CLIP_INFO.fire.dur : -1,
      T = RIG_TUNE,
      kick = ft < 0 ? 0 : ft < T.kickOut ? ft / T.kickOut : Math.exp(-(ft - T.kickOut) * T.kickRecover);
    if (kick > 0) this.spine.quaternion.multiply(Q.setFromAxisAngle(XA, -T.kickRock * kick * (s.kick ?? KICK_PLAIN)));
    this.longK = snap ? (long ? 1 : 0) : this.longK + ((long ? 1 : 0) - this.longK) * (1 - Math.exp(-dt * 14));
    // the hold: a dash is a full-body clip that throws both arms back (a long gun went through the head), so the gun
    // is carried through it, as it is whenever the game says the gun is off the aim (RigState.stance)
    const holdW = long ? this.longK * Math.max(free, dashing ? 1 : 0) : this.aimK * free,
      reload = act === "reload" ? clamp(s.actionT, 0, 1) : -1;
    this.hold.step(s.stance === "carry", dashing, long, reload, this.yaw, holdW, dt, snap);
    if (long && holdW > 0.002) this.hold.apply(s, this.aimYaw, this.yaw, holdW, T.kickBack * kick);
    if (s.armed === "pistol" && !long) this.hold.pistol(this.aimYaw, holdW);
    // recoil: the gun socket goes back, a little of it reaches the chest
    const hr = this.sockets.handR;
    hr.position.z = -T.kickBack * kick;
    hr.rotation.x = -T.kickPitch * kick;
    if (kick > 0) this.chest.quaternion.multiply(Q.setFromAxisAngle(XA, -T.kickChest * kick));
    this.squashStep(
      s,
      h,
      (this.prevAct === "roll" && act !== "roll") || (act === "roll" && this.prevAT < 0.86 && s.actionT >= 0.86),
    );
    // ---- props and face
    const brief = s.armed === "briefcase";
    hr.visible = !brief;
    if (this.briefcase) this.briefcase.visible = brief;
    if (this.handProp) {
      // the boomerang leaves the hand at the release and is back a moment later
      if (act === "throw" && s.actionT >= 0.3) this.propBack = s.time + 0.9;
      this.handProp.visible = !(s.time < this.propBack && s.time > this.propBack - 5);
    }
    const mi = this.mesh.morphTargetInfluences!,
      l = this.wear.look,
      shut = act === "defeat" ? smooth(0.45, 0.6, s.actionT) : act === "hurt" ? 1 - smooth(0.3, 0.6, s.actionT) : 0;
    mi[0] = Math.max(this.blink(s.time), shut);
    mi[1] = (l.eyes.spacing - 1) / 0.15;
    mi[2] = clamp(
      l.brows.tilt +
        (act === "hurt" || act === "defeat"
          ? -1.4
          : act === "melee" || act === "throw"
            ? 0.7
            : act === "fire"
              ? 0.3
              : 0),
      -1.3,
      1.3,
    );
    mi[3] = this.wear.build;
    this.flash(s.flash);
  }
}

export function createRig(plan: "monkey", look: MonkeyLook): Rig;
export function createRig(plan: "monkey" | "gorilla", style: EnemyStyle, gear?: Gear): Rig;
/** gear (monkey enemies only) overrides the loot gear the enemy would wear by default, enemyGear(style.seed,
 *  style.kind). Same as calling rig.setGear(gear) afterwards: null slots keep the kind's own props. */
export function createRig(plan: "monkey" | "gorilla", style: MonkeyLook | EnemyStyle, gear?: Gear): Rig {
  const gorilla = "kind" in style && (style.kind === "brute" || style.kind === "sleeper"),
    model = gorilla ? MODELS.gorilla : MODELS.monkey;
  if (!model) throw new Error("createRig: await preloadCharacters() first");
  void plan;
  if (gorilla) return new GorillaRig(model, style as EnemyStyle);
  const rig = new MonkeyRig(model, style);
  if (gear && "kind" in style) rig.setGear(gear);
  return rig;
}

/** triangles + draw calls (main pass) a rig costs right now, for budgets and the review page */
export function rigStats(rig: Rig) {
  let tris = 0,
    calls = 0;
  rig.root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    calls++;
    tris += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute("position").count) / 3;
  });
  return { tris: Math.round(tris), calls };
}
void ZA;
