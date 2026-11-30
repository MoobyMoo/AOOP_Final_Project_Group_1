// The foreman's phase-2 radio call (ai/bossfight.ts runs it): two Basic-tier Hired Guns walk in from the plantation
// (or, if he has hunted you out of his yard, from behind him), fire in short slots, stay with his hunt while the
// contract runs, and leave when it runs out, when he falls (the client is insolvent) or when you're down. A Hired Gun
// walking off the job takes their kit with them through the raid ledger.
import type * as THREE from "three";
import { G, V, flat, type Enemy } from "../core/state";
import { BOSS, HIRED_LINES, type BossPoint } from "./bossdata";
import { walkable } from "../world/grid-core";
import { standHeight } from "../world/terrain-height";
import { BOSS_PROPS } from "../world/map/grove";
import { sfx } from "../core/audio";
import { floatText } from "../../fx";
import { consumeInstance } from "../core/raid-journal";

/** walking off: how fast, and when they're gone (reached the gate, or long enough off screen, or a hard cap) */
const LEAVE = { speed: 3.6, reach: 1.5, offScreenAfter: 9, giveUpAfter: 14 } as const;
/** called in away from his yard: they walk in `behind` u behind him (on the far side from you), `apart` u apart */
const AWAY = { behind: 7, apart: 3 } as const;
const HIRED_TAG = "foreman-hired";

export type Crew = {
  hired: Enemy[];
  hireAt: number;
  contractEnd: number;
  leaving: boolean;
  leaveT: Map<Enemy, number>;
  /** where the pair walk in (set by the radio call) */
  spots: BossPoint[];
};
export type CrewNav = {
  go: (e: Enemy, x: number, z: number, speed: number, dt: number) => void;
  onScreen: (p: THREE.Vector3) => boolean;
  hire: (x: number, z: number, index: number) => Enemy;
};
export type CrewState = "fighting" | "down" | "home";

export const newCrew = (): Crew => ({
  hired: [],
  hireAt: -1,
  contractEnd: -1,
  leaving: false,
  leaveT: new Map(),
  spots: [],
});

/** where each of the pair walks in: the authored spots in his yard, else behind him; open ground nearest to each */
function hireSpots(boss: BossPoint, hero: BossPoint, inYard: boolean) {
  const out: { x: number; z: number }[] = [];
  if (inYard) {
    for (const s of BOSS_PROPS.hiredIn) out.push(walkable(s.x, s.z) ? s : nearestOpen(s.x, s.z));
    return out;
  }
  const d = Math.hypot(boss.x - hero.x, boss.z - hero.z) || 1;
  const bx = (boss.x - hero.x) / d;
  const bz = (boss.z - hero.z) / d;
  for (const side of [-1, 1]) {
    const x = boss.x + bx * AWAY.behind - bz * side * AWAY.apart * 0.5;
    const z = boss.z + bz * AWAY.behind + bx * side * AWAY.apart * 0.5;
    out.push(walkable(x, z) ? { x, z } : nearestOpen(x, z));
  }
  return out;
}
function nearestOpen(x: number, z: number) {
  for (let r = 0.5; r < 4; r += 0.5) {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const p = { x: x + Math.sin(a) * r, z: z + Math.cos(a) * r };
      if (walkable(p.x, p.z)) return p;
    }
  }
  return { x, z };
}
/** the radio call: they arrive BOSS.hired.delay s later; a crackle and a callout where they'll walk in */
export function callIn(crew: Crew, boss: BossPoint, hero: BossPoint, inYard: boolean) {
  crew.hireAt = G.raidT + BOSS.hired.delay;
  crew.spots = hireSpots(boss, hero, inYard);
  for (const p of crew.spots) floatText(HIRED_LINES.inbound, V(p.x, p.z, standHeight(p.x, p.z) + 1.6), "#a9e0ed", 18);
  sfx("notice", 0.8);
}
export const isHired = (e: Enemy) => e.tag === HIRED_TAG;

/** the crew's frame; returns true the frame both are down (he stops supervising and comes himself). `lead` is where
 *  he is hunting you (his brain's lastKnown) once the fight has left his yard, else null; `at` is where he stands */
export function crewStep(crew: Crew, boss: CrewState, dt: number, nav: CrewNav, lead: BossPoint | null, at: BossPoint) {
  if (crew.hireAt > 0 && G.raidT >= crew.hireAt) arrive(crew, boss, nav);
  const bothDown = crew.contractEnd > 0 && crew.hired.length > 0 && crew.hired.every((h) => h.down);
  if (crew.hired.length && !crew.leaving && (G.raidT >= crew.contractEnd || boss !== "fighting")) quit(crew, boss);
  if (crew.leaving) walkOff(crew, dt, nav);
  else if (lead) follow(crew, lead, at);
  return bothDown;
}
/** on the contract they stay with his hunt: their post moves with him (the gun brain's 24 u tether, ai/gunners.ts),
 *  and when they lose you they take his lead on where you went */
function follow(crew: Crew, lead: BossPoint, at: BossPoint) {
  for (const h of crew.hired) {
    if (h.down) continue;
    h.home.set(at.x, h.home.y, at.z);
    if (h.state !== "patrol" && h.state !== "return") continue;
    if (h.lastSeen) h.lastSeen.set(lead.x, h.p.y, lead.z);
    else h.lastSeen = V(lead.x, lead.z, h.p.y);
    if (h.armed) h.armed.memoryAt = G.raidT;
    h.state = "chase";
  }
}
function arrive(crew: Crew, boss: CrewState, nav: CrewNav) {
  crew.hireAt = -1;
  if (boss !== "fighting") return;
  crew.spots.forEach((s, i) => crew.hired.push(nav.hire(s.x, s.z, i)));
  crew.contractEnd = G.raidT + BOSS.hired.contract;
  crew.hired.forEach((h, i) => {
    const line = HIRED_LINES.arrive[i];
    if (line) floatText(line, V(h.p.x, h.p.z, h.p.y + 2.8 + i * 0.5), "#a9e0ed", 17 - i * 2);
  });
}
function quit(crew: Crew, boss: CrewState) {
  crew.leaving = true;
  const why = boss === "down" ? HIRED_LINES.insolvent : boss === "home" ? HIRED_LINES.offClock : HIRED_LINES.contractUp;
  const talker = crew.hired.find((h) => !h.down);
  if (talker) floatText(why, V(talker.p.x, talker.p.z, talker.p.y + 2.8), "#a9e0ed", 17);
}
function walkOff(crew: Crew, dt: number, nav: CrewNav) {
  const out = BOSS_PROPS.hiredOut;
  for (let i = crew.hired.length - 1; i >= 0; i--) {
    const h = crew.hired[i];
    if (h.down) {
      crew.hired.splice(i, 1);
      continue;
    }
    h.state = "return";
    nav.go(h, out.x, out.z, LEAVE.speed, dt);
    const t = (crew.leaveT.get(h) ?? 0) + dt;
    crew.leaveT.set(h, t);
    const gone = flat(h.p, out) < LEAVE.reach || (t > LEAVE.offScreenAfter && !nav.onScreen(h.p));
    if (gone || t > LEAVE.giveUpAfter) despawn(crew, h);
  }
}
/** a Hired Gun off the job: their kit leaves with them (consumed in the raid ledger, never silently deleted) */
function despawn(crew: Crew, h: Enemy) {
  crew.hired.splice(crew.hired.indexOf(h), 1);
  crew.leaveT.delete(h);
  for (const inst of h.carry) consumeInstance(inst);
  for (const inst of h.stolen) consumeInstance(inst);
  if (h.gear) {
    for (const slot of Object.keys(h.gear) as (keyof typeof h.gear)[]) {
      const inst = h.gear[slot];
      if (inst) consumeInstance(inst);
      h.gear[slot] = null;
    }
  }
  h.carry.length = 0;
  h.stolen.length = 0;
  h.rig.root.removeFromParent();
  h.rig.dispose();
  const i = G.enemies.indexOf(h);
  if (i >= 0) G.enemies.splice(i, 1);
}
