// Foreman Knucklebark's body in the world: the view his brain reads (ai/bossbrain.ts: HP, where you are, whether he
// sees you), his walk, turn and hunt, his KO beat, the Hired Guns he calls and the two escorts who fight beside him.
// The fight around him is ai/bossfight.ts. Out of ai/enemies.ts (code-health C).
import { G, V, flat, type Enemy } from "../core/state";
import { ENEMY } from "../combat/weapons";
import { los } from "../world/grid";
import { sfx } from "../core/audio";
import { BOSS, stepBoss, escortMayAttack, bossInYard, type BossBrain, type BossView } from "./boss";
import { bossDrum, bossFrame, bossLaneClear, type BossNav } from "./bossfight";
import { walkable } from "../world/grid-core";
import { alertEnemy, bossBrains, mark } from "./senses";
import { targetFor } from "../core/players";
import type { Player } from "../core/state";
import { goTo, huntGo, onScreen, unwedge } from "./enemy-nav";
import { wild } from "./enemy-kinds";
import { attackVisible, toPlayer } from "./enemy-sight";
import { spawnFaction } from "./enemy-spawn";

/** the foreman's body in the world (his brain is ai/bossbrain.ts, the fight around him ai/bossfight.ts). One view
 *  object is reused every frame (no per-frame allocation) */
let viewBoss: Enemy | null = null;
const bossView: BossView = {
  hp: 0,
  position: V(0, 0),
  target: V(0, 0),
  visible: false,
  onScreen: false,
  alive: true,
  inYard: true,
  laneClear: () => !viewBoss || bossLaneClear(targetFor(viewBoss.p), viewBoss),
  targetVel: V(0, 0),
  drum: null,
};
/** facing decides what his plates cover (ai/bossrules.ts plateFactor): he turns at most this fast while he squares
 *  up to you, so you can still circle him */
const BOSS_TURN = 5;
export function updateBoss(hero: Player, e: Enemy, dt: number) {
  const brain = bossBrains.get(e)!;
  const before = brain.state;
  const v = bossView;
  viewBoss = e;
  v.hp = e.hp;
  v.maxHp = e.max;
  v.position = e.p;
  v.target = hero.pp;
  v.visible =
    hero.alive && !hero.zipping && flat(e.p, hero.pp) <= BOSS.sight && los(e.p.x, e.p.z, hero.pp.x, hero.pp.z);
  v.onScreen = attackVisible(e, hero);
  v.alive = hero.alive;
  v.inYard = bossInYard(brain, e.p) && bossInYard(brain, hero.pp);
  v.targetVel = hero.vel;
  v.drum = v.inYard ? bossDrum(e) : null;
  const events = stepBoss(brain, v, dt);
  e.state = brain.state;
  e.t = brain.timer;
  bossWalk(hero, e, brain, dt);
  bossFacing(hero, e, brain, dt);
  if (brain.state === "notice" && before !== "notice") {
    mark(e);
    sfx("notice");
  }
  bossFrame(hero, e, events, dt, bossNav);
}
/** a KO'd foreman's brain still steps once to raise the "down" event */
export function stepDown(hero: Player, e: Enemy, brain: BossBrain, dt: number) {
  const v = bossView;
  v.hp = 0;
  v.position = e.p;
  v.target = hero.pp;
  v.visible = false;
  v.onScreen = false;
  v.alive = hero.alive;
  v.inYard = bossInYard(brain, e.p);
  v.drum = null;
  return stepBoss(brain, v, dt);
}
/** between moves he closes on you: in his yard straight at you, out on the hunt to where he last saw or heard you
 *  (brain.lastKnown: never idle, ai/bossbrain.ts track). Fetching a drum he walks to it with his back to you, and the
 *  second swing of the backhand carries him a step in */
function bossWalk(hero: Player, e: Enemy, brain: BossBrain, dt: number) {
  const speed = BOSS.speed[brain.phase - 1];
  const face0 = e.face;
  if (brain.state === "chase") {
    if (bossView.inYard) {
      goTo(e, hero.pp.x, hero.pp.z, speed, dt);
      // the yard reaches 30 u, so the hero can stand on its rim while he walks into a block the 1 u nav grid lets
      // through: he walked in place there for 650 s (12-gate matrix, seed 11; tools/bosshunt.mjs rim)
      unwedge(e, hero.pp, dt);
    } else huntGo(e, brain.lastKnown.x, brain.lastKnown.z, speed, dt);
    e.face = face0; // goTo faces the way he walks; he faces you instead (bossFacing)
  } else if (brain.state === "fetch") goTo(e, brain.target.x, brain.target.z, speed * BOSS.drum.fetchPace, dt);
  else if (brain.state === "search") lookAround(e, brain, speed * SEARCH_PACE, dt);
  else if (brain.state === "return") huntGo(e, e.home.x, e.home.z, speed, dt);
  else {
    e.vel.set(0, 0, 0);
    if (brain.state === "windup" && brain.attack === "swipe2") stepIn(hero, e, brain, dt);
  }
}
/** searching: he walks from one spot to the next round where he lost you, a new one every BOSS.hunt.look s (the
 *  golden angle spreads them round the circle) */
function lookAround(e: Enemy, brain: BossBrain, speed: number, dt: number) {
  const a = Math.floor(brain.timer / BOSS.hunt.look) * 2.4;
  const x = brain.target.x + Math.sin(a) * BOSS.hunt.wander;
  const z = brain.target.z + Math.cos(a) * BOSS.hunt.wander;
  if (flat(e.p, { x, z }) > 0.8) huntGo(e, x, z, speed, dt);
  else e.vel.set(0, 0, 0);
}
/** he searches at this share of his chase speed */
const SEARCH_PACE = 0.6;
/** the forehand's step: BOSS.swipe2.step u along the swing's line over its wind-up, stopping short of you and of
 *  anything solid */
function stepIn(hero: Player, e: Enemy, brain: BossBrain, dt: number) {
  const pace = (BOSS.swipe2.step / BOSS.swipe2.windup) * dt;
  const x = e.p.x + Math.sin(brain.lockedYaw) * pace;
  const z = e.p.z + Math.cos(brain.lockedYaw) * pace;
  const reach = e.rig.bounds.radius;
  const ahead = walkable(x + Math.sin(brain.lockedYaw) * reach, z + Math.cos(brain.lockedYaw) * reach);
  if (!ahead || Math.hypot(hero.pp.x - x, hero.pp.z - z) < reach + STEP_SHORT) return;
  e.p.x = x;
  e.p.z = z;
}
/** the step in stops this far short of your middle, past his own radius (your body is 0.4 u, ai/enemies.ts) */
const STEP_SHORT = 0.7;
/** he squares up to you while he chases, roars or notices you, and stays committed to the locked direction from
 *  wind-up to recovery */
function bossFacing(hero: Player, e: Enemy, brain: BossBrain, dt: number) {
  if (brain.state === "windup" || brain.state === "active") {
    e.face = brain.lockedYaw;
    return;
  }
  // fetching he faces the drum he is walking to (goTo): his back is yours. Searching he faces where he looks
  if (brain.state === "fetch" || brain.state === "search") return;
  const squaring = brain.state === "chase" || brain.state === "roar" || brain.state === "notice";
  if (!squaring || !hero.alive) return;
  const want = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
  const d = Math.atan2(Math.sin(want - e.face), Math.cos(want - e.face));
  e.face += Math.sign(d) * Math.min(Math.abs(d), BOSS_TURN * dt);
}
export const bossNav: BossNav = {
  go: goTo,
  onScreen,
  mark,
  hire: (x, z, index) => {
    const me = targetFor({ x, z }); // the player the hired guns come for
    const h = spawnFaction(x, z, "hired", BOSS.hired.gun, "plantation-hired");
    h.tag = "foreman-hired";
    h.hp = h.max = BOSS.hired.hp;
    h.face = Math.atan2(me.pp.x - x, me.pp.z - z);
    h.lastSeen = me.pp.clone();
    alertEnemy(h);
    h.t = 0.6 + index * 0.5;
    mark(h);
    return h;
  },
};
/** past this, an escort on his hunt walks to you instead of kiting (ENEMY.wild keep and range are inside it) */
const ESCORT_CATCH_UP = 20;
export function updateEscort(hero: Player, e: Enemy, dt: number, distance: number) {
  const leader = [...bossBrains].find(([boss]) => boss.group === e.group);
  if (!leader) {
    wild(hero, e, dt, distance);
    return;
  }
  const [, brain] = leader;
  const index = e.tag === "foreman-escort-0" ? 0 : 1;
  if (brain.state === "return") {
    e.state = "return";
    huntGo(e, e.home.x, e.home.z, ENEMY.wild.speed, dt);
    return;
  }
  // on his hunt they come too: out of throwing range they close in on you (a wild monkey alone would give up at 26 u)
  if (brain.hunting && distance > ESCORT_CATCH_UP) {
    e.state = "kite";
    huntGo(e, hero.pp.x, hero.pp.z, ENEMY.wild.speed, dt);
    return;
  }
  if (brain.hunting && e.state === "return") e.state = "kite";
  if (brain.state !== "patrol" && e.state === "patrol") {
    e.state = "notice";
    e.t = BOSS.reaction + index * 0.4;
    mark(e);
  }
  if (!escortMayAttack(brain, index, G.raidT) && ["windup", "kite"].includes(e.state)) {
    e.state = "kite";
    e.t = 0.15;
    const target = toPlayer(hero, e).normalize();
    e.face = Math.atan2(target.x, target.z);
    if (distance > 8.5) goTo(e, hero.pp.x, hero.pp.z, ENEMY.wild.speed, dt);
    else e.vel.copy(target).multiplyScalar(distance < 7 ? -1.5 : 0);
    return;
  }
  wild(hero, e, dt, distance);
}
