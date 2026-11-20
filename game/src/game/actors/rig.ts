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
import { tuneObject } from "../core/tune";
import * as THREE from "three";
import type { Rig, RigState, RigAction, MonkeyLook, EnemyStyle, Gear, WearSlot, SwimStroke } from "../contracts";
import { setRegion, shade, regionDefault, STATIC_PALETTE, REGIONS, type Region } from "./charmat";
import { preloadWearables, instWearable, wearable, hasWearable, baseId, instDur, WEAR_ZONES } from "./wearables";
import { monkeyEnemy, DEFAULT_LOOK, lookExt, type MonkeyEnemySpec } from "./look";
import { EQUIP, enemyGear, visualGear } from "../loot/equipment";
import { CLIP_INFO } from "./clipinfo";
import { Model, ST, armorPart, clamp, loadModel, smooth } from "./rig-load";
import { CharRig, Layer, PA, PB, PC, Spring, blend, frac, sample, spring } from "./rig-char";
import { GorillaRig } from "./rig-gorilla";
import { GAIT_LEN, Q, UP, XA, ZA, wrap } from "./rig-math";

/** actions the rigs can play beyond the contract's RigAction (report: contracts.ts lacks these) */
export type RigActionX = RigAction | "use" | "cheer";
export { CLIP_INFO };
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
const SLOTS = ["head", "face", "body", "back", "ears"] as const;
/** palette regions the body itself uses; every other region in a monkey's palette belongs to its body armour */
const BODY_REGS = new Set<Region>([
  "fur",
  "face",
  "suit",
  "pants",
  "tie",
  "feet",
  "shirt",
  "dark",
  "white",
  "pupil",
  "gold",
  "mouth",
  "tongue",
  "suit2",
  "stripeA",
  "stripeB",
  "sole",
  "fur2",
  "ear",
  "square",
]);
const ARMOR_REGS = REGIONS.map((r, i) => (BODY_REGS.has(r) ? -1 : i)).filter((i) => i >= 0);
/** broken gear (durability 0): its colours go dull and dark */
function dull(pal: Float32Array, i: number) {
  const o = i * 3,
    l = pal[o] * 0.3 + pal[o + 1] * 0.5 + pal[o + 2] * 0.2;
  pal[o] = (pal[o] * 0.4 + l * 0.6) * 0.5;
  pal[o + 1] = (pal[o + 1] * 0.4 + l * 0.6) * 0.5;
  pal[o + 2] = (pal[o + 2] * 0.4 + l * 0.6) * 0.5;
}
const HQ = { par: new THREE.Quaternion(), root: new THREE.Quaternion(), rel: new THREE.Quaternion() };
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

// ---------------------------------------------------------------- monkey (player, wild, bandit)
const M_ATTACK: Record<string, string> = { fire: "fire", melee: "melee", throw: "throw", hurt: "hurt", use: "use" };
const M_FULL: Record<string, string> = { roll: "roll", defeat: "defeat", cheer: "cheer" };
/** look tuning the game may change: headUp = how far monkeys lift their chin toward the top-down camera (rad);
 *  aimRate = how fast the gun arm turns toward faceYaw (rad/s, 360 deg/s like Duckov's right-hand sync) */
/** LONG-GUN HOLD (armed "long"; Fable 2026-11-15: stocks reach ~0.7 u behind the grip, so the one-handed pistol pose
 *  put the butt inside the body). Procedural on top of the "aim" layer: two-bone IK puts the right hand on the grip
 *  with the butt in the pocket of the right shoulder (shoulder + fwd x butt, down x drop), the gun level along the aim,
 *  and the left hand on the gun's support point (under the fore-end; clamped to the arm's reach). The chest blades
 *  `blade` rad so the left shoulder comes forward, as a shooter stands. Mid-reload the left hand goes to the well. */
const LONG_HOLD = { butt: 0.02, drop: 0.06, inward: 0.05, blade: 0.42, elbowOut: 0.6, elbowDown: 1 };
export const RIG_TUNE = {
  headUp: 0.24,
  aimRate: Math.PI * 2,
  headSteady: 14,
  kickBack: 0.1,
  kickPitch: 0.3,
  kickOut: 0.035,
  kickRecover: 9,
  kickChest: 0.05,
}; // headSteady: head low-pass rate /s (0 = off)
tuneObject(
  "rig",
  RIG_TUNE,
  {
    headUp: { min: 0, max: 0.8, step: 0.01, label: "chin up (rad)" },
    aimRate: { min: 0.5, max: 30, step: 0.1, label: "aim turn rate (rad/s)" },
    headSteady: { min: 0, max: 60, step: 0.5, label: "head steady low-pass /s (0 = off)" },
    kickBack: { min: 0, max: 0.4, step: 0.005, label: "gun kick back (u)" },
    kickPitch: { min: 0, max: 1.2, step: 0.01, label: "gun kick pitch (rad)" },
    kickOut: { min: 0.005, max: 0.2, step: 0.005, label: "kick out time (s)" },
    kickRecover: { min: 1, max: 40, step: 0.5, label: "kick recover rate /s" },
    kickChest: { min: 0, max: 0.3, step: 0.005, label: "kick into chest (rad)" },
  },
  { note: "procedural rig (actors/rig.ts)" },
);
const TW_MAX = 1.3; // the gun arm can lead or trail the body by up to ~75 deg

/** the swim loops by stroke (contracts.ts SwimStroke), and how fast the swim takes over (per s): in and out of the
 *  water, and from one stroke to the next (about 0.25 s to settle) */
const STROKES = ["swimIdle", "swim", "swimSprint", "swimDrown"] as const;
const STROKE_INDEX: Record<SwimStroke, number> = { idle: 0, swim: 1, sprint: 2, drown: 3 };
const SWIM_BLEND = { water: 6, stroke: 9 };
/** how far a pack moves out when body armour is worn under it (fractions added to the back socket's x / z scale) */
const ARMOR_FIT = { x: 0.1, z: 0.09 };
class MonkeyRig extends CharRig {
  private look: MonkeyLook = DEFAULT_LOOK;
  private spec: MonkeyEnemySpec | null;
  private gear: Gear = { head: null, face: null, body: null, back: null, ears: null };
  private gearObj: Record<WearSlot, THREE.Object3D | null> = {
    head: null,
    face: null,
    body: null,
    back: null,
    ears: null,
  };
  private hand = new Layer(0.12, 0.14);
  private aimMask: Float32Array;
  private aimK = 0;
  private yaw = 0;
  private aimYaw = 0;
  private phase = 0;
  private wd = new Float32Array(4); // fwd, back, left, right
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
  private curl = 0;
  private build = 0;
  private hipsI: number;
  private hipsY = 0;
  private armored = false;
  private tSway: Spring = { x: 0, v: 0 };
  private tSway2: Spring = { x: 0, v: 0 };
  private tLift: Spring = { x: 0, v: 0 };
  private ear: Spring = { x: 0, v: 0 };
  private arms: THREE.Bone[];
  private dashK = 0; // upperarm L/R, forearm L/R; dash pose weight
  private swimK = 0;
  private swimW = new Float32Array(STROKES.length); // the swim's weight, and each stroke's share of it
  private tips: THREE.Object3D[] = [];
  private longK = 0; // the hand sockets (IK end points) L, R; long-gun hold weight
  private headSm = new THREE.Quaternion();
  private headSmOn = false; // the stabilised head, in the character's frame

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
    this.tips = [this.bone("sk_hand_L"), this.bone("sk_hand_R")];
    this.spec = "kind" in style ? monkeyEnemy(style) : null;
    this.scale = this.spec?.scale ?? 1;
    this.body.scale.setScalar(this.scale);
    this.bounds = { radius: 0.45 * this.scale, height: 2.0 * this.scale };
    this.setLook(this.spec ? this.spec.look : (style as MonkeyLook));
    if (this.spec) {
      const es = style as EnemyStyle;
      this.setGear(visualGear(enemyGear(es.seed, es.kind))); // what it wears is what it drops (loot/equipment.ts)
      if (this.spec.hand) {
        this.handProp = instWearable(this.spec.hand, this.matsFor("prop"));
        this.bone("sk_hand_R").add(this.handProp);
      }
    } else {
      this.briefcase = instWearable("prop_briefcase", this.matsFor("prop"));
      this.briefcase.visible = false;
      this.bone("sk_hand_R").add(this.briefcase);
    }
  }
  /** head, face, back and ears pieces are rigid meshes on sockets; body armour is skinned into the mesh (refresh) */
  private attach(slot: WearSlot, inst: string | null) {
    this.gearObj[slot]?.removeFromParent();
    this.gearObj[slot] = null;
    const id = baseId(inst);
    if (!id || slot === "body") return;
    // headsets: the band goes over the bare head, or round the back of it ("<id>_nb") when a hat is in the way
    const mesh = slot === "ears" && this.gear.head && hasWearable(id + "_nb") ? id + "_nb" : id;
    const o = instWearable(mesh, this.matsFor(slot));
    o.name = id;
    this.sockets[slot].add(o);
    this.gearObj[slot] = o;
  }
  /** gear colours. Socket pieces have a palette copy per slot; body armour uses the non-body regions of the rig's own
   *  palette. The creator's tints (LookExt.gear[slot].main / .accent) recolour a piece's zones only when the piece is
   *  one of the player's own bound pieces (EQUIP[id].bound: bowler, shades, satchel); found gear keeps the colours it
   *  was made with. A broken piece (durability 0) goes dull and dark. */
  private gearColors() {
    const g = lookExt(this.look).gear;
    for (const slot of SLOTS) {
      const inst = this.gear[slot],
        id = baseId(inst),
        body = slot === "body";
      if (!id && !body) continue;
      const pal = body ? this.pal : this.matsFor(slot).pal,
        z = id ? WEAR_ZONES[id] : undefined,
        c = !this.spec && id && EQUIP[id]?.bound ? g?.[slot] : undefined;
      if (body)
        for (const i of ARMOR_REGS) {
          pal[i * 3] = STATIC_PALETTE[i * 3];
          pal[i * 3 + 1] = STATIC_PALETTE[i * 3 + 1];
          pal[i * 3 + 2] = STATIC_PALETTE[i * 3 + 2];
        }
      else pal.set(STATIC_PALETTE);
      if (z && c?.main) setRegion(pal, z.main, c.main);
      if (z?.accent && c?.accent) setRegion(pal, z.accent, c.accent);
      if (id === "prop_bandana" && this.spec?.bandana) setRegion(pal, "red", this.spec.bandana);
      if (id && instDur(inst) <= 0) {
        if (body) for (const i of ARMOR_REGS) dull(pal, i);
        else for (let i = 0; i < REGIONS.length; i++) dull(pal, i);
      }
    }
  }
  /** part list from the look + what the gear hides or adds */
  private refresh() {
    const l = this.look,
      x = lookExt(l),
      suit = !this.spec,
      jacket = x.jacket ?? "two";
    let noEars = false,
      noBrows = false,
      noTie = false;
    for (const slot of SLOTS) {
      const w = wearable(this.gear[slot]);
      if (w) {
        noEars ||= !!w.hidesEars;
        noBrows ||= !!w.hidesBrows;
        noTie ||= !!w.hidesTie;
      }
    }
    const parts = [
      "head",
      this.spec ? "torso_" + this.spec.torso : jacket === "vest" ? "torso_vest" : "torso_suit",
      "hands",
      "tail",
      "feet_" + l.feet.style,
      "eyes_" + l.eyes.style,
      "lids_" + l.eyes.style,
      "mouth_" + l.mouth,
    ];
    if (!noEars) parts.push("ears_" + l.ears.style);
    if (l.brows.style !== "none" && !noBrows) parts.push("brows_" + l.brows.style);
    if (suit) {
      parts.push("front_" + jacket);
      if (l.tie.style !== "none" && !noTie) parts.push("tie_" + l.tie.style);
      if (x.pocketSquare && jacket !== "vest" && !noTie) parts.push("square");
    }
    if (this.spec?.tuft) parts.push("tuft");
    const armor = this.gear.body ? armorPart(this.model, baseId(this.gear.body)!) : null;
    if (armor) parts.push(armor);
    this.armored = !!armor;
    this.setParts(parts);
    this.fitBack();
    this.gearColors();
  }
  /** packs and their straps follow the belly, and sit out over body armour */
  private fitBack() {
    const a = this.armored ? 1 : 0;
    this.sockets.back.scale.set(
      (1 + 0.18 * this.build) * (1 + ARMOR_FIT.x * a),
      1,
      (1 + 0.2 * this.build) * (1 + ARMOR_FIT.z * a),
    );
  }
  setLook(look: MonkeyLook) {
    this.look = look;
    const p = this.pal,
      x = lookExt(look),
      c = x.colors ?? {};
    setRegion(p, "fur", look.fur);
    setRegion(p, "fur2", shade(look.fur, -0.1));
    setRegion(p, "face", look.face);
    setRegion(p, "ear", c.innerEar ?? new THREE.Color(look.fur).lerp(new THREE.Color(look.face), 0.5));
    setRegion(p, "pupil", c.eyes ?? regionDefault("pupil"));
    setRegion(p, "shirt", c.shirt ?? regionDefault("shirt"));
    setRegion(p, "dark", c.brows ?? regionDefault("dark"));
    setRegion(p, "gold", c.buttons ?? regionDefault("gold"));
    setRegion(p, "square", c.square ?? regionDefault("square"));
    setRegion(p, "suit", look.suit);
    setRegion(p, "suit2", shade(look.suit, -0.055, 1.05));
    setRegion(p, "pants", look.pants);
    setRegion(p, "tie", look.tie.color);
    setRegion(p, "feet", look.feet.color);
    setRegion(p, "sole", shade(look.feet.color, -0.22));
    this.head.scale.setScalar(1 + look.headSize);
    this.earL.scale.setScalar(look.ears.size);
    this.earR.scale.setScalar(look.ears.size);
    this.curl = (look.tail.curl - 0.3) * 0.62;
    this.build = clamp(this.spec ? this.spec.build : (x.build ?? 0), -1, 1);
    this.refresh();
  }
  /** Wear this gear. Slots hold equipment instances ("id" or "id#durability"); durability 0 shows the piece broken.
   *  An unknown id or one with no mesh (the suit: it is the body) shows nothing. An enemy rig starts in
   *  enemyGear(seed, kind); on it a null slot keeps the kind's own prop (the bandit's bandana and sack). */
  setGear(gear: Gear) {
    const prev = this.gear,
      sp = this.spec;
    const next: Gear = sp
      ? {
          head: gear.head ?? sp.head,
          face: gear.face ?? sp.face,
          body: gear.body ?? sp.body,
          back: gear.back ?? sp.back,
          ears: gear.ears ?? sp.ears,
        }
      : { ...gear };
    this.gear = next;
    for (const slot of SLOTS) {
      if (slot === "body") continue;
      const id = baseId(next[slot]);
      if (id !== baseId(prev[slot]) || (id && !this.gearObj[slot]) || (slot === "ears" && !next.head !== !prev.head))
        this.attach(slot, next[slot]);
    }
    this.refresh();
  }
  knockOff(slot: WearSlot): THREE.Object3D | null {
    let o = this.gearObj[slot];
    if (slot === "body" && this.armored) {
      o = instWearable(baseId(this.gear.body)!, this.matsFor("body"));
      this.sockets.body.add(o);
    } // a rigid copy leaves; the skinned one goes
    if (!o) return null;
    o.updateWorldMatrix(true, false);
    if (this.root.parent) this.root.parent.attach(o);
    else o.removeFromParent();
    this.gearObj[slot] = null;
    this.gear = { ...this.gear, [slot]: null };
    this.refresh();
    return o;
  }
  /** the swim (actors/swim.ts; Fable's four loops in monkey.glb, research/look/boss/clips/swim*.jpg): the whole body
   *  takes the stroke in deep water, authored for the root floating SWIM.float under the surface. The strokes
   *  crossfade by eased weights (like the gait blend), so tapping sprint or stopping never pops; in and out of the
   *  water over about 0.2 s. Returns the swim's weight */
  private swimLayer(s: RigState, dt: number, snap: boolean) {
    const sw = clamp(s.swim ?? 0, 0, 1);
    this.swimK = snap ? sw : this.swimK + (sw - this.swimK) * (1 - Math.exp(-dt * SWIM_BLEND.water));
    if (this.swimK <= 0.002) return 0;
    const want = STROKE_INDEX[s.stroke ?? "swim"];
    const k = snap ? 1 : 1 - Math.exp(-dt * SWIM_BLEND.stroke);
    let acc = 0;
    for (let i = 0; i < STROKES.length; i++) {
      this.swimW[i] += ((i === want ? 1 : 0) - this.swimW[i]) * k;
      acc = this.dir(STROKES[i], this.swimW[i], frac(s.time / CLIP_INFO[STROKES[i]].dur + this.seed), acc);
    }
    if (acc > 0) blend(PA, PC, this.swimK, this.nb, null);
    return this.swimK;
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
    const a = wrap(s.moveYaw - this.yaw),
      ca = Math.cos(a),
      sa = Math.sin(a),
      nrm = 1 / (Math.abs(ca) + Math.abs(sa)),
      k = snap ? 1 : 1 - Math.exp(-dt * 12),
      wd = this.wd;
    wd[0] += (Math.max(0, ca) * nrm - wd[0]) * k;
    wd[1] += (Math.max(0, -ca) * nrm - wd[1]) * k;
    wd[2] += (Math.max(0, sa) * nrm - wd[2]) * k;
    wd[3] += (Math.max(0, -sa) * nrm - wd[3]) * k;
    const wMove = smooth(0.15, 1.0, s.speed),
      runMix = smooth(1.6, 3.4, s.speed);
    const stride =
      wd[0] * (GAIT_LEN.walk + (GAIT_LEN.run - GAIT_LEN.walk) * runMix) +
      wd[1] * GAIT_LEN.runBack +
      (wd[2] + wd[3]) * GAIT_LEN.strafe;
    const rate = clamp(s.speed / Math.max(0.3, stride), 0.8, 3.6);
    this.phase = snap ? s.time * rate : this.phase + dt * rate;
    sample(this.clip("idle"), frac(s.time / 2 + this.seed), PA, nb);
    if (wMove > 0.001) {
      const ph = frac(this.phase);
      let acc = 0;
      acc = this.dir("run", wd[0] * runMix, ph, acc);
      acc = this.dir("walk", wd[0] * (1 - runMix), ph, acc);
      acc = this.dir("runBack", wd[1], ph, acc);
      acc = this.dir("strafeL", wd[2], ph, acc);
      acc = this.dir("strafeR", wd[3], ph, acc);
      if (acc > 0) blend(PA, PC, wMove, nb, null);
    }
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
    const swimK = this.swimLayer(s, dt, snap);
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
      t.quaternion.multiply(Q.setFromAxisAngle(XA, (i > 0 ? this.curl : 0) + this.tLift.x * (far ? 0.55 : 0.3) * free));
    }
    const ew = this.gearObj.ears ? 0 : this.ear.x; // a headset pins the ears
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
    this.stabiliseHead(dt, snap);
    this.longK = snap ? (long ? 1 : 0) : this.longK + ((long ? 1 : 0) - this.longK) * (1 - Math.exp(-dt * 14));
    if (this.longK > 0.002 && s.hold)
      this.longHold(s, act === "reload" ? clamp(s.actionT, 0, 1) : -1, this.longK * free);
    // recoil: fast out, slower recover (Duckov: back 20/s, recover 8/s); moves the gun socket, a little of it reaches
    // the chest
    const hr = this.sockets.handR,
      ft = act === "fire" ? s.actionT * CLIP_INFO.fire.dur : -1,
      T = RIG_TUNE,
      kick = ft < 0 ? 0 : ft < T.kickOut ? ft / T.kickOut : Math.exp(-(ft - T.kickOut) * T.kickRecover);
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
      l = this.look,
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
    mi[3] = this.build;
    this.flash(s.flash);
  }
  /** the long-gun hold (LONG_HOLD): blade the chest, then IK the right hand to the grip and the left to the support */
  private longHold(s: RigState, reload: number, w: number) {
    const H = s.hold!,
      L = LONG_HOLD;
    this.chest.quaternion.premultiply(Q.setFromAxisAngle(UP, -L.blade * w)); // left shoulder forward
    this.neck.quaternion.premultiply(Q.setFromAxisAngle(UP, L.blade * w)); // the head keeps looking down the aim
    this.root.updateMatrixWorld(true);
    const yaw = this.aimYaw,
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
    this.ik(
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
    this.ik(
      this.arms[0],
      this.arms[2],
      this.tips[0],
      sup,
      IKV.p.copy(Rt).multiplyScalar(-L.elbowOut).addScaledVector(UP, -L.elbowDown),
      w,
    );
  }
  /** two-bone IK in world space: turns `upper` and `fore` so that `tip` (the hand socket, rigid with the forearm here)
   *  reaches `target` (clamped to the reach), the elbow bending toward `pole`. Weight w blends from the animated
   *  pose. */
  private ik(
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
  /** add one directional gait to the running blend in PC (weights are normalised as they accumulate) */
  private dir(name: string, w: number, ph: number, acc: number) {
    if (w <= 0.001) return acc;
    if (acc === 0) sample(this.clip(name), ph, PC, this.nb);
    else {
      sample(this.clip(name), ph, PB, this.nb);
      blend(PC, PB, w / (acc + w), this.nb, null);
    }
    return acc + w;
  }
  /** Head stabilisation (Moo 2026-11-15: "even walking sideways the head shakes too much, the player would get dizzy").
   *  The head's rotation, measured in the character's own frame, follows its animated target through a low-pass
   *  (time constant ~70 ms): gait jiggle at 3-7 Hz is cut to about a third while looks and aim turns still arrive.
   *  Full-body clips (dash, defeat) and big jumps bypass it so it never lags a deliberate pose. */
  private stabiliseHead(dt: number, snap: boolean) {
    const head = this.head,
      par = head.parent;
    if (!par) return;
    par.updateWorldMatrix(true, false);
    par.getWorldQuaternion(HQ.par);
    this.body.getWorldQuaternion(HQ.root); // the facing frame (root turns with movement)
    HQ.rel.copy(HQ.root).invert().multiply(HQ.par).multiply(head.quaternion); // target, character frame
    const bypass =
      snap ||
      RIG_TUNE.headSteady <= 0 ||
      !this.headSmOn ||
      this.full.weight > 0.05 ||
      dt <= 0 ||
      HQ.rel.angleTo(this.headSm) > 0.6;
    if (bypass) this.headSm.copy(HQ.rel);
    else this.headSm.slerp(HQ.rel, 1 - Math.exp(-dt * RIG_TUNE.headSteady));
    this.headSmOn = true;
    head.quaternion.copy(HQ.par).invert().multiply(HQ.root).multiply(this.headSm); // back to the bone's parent space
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
