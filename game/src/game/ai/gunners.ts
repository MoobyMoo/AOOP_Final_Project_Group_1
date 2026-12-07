import * as THREE from "three";
import { G, V, flat, type Enemy, simRandom } from "../core/state";
import { AI_PRESETS, enemyRounds, factionHostile, factionGear, shotYaws, spendEnemyRound } from "./factions";
import { GUNS } from "../combat/guns";
import { createGunView } from "../combat/gunmodels";
import { fireGun } from "../combat/combat";
import { damage } from "../combat/bullets";
import { makeNoise } from "../combat/noise";
import { seedEnemyInventory } from "../loot/bodies";
import { consumeInstance } from "../core/raid-journal";
import { los } from "../world/grid";
import { walkable } from "../world/grid-core";
import { standHeight } from "../world/terrain-height";
import { gunShot, sfx } from "../core/audio";
import { acousticAt } from "../combat/acoustics";
import { floatText } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { sessionOf } from "../loot/loot-search";
import { advanceSearch, take } from "../loot/search";
import type { Faction } from "../contracts";
import { buildWearable } from "../actors/wearables";
import type { Player, TargetRef } from "../core/state";
import { playerRef, sameTarget, targetFor, targetablePlayers } from "../core/players";
import { clearSearch, searchLastSeen } from "./search-memory";

type Navigation = {
  go: (enemy: Enemy, x: number, z: number, speed: number, dt: number) => void;
  patrol: (enemy: Enemy, dt: number, speed: number) => void;
  alert: (enemy: Enemy, direct?: boolean) => void;
  onScreen: (point: THREE.Vector3) => boolean;
};

export function armEnemy(enemy: Enemy, faction: Faction, gun: string, melee = false) {
  const preset = AI_PRESETS[faction],
    def = GUNS[gun],
    view = createGunView(gun);
  enemy.gear = factionGear(faction, enemy.id, enemy.gear!);
  enemy.rig.setGear?.(enemy.gear);
  enemy.hp = enemy.max = preset.hp;
  enemy.rig.root.getObjectByName("prop_boomerang")?.removeFromParent();
  enemy.rig.sockets.handR.add(view.root);
  const glint = new THREE.Mesh(
    new THREE.OctahedronGeometry(def.cls === "sniper" ? 0.19 : 0.12),
    new THREE.MeshBasicMaterial({ color: "#ff6955", depthTest: false, toneMapped: false }),
  );
  glint.visible = false;
  glint.renderOrder = 25;
  view.muzzle.add(glint);
  const blade = faction === "pirate" ? buildWearable("cutlass") : null;
  if (blade) {
    blade.visible = melee;
    enemy.rig.sockets.handR.add(blade);
  }
  enemy.armed = {
    faction,
    gun,
    view,
    blade,
    glint,
    loaded: def.mag,
    burst: 0,
    fireT: 1,
    yaw: enemy.face,
    // a fresh gunner counts the nearest player as its current target (the old "player is id 0" start)
    target: playerRef(targetFor(enemy.p)),
    cover: null,
    relayAt: -1,
    memoryAt: G.raidT,
    melee,
  };
  seedEnemyInventory(enemy, G.rng, {
    weapon: melee ? "cutlass" : gun,
    pockets:
      faction === "hired"
        ? ["firstaid", "brass_compass"]
        : faction === "pirate"
          ? melee
            ? ["banana_notes"]
            : ["banana_notes", "cutlass"]
          : undefined,
  });
  if (melee) {
    view.root.visible = false;
    enemy.armed.loaded = 0;
  }
}

function closerVisible(
  enemy: Enemy,
  sight: number,
  halfCone: number,
  narrow: boolean,
  p: THREE.Vector3,
  bestDist: number,
) {
  const distance = flat(enemy.p, p);
  if (distance >= bestDist || distance >= sight || Math.abs(p.y - enemy.p.y) >= 4) return -1;
  if (narrow && distance >= 1.5) {
    const yaw = Math.atan2(p.x - enemy.p.x, p.z - enemy.p.z),
      angle = Math.atan2(Math.sin(yaw - enemy.face), Math.cos(yaw - enemy.face));
    if (Math.abs(angle) >= halfCone) return -1;
  }
  return los(enemy.p.x, enemy.p.z, p.x, p.z) ? distance : -1;
}

/** a target a gunner can see: every player up and on the ground, then every enemy of a hostile faction; the nearest */
function visibleTarget(enemy: Enemy): { ref: TargetRef; p: THREE.Vector3; player: Player | null } | null {
  const brain = enemy.armed!,
    preset = AI_PRESETS[brain.faction],
    halfCone = (preset.angle * Math.PI) / 360,
    narrow = enemy.state === "patrol" || enemy.state === "return";
  let bestDist = Infinity,
    bestP: THREE.Vector3 | null = null,
    bestPlayer: Player | null = null,
    bestEnemyId = -1;
  for (const p of targetablePlayers()) {
    if (!p.alive || p.zipping) continue;
    const distance = closerVisible(enemy, preset.sight, halfCone, narrow, p.pp, bestDist);
    if (distance < 0) continue;
    bestDist = distance;
    bestP = p.pp;
    bestPlayer = p;
    bestEnemyId = -1;
  }
  for (const other of G.enemies) {
    if (other === enemy || other.down || !factionHostile(brain.faction, other.armed?.faction ?? "wild")) continue;
    const distance = closerVisible(enemy, preset.sight, halfCone, narrow, other.p, bestDist);
    if (distance < 0) continue;
    bestDist = distance;
    bestP = other.p;
    bestPlayer = null;
    bestEnemyId = other.id;
  }
  if (!bestP) return null;
  const ref: TargetRef = bestPlayer ? playerRef(bestPlayer) : { kind: "enemy", id: bestEnemyId };
  return { ref, p: bestP, player: bestPlayer };
}

function coverPoint(enemy: Enemy, target: THREE.Vector3, flee = false) {
  let best: { x: number; z: number } | null = null,
    score = -Infinity;
  for (let index = 0; index < 12; index++) {
    const angle = (index * Math.PI) / 6,
      x = enemy.p.x + Math.sin(angle) * 4,
      z = enemy.p.z + Math.cos(angle) * 4;
    if (!walkable(x, z) || Math.abs(standHeight(x, z) - enemy.p.y) > 1.5 || flat({ x, z }, enemy.home) > 22) continue;
    const distance = flat({ x, z }, target),
      hidden = !los(x, z, target.x, target.z);
    const value =
      (hidden ? 12 : 0) + (flee ? distance : -Math.abs(distance - 10)) + (enemy.id % 2 ? 1 : -1) * Math.sin(angle) * 2;
    if (value > score) {
      score = value;
      best = { x, z };
    }
  }
  return best;
}

/** outside vetoes on starting a shot (ai/bossfight.ts: the foreman's Hired Guns hold fire while he telegraphs) */
export const gunnerHooks = { mayShoot: (_enemy: Enemy) => true, damageScale: (_enemy: Enemy) => 1 };
function squadMayShoot(enemy: Enemy) {
  if (!gunnerHooks.mayShoot(enemy)) return false;
  const allies = G.enemies.filter(
    (other) =>
      !other.down &&
      other.active &&
      other.group === enemy.group &&
      other.armed &&
      other.state !== "patrol" &&
      other.state !== "return",
  );
  if (allies.some((other) => other !== enemy && ["gunwind", "burst"].includes(other.state))) return false;
  const ready = allies.filter((other) => other.armed!.loaded > 0 && other.state !== "reload");
  return ready.length < 2 || ready[Math.floor(G.raidT / 2) % ready.length] === enemy;
}

export function stepGunner(hero: Player, enemy: Enemy, dt: number, navigation: Navigation) {
  const brain = enemy.armed!,
    gun = GUNS[brain.gun],
    preset = AI_PRESETS[brain.faction];
  if (brain.blade) {
    brain.blade.visible = brain.melee || enemyRounds(enemy.carry, gun) === 0;
    brain.view.root.visible = !brain.blade.visible;
  }
  brain.fireT = Math.min(1, brain.fireT + dt / 0.25);
  brain.glint.visible = enemy.state === "gunwind" && navigation.onScreen(enemy.p);
  brain.glint.scale.setScalar(1.1 + Math.sin(G.time * 22) * 0.3);
  const target = visibleTarget(enemy),
    targetWas = brain.target;
  if (target) {
    clearSearch(enemy);
    if (enemy.state === "search") enemy.state = "chase";
    if (enemy.lastSeen) enemy.lastSeen.copy(target.p);
    else enemy.lastSeen = target.p.clone();
    brain.target = target.ref;
    enemy.lostT = 0;
    brain.memoryAt = G.raidT;
  } else enemy.lostT += dt;
  if (!sameTarget(targetWas, brain.target) && ["burst", "gunwind"].includes(enemy.state)) {
    enemy.state = "chase";
    enemy.t = preset.reaction;
  }
  if (brain.faction === "hired" && target && brain.relayAt < 0) {
    brain.relayAt = G.raidT + 0.4;
    floatText("RADIO: Contact!", enemy.p.clone().add(V(0, 0, 2.8)), "#a9e0ed", 16);
  }
  if (brain.relayAt > 0 && G.raidT >= brain.relayAt) {
    brain.relayAt = 0;
    G.factionLog.alerts++;
    for (const ally of G.enemies)
      if (ally !== enemy && !ally.down && ally.group === enemy.group && ally.armed) {
        ally.lastSeen = enemy.lastSeen?.clone() ?? null;
        ally.lostT = 0;
        ally.armed.memoryAt = brain.memoryAt;
        navigation.alert(ally);
      }
  }
  if (G.raidT - brain.memoryAt > preset.memory + (enemy.state === "search" ? 6 : 0) || flat(enemy.p, enemy.home) > 24) {
    if (enemy.state !== "patrol") enemy.state = "return";
    brain.relayAt = -1;
  }
  const point = enemy.lastSeen,
    distance = point ? flat(enemy.p, point) : Infinity;
  if (!target && point && enemy.state === "chase" && distance < 2) enemy.state = "search";
  if (["gunwind", "burst"].includes(enemy.state) && (!target || !navigation.onScreen(enemy.p))) {
    enemy.state = "chase";
    enemy.t = preset.reaction;
  }
  if (enemy.state === "search") {
    if (!searchLastSeen(enemy, dt, preset.speed, navigation.go)) { enemy.state = "return"; brain.relayAt = -1; }
  } else if (enemy.state === "patrol") {
    if (target) navigation.alert(enemy, true);
    else if (brain.faction !== "hired") navigation.patrol(enemy, dt, 1.4);
    if (!target && brain.faction === "pirate") pirateLoot(hero, enemy, dt, navigation);
  } else if (enemy.state === "return") {
    navigation.go(enemy, enemy.home.x, enemy.home.z, preset.speed, dt);
    if (flat(enemy.p, enemy.home) < 1) {
      enemy.state = "patrol";
      enemy.lastSeen = null;
      enemy.t = 2;
    }
  } else if (enemy.state === "notice") {
    enemy.vel.set(0, 0, 0);
    if (point) enemy.face = Math.atan2(point.x - enemy.p.x, point.z - enemy.p.z);
    if (enemy.t <= 0) enemy.state = "chase";
  } else if (enemy.state === "reload") {
    if (brain.cover) navigation.go(enemy, brain.cover.x, brain.cover.z, preset.speed, dt);
    if (enemy.t <= 0) {
      brain.loaded = Math.min(gun.mag, enemyRounds(enemy.carry, gun));
      enemy.state = "chase";
      enemy.t = 0;
    }
  } else if (enemy.state === "gunwind") {
    enemy.vel.set(0, 0, 0);
    if (enemy.t <= 0) {
      enemy.state = "burst";
      brain.burst = preset.burst;
      enemy.t = 0;
    }
  } else if (enemy.state === "burst") {
    enemy.vel.set(0, 0, 0);
    if (enemy.t <= 0 && brain.loaded > 0 && target) {
      const depleted = spendEnemyRound(enemy.carry, gun);
      if (depleted) consumeInstance(depleted);
      brain.loaded--;
      brain.burst--;
      brain.fireT = 0;
      const from = enemy.p.clone().add(V(Math.sin(brain.yaw) * 0.65, Math.cos(brain.yaw) * 0.65, 1.1));
      const damage = gun.damage * preset.damage * gunnerHooks.damageScale(enemy);
      const yaws = shotYaws(gun, preset, brain.yaw, !!target.player?.sprinting, G.rng);
      fireGun({ team: "enemy", owner: enemy, from }, { ...gun, damage }, { yaws });
      // placed, filtered with distance, its interior tail indoors (combat/acoustics.ts)
      gunShot(gun.sound, 1, acousticAt(enemy.p));
      G.factionLog.shots[brain.faction]++;
      makeNoise(hero, enemy.p, gun.noise, "shot", enemy);
      enemy.t = Math.max(gun.interval, gun.fire === "auto" || gun.fire === "burst" ? 0.12 : 0.35);
      if (brain.burst <= 0 || brain.loaded <= 0) {
        enemy.state = "reposition";
        enemy.t = preset.pause;
        brain.cover = brain.faction === "wild" && simRandom() < 0.8 ? null : coverPoint(enemy, point!);
      }
    }
  } else if (enemy.state === "reposition") {
    if (brain.cover) navigation.go(enemy, brain.cover.x, brain.cover.z, preset.speed, dt);
    if (enemy.t <= 0) enemy.state = "chase";
  } else if (enemy.state === "cutlass") {
    enemy.vel.set(0, 0, 0);
    if (enemy.t <= 0) {
      if (target && distance < 2 && point && los(enemy.p.x, enemy.p.z, point.x, point.z)) {
        if (target.player) hurtPlayer(target.player, enemy.p, "pirate cutlass", 14);
        else {
          const victim = G.enemies.find((other) => other.id === target.ref.id);
          if (victim) damage(hero, victim, 14, "slam", point.clone().sub(enemy.p).normalize());
        }
      }
      enemy.state = "reposition";
      enemy.t = 1.2;
    }
  } else if (point) {
    enemy.state = "chase";
    enemy.face = Math.atan2(point.x - enemy.p.x, point.z - enemy.p.z);
    if (brain.melee || enemyRounds(enemy.carry, gun) === 0) {
      if (brain.faction !== "pirate") {
        const away = coverPoint(enemy, point, true);
        if (away) navigation.go(enemy, away.x, away.z, preset.speed, dt);
      } else if (distance < 1.8 && target && navigation.onScreen(enemy.p)) {
        enemy.state = "cutlass";
        enemy.t = 0.6;
      } else navigation.go(enemy, point.x, point.z, preset.speed, dt);
    } else if (brain.loaded <= 0) {
      enemy.state = "reload";
      enemy.t = gun.reload * preset.reloadScale;
      brain.cover = coverPoint(enemy, point, brain.faction === "wild");
      floatText(
        brain.faction === "wild" ? "WHICH END?!" : "Reloading!",
        enemy.p.clone().add(V(0, 0, 2.4)),
        "#ffd878",
        15,
      );
      sfx("notice", 0.3);
    } else if (
      target &&
      distance <= Math.min(gun.range - 1, preset.sight) &&
      enemy.t <= 0 &&
      navigation.onScreen(enemy.p) &&
      squadMayShoot(enemy)
    ) {
      enemy.state = "gunwind";
      enemy.t = gun.cls === "sniper" ? Math.max(0.7, preset.shotDelay) : preset.shotDelay;
      brain.yaw = enemy.face;
    } else if (!target || distance > Math.min(gun.range - 2, 11))
      navigation.go(enemy, point.x, point.z, preset.speed, dt);
    else if (brain.faction === "hired") {
      brain.cover ??= coverPoint(enemy, point);
      if (brain.cover) navigation.go(enemy, brain.cover.x, brain.cover.z, preset.speed, dt);
    } else enemy.vel.multiplyScalar(0.7);
  }
  brain.view.pose({
    fireT: brain.fireT,
    reloadT: enemy.state === "reload" ? 1 - enemy.t / (gun.reload * preset.reloadScale) : -1,
  });
}

function pirateLoot(hero: Player, enemy: Enemy, dt: number, navigation: Navigation) {
  const crate = G.crates
    .filter((crate) => !crate.opened && crate.socket !== "rum-runner-chest" && flat(crate, enemy.home) < 14)
    .sort((left, right) => flat(left, enemy.p) - flat(right, enemy.p))[0];
  if (!crate || enemy.carry.length >= 7) return;
  if (flat(crate, enemy.p) > 1.8) {
    navigation.go(enemy, crate.x, crate.z, 2, dt);
    return;
  }
  const session = sessionOf(hero, crate);
  if (!session) return;
  advanceSearch(session, dt);
  for (let index = 0; index < session.slots.length && enemy.carry.length < 7; index++) {
    const item = take(session, index);
    if (item) enemy.carry.push(item);
  }
  crate.items = session.slots.filter((slot) => !slot.taken).map((slot) => slot.item);
  crate.opened = session.slots.every((slot) => slot.taken);
}
