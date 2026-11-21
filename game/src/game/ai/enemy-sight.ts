// What an ordinary enemy perceives of its target: sees() (range scaled by the target's gear, facing, line of sight),
// the flat offset to it, whether it may start an attack now (attackVisible: the solo on-screen rule, the co-op seam,
// COOP_FEASIBILITY.md 6 B) and the six-attacker cap. Out of ai/enemies.ts (code-health C).
import { G, flat, type Enemy } from "../core/state";
import { los } from "../world/grid";
import { gearStats } from "../loot/equipment";
import type { Player } from "../core/state";
import { onScreen, scr } from "./enemy-nav";

/** may this enemy start an attack on `target` now? The solo rule: only while it is on this machine's screen, so
 *  nothing hits you from off-screen. Co-op swaps in a rule relative to the target (COOP_FEASIBILITY.md 6 B): the
 *  host's viewport must never decide another player's fight */
export const attackVisible = (e: Enemy, target: Player) => (target.local ? onScreen(e.p) : nearView(e.p, target));
/** co-op: roughly what a player's own screen shows around it (the raid camera frames about 34 x 19 u at 16:9), so a
 *  guest is attacked by what it can see, whatever the host's camera shows */
export const nearView = (p: { x: number; z: number }, target: Player) =>
  Math.abs(p.x - target.pp.x) < 17 && Math.abs(p.z - target.pp.z) < 13;
/** the flat offset to the player, in a scratch vector: use it before the next call, clone it to keep it */
export const toPlayer = (hero: Player, e: Enemy) => scr.tp.set(hero.pp.x - e.p.x, 0, hero.pp.z - e.p.z);
export function sees(hero: Player, e: Enemy, range: number) {
  if (!hero.alive || hero.zipping) return false;
  const d = flat(e.p, hero.pp);
  if (d > range * gearStats(hero.gear).notice) return false;
  const tp = toPlayer(hero, e).normalize();
  const facing = tp.x * Math.sin(e.face) + tp.z * Math.cos(e.face);
  return (facing > -0.25 || d < 3.5) && los(e.p.x, e.p.z, hero.pp.x, hero.pp.z);
}
// only enemies that are thinking count: one left frozen mid-swing out past 32 u held a slot for good (G1.5-12 bot run)
const ENGAGING: readonly string[] = ["windup", "swipe", "slam", "throwing", "charge"];
export function engaged() {
  let n = 0;
  for (const e of G.enemies) if (!e.down && e.active && ENGAGING.includes(e.state)) n++;
  return n;
}
