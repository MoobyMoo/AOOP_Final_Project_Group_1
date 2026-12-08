import { G, type Enemy } from "../core/state";
import { walkable } from "../world/grid-core";

type Search = { since: number; x: number; z: number };
const searches = new WeakMap<Enemy, Search>();
export const clearSearch = (enemy: Enemy) => searches.delete(enemy);
/** Search a fixed last-seen position, never the hidden player's live coordinates. */
export function searchLastSeen(enemy: Enemy, dt: number, speed: number,
  go: (enemy: Enemy, x: number, z: number, speed: number, dt: number) => void) {
  if (!enemy.lastSeen) return false;
  let search = searches.get(enemy);
  if (!search) {
    search = { since: G.raidT, x: enemy.lastSeen.x, z: enemy.lastSeen.z };
    searches.set(enemy, search);
  }
  const elapsed = G.raidT - search.since;
  if (elapsed >= 6) { searches.delete(enemy); return false; }
  if (elapsed < 2 && Math.hypot(enemy.p.x - search.x, enemy.p.z - search.z) > 1.5) {
    go(enemy, search.x, search.z, speed * .8, dt);
    return true;
  }
  const phase = Math.floor(elapsed / 2), angle = enemy.id * 2.39996 + phase * 2.0944;
  const x = search.x + Math.sin(angle) * 3, z = search.z + Math.cos(angle) * 3;
  if (walkable(x, z) && Math.hypot(x - enemy.home.x, z - enemy.home.z) <= 24) go(enemy, x, z, speed * .65, dt);
  else enemy.vel.set(0, 0, 0);
  enemy.face += dt * .8;
  return true;
}
