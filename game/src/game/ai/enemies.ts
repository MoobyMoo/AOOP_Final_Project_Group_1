// Enemy brains. Behaviour, not HP, separates the four kinds (CODE_FINDINGS rules 9-12, LORE roster):
// wild monkey = keeps distance, throws an out-and-back banana boomerang, rooted until it returns;
// bandit = "!" notice cue, chases, swipe steals a loose pack item, flees to camp;
// brute = slow, 0.9 s flashing wind-up with a ground ring, 2.6 u slam (also smashes breakable walls);
// the Sleeper = sleeps (3 Z's), noise pops Z's, roars, crouches and aims (dust, a glint at the lock), charges until
// he rams something; only stunned hits count.
// Activation: only enemies within 32 u think; at most 6 engaged at once. No wind-up may start off-screen (advisor 15).
import type * as THREE from "three";
import { G, flat, type Enemy } from "../core/state";
import { ENEMY, PLAYER } from "../combat/weapons";
import { zoneAt } from "../world/grid";
import { collide } from "../world/grid-collide";
import { walkable } from "../world/grid-core";
import { standHeight } from "../world/terrain-height";
import { isBoss, bossMarker, type BossEvent } from "./boss";
import { bossFrame, hiredLeaving } from "./bossfight";
import { isHired } from "./bosshired";
import { updatePuddles } from "../world/hazards";
import { stepGunner } from "./gunners";
import { threatCue, updateTells } from "./telegraph";
import { alertEnemy, bossBrains, sharedAlerts } from "./senses";
import { targetFor, targetablePlayers } from "../core/players";
import type { Player } from "../core/state";
import { goTo, huntGo, onScreen, patrol } from "./enemy-nav";
import { koStars, poseRig } from "./enemy-pose";
import { nearView } from "./enemy-sight";
import { bandit, brute, updateRangs, wild } from "./enemy-kinds";
import { sleeper } from "./kind-sleeper";
import { bossNav, stepDown, updateBoss, updateEscort } from "./foreman-body";

export function bossMarkers() {
  return [...bossBrains].map(([enemy, brain]) => bossMarker(brain, enemy.p));
}
const FIGHTING: readonly string[] = ["notice", "chase", "fetch", "windup", "active", "recover", "stunned", "roar"];
/** boss fight state for the music (core/music.ts): 'fight' while an awake boss is alerted or on the attack, 'down'
 *  once beaten */
export function bossFight(): "none" | "fight" | "down" {
  for (const [e, brain] of bossBrains) {
    if (e.down || brain.state === "down") return "down";
    if (e.active && (brain.alerted || FIGHTING.includes(brain.state))) return "fight";
  }
  return "none";
}
/** the boss's phase while he fights (core/music.ts layers on it); 0 = no fight */
export function bossPhase(): number {
  for (const [e, brain] of bossBrains) if (!e.down && brain.state !== "down") return brain.phase;
  return 0;
}
/** the attack-ready cue: pops in when a wind-up starts, swells and beats faster until the hit lands */
// everyone, the foreman too: ai/telegraph.ts (the small symbol and the tells at the attacker; no ground marks)
function windCue(e: Enemy) {
  threatCue(e, ENEMY.sleeper.aim * 0.5);
}
/** the boss who is away on a hunt (he and his crew stay awake however far you run: chasing, searching where he
 *  lost you, or walking home after giving up), or null */
function huntingBoss(): Enemy | null {
  for (const [e, brain] of bossBrains) {
    if (!e.down && (brain.hunting || brain.state === "search" || brain.state === "return")) return e;
  }
  return null;
}
const huntsWith = (e: Enemy, boss: Enemy | null) =>
  !!boss && (e === boss || e.group === boss.group || (isHired(e) && !hiredLeaving(e)));
const liveEnemies: Enemy[] = [];
/** bodies don't pass through each other or the hero: overlapping pairs are pushed apart along the line between them */
function separate() {
  liveEnemies.length = 0;
  for (const e of G.enemies) if (e.active && !e.down && !e.aloft) liveEnemies.push(e);
  const live = liveEnemies;
  for (let i = 0; i < live.length; i++) {
    const a = live[i],
      ra = a.rig.bounds.radius * 0.8;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j],
        rb = b.rig.bounds.radius * 0.8,
        dx = b.p.x - a.p.x,
        dz = b.p.z - a.p.z,
        d = Math.hypot(dx, dz),
        m = ra + rb;
      if (d >= m) continue;
      const nx = d > 1e-4 ? dx / d : 1,
        nz = d > 1e-4 ? dz / d : 0,
        push = (m - d) / 2;
      a.p.x -= nx * push;
      a.p.z -= nz * push;
      b.p.x += nx * push;
      b.p.z += nz * push;
    }
    // each player: a light body is pushed off them; a heavy one (a brute, the foreman) holds its ground and the
    // player is pushed instead (the hero was drawn inside Foreman Knucklebark, G1.5 council c05b)
    for (const hero of targetablePlayers()) {
      const dx = a.p.x - hero.pp.x,
        dz = a.p.z - hero.pp.z,
        d = Math.hypot(dx, dz),
        m = playerGap(a);
      if (d < m && !(a.kind === "sleeper" && a.state === "charge") && !heavy(a)) {
        const nx = d > 1e-4 ? dx / d : 1,
          nz = d > 1e-4 ? dz / d : 0;
        a.p.x += nx * (m - d);
        a.p.z += nz * (m - d);
      }
    }
  }
  for (const e of live) {
    collide(e.p, e.rig.bounds.radius * 0.8);
    e.p.y = waterlineOr(e, standHeight(e.p.x, e.p.z));
    e.rig.root.position.copy(e.p);
  }
  // then whatever overlap is left (a heavy body, or a light one the walls pushed back) moves the player out, last, so
  // no character is ever drawn inside another. Not on the zipline, and not through the Sleeper's charge (it rams you)
  for (const hero of targetablePlayers()) {
    if (!hero.alive || hero.zipping) continue;
    for (let pass = 0; pass < 2; pass++)
      for (const a of live) {
        if (a.kind === "sleeper" && a.state === "charge") continue;
        const dx = hero.pp.x - a.p.x,
          dz = hero.pp.z - a.p.z,
          d = Math.hypot(dx, dz),
          m = playerGap(a);
        if (d >= m - 0.01) continue;
        const nx = d > 1e-4 ? dx / d : Math.sin(hero.moveYaw + Math.PI),
          nz = d > 1e-4 ? dz / d : Math.cos(hero.moveYaw + Math.PI);
        hero.pp.x += nx * (m - d);
        hero.pp.z += nz * (m - d);
        collide(hero.pp, PLAYER.radius);
        hero.pp.y = standHeight(hero.pp.x, hero.pp.z);
      }
    for (const a of live) unpin(hero, a);
  }
}
/** the player pinned between a body and a wall or a prop (the foreman's yard drums, G1.5 boss pass glitch probe:
 *  0.09 u deep): the wall undid the push-out, so the body gives way by what is left. In the open a heavy body still
 *  holds its ground (the passes above move the player first) */
function unpin(hero: Player, a: Enemy) {
  if (a.kind === "sleeper" && a.state === "charge") return;
  const dx = a.p.x - hero.pp.x;
  const dz = a.p.z - hero.pp.z;
  const d = Math.hypot(dx, dz);
  const m = playerGap(a);
  if (d >= m - 0.01) return;
  const nx = d > 1e-4 ? dx / d : Math.sin(a.face);
  const nz = d > 1e-4 ? dz / d : Math.cos(a.face);
  a.p.x += nx * (m - d);
  a.p.z += nz * (m - d);
  collide(a.p, a.rig.bounds.radius * 0.8);
  a.p.y = waterlineOr(a, standHeight(a.p.x, a.p.z));
  a.rig.root.position.copy(a.p);
}
/** the player's body against other characters (a little under PLAYER.radius, so a melee hug still reads as contact) */
const PLAYER_BODY = 0.4;
/** big bodies don't get shoved by the player */
const heavy = (e: Enemy) => e.rig.bounds.radius >= 0.8;
/** how close the player's centre comes to an enemy's: a heavy body keeps its whole radius (the foreman's 1.2 u: at 0.8
 *  of it the hero still sank into his belly and arms; his swat reaches 2.7 u, a brute's slam 2.6, so every hit still
 *  lands) */
export const playerGap = (e: Enemy) => (heavy(e) ? e.rig.bounds.radius : e.rig.bounds.radius * 0.8) + PLAYER_BODY;

/** Fable's croc has its origin on the water line: in the swamp it rides the water, not the mud under it */
function waterlineOr(e: Enemy, ground: number) {
  const w = e.fauna === "croc" ? zoneAt(e.p.x, e.p.z)?.water : undefined;
  return w !== undefined ? Math.max(ground, w) : ground;
}
/** one AI step for every enemy. Each picks its own target (core/players.ts targetFor: the nearest player) and wakes
 *  within 32 u of it, so with more players every hero has enemies waking around them */
function moveStep(e: Enemy, dt: number, damp: boolean) {
  const nx = e.p.x + e.vel.x * dt,
    nz = e.p.z + e.vel.z * dt;
  if (walkable(nx, nz)) {
    e.p.x = nx;
    e.p.z = nz;
  } else if (damp) e.vel.multiplyScalar(0.3);
}
export function updateEnemies(dt: number) {
  for (const [ally, alert] of sharedAlerts) {
    alert.delay -= dt;
    if (alert.delay <= 0) {
      sharedAlerts.delete(ally);
      if (!ally.down && ["patrol", "return"].includes(ally.state)) {
        ally.lastSeen = alert.at;
        alertEnemy(ally);
      }
    }
  }
  const hunter = huntingBoss();
  for (const e of G.enemies) {
    const hero = targetFor(e.p),
      d = flat(e.p, hero.pp);
    // staggered activation (A05); a boss's hunt stays awake however far you run
    e.active = e.still ? true : (d < 32 || huntsWith(e, hunter)) && G.raidT >= (e.wakeAt ?? 0);
    e.flash = Math.max(0, e.flash - dt);
    windCue(e);
    if (e.down) {
      if (e.armed) {
        e.armed.glint.visible = false;
        e.armed.view.root.visible = false;
        if (e.armed.blade) e.armed.blade.visible = false;
      }
      const boss = bossBrains.get(e);
      // the KO beat, then the bar fades and the Hired Guns walk off
      if (boss) bossFrame(hero, e, boss.state === "down" ? NO_EVENTS : stepDown(hero, e, boss, dt), dt, bossNav);
      e.downT += dt;
      poseRig(e, dt);
      let stars = e.rig.root.getObjectByName("body-stars");
      if (!stars) {
        stars = koStars();
        e.rig.root.add(stars);
      }
      stars.position.y = 0.8;
      stars.rotation.y += dt * 2;
      // a looted body stops seeing stars: with its chevron gone (loot/raidloot.ts dropLoot), it reads as done
      stars.visible = !G.crates.some((c) => c.enemy === e && c.opened);
      continue;
    }
    if (!e.active) {
      e.rig.root.visible = d < 48;
      continue;
    }
    e.rig.root.visible = true;
    if (e.still) {
      // a bench target: stands, flashes, takes hits; a "knock" target also slides back from them
      if (e.still === "knock") {
        moveStep(e, dt, false);
        e.vel.multiplyScalar(Math.exp(-dt * 8));
        e.p.y = standHeight(e.p.x, e.p.z);
        e.rig.root.position.copy(e.p);
      }
      poseRig(e, dt);
      continue;
    }
    if (e.fauna) {
      // a boar or a croc: ai/fauna.ts runs its states and sets its velocity; this moves and poses it
      moveStep(e, dt, true);
      collide(e.p, e.rig.bounds.radius * 0.8);
      e.p.y = waterlineOr(e, standHeight(e.p.x, e.p.z));
      poseRig(e, dt);
      continue;
    }
    e.t -= dt;
    if (isBoss(e)) updateBoss(hero, e, dt);
    else if (hiredLeaving(e)) {
      /* ai/bossfight.ts walks them off the job */
    } else if (e.armed) {
      const go = huntsWith(e, hunter) ? huntGo : goTo; // a Hired Gun on his hunt walks the long way with him
      // a gunner fires only at what its target could see: this machine's screen, or a co-op guest's (enemy-sight.ts)
      const sees = hero.local ? onScreen : (p: THREE.Vector3) => nearView(p, hero);
      stepGunner(hero, e, dt, { go, patrol, alert: alertEnemy, onScreen: sees });
    } else if (e.group === "plantation-boss") updateEscort(hero, e, dt, d);
    else
      switch (e.kind) {
        case "wild":
          wild(hero, e, dt, d);
          break;
        case "bandit":
          bandit(hero, e, dt, d);
          break;
        case "brute":
          brute(hero, e, dt, d);
          break;
        case "sleeper":
          sleeper(hero, e, dt, d);
          break;
      }
    // (in the air, the foreman's leap, a body goes over what stands in its way: pushed out of props every frame he
    // came down where he took off, and "leapt" on the spot 33 times at a player behind a crate stack)
    if ((e.kind !== "sleeper" || e.state !== "charge") && !e.aloft) {
      moveStep(e, dt, true);
      collide(e.p, e.rig.bounds.radius * 0.8);
    }
    e.vel.multiplyScalar(
      e.state === "chase" ||
        e.state === "flee" ||
        e.state === "kite" ||
        e.state === "return" ||
        e.state === "patrol" ||
        e.state === "search" ||
        e.state === "fetch" ||
        (e.armed && ["reposition", "reload"].includes(e.state))
        ? 1
        : Math.exp(-dt * 8),
    );
    e.p.y = standHeight(e.p.x, e.p.z);
    poseRig(e, dt);
  }
  separate();
  updateRangs(dt);
  updatePuddles(dt);
  updateTells(dt);
}
const NO_EVENTS: readonly BossEvent[] = [];
