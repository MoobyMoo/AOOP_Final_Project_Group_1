import { G } from "../core/state";
import { localPlayer, targetablePlayers } from "../core/players";
import { raidHooks } from "../core/session";
import { raidDifficulty, type Difficulty } from "../core/difficulty";
import { finalMission } from "../core/final-evacuation";
import { isSleeping } from "../core/shelter-state";
import { mulberry32 } from "../loot/tables";
import { inDemo } from "../world/map/grove";
import { walkable } from "../world/grid-core";
import { path } from "../world/grid-path";
import { spawnFaction } from "./enemy-spawn";
import { hud } from "../ui/hudport";
import { attackerDelay, attackerPointSeparated, attackerWaveSize, MAX_ROAMING_ATTACKERS } from "./random-attacker-plan";

export const RANDOM_ATTACKER_GROUP = "roaming-attackers";
let enabled = false, at = 0, warned = false, spawned = 0, difficulty: Difficulty = "normal";
let rng = () => 0;
export function startRandomAttackers() {
  enabled = !raidHooks.net && !G.tutorialRaid && !G.bot && !finalMission.run && !new URLSearchParams(location.search).has("peace");
  difficulty = raidDifficulty.id; rng = mulberry32(G.seed ^ 0x6a771c3);
  at = attackerDelay(difficulty, rng, true); warned = false; spawned = 0;
}
export function stepRandomAttackers() {
  const hero = localPlayer();
  if (!enabled || G.scene !== "raid" || !hero.alive || isSleeping() || spawned >= MAX_ROAMING_ATTACKERS) return;
  if (!warned && G.raidT >= at - 6) { warned = true; hud.toast("Radio: Hostile scavengers are closing in. Find cover and prepare to fight.", "radio"); }
  if (G.raidT < at) return;
  const alive = G.enemies.filter(enemy => enemy.group === RANDOM_ATTACKER_GROUP && !enemy.down).length;
  const count = attackerWaveSize(difficulty, rng, alive, spawned);
  if (!count) { at = G.raidT + 10; return; }
  const players = targetablePlayers().filter(player => player.alive).map(player => player.pp);
  const points: { x: number; z: number }[] = [];
  const angle = rng() * Math.PI * 2;
  for (let radius = 22; radius <= 32 && points.length < count; radius += 3) {
    for (let i = 0; i < 20 && points.length < count; i++) {
      const a = angle + i * Math.PI / 10, point = { x: hero.pp.x + Math.cos(a) * radius, z: hero.pp.z + Math.sin(a) * radius };
      if (!inDemo(point.x, point.z) || !walkable(point.x, point.z) || !attackerPointSeparated(point, players, points) ||
        !path(point.x, point.z, hero.pp.x, hero.pp.z, 8000).length) continue;
      points.push(point);
    }
  }
  if (!points.length) { at = G.raidT + 8; return; }
  const weapons = ["kingpin45", "cash_flow", "bootleg_rifle"];
  for (const point of points) {
    const enemy = spawnFaction(point.x, point.z, "hired", weapons[Math.floor(rng() * weapons.length)], RANDOM_ATTACKER_GROUP);
    enemy.lastSeen = hero.pp.clone(); enemy.state = "chase"; enemy.t = 0;
    enemy.face = Math.atan2(hero.pp.x - point.x, hero.pp.z - point.z);
  }
  spawned += points.length; at = G.raidT + attackerDelay(difficulty, rng); warned = false;
  hud.toast(`Hostile scavengers approaching · ${points.length} attackers.`, "info");
}
