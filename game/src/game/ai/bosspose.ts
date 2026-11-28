// The foreman's body, once per sim step: Fable's clips as ai/bossanim.ts plans them, what he holds (the walkie-talkie
// on the radio call) and the ledger that falls out of his plates on the KO. ai/enemies.ts poses every other enemy; it
// hands the boss to poseBoss instead, so his rig is posed once a step on one clock and its crossfades run (two poses a
// step on two clocks read as a clock jump to the rig, which snaps every fade).
import * as THREE from "three";
import { G, type Enemy } from "../core/state";
import type { RigState } from "../contracts";
import type { BossBrain } from "./bossrules";
import { bossClip, bossDownClip, newBossAnim, walkieShown, ledgerOut, type BossAnim, type BossClip } from "./bossanim";
import { walkieIn, dropLedger } from "./bossprops";

const anims = new Map<Enemy, BossAnim>();
const ledgerDropped = new Set<Enemy>();
const state: RigState = {
  time: 0,
  speed: 0,
  moveYaw: 0,
  faceYaw: 0,
  action: "idle",
  actionT: 0,
  armed: "none",
  flash: 0,
  clip: null,
  blend: 0,
};
const chest = new THREE.Vector3();
/** TEMPORARY while the v2 clips are being authored: old clips standing in for the new ones */
const STAND_IN: Record<string, string> = {
  swipe2: "swipe",
  pound_windup: "windup",
  pound: "slam",
  leap_windup: "charge_crouch",
  leap_air: "charge",
  leap_land: "slam",
  drum_lift: "toss_windup",
};

export function poseBoss(e: Enemy, brain: BossBrain) {
  let anim = anims.get(e);
  if (!anim) {
    anim = newBossAnim();
    anims.set(e, anim);
  }
  const c = e.down ? bossDownClip(anim, e.downT) : bossClip(anim, brain);
  state.time = G.time;
  state.speed = e.down ? 0 : Math.hypot(e.vel.x, e.vel.z);
  state.moveYaw = e.face;
  state.faceYaw = e.face;
  state.clip = c.clip ? (STAND_IN[c.clip] ?? c.clip) : null;
  state.blend = c.blend;
  state.actionT = c.u;
  state.flash = e.flash > 0 ? 1 : 0;
  e.rig.root.position.y = e.p.y + (lifts.get(e) ?? 0);
  e.rig.pose(state);
  measureTop(e);
  walkieIn(e.rig.sockets.handR, walkieShown(c));
  if (!ledgerOut(c) || ledgerDropped.has(e)) return;
  ledgerDropped.add(e);
  e.rig.root.updateMatrixWorld(true);
  dropLedger((e.rig.sockets.body ?? e.rig.root).getWorldPosition(chest), e.face);
}
/** above his head socket to the top of his bounds (measured standing: socket 3.83 u, bounds 3.92 u, so a standing
 *  foreman's anchor is where it always was), and above a fist socket to the top of the fist (u) */
const TOP = { head: 0.09, fist: 0.35 };
const topScr = new THREE.Vector3();
const tops = new Map<Enemy, THREE.Vector3>();
/** the top of his body as the clips hold it now: his head or a fist raised over it, whichever is higher, over his
 *  chest. The bark bubble and his health bar sit on it, so a toss or swipe wind-up never hides under them and the KO
 *  bark sits on his downed body (Fable's wiring and hunt reviews, 2026-11-20). Measured once a step, right after his
 *  pose (measureTop); the HUD reads the copy and never walks his skeleton itself. (Walking it from the HUD every
 *  render frame cost the skilled fixture its head shots, 1 win in 6 against base's 6 in 6, and the cached copy won
 *  3 in 3. Why reading socket positions at render time moved his head hits is not pinned down) */
export function bossTop(e: Enemy, out: THREE.Vector3): THREE.Vector3 {
  const at = tops.get(e);
  return at ? out.copy(at) : out.set(e.p.x, e.p.y + e.rig.bounds.height, e.p.z);
}
function measureTop(e: Enemy) {
  let out = tops.get(e);
  if (!out) tops.set(e, (out = new THREE.Vector3()));
  const s = e.rig.sockets;
  s.head.getWorldPosition(topScr);
  let y = topScr.y + TOP.head;
  s.handL.getWorldPosition(topScr);
  y = Math.max(y, topScr.y + TOP.fist);
  s.handR.getWorldPosition(topScr);
  y = Math.max(y, topScr.y + TOP.fist);
  (s.body ?? e.rig.root).getWorldPosition(out);
  out.y = y;
}
/** how far his drawn body is off the ground (the leap's arc, ai/bossleap.ts); his sim position stays on it */
const lifts = new Map<Enemy, number>();
export function setBossLift(e: Enemy, y: number) {
  lifts.set(e, y);
}
/** the clip he played last step (ai/bosstells.ts reads the toss grip from it), or null before his first pose */
export const bossClipOf = (e: Enemy): BossClip | null => anims.get(e)?.out ?? null;
/** a new raid */
export function resetBossPose() {
  anims.clear();
  lifts.clear();
  tops.clear();
  ledgerDropped.clear();
}
