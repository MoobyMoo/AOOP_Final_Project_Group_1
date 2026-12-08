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
import * as THREE from "three";
import { ROADS } from "../world/map/road-paint";
import { standHeight } from "../world/terrain-height";
import { compassDirection } from "../core/directions";
import { sfx } from "../core/audio";
import { attackerDelay, attackerPointSeparated, attackerRecoveryRemaining, attackerWaveSize, MAX_ROAMING_ATTACKERS } from "./random-attacker-plan";

export const RANDOM_ATTACKER_GROUP = "roaming-attackers";
let enabled = false, at = 0, warned = false, spawned = 0, difficulty: Difficulty = "normal";
let rng = () => 0;
export const roamingPressureActive = () => enabled && spawned < MAX_ROAMING_ATTACKERS && G.scene === "raid";
let approach: { x: number; z: number } | null = null;
let lastCombat = -Infinity, lastHp = 0;
const ENGAGED = new Set(["notice", "chase", "aim", "windup", "charge", "kite", "swipe", "slam", "throwing"]);
const projected = new THREE.Vector3();
function entryPoints(count: number) {
  const hero = localPlayer(), players = targetablePlayers().filter(player => player.alive).map(player => player.pp);
  const roads = ROADS.flatMap(road => road.pts.filter((_, i) => i % 5 === 0).map(([x, z]) => ({ x, z })));
  const offset = Math.floor(rng() * Math.max(1, roads.length));
  const candidates = [...(approach ? [approach] : []), ...roads.slice(offset), ...roads.slice(0, offset)];
  const angle = rng() * Math.PI * 2;
  for (let radius = 35; radius <= 65; radius += 10) for (let i = 0; i < 20; i++) {
    const a = angle + i * Math.PI / 10;
    candidates.push({ x: hero.pp.x + Math.cos(a) * radius, z: hero.pp.z + Math.sin(a) * radius });
  }
  const points: { x: number; z: number }[] = [];
  for (const point of candidates) {
    const distance = Math.hypot(point.x - hero.pp.x, point.z - hero.pp.z);
    if (distance < 24 || distance > 65 || !inDemo(point.x, point.z) || !walkable(point.x, point.z) || !attackerPointSeparated(point, players, points)) continue;
    projected.set(point.x, standHeight(point.x, point.z) + 1, point.z).project(G.stage.camera);
    if (projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) < 1.15 && Math.abs(projected.y) < 1.15) continue;
    if (!path(point.x, point.z, hero.pp.x, hero.pp.z, 8000).length) continue;
    points.push(point); if (points.length >= count) break;
  }
  return points;
}
export function startRandomAttackers() {
  enabled = !raidHooks.net && !G.tutorialRaid && !G.bot && !finalMission.run && !new URLSearchParams(location.search).has("peace");
  difficulty = raidDifficulty.id; rng = mulberry32(G.seed ^ 0x6a771c3);
  at = attackerDelay(difficulty, rng, true); warned = false; spawned = 0;
  approach = null;
  lastCombat = -Infinity; lastHp = localPlayer().hp;
}
export function stepRandomAttackers() {
  const hero = localPlayer();
  if (!enabled || G.scene !== "raid" || !hero.alive || isSleeping() || spawned >= MAX_ROAMING_ATTACKERS) return;
  if (hero.hp < lastHp || G.enemies.some(enemy => !enemy.down && enemy.active && ENGAGED.has(enemy.state) && Math.hypot(enemy.p.x - hero.pp.x, enemy.p.z - hero.pp.z) < 20)) lastCombat = G.raidT;
  lastHp = hero.hp;
  const recovery = attackerRecoveryRemaining(G.raidT, lastCombat);
  if (recovery > 0) { at = Math.max(at, G.raidT + recovery); warned = false; approach = null; return; }
  if (!warned && G.raidT >= at - 6) {
    approach = entryPoints(1)[0] ?? null; warned = true;
    hud.toast(`Radio: Hostile footsteps ${approach ? `to the ${compassDirection(approach.x - hero.pp.x, approach.z - hero.pp.z)}` : "on nearby approaches"}. Find cover.`, "radio");
  }
  if (G.raidT < at) return;
  const alive = G.enemies.filter(enemy => enemy.group === RANDOM_ATTACKER_GROUP && !enemy.down).length;
  const count = attackerWaveSize(difficulty, rng, alive, spawned, G.raidT);
  if (!count) { at = G.raidT + 10; return; }
  const points = entryPoints(count);
  if (!points.length) { at = G.raidT + 8; return; }
  const weapons = ["kingpin45", "cash_flow", "bootleg_rifle"];
  for (const point of points) {
    const enemy = spawnFaction(point.x, point.z, "hired", weapons[Math.floor(rng() * weapons.length)], RANDOM_ATTACKER_GROUP);
    enemy.lastSeen = hero.pp.clone(); enemy.state = "chase"; enemy.t = 0;
    enemy.home.copy(hero.pp);
    enemy.face = Math.atan2(hero.pp.x - point.x, hero.pp.z - point.z);
  }
  spawned += points.length; at = G.raidT + attackerDelay(difficulty, rng, false, G.raidT); warned = false;
  approach = null; sfx("step", .25);
  hud.toast(`Hostile scavengers approaching from the ${compassDirection(points[0].x - hero.pp.x, points[0].z - hero.pp.z)} · ${points.length} attackers.`, "info");
}
