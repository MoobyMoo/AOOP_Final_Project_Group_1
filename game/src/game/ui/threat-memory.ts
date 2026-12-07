import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { los } from "../world/grid";

type Activity = { x: number; z: number; until: number; combat: boolean };
const activity = new Map<string, Activity>();
let raid = "", lastTime = -1, nextAt = 0, lastHp = -1;
function remember(x: number, z: number, combat: boolean) {
  const cx = Math.floor(x / 16) * 16 + 8, cz = Math.floor(z / 16) * 16 + 8, key = `${cx}:${cz}`;
  const old = activity.get(key);
  activity.set(key, { x: cx, z: cz, combat: combat || !!old?.combat, until: G.raidT + 90 });
}
export function recordThreatActivity() {
  const id = G.save.activeRaid?.id ?? "";
  if (id !== raid || G.raidT < lastTime) { activity.clear(); lastHp = -1; nextAt = 0; raid = id; }
  lastTime = G.raidT;
  if (G.scene !== "raid" || G.raidT < nextAt) return;
  nextAt = G.raidT + .5;
  const hero = localPlayer();
  if (lastHp >= 0 && hero.hp < lastHp && hero.swim.state !== "swim") remember(hero.pp.x, hero.pp.z, true);
  lastHp = hero.hp;
  for (const enemy of G.enemies) {
    if (enemy.down || !enemy.active || Math.abs(enemy.p.y - hero.pp.y) > 4 || Math.hypot(enemy.p.x - hero.pp.x, enemy.p.z - hero.pp.z) > 20) continue;
    if (los(hero.pp.x, hero.pp.z, enemy.p.x, enemy.p.z)) remember(enemy.p.x, enemy.p.z, !["sleep", "patrol", "return"].includes(enemy.state));
  }
  for (const [key, value] of activity) if (value.until <= G.raidT) activity.delete(key);
}
/** Approximate, temporary observations; never live enemy pins through unexplored terrain. */
export function observedThreatAreas() {
  return [...activity.entries()].filter(([, a]) => a.until > G.raidT).map(([id, a]) => ({
    id: `observed-threat-${id}`, kind: "danger" as const, x: a.x, z: a.z, r: 12,
    label: a.combat ? "Recent combat · observed area, not a live enemy position" : "Observed enemy activity · last 90 seconds",
  }));
}
