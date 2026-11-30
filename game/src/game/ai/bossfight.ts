// Foreman Knucklebark's fight in the world (the brain is ai/boss.ts, the numbers ai/bossdata.ts; ai/enemies.ts calls
// in here). This module owns what you see and feel of him: the tells on his body (clips, sound, dust, the lock glint;
// nothing drawn on the ground, the owner's call, BOSS_FINDINGS 1.8), where each hit lands, his barks, the boss bar
// feed and the KO beat. The charge is ai/bosstells.ts, the leap ai/bossleap.ts, the pound's wave ai/bosswave.ts, the
// yard's props, crates and drums ai/bossarena.ts, the Hired Guns ai/bosshired.ts.
// Fairness rules it keeps (BOSS_FINDINGS 2.5):
//  - nothing hits you that wasn't telegraphed on screen first: every hit is checked against the area locked at the
//    wind-up and line of sight, and no wind-up starts off-screen (the brain needs onScreen)
//  - one telegraph at a time: escorts and Hired Guns hold fire while he winds up or charges
//  - a way out: you outrun him at a sprint; out of his sight he searches where he lost you, then gives up and
//    walks home (Moo, 2026-11-28). The Hired Guns' contract runs out, and voids when he falls or goes home
import * as THREE from "three";
import { G, flat, type Enemy } from "../core/state";
import { bossInYard, inAttackArea, staffHold, type BossBrain, type BossEvent } from "./boss";
import { clearWaves, startWave, updateWaves, waveList, waveReach, waveWarmKit } from "./bosswave";
import { leapEnds, leapFly, leapLands, leapOff, newLeap } from "./bossleap";
import { BOSS, BOSS_HINTS, BOSS_TELLS } from "./bossdata";
import type { BossAttack, BossPoint } from "./bossdata";
import { los } from "../world/grid";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { hud } from "../ui/hudport";
import { clearPuddles, puddleWarmKit } from "../world/hazards";
import { walkable } from "../world/grid-core";
import { gunnerHooks } from "./gunners";
import { glint, dust, tellWarmKit } from "./telegraph";
import { cameraBeat } from "../render/camerabeat";
import * as arena from "./bossarena";
import { charge, laneClear, resetCharge, tells } from "./bosstells";
import { callIn, crewStep, isHired, newCrew, type CrewNav, type CrewState } from "./bosshired";
import { inFiringSlot } from "./bossyard";
import { updateBossProps, resetBossProps } from "./bossprops";
import { BOSS_ANIM } from "./bossanim";
import { bossTop } from "./bosspose";
import { CLIP_INFO } from "../actors/clipinfo";
import type { Player } from "../core/state";
import { holdWorld } from "../core/session";
import { FEEL, Fight, STUN_STAR, bark, feedBar, fights, platesAndTaunts, starsAndFume, tmp } from "./bossfight-show";

export type BossNav = CrewNav & { mark: (e: Enemy, glyph?: "!" | "?") => void };
export const bossFights = () => fights;

/** a new raid: no fight and no puddles (ai/enemies.ts spawnEnemies) */
export function resetBossFight() {
  for (const [e, f] of fights) leapEnds(f.leap, e);
  fights.clear();
  clearPuddles();
  clearWaves();
  resetBossProps();
}
export function initBossFight(boss: Enemy, brain: BossBrain) {
  boss.top = (out) => bossTop(boss, out); // his health bar rides the top of his clips (ui/hud.ts, ui/hudboss.ts)
  gunnerHooks.mayShoot = mayShoot;
  gunnerHooks.damageScale = (e) => (isHired(e) ? BOSS.hired.damage : 1);
  fights.set(boss, {
    brain,
    yard: arena.spawnArena(),
    crew: newCrew(),
    tell: { tellT: 0, glinted: false },
    run: { from: null, stall: 0, hit: false },
    leap: newLeap(),
    plated: 0,
    tinkT: 0,
    platedHint: false,
    shotsAtLastHit: 0,
    lastHp: boss.hp,
    barkCd: 0,
    taunts: 0,
    started: false,
    roaming: false,
    startedAt: -1,
    koCardAt: -1,
    lastLine: "",
    shedAt: -1,
    radioAt: -1,
    solo: false,
    koAt: -1,
    stars: null,
    fume: 0,
    sparkT: 0,
    reel: 0,
    pin: { x: boss.p.x, z: boss.p.z, t: 0 },
  });
}
/** fairness: Hired Guns on his contract fire in their slots only, never while he telegraphs or charges, and never
 *  while he is open */
function mayShoot(e: Enemy) {
  if (!isHired(e)) return true;
  if (!inFiringSlot(e.id, G.raidT)) return false;
  for (const f of fights.values()) if (staffHold(f.brain)) return false;
  return true;
}
/** a charge at you from where he stands would reach you (nothing solid between; ai/bosstells.ts laneClear) */
export function bossLaneClear(hero: Player, e: Enemy): boolean {
  return laneClear(fights.get(e)?.yard ?? null, e, hero.pp);
}
/** the standing drum he would fetch for a Spill: the nearest within BOSS.drum.reach, or null. The point is reused */
export function bossDrum(e: Enemy): BossPoint | null {
  const f = fights.get(e);
  const drum = f && arena.nearestDrum(f.yard, e.p, BOSS.drum.reach);
  if (!drum) return null;
  drumAt.x = drum.x;
  drumAt.z = drum.z;
  return drumAt;
}
const drumAt = { x: 0, z: 0 };
/** is this a Hired Gun on the foreman's contract walking off the job (enemies.ts skips their gun brain) */
export function hiredLeaving(e: Enemy): boolean {
  if (!isHired(e)) return false;
  for (const f of fights.values()) if (f.crew.leaving && f.crew.hired.includes(e)) return true;
  return false;
}

// ---------------------------------------------------------------- the frame
/** the boss's frame: runs after stepBoss (enemies.ts) with the events it raised */
export function bossFrame(hero: Player, e: Enemy, events: readonly BossEvent[], dt: number, nav: BossNav) {
  const f = fights.get(e);
  if (!f) return;
  f.barkCd -= dt;
  for (const ev of events) onEvent(hero, f, e, ev, nav);
  fightStarts(hero, f, e);
  platesAndTaunts(hero, f, e, dt);
  tells(f.tell, f.brain, f.yard, e, dt);
  const b = f.brain;
  if (WALKING.includes(b.state)) arena.shoulderThrough(f.yard, e.p, e.rig.bounds.radius * 0.8, pinned(f, e, dt));
  if (b.state === "active" && b.attack === "leap") leapFly(f.leap, b, e);
  else if (f.leap.up) leapEnds(f.leap, e); // cut short in the air (you went down mid-flight): he is on the ground
  if (b.state !== "active" || b.attack !== "charge") resetCharge(f.run);
  else if (charge(hero, f.run, b, f.yard, e, dt)) bark(f, e, "hurt");
  if (arena.updateFlying(hero, f.yard, dt)) bark(f, e, "hurt");
  if (updateWaves(hero, dt)) bark(f, e, "hurt");
  updateBossProps(dt);
  if (f.radioAt > 0 && G.raidT >= f.radioAt) {
    f.radioAt = -1;
    bark(f, e, "radio"); // a phase change cuts in (BOSS_VOICE.override)
  }
  if (f.shedAt > 0 && G.raidT >= f.shedAt) platesOff(f, e);
  if (f.koCardAt > 0 && G.raidT >= f.koCardAt) {
    f.koCardAt = -1; // the card waits for his fall to finish (defeat_boss) so it never covers it
    hud.banner(BOSS_HINTS.koTitle, BOSS_HINTS.koSub, { force: true, low: true }); // under the hero, clear of him
  }
  starsAndFume(f, e, dt);
  crew(hero, f, e, dt, nav);
  feedBar(hero, f, e);
}
/** his Hired Guns: on the contract while he fights in phase 2, off the clock when his plates come off, he goes home
 *  or he falls */
function crew(hero: Player, f: Fight, e: Enemy, dt: number, nav: BossNav) {
  const b = f.brain;
  const down = e.down || b.state === "down";
  const state: CrewState = down ? "down" : b.state === "return" || b.phase === 3 ? "home" : "fighting";
  const roaming = b.hunting && !(bossInYard(b, e.p) && bossInYard(b, hero.pp));
  const bothDown = crewStep(f.crew, state, dt, nav, roaming ? b.lastKnown : null, e.p);
  if (!bothDown || f.solo) return;
  f.solo = true;
  bark(f, e, "myself");
}
/** walking and making no headway for FEEL.pinAfter s (true on the frame that runs out; the count starts again) */
function pinned(f: Fight, e: Enemy, dt: number): boolean {
  const p = f.pin;
  if (Math.hypot(e.p.x - p.x, e.p.z - p.z) > FEEL.pinMove) {
    p.x = e.p.x;
    p.z = e.p.z;
    p.t = 0;
    return false;
  }
  p.t += dt;
  if (p.t < FEEL.pinAfter) return false;
  p.t = 0;
  return true;
}
/** the states he walks in (his own crates give way to him then) */
const WALKING: readonly string[] = ["chase", "search", "fetch", "return"];
function onEvent(hero: Player, f: Fight, e: Enemy, ev: BossEvent, nav: BossNav) {
  if (ev.type === "windup") windupStarts(f, e, ev.attack, ev.combo);
  else if (ev.type === "lock") {
    sfx("notice", 0.8); // head down: the charge is locked
    glint(e);
    f.tell.glinted = true;
  } else if (ev.type === "attack") land(hero, f, e, ev.attack, ev.yaw, ev.target);
  else if (ev.type === "land") touchdown(hero, f, e, ev.wave);
  else if (ev.type === "stun") stunned(f, e, ev.kind);
  else if (ev.type === "shrug") shrugOff(e);
  else if (ev.type === "skid") floatText("skrrt", tmp.set(e.p.x, e.p.y + 3, e.p.z), "#5a4a6a", 18);
  else if (ev.type === "phase") phaseShift(f, e, ev.phase);
  else if (ev.type === "radio") callIn(f.crew, e.p, hero.pp, bossInYard(f.brain, e.p));
  else if (ev.type === "shed") f.shedAt = G.raidT + FEEL.shedDelay;
  else if (ev.type === "lost") {
    nav.mark(e, "?"); // the same language as the grunts: "?" he lost you, "!" he has you again
    bark(f, e, "lost");
  } else if (ev.type === "giveUp") bark(f, e, "giveUp");
  else if (ev.type === "lastWords") bark(f, e, "lastWords");
  else if (ev.type === "down") knockedOut(hero, f, e);
}
/** which line a wind-up gets: the chain's name on its first swing, the move's own otherwise; later links say nothing */
function windupBark(attack: BossAttack, combo: boolean) {
  if (attack === "swipe") return combo ? "combo" : "swipe";
  if (attack === "swipe2" || (combo && attack === "slam")) return null;
  return attack === "drum" ? "spill" : attack;
}
function windupStarts(f: Fight, e: Enemy, attack: BossAttack, combo: boolean) {
  const [name, gain] = BOSS_TELLS.sfx[attack];
  sfx(name, gain);
  f.tell.glinted = false;
  f.tell.tellT = 0;
  const line = windupBark(attack, combo);
  if (line) bark(f, e, line);
  if (attack === "toss") arena.hoistCrate(f.yard, e);
  if (attack === "drum") arena.hoistDrum(f.yard, arena.nearestDrum(f.yard, e.p, BOSS.drum.grab + 1) ?? e.p);
}
function stunned(f: Fight, e: Enemy, kind: "charge" | "stagger") {
  const thunk = kind === "charge";
  G.stage.trauma = Math.min(1, G.stage.trauma + (thunk ? 0.6 : 0.35));
  holdWorld(0.08);
  sfx(thunk ? "thunk" : "bonk");
  const text = thunk ? "THUNK!" : "STAGGERED!";
  floatText(text, tmp.set(e.p.x, e.p.y + e.rig.bounds.height + 1.1, e.p.z), "#ffd84a", thunk ? 26 : 24);
  bark(f, e, thunk ? "stunCharge" : "stagger");
}
/** the stun had cost him all a stun may (BOSS.stunCap): his plates clank back into place and he is getting up */
function shrugOff(e: Enemy) {
  sfx("thunk", 0.7);
  e.flash = Math.max(e.flash, 0.14);
  burst(tmp.set(e.p.x, e.p.y + e.rig.bounds.height * 0.6, e.p.z), 14, "#c9d2dc", 1.4, 1.2);
  floatText("CLANK", tmp.set(e.p.x, e.p.y + e.rig.bounds.height + 0.9, e.p.z), "#c9d2dc", 20);
}
function fightStarts(hero: Player, f: Fight, e: Enemy) {
  const state = f.brain.state;
  if (!f.started && (state === "chase" || state === "windup")) {
    f.started = true;
    f.startedAt = G.raidT;
    f.shotsAtLastHit = hero.log.shots;
    bark(f, e, "intro");
  }
  if (f.started && !f.roaming && f.brain.hunting && !bossInYard(f.brain, e.p)) {
    f.roaming = true; // he has followed you out of his yard: he isn't stopping
    bark(f, e, "hunt");
  }
}

// ---------------------------------------------------------------- landing hits, phases, KO
const HIT_NAME = { swipe: "foreman swipe", swipe2: "foreman swipe", slam: "foreman slam" } as const;
function land(hero: Player, f: Fight, e: Enemy, attack: BossAttack, yaw: number, target: BossPoint) {
  if (attack === "charge") {
    sfx("roar", 0.8);
    return;
  }
  if (attack === "leap") {
    leapOff(f.leap, f.brain, e);
    return;
  }
  if (attack === "toss" || attack === "drum") {
    arena.throwHeld(f.yard, e, target);
    return;
  }
  if (attack === "slam") poundLands(f, e);
  else {
    sfx("swing");
    burst(tmp.set(e.p.x + Math.sin(yaw) * 1.6, e.p.y + 1.2, e.p.z + Math.cos(yaw) * 1.6), 10, "#ffd84a", 1);
  }
  if (!inAttackArea(attack, e.p, yaw, target, hero.pp) || !los(e.p.x, e.p.z, hero.pp.x, hero.pp.z)) return;
  if (hurtPlayer(hero, e.p, HIT_NAME[attack], BOSS[attack].damage, undefined, BOSS.blunt)) bark(f, e, "hurt");
}
/** his fists hit the ground: dust and cracks, the wall of dust sets off, and from phase 2 it flattens what's near */
function poundLands(f: Fight, e: Enemy) {
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.5);
  burst(tmp.set(e.p.x, e.p.y + 0.3, e.p.z), 28, "#c9a46a", 1.6, 2.2);
  burst(tmp.set(e.p.x, e.p.y + 0.1, e.p.z), 10, "#5a4630", 0.9, 1.6);
  sfx("slam");
  startWave(e.p.x, e.p.z);
  if (f.brain.phase >= 2) arena.flattenAround(f.yard, e.p, BOSS.slam.radius);
}
/** the leap comes down (phase 3's leap-pound throws the wave from where he lands) */
function touchdown(hero: Player, f: Fight, e: Enemy, wave: boolean) {
  if (leapLands(hero, f.leap, f.brain, e)) bark(f, e, "hurt");
  if (wave) startWave(e.p.x, e.p.z, BOSS.slam.wave.landDelay);
}
function phaseShift(f: Fight, e: Enemy, phase: number) {
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.55);
  sfx("roar");
  arena.clearCrates(f.yard);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    dust(tmp.set(e.p.x + Math.cos(a) * 1.4, e.p.y, e.p.z + Math.sin(a) * 1.4), 2); // the roar kicks up the yard
  }
  // the bar's status line says the counter (ui/hudboss.ts); the radio line waits for the walkie (bossanim.ts radio)
  if (phase === 2) f.radioAt = G.raidT + BOSS_ANIM.roar.radioAt;
  else bark(f, e, "overtime");
}
/** phase 3: the roar's arms-wide beat bursts his plates off; from here no shot glances (ai/bossrules.ts bossDamage) */
function platesOff(f: Fight, e: Enemy) {
  f.shedAt = -1;
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.45);
  sfx("thunk");
  e.rig.shedPlates?.();
  const chest = tmp.set(e.p.x, e.p.y + e.rig.bounds.height * 0.6, e.p.z);
  burst(chest, 30, "#c9d2dc", 2.4, 2.2);
  burst(chest, 12, "#ffd84a", 1.8, 1.8);
}
function knockedOut(hero: Player, f: Fight, e: Enemy) {
  arena.clearCrates(f.yard);
  clearWaves();
  leapEnds(f.leap, e);
  e.rig.root.scale.set(1, 1, 1);
  e.rig.root.rotation.x = 0;
  f.koAt = G.raidT;
  f.koCardAt = G.raidT + CLIP_INFO.defeat_boss.dur;
  // the KO beat lives in the camera, not the sim clock, and frames his fall (he was off screen under a hero-centred
  // punch-in, Fable's wiring review 2026-11-20)
  cameraBeat(FEEL.ko.beatDepth, FEEL.ko.beatSeconds, () => koAim(hero, e));
  G.stage.trauma = Math.min(1, G.stage.trauma + FEEL.ko.trauma);
  bark(f, e, "ko");
  burst(tmp.set(e.p.x, e.p.y + 2, e.p.z), 40, "#ffd84a", 2.2, 1.8);
  if (f.stars) f.stars.visible = false;
}
/** the KO beat's aim: on the line from the hero to his falling body, FEEL.ko.aimShare of the way to him */
const koAt = new THREE.Vector3();
function koAim(hero: Player, e: Enemy) {
  (e.rig.sockets.body ?? e.rig.root).getWorldPosition(koAt);
  return koAt.lerp(hero.pp, 1 - FEEL.ko.aimShare);
}
/** stage.warm's stand-ins for the fight's first-use effects (core/raid.ts): his stars, the tells, the crate shadow,
 *  the pound's wave and the molasses, so none compiles a program mid-fight (PERF_PLAN follow-up 10) */
export function bossWarmKit(): THREE.Object3D[] {
  return [
    new THREE.Mesh(STUN_STAR.geo, STUN_STAR.mat),
    ...tellWarmKit(),
    ...arena.arenaWarmKit(),
    ...waveWarmKit(),
    ...puddleWarmKit(),
  ];
}

// ---------------------------------------------------------------- what the bot, the fixtures and captures read
/** one danger as the tells announce it: the attack, where he stands when it lands and faces, where it lands, and
 *  seconds until it does. A wave carries how far its front has come (r) from `at` */
export type BossThreat = {
  attack: BossAttack | "wave";
  at: BossPoint;
  yaw: number;
  target: BossPoint;
  left: number;
  r?: number;
  /** one tell across the frames it is listed under two shapes (the forehand, announced by the backhand before its
   *  own wind-up starts): a reader's reaction lag counts from when it first saw this key */
  key?: string;
};
/** every danger area right now (a wind-up once its area is fixed, the charge while he runs, the leap once he is in
 *  the air, each crate or drum in flight, each wave still rolling toward the hero). core/botdrive.ts hands these to
 *  the bot (bot ticks only) and the fixtures read the same list (dev/game-handle.ts): one feed for every player */
export function bossThreats(hero: Player): BossThreat[] {
  const out: BossThreat[] = [];
  for (const [e, f] of fights) {
    const b = f.brain;
    const here = { x: e.p.x, z: e.p.z };
    const runIn = Math.max(0, flat(e.p, hero.pp) - 1.5) / BOSS.charge.speed;
    const target = { ...b.target };
    if (b.state === "windup" && b.locked && b.attack !== "swipe2")
      out.push({ attack: b.attack, at: standAt(e, b), yaw: b.lockedYaw, target, left: hitIn(b, runIn) });
    const second = forehandDue(e, b, hero);
    if (second) out.push(second);
    // the leap is one tell from his crouch to his landing: through the crouch its area is round you (it follows
    // you until he leaves the ground), then round the spot he took off for
    const leapKey = `leap#${b.stats.attacks.leap}`;
    if (b.state === "windup" && b.attack === "leap") {
      const under = { x: hero.pp.x, z: hero.pp.z };
      out.push({
        attack: "leap",
        at: here,
        yaw: b.lockedYaw,
        target: under,
        left: b.timer + BOSS.leap.flight,
        key: leapKey,
      });
    }
    if (b.state === "active") {
      const leap = b.attack === "leap";
      const left = leap ? b.timer : Math.max(0.05, runIn);
      const key = leap ? `leap#${b.stats.attacks.leap - 1}` : undefined;
      out.push({ attack: b.attack, at: here, yaw: b.lockedYaw, target, left, key });
    }
    for (const c of f.yard.flying) {
      const attack = c.kind === "drum" ? "drum" : "toss";
      out.push({ attack, at: { ...c.to }, yaw: 0, target: { ...c.to }, left: arena.flightLeft(c) });
    }
  }
  for (const [e, f] of fights) {
    const due = waveDue(e, f.brain);
    const left = due && waveReach(due, hero.pp);
    if (due && left !== null)
      out.push({ attack: "wave", at: { x: due.x, z: due.z }, yaw: 0, target: due, left, r: due.r });
  }
  for (const w of waveList()) {
    const left = w.done ? null : waveReach(w, hero.pp);
    if (left !== null)
      out.push({ attack: "wave", at: { x: w.x, z: w.z }, yaw: 0, target: { x: w.x, z: w.z }, left, r: w.r });
  }
  return out;
}
/** the wave a pound's wind-up (or a leap-pound's flight) is about to throw, as it will be when it sets off: the
 *  player can see it coming from his raised fists, so the feed lists it before it exists */
function waveDue(e: Enemy, b: BossBrain) {
  const pound = b.state === "windup" && b.attack === "slam";
  const leap = b.state === "active" && b.attack === "leap" && b.landWave;
  if (!pound && !leap) return null;
  const at = leap ? b.target : e.p;
  const delay = leap ? BOSS.slam.wave.landDelay : BOSS.slam.wave.delay;
  return { x: at.x, z: at.z, r: BOSS.slam.radius, wait: b.timer + delay };
}
/** the Backhand Double's second swing, listed from the moment the first winds up: the backhand never comes alone,
 *  and "DOUBLE SHIFT!" says so. It will re-aim at where you are and step in, so until its own wind-up starts the
 *  area is his reach from a step toward you now */
function forehandDue(e: Enemy, b: BossBrain, hero: Player): BossThreat | null {
  const key = `swipe2#${b.stats.attacks.swipe2}`;
  const S = BOSS.swipe2;
  if (b.state === "windup" && b.attack === "swipe2") {
    return { attack: "swipe2", at: standAt(e, b), yaw: b.lockedYaw, target: { ...b.target }, left: b.timer, key };
  }
  const coming = b.queue[0] === "swipe2" && (b.state === "windup" || b.state === "recover");
  if (!coming) return null;
  const yaw = Math.atan2(hero.pp.x - e.p.x, hero.pp.z - e.p.z);
  const at = { x: e.p.x + Math.sin(yaw) * S.step, z: e.p.z + Math.cos(yaw) * S.step };
  const wait = b.state === "windup" ? b.timer + BOSS.comboGap : b.timer;
  return { attack: "swipe2", at, yaw, target: { x: hero.pp.x, z: hero.pp.z }, left: wait + S.windup, key };
}
/** seconds until a locked wind-up lands on the hero */
function hitIn(b: BossBrain, runIn: number) {
  if (b.attack === "toss") return b.timer + BOSS.toss.flight;
  if (b.attack === "drum") return b.timer + BOSS.drum.flight;
  return b.attack === "charge" ? b.timer + runIn : b.timer;
}
/** where he stands when a wind-up lands: the second swing carries him the rest of its step in */
function standAt(e: Enemy, b: BossBrain): BossPoint {
  if (b.attack !== "swipe2") return { x: e.p.x, z: e.p.z };
  const left = (b.timer / BOSS.swipe2.windup) * BOSS.swipe2.step;
  const x = e.p.x + Math.sin(b.lockedYaw) * left;
  const z = e.p.z + Math.cos(b.lockedYaw) * left;
  return walkable(x, z) ? { x, z } : { x: e.p.x, z: e.p.z };
}
