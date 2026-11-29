// Which move the foreman starts next (ai/bossbrain.ts runs it): what fits where you both stand, the next step of the
// phase's pattern, and the plain move he falls back on so that no range and no stretch of the fight is one move or
// none. Pure, like the brain. Numbers: ai/bossdata.ts; why: research/look/boss/FOREMAN_V2.md.
import { BOSS, type BossMove } from "./bossdata";
import type { BossBrain, BossView } from "./bossrules";

/** he only charges down an open lane, in his yard too: with something solid between you he picks another move (a
 *  kiting player drew 19 charges, all 19 into yard clutter, FOREMAN_V2.md). Baiting him into what stands behind you
 *  still works: the sweep stops at your near side */
export const laneOpen = (view: BossView) => !view.laneClear || view.laneClear();
export const between = (d: number, r: { min: number; max: number }) => d >= r.min && d <= r.max;
/** can he start this move from where you both stand */
function fits(move: BossMove, view: BossView, d: number): boolean {
  if (move === "double" || move === "triple") return d <= BOSS.swipe.start;
  if (move === "slam") return d <= BOSS.slam.start;
  if (move === "charge" || move === "charge2") return between(d, BOSS.charge) && laneOpen(view);
  if (move === "leap" || move === "leapPound") return between(d, BOSS.leap);
  if (move === "toss") return view.inYard && between(d, BOSS.toss);
  return view.inYard && !!view.drum && between(d, BOSS.drum);
}
/** the next step of the pattern that fits where you stand, never the move he did last unless it is the only one;
 *  the steps passed over are skipped. Null when nothing fits (you're too far: he keeps walking) */
export function pickMove(brain: BossBrain, view: BossView, d: number): BossMove | null {
  const plan = BOSS.plans[brain.phase];
  let repeat = -1;
  for (let i = 0; i < plan.length; i++) {
    const move = plan[(brain.step + i) % plan.length];
    if (!fits(move, view, d)) continue;
    if (move === brain.lastMove && plan.length > 1) {
      if (repeat < 0) repeat = i;
      continue;
    }
    brain.step += i;
    return move;
  }
  // only a repeat fits (or nothing): a plain move of another kind first, so no stretch of the fight is one move
  const other = outOfPattern(brain, view, d);
  if (other && FAMILY[other] !== FAMILY[brain.lastMove ?? "spill"]) return other;
  if (repeat < 0) return other;
  brain.step += repeat;
  return plan[brain.step % plan.length];
}
/** moves that read as the same thing to the player */
const FAMILY: Record<BossMove, string> = {
  double: "swing",
  triple: "swing",
  slam: "pound",
  charge: "charge",
  charge2: "charge",
  leap: "leap",
  leapPound: "leap",
  toss: "crate",
  spill: "drum",
};
/** a plain move from outside the pattern, of another kind than his last where one fits. He comes to you with a
 *  leap, from as close as BOSS.flushMin u (which also gets him off whatever he is wedged on), or pounds. It serves
 *  when nothing in the phase's pattern reaches you (phase 3 between his swing and his charge: he stood 4 u from a
 *  player for 200 s) and when the pattern would only repeat itself (leap after leap at mid range, 95 pounds running
 *  from a spot he couldn't leave) */
function outOfPattern(brain: BossBrain, view: BossView, d: number): BossMove | null {
  const last = FAMILY[brain.lastMove ?? "spill"];
  const leap = between(d, { min: BOSS.flushMin, max: BOSS.leap.max });
  // (a pound is a wave: not while the last one is still inside BOSS.slam.wave.gap, unless the only other choice is
  // a second leap running)
  const waveReady = brain.stats.fightT - brain.waveAt >= BOSS.slam.wave.gap;
  const pound = fits("slam", view, d) && (waveReady || !leap || last === "leap");
  if (leap && last !== "leap") return "leap";
  if (pound && last !== "pound") return "slam";
  return leap ? "leap" : pound ? "slam" : null;
}
