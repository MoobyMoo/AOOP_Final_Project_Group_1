// Foreman Knucklebark's fight in the world (the brain is ai/boss.ts, the numbers ai/bossdata.ts; ai/enemies.ts calls
// in here). This module owns what you see and feel of him: the tells on his body (pose, sound, dust, the lock glint;
// nothing drawn on the ground, the owner's call, BOSS_FINDINGS 1.8), the charge and what it thunks into, his barks,
// the boss bar feed and the KO beat. The yard's props and crates are ai/bossarena.ts; the Hired Guns ai/bosshired.ts.
// Fairness rules it keeps (BOSS_FINDINGS 2.5):
//  - nothing hits you that wasn't telegraphed on screen first: every hit is checked against the area locked at the
//    wind-up and line of sight, and no wind-up starts off-screen (the brain needs onScreen)
//  - one telegraph at a time: escorts and Hired Guns hold fire while he winds up or charges
//  - a way out: you outrun him at a sprint and extract (there is no leash: he hunts you for the raid); the Hired
//    Guns' contract runs out, and voids when he falls
import * as THREE from "three";
import { G, flat, type Enemy } from "../core/state";
import { bossGuarded, bossInYard, bossTelegraphing, inAttackArea, type BossBrain, type BossEvent } from "./boss";
import { BOSS, BOSS_BARKS, BOSS_HINTS, BOSS_TELLS, BOSS_VOICE } from "./bossdata";
import type { BossAttack, BossBark, BossPoint } from "./bossdata";
import { los } from "../world/grid";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player-hit";
import { hud } from "../ui/hudport";
import type { BossBar } from "../ui/hudboss";
import { clearPuddles, puddleWarmKit } from "../world/hazards";
import { gunnerHooks } from "./gunners";
import { glint, dust, impactRing, tellWarmKit } from "./telegraph";
import { cameraBeat } from "../render/camerabeat";
import * as arena from "./bossarena";
import { charge, laneClear, resetCharge, tells, type ChargeState, type TellState } from "./bosstells";
import { callIn, crewStep, isHired, newCrew, type Crew, type CrewNav, type CrewState } from "./bosshired";
import { inFiringSlot } from "./bossyard";
import { updateBossProps, resetBossProps } from "./bossprops";
import { BOSS_ANIM } from "./bossanim";
import { bossTop } from "./bosspose";
import { CLIP_INFO } from "../actors/clipinfo";
import type { Player } from "../core/state";
import { holdWorld } from "../core/session";
import { cosmeticRandom } from "../core/rngs";

export type BossNav = CrewNav & { mark: (e: Enemy) => void };

/** feedback timings: the plate "tink" throttle and hint, the miss taunt, the KO beat (bark spacing: BOSS_VOICE).
 *  platedHintBar: the hint waits this long after the boss bar is up (it used to show ~4 s before the bar and the
 *  intro bark, Fable's hunt review 2026-11-20). barkAbove: the bubble's tail over the top of his body (bossTop).
 *  ko.aimShare: the KO beat frames the hero-foreman line this far toward him, so his fall is in the middle of the
 *  shot and the hero stays in it */
const FEEL = {
  tinkEvery: 0.35,
  platedHintAfter: 12,
  platedHintBar: 1.2,
  missTauntAfter: 6,
  barShowRange: 26,
  barAfterKo: 4,
  spillDelay: 1.0,
  barkAbove: 0.5,
  ko: { beatDepth: 0.18, beatSeconds: 1.6, trauma: 0.7, aimShare: 0.8 },
} as const;

type Fight = {
  brain: BossBrain;
  yard: arena.Arena;
  crew: Crew;
  tell: TellState;
  run: ChargeState;
  plated: number;
  tinkT: number;
  platedHint: boolean;
  shotsAtLastHit: number;
  lastHp: number;
  barkCd: number;
  taunts: number;
  started: boolean;
  /** he has followed you out of his yard (the hunt bark plays once) */
  roaming: boolean;
  /** raid time the fight (and the boss bar) started, the KO card's time, and the last line he said */
  startedAt: number;
  koCardAt: number;
  lastLine: string;
  spillAt: number;
  radioAt: number;
  koAt: number;
  stars: THREE.Group | null;
  fume: number;
};
const fights = new Map<Enemy, Fight>();
export const bossFights = () => fights;
/** scratch values the per-frame paths reuse (CODE_STANDARDS 7) */
const tmp = new THREE.Vector3();
const bar: BossBar = {
  name: BOSS.name,
  title: BOSS.title,
  hp: 0,
  max: 1,
  phase: 1,
  stagger: 0,
  stunned: false,
  down: false,
  marks: BOSS.phaseAt,
  guarded: false,
  guardWhy: "hired",
  enemy: null,
  hunting: false,
};

/** a new raid: no fight and no puddles (ai/enemies.ts spawnEnemies) */
export function resetBossFight() {
  fights.clear();
  clearPuddles();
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
    spillAt: -1,
    radioAt: -1,
    koAt: -1,
    stars: null,
    fume: 0,
  });
}
/** fairness: Hired Guns on his contract fire in their slots only, and never while he telegraphs or charges */
function mayShoot(e: Enemy) {
  if (!isHired(e)) return true;
  if (!inFiringSlot(e.id, G.raidT)) return false;
  for (const f of fights.values()) if (bossTelegraphing(f.brain)) return false;
  return true;
}
/** a charge at you from where he stands would reach you (nothing solid between; ai/bosstells.ts laneClear) */
export function bossLaneClear(hero: Player, e: Enemy): boolean {
  return laneClear(fights.get(e)?.yard ?? null, e, hero.pp);
}
/** is this a Hired Gun on the foreman's contract walking off the job (enemies.ts skips their gun brain) */
export function hiredLeaving(e: Enemy): boolean {
  if (!isHired(e)) return false;
  for (const f of fights.values()) if (f.crew.leaving && f.crew.hired.includes(e)) return true;
  return false;
}

// ---------------------------------------------------------------- barks
/** phase 1 shouts in capitals, phase 2 talks, phase 3 mutters in lowercase (bossdata.ts BOSS_BARKS) */
function voice(text: string, phase: number) {
  if (phase === 1) return text.toUpperCase();
  return phase === 3 && !/^[a-z.]/.test(text) ? text.toLowerCase() : text;
}
/** at most one line every BOSS_VOICE.gap s; a phase change or the KO cuts in. The same line never plays twice in a
 *  row: the list's next line instead, or silence when it has no other ("MISSED A SPOT!" twice running, Fable's hunt
 *  review 2026-11-20) */
function bark(f: Fight, e: Enemy, key: BossBark) {
  const override = BOSS_VOICE.override.includes(key);
  if (f.barkCd > 0 && !override) return;
  const list: readonly string[] = BOSS_BARKS[key];
  const pick = f.brain.stats.attacks.swipe + f.brain.stats.attacks.charge + f.taunts;
  let line = list[pick % list.length];
  if (line === f.lastLine && !override) {
    if (list.length < 2) return;
    line = list[(pick + 1) % list.length];
  }
  f.lastLine = line;
  hud.bark(voice(line, f.brain.phase), () => barkAnchor(e));
  f.barkCd = BOSS_VOICE.gap;
}
/** the bubble's tail: just over the top of his body as the clips hold it now (a raised fist, his downed body) */
const barkAt = new THREE.Vector3();
function barkAnchor(e: Enemy) {
  bossTop(e, barkAt);
  barkAt.y += FEEL.barkAbove;
  return barkAt;
}

// ---------------------------------------------------------------- the frame
/** the boss's frame: runs after stepBoss (enemies.ts) with the events it raised */
export function bossFrame(hero: Player, e: Enemy, events: readonly BossEvent[], dt: number, nav: BossNav) {
  const f = fights.get(e);
  if (!f) return;
  f.barkCd -= dt;
  for (const ev of events) onEvent(hero, f, e, ev);
  fightStarts(hero, f, e);
  platesAndTaunts(hero, f, e, dt);
  tells(f.tell, f.brain, f.yard, e, dt);
  if (f.brain.state !== "active" || f.brain.attack !== "charge") resetCharge(f.run);
  else if (charge(hero, f.run, f.brain, f.yard, e, dt)) bark(f, e, "hurt");
  if (arena.updateFlying(hero, f.yard, dt)) bark(f, e, "hurt");
  updateBossProps(dt);
  if (f.radioAt > 0 && G.raidT >= f.radioAt) {
    f.radioAt = -1;
    bark(f, e, "radio"); // a phase change cuts in (BOSS_VOICE.override)
  }
  if (f.spillAt > 0 && G.raidT >= f.spillAt) spillNow(f);
  if (f.koCardAt > 0 && G.raidT >= f.koCardAt) {
    f.koCardAt = -1; // the card waits for his fall to finish (defeat_boss) so it never covers it
    hud.banner(BOSS_HINTS.koTitle, BOSS_HINTS.koSub, { force: true, low: true }); // under the hero, clear of him
  }
  starsAndFume(f, e, dt);
  const down = e.down || f.brain.state === "down";
  const state: CrewState = down ? "down" : f.brain.state === "return" ? "home" : "fighting";
  const roaming = f.brain.hunting && !(bossInYard(f.brain, e.p) && bossInYard(f.brain, hero.pp));
  const lead = roaming ? f.brain.lastKnown : null;
  if (crewStep(f.crew, state, dt, nav, lead, e.p) && f.brain.supervise > BOSS.superviseAfterHired) {
    // both down: a few more crates from his end of the yard, then out he comes
    f.brain.supervise = BOSS.superviseAfterHired;
    bark(f, e, "myself");
  }
  feedBar(hero, f, e);
}
function onEvent(hero: Player, f: Fight, e: Enemy, ev: BossEvent) {
  if (ev.type === "windup") windupStarts(f, e, ev.attack, ev.combo);
  else if (ev.type === "lock") {
    sfx("notice", 0.8); // head down: the charge is locked
    glint(e);
    f.tell.glinted = true;
  } else if (ev.type === "attack") land(hero, f, e, ev.attack, ev.yaw, ev.target);
  else if (ev.type === "stun") stunned(f, e, ev.kind);
  else if (ev.type === "skid") floatText("skrrt", tmp.set(e.p.x, e.p.y + 3, e.p.z), "#5a4a6a", 18);
  else if (ev.type === "phase") phaseShift(f, e, ev.phase);
  else if (ev.type === "radio") callIn(f.crew, e.p, hero.pp, bossInYard(f.brain, e.p));
  else if (ev.type === "spill") f.spillAt = G.raidT + FEEL.spillDelay;
  else if (ev.type === "lastWords") bark(f, e, "lastWords");
  else if (ev.type === "down") knockedOut(hero, f, e);
}
function windupStarts(f: Fight, e: Enemy, attack: BossAttack, combo: boolean) {
  const [name, gain] = BOSS_TELLS.sfx[attack];
  sfx(name, gain);
  f.tell.glinted = false;
  f.tell.tellT = 0;
  if (!combo || attack === "charge") bark(f, e, combo && attack !== "charge" ? "combo" : attack);
  else if (attack === "swipe" && f.brain.queue.length === 1) bark(f, e, "combo");
  if (attack === "toss") arena.hoistCrate(f.yard, e);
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
/** front body hits glance (a silver "tink", throttled; one hint after a dozen, once his bar is up); a run of misses
 *  earns a taunt, but not while he is guarded: then your shots belong on his Hired Guns (Fable's hunt review) */
function platesAndTaunts(hero: Player, f: Fight, e: Enemy, dt: number) {
  f.tinkT -= dt;
  if (f.brain.plated > f.plated) {
    if (f.tinkT <= 0) {
      const y = e.p.y + e.rig.bounds.height * 0.55;
      const at = tmp.set(e.p.x + (cosmeticRandom() - 0.5) * 1.2, y, e.p.z + (cosmeticRandom() - 0.5) * 0.6);
      floatText("tink", at, "#c9d2dc", 16);
      f.tinkT = FEEL.tinkEvery;
    }
    f.plated = f.brain.plated;
  }
  const barUp = f.started && G.raidT - f.startedAt >= FEEL.platedHintBar;
  const phase1 = f.brain.phase === 1 && f.brain.state !== "down"; // the hint teaches phase 1 (BOSS_HINTS)
  if (!f.platedHint && barUp && phase1 && f.brain.plated >= FEEL.platedHintAfter) {
    f.platedHint = true;
    hud.toast(BOSS_HINTS.plates);
  }
  if (e.hp < f.lastHp || bossGuarded(f.brain)) {
    f.lastHp = e.hp;
    f.shotsAtLastHit = hero.log.shots;
  }
  if (!f.started || f.brain.state === "down" || hero.log.shots - f.shotsAtLastHit < FEEL.missTauntAfter) return;
  f.shotsAtLastHit = hero.log.shots;
  f.taunts++;
  bark(f, e, "miss");
}

// ---------------------------------------------------------------- landing hits, phases, KO
function land(hero: Player, f: Fight, e: Enemy, attack: BossAttack, yaw: number, target: BossPoint) {
  if (attack === "charge") {
    sfx("roar", 0.8);
    return;
  }
  if (attack === "toss") {
    arena.throwCrate(f.yard, e, target);
    return;
  }
  if (attack === "slam") poundLands(f, e);
  else {
    sfx("swing");
    burst(tmp.set(e.p.x + Math.sin(yaw) * 1.6, e.p.y + 1.2, e.p.z + Math.cos(yaw) * 1.6), 10, "#ffd84a", 1);
  }
  const at = attack === "slam" ? target : e.p;
  if (!inAttackArea(attack, at, yaw, target, hero.pp) || !los(e.p.x, e.p.z, hero.pp.x, hero.pp.z)) return;
  const slam = attack === "slam";
  const dealt = hurtPlayer(
    hero,
    e.p,
    slam ? "foreman slam" : "foreman swipe",
    slam ? BOSS.slam.damage : BOSS.swipe.damage,
    undefined,
    BOSS.blunt,
  );
  if (dealt) bark(f, e, "hurt");
}
/** the dust ring and the cracks, once it has landed; from phase 2 it flattens what's near (the arena wears down) */
function poundLands(f: Fight, e: Enemy) {
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.5);
  burst(tmp.set(e.p.x, e.p.y + 0.3, e.p.z), 28, "#c9a46a", 1.6, 2.2);
  impactRing(e.p, BOSS.slam.radius);
  burst(tmp.set(e.p.x, e.p.y + 0.1, e.p.z), 10, "#5a4630", 0.9, 1.6);
  sfx("slam");
  if (f.brain.phase >= 2) arena.flattenAround(f.yard, e.p, BOSS.slam.radius);
}
function phaseShift(f: Fight, e: Enemy, phase: number) {
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.55);
  sfx("roar");
  arena.clearCrates(f.yard);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    dust(tmp.set(e.p.x + Math.cos(a) * 1.4, e.p.y, e.p.z + Math.sin(a) * 1.4), 2); // the roar kicks up the yard
  }
  // the bar's status line says the counter (ui/hud.ts, ui/hudboss.ts); the radio line waits for the walkie
  // (ai/bossanim.ts radio clip)
  if (phase === 2) f.radioAt = G.raidT + BOSS_ANIM.roar.radioAt;
  else bark(f, e, "overtime");
}
function spillNow(f: Fight) {
  f.spillAt = -1;
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.4);
  sfx("slam");
  arena.burstDrums(f.yard);
}
function knockedOut(hero: Player, f: Fight, e: Enemy) {
  arena.clearCrates(f.yard);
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
/** stars over his head while stunned; in phase 3 he fumes (a redder face, puffs of steam) */
function starsAndFume(f: Fight, e: Enemy, dt: number) {
  if (f.brain.state === "stunned") {
    f.stars ??= makeStars(e);
    f.stars.visible = true;
    f.stars.position.y = e.rig.bounds.height + 0.25;
    f.stars.rotation.y += dt * 5;
  } else if (f.stars) f.stars.visible = false;
  const goal = f.brain.phase === 3 && f.brain.state !== "down" ? 1 : 0;
  f.fume += (goal - f.fume) * Math.min(1, dt * 2);
  e.rig.fume?.(f.fume);
  if (f.fume <= 0.5 || cosmeticRandom() >= dt * 3) return;
  burst(tmp.set(e.p.x, e.p.y + e.rig.bounds.height + 0.1, e.p.z), 2, "#f4f0ea", 0.5, 0.9);
}
/** his stun stars: one shared geometry and material for the whole session */
const STUN_STAR = {
  geo: new THREE.OctahedronGeometry(0.16),
  mat: new THREE.MeshBasicMaterial({ color: "#ffd84a", toneMapped: false }),
};
/** stage.warm's stand-ins for the fight's first-use effects (core/raid.ts): his stars, the tells, the crate shadow
 *  and the molasses, so none compiles a program mid-fight (PERF_PLAN follow-up 10) */
export function bossWarmKit(): THREE.Object3D[] {
  return [new THREE.Mesh(STUN_STAR.geo, STUN_STAR.mat), ...tellWarmKit(), ...arena.arenaWarmKit(), ...puddleWarmKit()];
}
function makeStars(e: Enemy) {
  const group = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const star = new THREE.Mesh(STUN_STAR.geo, STUN_STAR.mat);
    const a = (i * Math.PI) / 2;
    star.position.set(Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7);
    group.add(star);
  }
  e.rig.root.add(group);
  return group;
}
/** the boss bar: shown once the fight is on (and a few seconds after the KO); one object reused every frame */
function feedBar(hero: Player, f: Fight, e: Enemy) {
  const b = f.brain;
  const fighting =
    f.started && b.state !== "patrol" && (b.state !== "return" || flat(e.p, hero.pp) < FEEL.barShowRange);
  const justDown = f.koAt > 0 && G.raidT - f.koAt < FEEL.barAfterKo;
  if (!fighting && !justDown) {
    hud.boss(null);
    return;
  }
  bar.hp = Math.max(0, e.hp);
  bar.max = e.max;
  bar.phase = b.phase;
  bar.stagger = b.state === "stunned" ? 1 : b.poise / BOSS.poise;
  bar.stunned = b.state === "stunned";
  bar.down = b.state === "down";
  bar.guarded = bossGuarded(b);
  bar.guardWhy = b.rage > 0 ? "rage" : "hired";
  bar.enemy = e;
  bar.hunting = b.hunting && !bar.down;
  hud.boss(bar);
}

// ---------------------------------------------------------------- what the bot, the fixtures and captures read
export type BossThreat = { attack: BossAttack; at: BossPoint; yaw: number; target: BossPoint; left: number };
/** every danger area right now, as the tells announce them (a wind-up once its area is fixed, the charge while he runs,
 *  each crate in flight) and seconds until it lands. core/botdrive.ts hands these to the bot (bot ticks only) */
export function bossThreats(hero: Player): BossThreat[] {
  const out: BossThreat[] = [];
  for (const [e, f] of fights) {
    const b = f.brain;
    const d = flat(e.p, hero.pp);
    const here = { x: e.p.x, z: e.p.z };
    const runIn = Math.max(0, d - 1.5) / BOSS.charge.speed;
    if (b.state === "windup" && (b.attack !== "charge" || b.locked)) {
      const left = b.attack === "toss" ? b.timer + BOSS.toss.flight : b.attack === "charge" ? b.timer + runIn : b.timer;
      out.push({
        attack: b.attack,
        at: b.attack === "slam" ? { ...b.target } : here,
        yaw: b.lockedYaw,
        target: { ...b.target },
        left,
      });
    }
    if (b.state === "active" && b.attack === "charge") {
      out.push({ attack: "charge", at: here, yaw: b.lockedYaw, target: { ...b.target }, left: Math.max(0.05, runIn) });
    }
    for (const c of f.yard.flying) {
      const left = Math.max(0, BOSS.toss.flight - c.t);
      out.push({ attack: "toss", at: { ...c.to }, yaw: 0, target: { ...c.to }, left });
    }
  }
  return out;
}
/** test and capture hook (main.ts window.__g.boss()): what a player sees of the fight right now */
export function bossDebug() {
  for (const [e, f] of fights) {
    const b = f.brain;
    return {
      id: e.id,
      x: e.p.x,
      z: e.p.z,
      hp: e.hp,
      max: e.max,
      state: b.state,
      phase: b.phase,
      attack: b.attack,
      timer: b.timer,
      yaw: b.lockedYaw,
      locked: b.locked,
      target: b.target,
      queue: [...b.queue],
      poise: b.poise,
      guarded: bossGuarded(b),
      rage: b.rage > 0,
      stats: structuredClone(b.stats),
      fightT: b.stats.fightT,
      flying: f.yard.flying.map((c) => ({ x: c.to.x, z: c.to.z, t: BOSS.toss.flight - c.t })),
      props: f.yard.breakables.map((p) => ({ kind: p.kind, x: p.x, z: p.z, r: p.r })),
      hired: f.crew.hired.map((h) => ({ id: h.id, x: h.p.x, z: h.p.z, hp: h.hp, down: h.down })),
      hireAt: f.crew.hireAt,
      koAt: f.koAt,
    };
  }
  return null;
}
