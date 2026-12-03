import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { finalMission, FINAL_SITES, finalWaveTarget } from "../core/final-evacuation";
import { spawnFaction } from "./enemy-spawn";
import { walkable } from "../world/grid-core";
import { path } from "../world/grid-path";
import { standHeight } from "../world/terrain-height";
import { hud } from "../ui/hudport";

export const FINAL_GROUP = "final-evacuation-guards";
let raid = "", retryAt = 0;
export function stepFinalReinforcements() {
  const run = finalMission.run;
  if (!run) return;
  if (raid !== run.raid) { raid = run.raid; retryAt = 0; }
  if ((run.waves ?? 0) >= finalWaveTarget(run) || G.raidT < retryAt) return;
  retryAt = G.raidT + 2;
  if (G.enemies.filter(enemy => enemy.group === FINAL_GROUP && !enemy.down).length > 4) return;
  const hero = localPlayer(), dock = FINAL_SITES.dock;
  const points: { x: number; z: number }[] = [];
  for (let radius = 14; radius <= 26 && points.length < 2; radius += 4) {
    for (let i = 0; i < 24 && points.length < 2; i++) {
      const angle = (i + (run.waves ?? 0) * 5) * Math.PI / 12;
      const x = dock.x + Math.sin(angle) * radius, z = dock.z + Math.cos(angle) * radius;
      if (!walkable(x, z) || Math.hypot(hero.pp.x - x, hero.pp.z - z) < 10 ||
        points.some(point => Math.hypot(point.x - x, point.z - z) < 4) || !path(x, z, dock.x, dock.z, 8000).length) continue;
      points.push({ x, z });
    }
  }
  if (points.length < 2) return;
  for (const [index, point] of points.entries()) {
    const enemy = spawnFaction(point.x, point.z, "hired", index ? "cash_flow" : "contraband_carbine", FINAL_GROUP);
    enemy.home.set(dock.x, standHeight(dock.x, dock.z), dock.z);
    enemy.lastSeen = hero.pp.clone(); enemy.state = "chase"; enemy.t = 0;
    enemy.face = Math.atan2(hero.pp.x - point.x, hero.pp.z - point.z);
  }
  run.waves = (run.waves ?? 0) + 1;
  hud.toast(`Dial: Reinforcements approaching the dock. Wave ${run.waves}/3.`, "radio");
}
