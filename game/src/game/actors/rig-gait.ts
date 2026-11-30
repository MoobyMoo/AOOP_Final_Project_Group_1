// A monkey's clip layers below the hand state: the locomotion blend (idle, then walk, run, runBack and the strafes
// blended by the move direction in the facing frame, the cycle rate matched to the stride) and the swim strokes.
// MonkeyRig (actors/rig.ts) owns one. Split from rig.ts's MonkeyRig (code-health D). It allocates nothing.
import type { RigState, SwimStroke } from "../contracts";
import { CLIP_INFO } from "./clipinfo";
import { Model, clamp, smooth } from "./rig-load";
import { PA, PB, PC, blend, frac, sample } from "./rig-char";
import { GAIT_LEN, wrap } from "./rig-math";

/** the swim loops by stroke (contracts.ts SwimStroke), and how fast the swim takes over (per s): in and out of the
 *  water, and from one stroke to the next (about 0.25 s to settle) */
const STROKES = ["swimIdle", "swim", "swimSprint", "swimDrown"] as const;
const STROKE_INDEX: Record<SwimStroke, number> = { idle: 0, swim: 1, sprint: 2, drown: 3 };
const SWIM_BLEND = { water: 6, stroke: 9 };

export class MonkeyGait {
  private wd = new Float32Array(4); // fwd, back, left, right
  private phase = 0;
  private swimK = 0;
  private swimW = new Float32Array(STROKES.length); // the swim's weight, and each stroke's share of it
  /** after locomotion(): how much the body is moving (0-1), and the move direction in the facing frame */
  wMove = 0;
  ca = 0;
  sa = 0;

  constructor(
    private clips: Model["clips"],
    private nb: number,
    private seed: number,
  ) {}

  /** 2D directional blend in the facing frame (body yaw `yaw`), cycle rate matched to the stride; writes PA */
  locomotion(s: RigState, dt: number, snap: boolean, yaw: number) {
    const nb = this.nb;
    const a = wrap(s.moveYaw - yaw),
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
    sample(this.clips.idle, frac(s.time / 2 + this.seed), PA, nb);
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
    this.wMove = wMove;
    this.ca = ca;
    this.sa = sa;
  }

  /** the swim (actors/swim.ts; Fable's four loops in monkey.glb, research/look/boss/clips/swim*.jpg): the whole body
   *  takes the stroke in deep water, authored for the root floating SWIM.float under the surface. The strokes
   *  crossfade by eased weights (like the gait blend), so tapping sprint or stopping never pops; in and out of the
   *  water over about 0.2 s. Returns the swim's weight */
  swim(s: RigState, dt: number, snap: boolean) {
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

  /** add one directional gait to the running blend in PC (weights are normalised as they accumulate) */
  private dir(name: string, w: number, ph: number, acc: number) {
    if (w <= 0.001) return acc;
    if (acc === 0) sample(this.clips[name], ph, PC, this.nb);
    else {
      sample(this.clips[name], ph, PB, this.nb);
      blend(PC, PB, w / (acc + w), this.nb, null);
    }
    return acc + w;
  }
}
