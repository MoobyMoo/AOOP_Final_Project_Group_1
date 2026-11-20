// The shared rig machinery: a clip player with blend layers (Layer), springs for ears and tails, and CharRig, the base
// the monkey and the gorilla build on. Split from actors/rig.ts (code-health C).
import * as THREE from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import type { Rig, RigState } from "../contracts";
import { charMaterial, newPalette, STATIC_PALETTE } from "./charmat";
import { Clip, MORPHS, Model, ST, clamp, merge } from "./rig-load";

const EARS_SOCKET = new THREE.Vector3(0, 0.385, -0.035);
// ---------------------------------------------------------------- pose maths (module scratch: pose() is synchronous)
export const PA = new Float32Array(64 * ST),
  PB = new Float32Array(64 * ST),
  PC = new Float32Array(64 * ST);
export const frac = (x: number) => x - Math.floor(x);
export function sample(c: Clip, u: number, out: Float32Array, nb: number) {
  const f = clamp(u, 0, 1) * (c.frames - 1),
    i0 = Math.min(Math.floor(f), c.frames - 2),
    a = f - i0,
    n = nb * ST,
    o0 = i0 * n,
    o1 = o0 + n,
    d = c.data;
  for (let b = 0; b < n; b += ST) {
    out[b] = d[o0 + b] + (d[o1 + b] - d[o0 + b]) * a;
    out[b + 1] = d[o0 + b + 1] + (d[o1 + b + 1] - d[o0 + b + 1]) * a;
    out[b + 2] = d[o0 + b + 2] + (d[o1 + b + 2] - d[o0 + b + 2]) * a;
    const s =
        d[o0 + b + 3] * d[o1 + b + 3] +
          d[o0 + b + 4] * d[o1 + b + 4] +
          d[o0 + b + 5] * d[o1 + b + 5] +
          d[o0 + b + 6] * d[o1 + b + 6] <
        0
          ? -a
          : a,
      r = 1 - a;
    out[b + 3] = d[o0 + b + 3] * r + d[o1 + b + 3] * s;
    out[b + 4] = d[o0 + b + 4] * r + d[o1 + b + 4] * s;
    out[b + 5] = d[o0 + b + 5] * r + d[o1 + b + 5] * s;
    out[b + 6] = d[o0 + b + 6] * r + d[o1 + b + 6] * s;
  }
}
/** dst = lerp(dst, src, w * mask[b]) for every bone; mask values: upper weight per bone, lowerW scales the rest */
export function blend(
  dst: Float32Array,
  src: Float32Array,
  w: number,
  nb: number,
  mask: Float32Array | null,
  lowerW = 1,
) {
  for (let b = 0; b < nb; b++) {
    const k = mask ? w * (mask[b] + (1 - mask[b]) * lowerW) : w;
    if (k <= 0.0005) continue;
    const o = b * ST,
      r = 1 - k;
    dst[o] = dst[o] * r + src[o] * k;
    dst[o + 1] = dst[o + 1] * r + src[o + 1] * k;
    dst[o + 2] = dst[o + 2] * r + src[o + 2] * k;
    const s =
      dst[o + 3] * src[o + 3] + dst[o + 4] * src[o + 4] + dst[o + 5] * src[o + 5] + dst[o + 6] * src[o + 6] < 0
        ? -k
        : k;
    dst[o + 3] = dst[o + 3] * r + src[o + 3] * s;
    dst[o + 4] = dst[o + 4] * r + src[o + 4] * s;
    dst[o + 5] = dst[o + 5] * r + src[o + 5] * s;
    dst[o + 6] = dst[o + 6] * r + src[o + 6] * s;
  }
}
let rigCount = 0;
export type Spring = { x: number; v: number };
/** damped spring step (semi-implicit Euler); w = angular frequency, z = damping ratio */
export function spring(s: Spring, target: number, w: number, z: number, h: number) {
  s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * h;
  s.x += s.v * h;
}
/** one animation layer: the current clip fades in, the clip it replaced fades out, weights ease and never pop */
export class Layer {
  private cur: Clip | null = null;
  private curU = 0;
  private curW = 0;
  private prv: Clip | null = null;
  private prvU = 0;
  private prvW = 0;
  private rateIn: number;
  private rateOut: number;
  constructor(
    private tin: number,
    private tout: number,
  ) {
    this.rateIn = 1 / tin;
    this.rateOut = 1 / tout;
  }
  /** dt < 0 = snap (first frame or a clock jump). fade (s), when given, is this change's crossfade both ways
   *  (ai/bossanim.ts picks one per transition); otherwise the layer's own in and out times */
  set(clip: Clip | null, u: number, dt: number, snapIn = false, fade = -1) {
    if (clip !== this.cur) {
      if (this.cur && this.curW > 0.01 && dt >= 0) {
        this.prv = this.cur;
        this.prvU = this.curU;
        this.prvW = this.curW;
      }
      this.cur = clip;
      this.curW = dt < 0 || snapIn ? 1 : 0;
      this.rateIn = 1 / Math.max(1e-3, fade >= 0 ? fade : this.tin);
      this.rateOut = 1 / Math.max(1e-3, fade >= 0 ? fade : this.tout);
    }
    if (clip) {
      this.curU = u;
      this.curW = dt < 0 ? 1 : Math.min(1, this.curW + dt * this.rateIn);
    }
    this.prvW = dt < 0 ? 0 : Math.max(0, this.prvW - dt * this.rateOut);
    if (this.prvW <= 0) this.prv = null;
  }
  get weight() {
    return Math.min(1, (this.cur ? this.curW : 0) + (this.prv ? this.prvW : 0));
  }
  /** blend over the pose in PA; mask = per-bone weight (null = every bone) */
  apply(nb: number, mask: Float32Array | null) {
    if (this.prv) {
      sample(this.prv, this.prvU, PB, nb);
      blend(PA, PB, this.prvW, nb, mask, 0);
    }
    if (this.cur) {
      sample(this.cur, this.curU, PB, nb);
      blend(PA, PB, this.curW, nb, mask, 0);
    }
  }
}
export type GearMats = { pal: Float32Array; matte: THREE.MeshStandardMaterial; gloss: THREE.MeshStandardMaterial };
export abstract class CharRig implements Rig {
  root = new THREE.Group();
  /** inner group: turns to the facing and carries the seeded size + squash, so gameplay owns root entirely */
  body = new THREE.Group();
  /** the contract's four sockets plus face, body (the chest joint) and ears (between the ears, on the head bone) */
  sockets: Rig["sockets"] & { face: THREE.Object3D; body: THREE.Object3D; ears: THREE.Object3D };
  bounds = { radius: 0.45, height: 2 };
  protected bones: THREE.Bone[];
  protected nb: number;
  protected mesh: THREE.SkinnedMesh;
  protected pal = newPalette();
  protected mat: THREE.MeshStandardMaterial;
  protected gm: Record<string, GearMats> = {};
  protected upper: Float32Array; // 1 = spine and up, 0 = hips/legs
  protected t0 = NaN;
  protected seed: number;
  protected scale = 1;
  protected attack = new Layer(0.08, 0.12);
  protected full = new Layer(0.06, 0.12);
  protected squash: Spring = { x: 0, v: 0 };
  protected prevAct = "";
  protected prevAT = 0;
  protected prevFlash = 0;
  protected faceSock: THREE.Object3D;

  constructor(
    protected model: Model,
    lower: RegExp,
  ) {
    const arm = cloneSkinned(model.tmpl),
      byName: Record<string, THREE.Bone> = {};
    arm.traverse((o) => {
      if ((o as THREE.Bone).isBone) byName[o.name] = o as THREE.Bone;
    });
    this.bones = model.names.map((n) => byName[n]);
    this.nb = this.bones.length;
    this.mat = charMaterial(this.pal);
    this.mesh = new THREE.SkinnedMesh(merge(model, []), this.mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.morphTargetInfluences = MORPHS.map(() => 0);
    this.mesh.userData.rigBody = true; // actors/dash.ts copies this mesh's pose for the dash afterimages
    arm.add(this.mesh);
    this.mesh.bind(new THREE.Skeleton(this.bones, model.inverses), model.bind);
    this.mesh.boundingSphere = this.mesh.geometry.boundingSphere!;
    this.mesh.boundingBox = this.mesh.geometry.boundingBox!;
    this.body.add(arm);
    this.root.add(this.body);
    this.upper = new Float32Array(this.nb);
    model.names.forEach((n, i) => {
      this.upper[i] = lower.test(n) ? 0 : 1;
    });
    const sock = (bone: string, name: string) => {
      const o = new THREE.Object3D();
      o.name = name;
      this.bone(bone).add(o);
      return o;
    };
    this.faceSock = sock("sk_face", "face");
    this.sockets = {
      handR: sock("sk_hand_R", "handR"),
      handL: sock("sk_hand_L", "handL"),
      back: sock("sk_back", "back"),
      head: sock("sk_head", "head"),
      face: this.faceSock,
      body: sock("chest", "body"),
      ears: sock("head", "ears"),
    };
    this.sockets.ears.position.copy(EARS_SOCKET);
    this.seed = frac(++rigCount * 0.6180339887);
  }
  protected bone(n: string) {
    return this.bones[this.model.bi[n]];
  }
  protected clip(n: string) {
    return this.model.clips[n];
  }
  /** per-instance gear materials for one slot (own palette copy, so gear can be recoloured and flashed per rig) */
  protected matsFor(key: string): GearMats {
    return (this.gm[key] ??= (() => {
      const pal = STATIC_PALETTE.slice();
      return { pal, matte: charMaterial(pal), gloss: charMaterial(pal, true) };
    })());
  }
  protected setParts(names: string[]) {
    const g = merge(this.model, names);
    if (this.mesh.geometry !== g) this.mesh.geometry = g;
  }
  /** delta of the gameplay clock since the last pose(); -1 on a jump (first call, scrub, pause): fades snap */
  protected tick(s: RigState) {
    const dt = s.time - this.t0;
    this.t0 = s.time;
    return dt >= 0 && dt < 0.25 ? dt : -1;
  }
  protected write() {
    for (let b = 0, o = 0; b < this.nb; b++, o += ST) {
      const bn = this.bones[b];
      bn.position.set(PA[o], PA[o + 1], PA[o + 2]);
      bn.quaternion.set(PA[o + 3], PA[o + 4], PA[o + 5], PA[o + 6]).normalize();
    }
  }
  /** squash and stretch: a spring kicked by landings and hits, applied to the body scale */
  protected squashStep(s: RigState, h: number, land: boolean) {
    const hit =
      (s.flash > 0 && this.prevFlash <= 0) ||
      (s.action === "hurt" && (this.prevAct !== "hurt" || s.actionT < this.prevAT - 0.2));
    if (h > 0) {
      if (land) this.squash.v += 3.4;
      if (hit) this.squash.v += 2.2;
      spring(this.squash, 0, 24, 0.33, h);
    } else {
      this.squash.x = 0;
      this.squash.v = 0;
    }
    const q = clamp(this.squash.x, -0.14, 0.24);
    this.body.scale.set(this.scale * (1 + q * 0.5), this.scale * (1 - q), this.scale * (1 + q * 0.5));
    this.prevAct = s.action;
    this.prevAT = s.actionT;
    this.prevFlash = s.flash;
  }
  protected flash(v: number) {
    // 0.85 then 0.45 still read near-white on the brute (F1); 0.85 blew out into a flat cream blob through bloom (G1
    // council bug 4); keep form shading
    const e = v > 0 ? Math.min(1, v) * 0.3 : 0;
    this.mat.emissiveIntensity = e;
    for (const k in this.gm) {
      this.gm[k].matte.emissiveIntensity = e;
      this.gm[k].gloss.emissiveIntensity = e;
    }
  }
  /** blink pulse from the gameplay clock (every ~3.3 s, offset per instance) */
  protected blink(time: number) {
    const p = frac(time / 3.3 + this.seed) * 3.3;
    return p < 0.16 ? Math.sin((p / 0.16) * Math.PI) : 0;
  }
  abstract pose(s: RigState): void;
  dispose() {
    this.root.removeFromParent();
    this.mat.dispose();
    for (const k in this.gm) {
      this.gm[k].matte.dispose();
      this.gm[k].gloss.dispose();
    }
    this.mesh.skeleton.dispose();
  }
}
