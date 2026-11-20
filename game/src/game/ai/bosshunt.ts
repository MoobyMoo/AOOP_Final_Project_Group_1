// How the foreman (and the crew he brings) follow you across the map once the hunt is on (ai/bossdata.ts BOSS.hunt;
// ai/enemies.ts walks them). The walk itself is the shared A* (world/grid.ts path); this module picks where to aim it
// so he never stands idle: a cave mouth when you went underground, the nearest land when you're in the water (he
// can't swim, so the path takes the long way round to it), and a nudge along his path when he wedges on something
// off screen. Moo, 2026-11-20: "bosses should chase u down completely not stop!"
import { PORTALS } from "../world/map/grove";
import { UNDER_X } from "../world/map/outline";
import { walkable } from "../world/grid-core";
import type { BossPoint } from "./bossdata";

type Mouth = { from: BossPoint; to: BossPoint };

/** the way between the overworld and the grotto that gets him from `from` to `to` soonest (walk to the mouth, then
 *  from the far mouth to you), or null when you're on his side or every way is shut. One-way portals go a to b only */
export function portalFor(from: BossPoint, to: BossPoint, isOpen: (id: string) => boolean): Mouth | null {
  const down = from.x <= UNDER_X;
  if (down === to.x <= UNDER_X) return null;
  let best: Mouth | null = null;
  let cost = Infinity;
  for (const p of PORTALS) {
    if (!isOpen(p.id) || (!down && p.oneWay)) continue;
    const near = down ? p.a : p.b;
    const far = down ? p.b : p.a;
    const c = Math.hypot(near.x - from.x, near.z - from.z) + Math.hypot(far.x - to.x, far.z - to.z);
    if (c < cost) {
      cost = c;
      best = { from: near, to: far };
    }
  }
  return best;
}

/** how far out he looks for land when you're in the water, and how finely */
const SHORE = { reach: 30, dirs: 16 } as const;
/** the walkable point nearest `to` (itself when it is walkable), ties going to the one nearer `from`; written into
 *  `out`. False when there is no land within SHORE.reach */
export function landNear(to: BossPoint, from: BossPoint, out: BossPoint): boolean {
  if (walkable(to.x, to.z)) {
    out.x = to.x;
    out.z = to.z;
    return true;
  }
  for (let r = 1; r <= SHORE.reach; r++) {
    let best = Infinity;
    for (let i = 0; i < SHORE.dirs; i++) {
      const a = (i / SHORE.dirs) * Math.PI * 2;
      const x = to.x + Math.sin(a) * r;
      const z = to.z + Math.cos(a) * r;
      if (!walkable(x, z)) continue;
      const d = Math.hypot(x - from.x, z - from.z);
      if (d >= best) continue;
      best = d;
      out.x = x;
      out.z = z;
    }
    if (best < Infinity) return true;
  }
  return false;
}

/** wedged: moved less than `move` u in `after` s while still more than `far` u from where he's going */
const STUCK = { after: 3, move: 1, far: 4 } as const;
export type Unstick = { x: number; z: number; t: number };
export const newUnstick = (): Unstick => ({ x: 0, z: 0, t: 0 });

/** true when he has made no headway for STUCK.after s; the tracker resets itself each time it fires */
export function wedged(u: Unstick, at: BossPoint, goal: BossPoint, dt: number): boolean {
  if (Math.hypot(at.x - u.x, at.z - u.z) > STUCK.move || Math.hypot(goal.x - at.x, goal.z - at.z) < STUCK.far) {
    u.x = at.x;
    u.z = at.z;
    u.t = 0;
    return false;
  }
  u.t += dt;
  if (u.t < STUCK.after) return false;
  u.t = 0;
  return true;
}

/** how far from you he supervises out of his yard (phase 2's opening): `gap` u behind his Hired Guns, whose middle
 *  stands `guns` u from you (0 when none are up, or when he has lost sight of you and walks to where you were). He
 *  walks to it along his own line and keeps walking as you leave; he used to stand 10 u off and read as "he stopped"
 *  (Fable's hunt review 2026-11-20). `guns` is capped at `lead` so a straggling gun never parks him */
export function superviseRange(gap: number, guns: number, lead: number) {
  return gap + Math.min(Math.max(0, guns), lead);
}
/** the point `range` u from you on his side (written into `out`) */
export function superviseSpot(hero: BossPoint, at: BossPoint, range: number, out: BossPoint) {
  let dx = at.x - hero.x;
  let dz = at.z - hero.z;
  const n = Math.hypot(dx, dz);
  if (n < 1e-3) {
    dx = 0;
    dz = 1;
  } else {
    dx /= n;
    dz /= n;
  }
  out.x = hero.x + dx * range;
  out.z = hero.z + dz * range;
  return out;
}
