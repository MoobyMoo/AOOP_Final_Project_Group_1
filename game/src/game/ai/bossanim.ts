// Which of Fable's clips the foreman's body plays, frame by frame (ai/enemies.ts poses him with it). Pure: it reads the
// brain and the clip lengths, never the world, so npm run test:boss can hold the timings to the fight's.
//
// The rule (lead brief, 2026-11-20): the clips play to fit the fight's timings, never the other way round. A wind-up
// clip is stretched or squeezed over the wind-up the brain runs. A strike clip starts a moment before the wind-up
// ends, so the fist crosses his centre line, the fists meet the ground or the hands let go on the frame the hit lands.
// The tell you react to is the wind-up pose; that last moment only lines the picture up with the damage. The v2 moves
// (research/look/boss/FOREMAN_V2.md) follow the same rule: the forehand, the pound and the leap's landing each run on
// into the recovery, which is where he is open, so the window is on his body (fists stuck, head bowed).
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
    /** the charge run out of the crouch, the leap off the ground */
    burst: 0.08,
    /** an impact (the thunk, a stagger, the KO, the leap's landing) */
    impact: 0.06,
  },
  /** a finished strike holds its last pose this long before it settles */
  hold: 0.15,
  /** the roar: phase 2 reaches for the radio at radioAt; the intro and phase 3 let go of the held roar at release */
  roar: { radioAt: 2.4, introRelease: 2.6, rageRelease: 2.8 },
} as const;

/** how far before the hit each strike clip starts, so its contact frame lands on the hit (s) */
export const STRIKE_LEAD = {
  swipe: BOSS_BEATS.swipeContact * CLIP_INFO.swipe.dur,
  swipe2: BOSS_BEATS.swipe2Contact * CLIP_INFO.swipe2.dur,
  slam: BOSS_BEATS.poundContact * CLIP_INFO.pound.dur,
  toss: BOSS_BEATS.tossRelease * CLIP_INFO.toss.dur,
} as const;
/** the attacks made of a wind-up clip and a strike clip (the forehand has no wind-up clip of its own: it starts from
 *  the backhand's last pose and its own first frames are the wind-up) */
const STRIKE = {
  swipe: { windup: "swipe_windup", strike: "swipe", lead: STRIKE_LEAD.swipe },
  swipe2: { windup: null, strike: "swipe2", lead: STRIKE_LEAD.swipe2 },
  slam: { windup: "pound_windup", strike: "pound", lead: STRIKE_LEAD.slam },
  toss: { windup: "toss_windup", strike: "toss", lead: STRIKE_LEAD.toss },
  drum: { windup: "toss_windup", strike: "toss", lead: STRIKE_LEAD.toss },
} as const;
type Struck = keyof typeof STRIKE;
const struck = (attack: BossAttack): attack is Struck => attack in STRIKE;

export function newBossAnim(): BossAnim {
  return { state: "", attack: "swipe", total: 0, from: "", out: { clip: null, u: 0, blend: BOSS_ANIM.blend.out } };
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
  }
  const el = Math.max(0, anim.total - brain.timer);
  const out = anim.out;
  if (brain.state === "windup") return windupClip(out, anim, el);
  if (brain.state === "active") return activeClip(out, anim.attack, el);
  if (brain.state === "recover") return recoverClip(out, anim, el);
  if (brain.state === "stunned") return stunClip(out, brain.stunKind, el);
  if (brain.state === "roar") return roarClip(out, brain.phase, el);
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
  const attack = anim.attack;
  if (struck(attack)) return strikeClip(out, attack, anim.total, el);
  if (attack === "leap") return set(out, "leap_windup", el / Math.max(0.01, anim.total), BOSS_ANIM.blend.in);
  return crouchClip(out, el, BOSS_ANIM.blend.in);
}
/** the wind-up clip squeezed into the wind-up less the lead, then the strike runs into the hit. With no wind-up clip
 *  (the forehand) the strike's own first frames are the wind-up: it is timed so its contact lands on the hit */
function strikeClip(out: BossClip, attack: Struck, total: number, el: number) {
  const s = STRIKE[attack];
  const cut = Math.max(0.01, total - s.lead);
  if (s.windup && el < cut) return set(out, s.windup, el / cut, BOSS_ANIM.blend.in);
  const blend = s.windup ? BOSS_ANIM.blend.chain : BOSS_ANIM.blend.in;
  return set(out, s.strike, (el - cut) / dur(s.strike), blend);
}
/** down on all fours at the clip's own speed, then the pawing loop until he goes */
function crouchClip(out: BossClip, el: number, blend: number) {
  const len = dur("charge_crouch");
  const loop = 1 - BOSS_BEATS.crouchLoop;
  if (el < len) return set(out, "charge_crouch", el / len, blend);
  const u = BOSS_BEATS.crouchLoop + frac((el - len) / (len * loop)) * loop;
  return set(out, "charge_crouch", u, blend);
}
/** the charge's run loop, or the leap's one arc over its flight */
function activeClip(out: BossClip, attack: BossAttack, el: number) {
  if (attack === "leap") return set(out, "leap_air", el / dur("leap_air"), BOSS_ANIM.blend.burst);
  return set(out, "charge", frac(el / dur("charge")), BOSS_ANIM.blend.burst);
}
/** after the hit: the strike clip runs on (the pound's stuck fists and the leap's landing are their recoveries) */
function recoverClip(out: BossClip, anim: BossAnim, el: number) {
  const B = BOSS_ANIM;
  if (anim.from === "active" && anim.attack === "leap") return heldClip(out, "leap_land", el, B.blend.impact);
  if (anim.from === "active") return heldClip(out, "skid", el, B.blend.burst);
  if (anim.from !== "windup" || !struck(anim.attack)) return set(out, null, 0, B.blend.out);
  const s = STRIKE[anim.attack];
  return heldClip(out, s.strike, el + s.lead, B.blend.chain);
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
/** the intro and the phase changes: the roar, held; phase 2 then calls his Hired Guns on the radio; phase 3 holds
 *  the arms-wide roar while his plates burst off (ai/bossfight.ts platesOff) */
function roarClip(out: BossClip, phase: number, el: number) {
  const R = BOSS_ANIM.roar;
  if (phase === 2 && el >= R.radioAt) {
    const t = el - R.radioAt;
    if (t < dur("radio")) return set(out, "radio", t / dur("radio"), BOSS_ANIM.blend.out);
    return set(out, null, 0, BOSS_ANIM.blend.out);
  }
  const release = phase === 1 ? R.introRelease : phase === 3 ? R.rageRelease : R.radioAt;
  if (el < release) return set(out, "roar", el / dur("roar"), BOSS_ANIM.blend.in);
  return set(out, null, 0, BOSS_ANIM.blend.settle);
}
