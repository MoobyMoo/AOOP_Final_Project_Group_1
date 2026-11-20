// Which of Fable's clips the foreman's body plays, frame by frame (ai/enemies.ts poses him with it). Pure: it reads the
// brain and the clip lengths, never the world, so npm run test:boss can hold the timings to the fight's.
//
// The rule (lead brief, 2026-11-20): the fight's timings were tuned and gated (skilled clears 56-75 s), so the clips
// play to fit them, never the other way round. Each wind-up clip is stretched or squeezed over the wind-up the brain
// runs (BOSS.swipe.windup etc.). The strike clips (swipe, toss) start a moment before the wind-up ends, so the fist
// crosses his centre line, or the hands let go of the crate, on the frame the hit lands. The tell you react to is the
// wind-up pose; that last tenth of a second only lines the picture up with the damage.
import type { BossAttack } from "./bossdata";
import type { BossBrain, BossState } from "./bossrules";
import { CLIP_INFO, BOSS_BEATS } from "../actors/clipinfo";

/** what his full-body layer plays: a clip at u (0..1) or nothing (the walk and idle blend), and the crossfade into it
 *  (or out of the last one) in seconds */
export type BossClip = { clip: string | null; u: number; blend: number };
export type BossAnim = {
  state: BossState | "";
  attack: BossAttack;
  /** the brain's timer when this state began: elapsed = total - timer */
  total: number;
  from: BossState | "";
  out: BossClip;
  /** he came into this state already down on all fours in the pawing loop (charge_crouch past BOSS_BEATS.crouchLoop),
   *  and the loop's u then: a charge after the phase-3 roar picks the loop up instead of standing up to drop again */
  crouched: boolean;
  pawU: number;
};
type Brain = Pick<BossBrain, "state" | "timer" | "attack" | "phase" | "stunKind">;

/** crossfades (s), holds and the roar's beats. Heavy body: settling back to the walk takes longer than going in */
export const BOSS_ANIM = {
  blend: {
    /** from the walk into a wind-up: short, the wind-up is the tell */
    in: 0.1,
    /** between clips authored to chain (the wind-up's last frame is the strike's first) */
    chain: 0.04,
    /** a finished strike or stun back to the walk */
    out: 0.3,
    /** a long held pose (the roar's arms-wide) back to the walk */
    settle: 0.4,
    /** the charge run out of the crouch */
    burst: 0.08,
    /** an impact (the thunk, a stagger, the KO) */
    impact: 0.06,
  },
  /** a finished strike holds its last pose this long before it settles */
  hold: 0.15,
  /** the roar: phase 2 reaches for the radio at radioAt; the intro and phase 3 let go of the held roar at release */
  roar: { radioAt: 2.4, introRelease: 2.6, rageRelease: 2.8 },
  /** after the phase-3 roar he stays down in the pawing loop while the chase starts the charge (s at most), so the
   *  crouch never flickers through the walk for a frame between the roar and the charge's wind-up */
  pawHold: 0.3,
  /** the pound keeps the old rear (no new clip: ASSETS_NEEDED "slam_windup: existing windup is fine"): windup to
   *  `rear`, reached a little early (`lead`), then slam from `from` to 1 over `time` s of the recovery. Both stay clear
   *  of the old clips' known faults: slam's one-frame hand flip is at u 0.53, before `from` */
  slam: { rear: 0.6, lead: 1.15, time: 0.35, from: 0.6 },
} as const;

/** how far before the hit each strike clip starts, so its contact frame lands on the hit (s) */
export const STRIKE_LEAD = {
  swipe: BOSS_BEATS.swipeContact * CLIP_INFO.swipe.dur,
  toss: BOSS_BEATS.tossRelease * CLIP_INFO.toss.dur,
} as const;
const STRIKE = {
  swipe: { windup: "swipe_windup", strike: "swipe", lead: STRIKE_LEAD.swipe },
  toss: { windup: "toss_windup", strike: "toss", lead: STRIKE_LEAD.toss },
} as const;

export function newBossAnim(): BossAnim {
  return {
    state: "",
    attack: "swipe",
    total: 0,
    from: "",
    out: { clip: null, u: 0, blend: BOSS_ANIM.blend.out },
    crouched: false,
    pawU: BOSS_BEATS.crouchLoop,
  };
}
const dur = (clip: string) => CLIP_INFO[clip].dur;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const frac = (v: number) => v - Math.floor(v);
function set(out: BossClip, clip: string | null, u: number, blend: number) {
  out.clip = clip;
  out.u = clamp01(u);
  out.blend = blend;
  return out;
}

/** this frame's clip for a standing foreman (the KO is bossDownClip). Call once per sim step after stepBoss */
export function bossClip(anim: BossAnim, brain: Brain): BossClip {
  if (brain.state !== anim.state || (brain.state === "windup" && brain.attack !== anim.attack)) {
    anim.from = anim.state;
    anim.state = brain.state;
    anim.attack = brain.attack;
    anim.total = brain.timer;
    anim.crouched = anim.out.clip === "charge_crouch" && anim.out.u >= BOSS_BEATS.crouchLoop;
    anim.pawU = anim.out.u;
  }
  const el = Math.max(0, anim.total - brain.timer);
  const out = anim.out;
  if (brain.state === "windup") return windupClip(out, anim, el);
  if (brain.state === "active") return set(out, "charge", frac(el / dur("charge")), BOSS_ANIM.blend.burst);
  if (brain.state === "recover") return recoverClip(out, anim, el);
  if (brain.state === "stunned") return stunClip(out, brain.stunKind, el);
  if (brain.state === "roar") return roarClip(out, anim, brain.phase, el);
  if (brain.state === "chase" && anim.from === "roar" && anim.crouched && el < BOSS_ANIM.pawHold) {
    return crouchClip(out, anim, el, true, BOSS_ANIM.blend.in);
  }
  return set(out, null, 0, out.clip === null ? out.blend : BOSS_ANIM.blend.out);
}
/** the KO: defeat_boss over its own length, from the moment he drops */
export function bossDownClip(anim: BossAnim, downT: number): BossClip {
  anim.state = "down";
  return set(anim.out, "defeat_boss", downT / dur("defeat_boss"), BOSS_ANIM.blend.impact);
}
/** the walkie-talkie is in his hand: out of the plates until it is tucked back */
export const walkieShown = (c: BossClip) =>
  c.clip === "radio" && c.u >= BOSS_BEATS.radioOut && c.u < BOSS_BEATS.radioIn;
/** the ledger falls out of his plates on the KO */
export const ledgerOut = (c: BossClip) => c.clip === "defeat_boss" && c.u >= BOSS_BEATS.ledgerOut;

function windupClip(out: BossClip, anim: BossAnim, el: number) {
  const attack: BossAttack = anim.attack;
  const total = anim.total;
  if (attack === "swipe" || attack === "toss") return strikeClip(out, attack, total, el);
  if (attack === "slam") {
    const k = Math.min(1, (el / Math.max(0.01, total)) * BOSS_ANIM.slam.lead);
    return set(out, "windup", BOSS_ANIM.slam.rear * k, BOSS_ANIM.blend.in);
  }
  return crouchClip(out, anim, el, anim.crouched, BOSS_ANIM.blend.in);
}
/** the wind-up clip squeezed into the wind-up less the lead, then the strike runs into the hit */
function strikeClip(out: BossClip, attack: "swipe" | "toss", total: number, el: number) {
  const s = STRIKE[attack];
  const cut = Math.max(0.01, total - s.lead);
  if (el < cut) return set(out, s.windup, el / cut, BOSS_ANIM.blend.in);
  return set(out, s.strike, (el - cut) / dur(s.strike), BOSS_ANIM.blend.chain);
}
/** down on all fours at the clip's own speed, then the pawing loop until he goes. `already` down (the phase-3 roar
 *  left him pawing): the loop carries on from anim.pawU with no drop */
function crouchClip(out: BossClip, anim: BossAnim, el: number, already: boolean, blend: number) {
  const len = dur("charge_crouch");
  const loop = 1 - BOSS_BEATS.crouchLoop;
  if (!already && el < len) return set(out, "charge_crouch", el / len, blend);
  const from = already ? (anim.pawU - BOSS_BEATS.crouchLoop) / loop : 0;
  const t = already ? el : el - len;
  const u = BOSS_BEATS.crouchLoop + frac(from + t / (len * loop)) * loop;
  return set(out, "charge_crouch", u, blend);
}
function recoverClip(out: BossClip, anim: BossAnim, el: number) {
  const B = BOSS_ANIM;
  if (anim.from === "active") return heldClip(out, "skid", el, B.blend.burst);
  if (anim.from !== "windup") return set(out, null, 0, B.blend.out);
  if (anim.attack === "swipe" || anim.attack === "toss") {
    const s = STRIKE[anim.attack];
    return heldClip(out, s.strike, el + s.lead, B.blend.chain);
  }
  if (anim.attack === "slam" && el < B.slam.time) {
    return set(out, "slam", B.slam.from + (el / B.slam.time) * (1 - B.slam.from), B.blend.chain);
  }
  return set(out, null, 0, B.blend.out);
}
/** a clip played once from t = 0, held on its last frame for BOSS_ANIM.hold, then let go to the walk */
function heldClip(out: BossClip, clip: string, t: number, blend: number) {
  const len = dur(clip);
  if (t < len + BOSS_ANIM.hold) return set(out, clip, t / len, blend);
  return set(out, null, 0, BOSS_ANIM.blend.out);
}
/** a charge into something solid: the recoil, then the dizzy loop at its own speed; a poise break: the stagger */
function stunClip(out: BossClip, kind: Brain["stunKind"], el: number) {
  if (kind === "stagger") return set(out, "stagger", el / dur("stagger"), BOSS_ANIM.blend.impact);
  const thunk = dur("stun_thunk");
  if (el < thunk) return set(out, "stun_thunk", el / thunk, BOSS_ANIM.blend.impact);
  return set(out, "stunned", frac((el - thunk) / dur("stunned")), BOSS_ANIM.blend.chain);
}
/** the intro and the phase changes: the roar, held; phase 2 then calls his Hired Guns on the radio; phase 3 drops to
 *  all fours and paws the ground to the end of the window, the charge it opens with on its way (it stood idle ~3.7 s
 *  after the drum burst, Fable's wiring review 2026-11-20) */
function roarClip(out: BossClip, anim: BossAnim, phase: number, el: number) {
  const R = BOSS_ANIM.roar;
  const roar = dur("roar");
  if (phase === 2 && el >= R.radioAt) {
    const t = el - R.radioAt;
    if (t < dur("radio")) return set(out, "radio", t / dur("radio"), BOSS_ANIM.blend.out);
    return set(out, null, 0, BOSS_ANIM.blend.out);
  }
  const release = phase === 1 ? R.introRelease : phase === 3 ? R.rageRelease : R.radioAt;
  if (el < release) return set(out, "roar", el / roar, BOSS_ANIM.blend.in);
  if (phase === 3) return crouchClip(out, anim, el - release, false, BOSS_ANIM.blend.settle);
  return set(out, null, 0, BOSS_ANIM.blend.settle);
}

