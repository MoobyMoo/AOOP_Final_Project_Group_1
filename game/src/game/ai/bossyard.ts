// The yard's fairness rules for the foreman's fight, kept apart from the props and the crew that follow them
// (ai/bossarena.ts, ai/bosshired.ts) so test:boss checks them without a scene: where a thrown crate may stay, and
// when each Hired Gun may fire.
import { BOSS, type BossPoint } from "./bossdata";
import { block, unblock } from "../world/grid-block";
import { walkable, type Blocker } from "../world/grid-core";

/** a thrown crate stays as new cover (and new bait for his charge) only while fewer than `max` crates stand, at
 *  least keepClear u from the hero, and never boxing the hero in: openMin of the 8 compass points openRing u round
 *  the hero stay open ground. radius is the crate's blocker */
export const CRATE_RULES = { max: 4, keepClear: 1.4, openRing: 1.6, openMin: 4, radius: 0.6 } as const;

type Walk = (x: number, z: number) => boolean;

/** how many of the 8 compass points at `ring` u round a point are open ground */
export function openRound(x: number, z: number, ring: number, walk: Walk = walkable): number {
  let open = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    if (walk(x + Math.sin(a) * ring, z + Math.cos(a) * ring)) open++;
  }
  return open;
}

/** a landed crate at `at` with `standing` crates already up: its blocker if it may stay, else null (nothing blocked) */
export function placeCrate(at: BossPoint, standing: number, hero: BossPoint, walk: Walk = walkable): Blocker | null {
  const rules = CRATE_RULES;
  if (standing >= rules.max) return null;
  if (Math.hypot(at.x - hero.x, at.z - hero.z) <= rules.keepClear || !walk(at.x, at.z)) return null;
  const blocker = block(at.x, at.z, rules.radius, true, true, "boss-crate");
  if (openRound(hero.x, hero.z, rules.openRing, walk) >= rules.openMin) return blocker;
  unblock(blocker);
  return null;
}

/** Basic tier: each Hired Gun fires in a `window` s slot of every `cycle` s, the pair offset by half a cycle */
export function inFiringSlot(id: number, time: number): boolean {
  const offset = ((id % 2) * BOSS.hired.cycle) / 2;
  return (time + offset) % BOSS.hired.cycle <= BOSS.hired.window;
}
