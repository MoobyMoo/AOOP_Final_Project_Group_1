// How the boss fight looks and sounds (code-health D, split from ai/bossfight.ts): his health bar, the stun stars and
// the fume, the plates and his taunts, his barks, and the ?dev readout.
import * as THREE from "three";
import { G, flat, type Enemy } from "../core/state";
import { bossOpen, type BossBrain } from "./boss";
import { BOSS, BOSS_BARKS, BOSS_HINTS, BOSS_VOICE } from "./bossdata";
import type { BossBark } from "./bossdata";
import { burst } from "../../fx";
import { hud } from "../ui/hudport";
import type { BossBar } from "../ui/hudboss";
import * as arena from "./bossarena";
import { type ChargeState, type TellState } from "./bosstells";
import { type LeapState } from "./bossleap";
import { type Crew } from "./bosshired";
import { bossTop } from "./bosspose";
import type { Player } from "../core/state";
import { cosmeticRandom } from "../core/rngs";
import { targetFor } from "../core/players";

/** feedback timings: the plate glance's throttle and hint, the miss taunt, the KO beat (bark spacing: BOSS_VOICE).
 *  platedHintBar: the hint waits this long after the boss bar is up (it used to show ~4 s before the bar and the
 *  intro bark, Fable's hunt review 2026-11-20). barkAbove: the bubble's tail over the top of his body (bossTop).
 *  ko.aimShare: the KO beat frames the hero-foreman line this far toward him, so his fall is in the middle of the
 *  shot and the hero stays in it */
export const FEEL = {
  tinkEvery: 0.35,
  platedHintAfter: 12,
  platedHintBar: 1.2,
  missTauntAfter: 6,
  barShowRange: 26,
  barAfterKo: 4,
  /** his chase has made under pinMove u of headway for pinAfter s: he is pinned, and a drum he is against bursts */
  pinAfter: 1.5,
  pinMove: 0.6,
  /** gold sparks off his plates while he is open, one puff every this many s */
  openSparkEvery: 0.18,
  /** the roar's arms fly wide this long into the phase-3 beat (roar clip, t 0.68 of 2.2 s): the plates burst off */
  shedDelay: 1.5,
  barkAbove: 0.5,
  ko: { beatDepth: 0.18, beatSeconds: 1.6, trauma: 0.7, aimShare: 0.8 },
} as const;
export type Fight = {
  brain: BossBrain;
  yard: arena.Arena;
  crew: Crew;
  tell: TellState;
  run: ChargeState;
  leap: LeapState;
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
  shedAt: number;
  radioAt: number;
  /** both Hired Guns are down (he says so once) */
  solo: boolean;
  koAt: number;
  stars: THREE.Group | null;
  fume: number;
  /** pinned: where he was when his walk last made headway, and for how long it has made none (s) */
  pin: { x: number; z: number; t: number };
  /** the open sparks' timer, and which third of the stagger meter was last shown on his body */
  sparkT: number;
  reel: number;
};
export const fights = new Map<Enemy, Fight>();
/** scratch values the per-frame paths reuse (CODE_STANDARDS 7) */
export const tmp = new THREE.Vector3();
const bar: BossBar = {
  name: BOSS.name,
  hp: 0,
  max: 1,
  phase: 1,
  down: false,
  marks: BOSS.phaseAt,
  enemy: null,
  hunting: false,
};
// ---------------------------------------------------------------- barks
/** phase 1 shouts in capitals, phase 2 talks, phase 3 mutters in lowercase (bossdata.ts BOSS_BARKS) */
function voice(text: string, phase: number) {
  if (phase === 1) return text.toUpperCase();
  return phase === 3 && !/^[a-z.]/.test(text) ? text.toLowerCase() : text;
}
/** at most one line every BOSS_VOICE.gap s; a phase change or the KO cuts in. The same line never plays twice in a
 *  row: the list's next line instead, or silence when it has no other ("MISSED A SPOT!" twice running, Fable's hunt
 *  review 2026-11-20) */
export function bark(f: Fight, e: Enemy, key: BossBark) {
  if (!targetFor(e.p).alive) return; // you're bonked: he has nothing more to say to you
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
/** front body hits glance (three silver sparks, throttled; one hint after a dozen, once his bar is up); a run of
 *  misses earns a taunt */
export function platesAndTaunts(hero: Player, f: Fight, e: Enemy, dt: number) {
  f.tinkT -= dt;
  if (f.brain.plated > f.plated) {
    if (f.tinkT <= 0) {
      const y = e.p.y + e.rig.bounds.height * 0.55;
      const at = tmp.set(e.p.x + (cosmeticRandom() - 0.5) * 1.2, y, e.p.z + (cosmeticRandom() - 0.5) * 0.6);
      burst(at, 3, "#c9d2dc", 0.5);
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
  if (e.hp < f.lastHp) {
    f.lastHp = e.hp;
    f.shotsAtLastHit = hero.log.shots;
  }
  if (!f.started || f.brain.state === "down" || hero.log.shots - f.shotsAtLastHit < FEEL.missTauntAfter) return;
  f.shotsAtLastHit = hero.log.shots;
  f.taunts++;
  bark(f, e, "miss");
}
/** his state on his body, not on the bar (Moo, 2026-11-28: a clean bar): stars over his head while stunned, gold
 *  sparks off his loose plates while he is open, a rattle of steel bits as the stagger meter passes each third, and in
 *  phase 3 he fumes (a redder face, puffs of steam) */
export function starsAndFume(f: Fight, e: Enemy, dt: number) {
  if (f.brain.state === "stunned") {
    f.stars ??= makeStars(e);
    f.stars.visible = true;
    f.stars.position.y = e.rig.bounds.height + 0.25;
    f.stars.rotation.y += dt * 5;
  } else if (f.stars) f.stars.visible = false;
  openSparks(f, e, dt);
  reeling(f, e);
  const goal = f.brain.phase === 3 && f.brain.state !== "down" ? 1 : 0;
  f.fume += (goal - f.fume) * Math.min(1, dt * 2);
  e.rig.fume?.(f.fume);
  if (f.fume <= 0.5 || cosmeticRandom() >= dt * 3) return;
  burst(tmp.set(e.p.x, e.p.y + e.rig.bounds.height + 0.1, e.p.z), 2, "#f4f0ea", 0.5, 0.9);
}
function openSparks(f: Fight, e: Enemy, dt: number) {
  f.sparkT -= dt;
  if (!bossOpen(f.brain) || f.sparkT > 0) return;
  f.sparkT = FEEL.openSparkEvery;
  const a = cosmeticRandom() * Math.PI * 2;
  const y = e.p.y + e.rig.bounds.height * (0.45 + cosmeticRandom() * 0.3);
  burst(tmp.set(e.p.x + Math.cos(a) * 0.9, y, e.p.z + Math.sin(a) * 0.9), 3, "#ffd84a", 0.8, 0.9);
}
/** the stagger meter on his body: each third it fills knocks steel bits off his plates and he flinches white; the
 *  stagger itself is the STAGGERED! pop and the clip (ai/bossfight.ts stunned) */
function reeling(f: Fight, e: Enemy) {
  const third = Math.min(2, Math.floor((f.brain.poise / BOSS.poise) * 3));
  if (third > f.reel) {
    e.flash = Math.max(e.flash, 0.12);
    burst(tmp.set(e.p.x, e.p.y + e.rig.bounds.height * 0.6, e.p.z), 6 + third * 6, "#c9d2dc", 1.2, 1.3);
  }
  f.reel = third;
}
/** his stun stars: one shared geometry and material for the whole session */
export const STUN_STAR = {
  geo: new THREE.OctahedronGeometry(0.16),
  mat: new THREE.MeshBasicMaterial({ color: "#ffd84a", toneMapped: false }),
};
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
export function feedBar(hero: Player, f: Fight, e: Enemy) {
  const b = f.brain;
  const away = b.state === "patrol" || b.state === "search" || b.state === "return";
  const fighting = f.started && !away && flat(e.p, hero.pp) < FEEL.barShowRange;
  const justDown = f.koAt > 0 && G.raidT - f.koAt < FEEL.barAfterKo;
  if (!fighting && !justDown) {
    hud.boss(null);
    return;
  }
  bar.hp = Math.max(0, e.hp);
  bar.max = e.max;
  bar.phase = b.phase;
  bar.down = b.state === "down";
  bar.enemy = e;
  bar.hunting = b.hunting && !bar.down;
  hud.boss(bar);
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
      open: bossOpen(b),
      stats: structuredClone(b.stats),
      fightT: b.stats.fightT,
      flying: f.yard.flying.map((c) => ({ x: c.to.x, z: c.to.z, t: arena.flightLeft(c), kind: c.kind })),
      props: f.yard.breakables.map((p) => ({ kind: p.kind, x: p.x, z: p.z, r: p.r })),
      hired: f.crew.hired.map((h) => ({ id: h.id, x: h.p.x, z: h.p.z, hp: h.hp, down: h.down })),
      hiredLeaving: f.crew.leaving,
      hireAt: f.crew.hireAt,
      koAt: f.koAt,
    };
  }
  return null;
}
