// Foreman Knucklebark's fight in the world (the brain is ai/boss.ts; ai/enemies.ts calls in here). This module owns what
// you see and feel: the ground telegraphs (swipe cone, slam ring, charge lane, crate landing circle), the charge moving
// and thunking into things, the thrown crates that stay where they land, the molasses drums and puddles, the yard's
// breakable sandbags, the radio call for two Basic-tier Hired Guns, his barks, the boss bar feed and the KO beat.
// Fairness rules it enforces (research/duckov-re/BOSS_FINDINGS.md "Bananaville port"):
//  - nothing hits you that was not telegraphed on screen first: every hit is checked against the locked decal area and
//    line of sight, and no wind-up starts off-screen (the brain also needs onScreen)
//  - one telegraph at a time: escorts and Hired Guns hold fire while he winds up or charges
//  - a way out: the leash still sends everyone home; the Hired Guns' contract runs out after 35 s, and voids when he falls
import * as THREE from "three";
import { G, V, flat, type Enemy } from "../core/state";
import { BOSS, bossChargeBlocked, bossGuarded, bossTelegraphing, inAttackArea, windupTime, type BossAttack, type BossBrain, type BossEvent } from "./boss";
import { asset, buildReady } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";
import { block, unblock, walkable, los, type Blocker } from "../world/grid";
import { standHeight } from "../world/terrain";
import { BOSS_PROPS } from "../world/map/grove";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player";
import { hud } from "../ui/hud";
import { addPuddle, clearPuddles } from "../world/hazards";
import { consumeInstance } from "../core/raid-journal";
import { gunnerHooks } from "./gunners";

export type BossNav = {
  go: (e: Enemy, x: number, z: number, speed: number, dt: number) => void;
  onScreen: (p: THREE.Vector3) => boolean;
  mark: (e: Enemy) => void;
  hire: (x: number, z: number, index: number) => Enemy;
};

// ---------------------------------------------------------------- barks (STORY_BIBLE: "a bellow that gets quieter the
// more trouble he is in"): phase 1 shouts in capitals, phase 2 in sentence case, phase 3 mutters in lowercase
const LINES = {
  intro: ["WHO SIGNED YOU IN?!", "OFF MY YARD, SUIT!", "THIS YARD IS STAFF ONLY!"],
  swipe: ["LINE ITEM!", "DOCKED!", "STRIKE ONE!"], slam: ["AUDIT!", "QUARTERLY REVIEW!"], charge: ["YOU'RE FIRED!", "CLOCKING OUT? NO!"],
  toss: ["INVENTORY!", "SIGN FOR THIS!"], combo: ["OVERTIME!", "DOUBLE SHIFT!"],
  stunCharge: ["...who put a crate THERE.", "That's coming out of YOUR pay.", "...nice footwork. Don't tell anyone."],
  stagger: ["Ow. Noted.", "I'll be filing a complaint.", "That one goes in the minutes."],
  miss: ["ROUNDING ERROR!", "PAID BY THE MISS, ARE YOU?", "I'VE SEEN BETTER AIM FROM A COCONUT!"],
  hurt: ["THAT'S ONE FOR THE TALLY!", "DEDUCTED!"],
  radio: ["Hired Guns! Earn your keep!"], spill: ["fine. FINE. everybody's on molasses time."],
  lastWords: ["you can't audit me... i keep TWO ledgers..."], ko: ["...that's a bonk. i keep a tally. only honest ledger i've got."],
  leash: ["AND STAY OFF MY BOOKS!"], myself: ["Useless. Fine. I'll do it MYSELF."],
} as const;
function voice(text: string, phase: number) { return phase === 1 ? text.toUpperCase() : phase === 3 && !/^[a-z.]/.test(text) ? text.toLowerCase() : text; }

// ---------------------------------------------------------------- telegraph decals (flat on the ground, no depth write)
const AMBER = new THREE.Color("#ffae32"), RED = new THREE.Color("#ff3b24");
const decalMat = (opacity: number) => new THREE.MeshBasicMaterial({ color: AMBER.clone(), transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
type Decal = { root: THREE.Group; edge: THREE.Mesh; fill: THREE.Mesh };
function flatMesh(geo: THREE.BufferGeometry, mat: THREE.Material) { geo.rotateX(-Math.PI / 2); const m = new THREE.Mesh(geo, mat); m.renderOrder = 3; return m; }
function makeDecal(kind: BossAttack): Decal {
  const root = new THREE.Group(); root.name = `boss-decal-${kind}`; root.visible = false;
  let edge: THREE.Mesh, fill: THREE.Mesh;
  if (kind === "swipe") {
    const r = BOSS.swipe.reach, a = BOSS.swipe.arc, start = -Math.PI / 2 - a / 2; // (cos t, sin t) -> (cos t, 0, -sin t) after rotateX: centred on local +z
    edge = flatMesh(new THREE.RingGeometry(r - 0.14, r, 28, 1, start, a), decalMat(0.85));
    fill = flatMesh(new THREE.CircleGeometry(r, 28, start, a), decalMat(0.32));
  } else if (kind === "charge") {
    const w = BOSS.charge.halfWidth * 2, L = BOSS.charge.length;
    edge = flatMesh(new THREE.PlaneGeometry(w, L).translate(0, -L / 2, 0), decalMat(0.22));
    fill = flatMesh(new THREE.PlaneGeometry(w * 0.55, L).translate(0, -L / 2, 0), decalMat(0.5));
  } else {
    const r = kind === "slam" ? BOSS.slam.radius : BOSS.toss.radius;
    edge = flatMesh(new THREE.RingGeometry(r - 0.16, r, 48), decalMat(0.85));
    fill = flatMesh(new THREE.CircleGeometry(r, 48), decalMat(0.3));
  }
  root.add(edge, fill); G.stage.scene.add(root);
  return { root, edge, fill };
}
function paint(d: Decal, k: number, hot: boolean) {
  const em = d.edge.material as THREE.MeshBasicMaterial, fm = d.fill.material as THREE.MeshBasicMaterial;
  const c = hot ? RED : AMBER; em.color.copy(c); fm.color.copy(c);
  em.opacity = hot ? 0.95 : 0.55 + Math.abs(Math.sin(G.time * 16)) * 0.35; fm.opacity = hot ? 0.5 : 0.28;
}

// ---------------------------------------------------------------- per-raid arena state
type Flying = { obj: THREE.Object3D; decal: Decal; from: THREE.Vector3; to: { x: number; z: number }; t: number; owner: Enemy };
type Breakable = { kind: "sandbag" | "drum" | "crate"; obj: THREE.Object3D; blockers: Blocker[]; x: number; z: number; r: number; puddle?: { x: number; z: number; r: number } };
type Fight = {
  brain: BossBrain; decals: Partial<Record<BossAttack, Decal>>; flying: Flying[]; breakables: Breakable[];
  hired: Enemy[]; hireAt: number; contractEnd: number; hiredLeaving: boolean;
  prevState: string; chargeFrom: { x: number; z: number } | null; chargeStall: number; chargeHit: boolean; plated: number; tinkT: number; platedHint: boolean; shotsAtLastHit: number; lastHp: number; barkCd: number; taunts: number; started: boolean; koAt: number; stars: THREE.Group | null; fume: number;
};
const fights = new Map<Enemy, Fight>();
let bubbleFor: Enemy | null = null;
export const bossFights = () => fights;

/** a separate mesh for one kit asset (the per-raid props), or a stand-in box until the kit has loaded */
function prop(name: string, x: number, z: number, yaw: number, scale = 1) {
  let obj: THREE.Object3D;
  if (buildReady()) { const b = asset(name); obj = mergePieces(b.pieces); obj.add(b.parts.root); }
  else obj = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#8a6a3a" }));
  obj.position.set(x, standHeight(x, z), z); obj.rotation.y = yaw; obj.scale.setScalar(scale); G.stage.scene.add(obj);
  return obj;
}
/** circles along a box footprint: the per-raid blockers a long prop needs (block() only knows circles) */
function footprintBlockers(obj: THREE.Object3D, shots: boolean) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const along = size.x >= size.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1), L = Math.max(size.x, size.z), r = Math.max(0.3, Math.min(size.x, size.z) / 2);
  const n = Math.max(1, Math.round(L / (r * 1.6)));
  const out: Blocker[] = [];
  for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * (L - 2 * r); out.push(block(c.x + along.x * t, c.z + along.z * t, r, shots, true, "boss-prop")); }
  return { blockers: out, x: c.x, z: c.z, r: Math.max(L, r * 2) / 2 };
}
/** the yard's per-raid props: two breakable sandbag runs (static scenery cannot break) and three molasses drums */
function spawnArena(): Breakable[] {
  const out: Breakable[] = [];
  for (const s of BOSS_PROPS.sandbags) { const obj = prop("sandbags", s.x, s.z, s.yaw); out.push({ kind: "sandbag", obj, ...footprintBlockers(obj, false) }); }
  for (const d of BOSS_PROPS.drums) {
    const obj = prop("barrel_rust", d.x, d.z, d.x * 1.7, 1.15); obj.name = "molasses-drum";
    out.push({ kind: "drum", obj, blockers: [block(d.x, d.z, 0.55, true, true, "boss-prop")], x: d.x, z: d.z, r: 0.55, puddle: { x: d.x, z: d.z, r: d.r } });
  }
  return out;
}
function breakProp(f: Fight, b: Breakable) {
  const i = f.breakables.indexOf(b); if (i < 0) return;
  f.breakables.splice(i, 1); for (const k of b.blockers) unblock(k);
  b.obj.removeFromParent();
  const at = V(b.x, b.z, standHeight(b.x, b.z) + 0.6);
  if (b.kind === "drum") { burst(at, 22, "#b8681c", 1.6, 1.6); addPuddle(b.puddle!.x, b.puddle!.z, b.puddle!.r); floatText("SPLORT", at.clone().setY(at.y + 1.6), "#9a5414", 22); }
  else if (b.kind === "sandbag") { burst(at, 26, "#d8c08a", 1.8, 1.8); floatText("FWUMP", at.clone().setY(at.y + 1.4), "#8a6a3a", 20); }
  else { burst(at, 18, "#b88a52", 1.4, 1.5); floatText("CRUNCH", at.clone().setY(at.y + 1.4), "#8a5a34", 20); }
  sfx("thunk");
}

/** a new raid: no fight, no puddles, no pending timers or markers (ai/enemies.ts spawnEnemies) */
export function resetBossFight() { fights.clear(); clearPuddles(); timers.length = 0; for (const m of markers) m.removeFromParent(); markers.length = 0; bubbleFor = null; }
export function initBossFight(boss: Enemy, brain: BossBrain) {
  gunnerHooks.mayShoot = mayShoot; gunnerHooks.damageScale = e => e.tag === "foreman-hired" ? BOSS.hired.damage : 1;
  fights.set(boss, { brain, decals: {}, flying: [], breakables: spawnArena(), hired: [], hireAt: -1, contractEnd: -1, hiredLeaving: false,
    prevState: "patrol", chargeFrom: null, chargeStall: 0, chargeHit: false, plated: 0, tinkT: 0, platedHint: false, shotsAtLastHit: 0, lastHp: boss.hp, barkCd: 0, taunts: 0, started: false, koAt: -1, stars: null, fume: 0 });
}
/** fairness: Hired Guns on the foreman's contract hold fire while he telegraphs or charges */
function mayShoot(e: Enemy) {
  if (e.tag !== "foreman-hired") return true;
  // Basic tier: each fires in a 1.2 s window of every 3 s (the two offset), then takes a break
  if ((G.raidT + (e.id % 2) * BOSS.hired.cycle / 2) % BOSS.hired.cycle > BOSS.hired.window) return false;
  for (const [, f] of fights) if (bossTelegraphing(f.brain)) return false;
  return true;
}
function bark(f: Fight, e: Enemy, key: keyof typeof LINES, force = false) {
  if (!force && f.barkCd > 0) return;
  const list = LINES[key], line = list[(f.brain.stats.attacks.swipe + f.brain.stats.attacks.charge + f.taunts) % list.length];
  hud.bark(voice(line, f.brain.phase), () => e.p.clone().setY(e.p.y + e.rig.bounds.height + 0.5));
  bubbleFor = e; f.barkCd = 1.6;
}
function dropDecal(d: Decal) { d.root.removeFromParent(); for (const m of [d.edge, d.fill]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
function decal(f: Fight, kind: BossAttack) { return (f.decals[kind] ??= makeDecal(kind)); }
function hideDecals(f: Fight) { for (const d of Object.values(f.decals)) if (d) d.root.visible = false; }

/** the boss's frame: runs after stepBoss (enemies.ts) with the events it raised */
export function bossFrame(e: Enemy, events: BossEvent[], dt: number, nav: BossNav) {
  const f = fights.get(e); if (!f) return;
  const brain = f.brain; f.barkCd -= dt;
  // ---- events
  for (const ev of events) {
    if (ev.type === "windup") {
      sfx(ev.attack === "charge" ? "roar" : ev.attack === "toss" ? "whirr" : "windup", ev.attack === "charge" ? 0.6 : 1);
      if (!ev.combo || ev.attack === "charge") bark(f, e, ev.combo && ev.attack !== "charge" ? "combo" : ev.attack, true);
      else if (ev.attack === "swipe" && brain.queue.length === 1) bark(f, e, "combo", true);
      if (ev.attack === "toss") launchDecal(f, e, ev.target);
    } else if (ev.type === "lock") sfx("notice", 0.6);
    else if (ev.type === "attack") land(f, e, ev.attack, ev.yaw, ev.target);
    else if (ev.type === "stun") {
      G.stage.trauma = Math.min(1, G.stage.trauma + (ev.kind === "charge" ? 0.6 : 0.35)); G.hitStop = 0.08; sfx(ev.kind === "charge" ? "thunk" : "bonk");
      floatText(ev.kind === "charge" ? "THUNK! He's seeing stars, hit him!" : "STAGGERED!", e.p.clone().setY(e.p.y + e.rig.bounds.height + 1.1), "#ffd84a", ev.kind === "charge" ? 26 : 24);
      bark(f, e, ev.kind === "charge" ? "stunCharge" : "stagger", true);
    } else if (ev.type === "skid") floatText("skrrt", e.p.clone().setY(e.p.y + 3), "#5a4a6a", 18);
    else if (ev.type === "phase") phaseShift(f, e, ev.phase);
    else if (ev.type === "radio") { f.hireAt = G.raidT + BOSS.hired.delay; hireMarkers(f, true); }
    else if (ev.type === "spill") spill(f, e);
    else if (ev.type === "lastWords") bark(f, e, "lastWords", true);
    else if (ev.type === "down") knockedOut(f, e);
  }
  if (!f.started && ["chase", "windup"].includes(brain.state)) { f.started = true; f.shotsAtLastHit = G.log.shots; bark(f, e, "intro", true); hud.toast(`${BOSS.name}: watch the ground. Every attack is marked before it lands`); }
  if (brain.state === "return" && f.started && f.prevState !== "return") bark(f, e, "leash", true);
  f.prevState = brain.state;
  // ---- the plates: front body hits glance (a silver "tink", throttled); after a dozen, one hint
  f.tinkT -= dt;
  if (brain.plated > f.plated) {
    if (f.tinkT <= 0) { floatText("tink", e.p.clone().add(V((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6, e.rig.bounds.height * 0.55)), "#c9d2dc", 16); f.tinkT = 0.35; }
    if (!f.platedHint && brain.plated >= 12) { f.platedHint = true; hud.toast("His plates soak shots from the front. Go for the head, his back after a charge, or a stun"); }
    f.plated = brain.plated;
  }
  // ---- taunts: you keep missing (6 rounds since your last hit while he is in the fight)
  if (e.hp < f.lastHp) { f.lastHp = e.hp; f.shotsAtLastHit = G.log.shots; }
  if (f.started && brain.state !== "down" && G.log.shots - f.shotsAtLastHit >= 6) { f.shotsAtLastHit = G.log.shots; f.taunts++; bark(f, e, "miss"); }
  // ---- the telegraph decals (an interrupted toss takes its landing circle with it)
  const pd = pending.get(f); if (pd && !(brain.state === "windup" && brain.attack === "toss")) { dropDecal(pd); pending.delete(f); }
  if (pd && brain.state === "windup") paint(pd, 0, false);
  hideDecals(f);
  if (brain.state === "windup") {
    const d = decal(f, brain.attack), total = windupTime(brain.attack, brain.phase), k = Math.min(1, 1 - brain.timer / Math.max(0.01, total));
    const at = brain.attack === "toss" ? null : brain.attack === "slam" ? brain.target : e.p;
    if (at) {
      d.root.visible = true; d.root.position.set(at.x, standHeight(at.x, at.z) + 0.07, at.z); d.root.rotation.y = brain.attack === "slam" ? 0 : brain.lockedYaw;
      d.fill.scale.setScalar(brain.attack === "charge" ? 1 : Math.max(0.04, k));
      if (brain.attack === "charge") d.fill.scale.set(brain.locked ? 1 : 0.6, 1, 1);
      paint(d, k, brain.attack === "charge" ? brain.locked : brain.timer < 0.25);
    }
  }
  // ---- the charge: straight along the locked lane at 13 u/s until something solid or the lane ends
  if (brain.state === "active" && brain.attack === "charge") {
    const fx = Math.sin(brain.lockedYaw), fz = Math.cos(brain.lockedYaw), step = BOSS.charge.speed * dt, R = e.rig.bounds.radius * 0.8;
    e.face = brain.lockedYaw; e.vel.set(0, 0, 0);
    const nx = e.p.x + fx * step, nz = e.p.z + fz * step;
    const hit = f.breakables.find(b => Math.hypot(b.x - (nx + fx * R), b.z - (nz + fz * R)) < b.r + 0.35);
    // stuck: wedged so collision pushes him back every frame (his front probe clear, his flank pinned): that's a wall too
    const gained = f.chargeFrom ? (e.p.x - f.chargeFrom.x) * fx + (e.p.z - f.chargeFrom.z) * fz : step;
    f.chargeStall = gained < step * 0.3 ? f.chargeStall + 1 : 0; f.chargeFrom = { x: e.p.x, z: e.p.z };
    // his whole front, not just the centreline: a stack that clips a shoulder stops him too (it used to slide him past)
    const front = [0, -0.6, 0.6].some(o => !walkable(nx + fx * R + fz * o * R, nz + fz * R - fx * o * R));
    if (hit || front || f.chargeStall >= 4) {
      if (hit && (hit.kind !== "sandbag" || brain.phase >= 2)) breakProp(f, hit);
      bossChargeBlocked(brain); burst(V(nx + fx * R, nz + fz * R, e.p.y + 1.8), 16, "#ffd84a", 1.2);
    } else { e.p.x = nx; e.p.z = nz; }
    if (!f.chargeHit && flat(e.p, G.pp) < R + 0.6 && inAttackArea("charge", e.p, brain.lockedYaw, brain.target, G.pp, 0.3)) {
      f.chargeHit = true; if (hurtPlayer(e.p, "foreman charge", BOSS.charge.damage, undefined, BOSS.blunt)) { G.vel.addScaledVector(V(fx, fz), 5); bark(f, e, "hurt"); }
    }
  } else { f.chargeHit = false; f.chargeFrom = null; f.chargeStall = 0; }
  // ---- thrown crates in flight
  for (let i = f.flying.length - 1; i >= 0; i--) {
    const c = f.flying[i]; c.t += dt; const k = Math.min(1, c.t / BOSS.toss.flight);
    const y0 = standHeight(c.to.x, c.to.z);
    c.obj.position.set(c.from.x + (c.to.x - c.from.x) * k, c.from.y + (y0 - c.from.y) * k + Math.sin(k * Math.PI) * 4.2, c.from.z + (c.to.z - c.from.z) * k);
    c.obj.rotation.x += dt * 7; c.obj.rotation.z += dt * 4;
    c.decal.root.visible = true; c.decal.fill.scale.setScalar(Math.max(0.05, k)); paint(c.decal, k, k > 0.8);
    if (k >= 1) { f.flying.splice(i, 1); dropDecal(c.decal); crateLands(f, c); }
  }
  // ---- stunned: stars over his head
  if (brain.state === "stunned") {
    if (!f.stars) { f.stars = new THREE.Group(); const g = new THREE.OctahedronGeometry(0.16), m = new THREE.MeshBasicMaterial({ color: "#ffd84a", toneMapped: false }); for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(g, m); const a = i * Math.PI / 2; s.position.set(Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7); f.stars.add(s); } e.rig.root.add(f.stars); }
    f.stars.visible = true; f.stars.position.y = e.rig.bounds.height + 0.25; f.stars.rotation.y += dt * 5;
  } else if (f.stars) f.stars.visible = false;
  // ---- phase 3: he fumes (redder face, puffs of steam)
  const fumeGoal = brain.phase === 3 && brain.state !== "down" ? 1 : 0; f.fume += (fumeGoal - f.fume) * Math.min(1, dt * 2);
  e.rig.fume?.(f.fume);
  if (f.fume > 0.5 && Math.random() < dt * 3) burst(e.p.clone().setY(e.p.y + e.rig.bounds.height + 0.1), 2, "#f4f0ea", 0.5, 0.9);
  // ---- the Hired Guns
  hiredStep(f, e, dt, nav);
  // ---- the boss bar
  hud.boss(f.started && brain.state !== "patrol" && (brain.state !== "return" || flat(e.p, G.pp) < 26) || f.koAt > 0 && G.raidT - f.koAt < 4 ? {
    name: BOSS.name, title: BOSS.title, hp: Math.max(0, e.hp), max: e.max, phase: brain.phase, stagger: brain.state === "stunned" ? 1 : brain.poise / BOSS.poise,
    stunned: brain.state === "stunned", down: brain.state === "down", marks: BOSS.phaseAt, guarded: bossGuarded(brain), guardWhy: brain.rage > 0 ? "rage" : "hired",
  } : null);
}

function land(f: Fight, e: Enemy, attack: BossAttack, yaw: number, target: { x: number; z: number }) {
  if (attack === "charge") { sfx("roar", 0.8); return; }
  if (attack === "toss") { throwCrate(f, e, target); return; }
  const r = attack === "slam" ? BOSS.slam.radius : BOSS.swipe.reach;
  if (attack === "slam") { G.stage.trauma = Math.min(1, G.stage.trauma + 0.5); burst(e.p.clone().setY(e.p.y + 0.3), 28, "#c9a46a", 1.6, 2.2); sfx("slam"); }
  else { sfx("swing"); burst(e.p.clone().add(V(Math.sin(yaw) * 1.6, Math.cos(yaw) * 1.6, 1.2)), 10, "#ffd84a", 1); }
  if (inAttackArea(attack, attack === "slam" ? target : e.p, yaw, target, G.pp) && los(e.p.x, e.p.z, G.pp.x, G.pp.z)) {
    if (hurtPlayer(e.p, attack === "slam" ? "foreman slam" : "foreman swipe", attack === "slam" ? BOSS.slam.damage : BOSS.swipe.damage, undefined, BOSS.blunt)) bark(f, e, "hurt");
  }
  // the slam also flattens nearby sandbags from phase 2 on (the arena wears down as the fight goes)
  if (attack === "slam" && f.brain.phase >= 2) for (const b of [...f.breakables]) if (b.kind !== "drum" && Math.hypot(b.x - e.p.x, b.z - e.p.z) < r + b.r) breakProp(f, b);
}
const pending = new WeakMap<Fight, Decal>();
function launchDecal(f: Fight, _e: Enemy, target: { x: number; z: number }) {
  const d = makeDecal("toss"); d.root.position.set(target.x, standHeight(target.x, target.z) + 0.07, target.z); d.root.visible = true; d.fill.scale.setScalar(0.04);
  pending.set(f, d);
}
function throwCrate(f: Fight, e: Enemy, target: { x: number; z: number }) {
  const d = pending.get(f) ?? makeDecal("toss"); pending.delete(f);
  d.root.position.set(target.x, standHeight(target.x, target.z) + 0.07, target.z);
  const from = e.p.clone().add(V(Math.sin(e.face) * 0.8, Math.cos(e.face) * 0.8, 2.6));
  const obj = prop("crate_wood", from.x, from.z, 0); obj.position.copy(from);
  f.flying.push({ obj, decal: d, from, to: { ...target }, t: 0, owner: e }); sfx("throw");
}
/** the toss decal also shows during the wind-up (it locks where you stood when he grabbed the crate) */
function crateLands(f: Fight, c: Flying) {
  const at = V(c.to.x, c.to.z, standHeight(c.to.x, c.to.z));
  burst(at.clone().setY(at.y + 0.5), 18, "#b88a52", 1.4, 1.5); sfx("thunk"); G.stage.trauma = Math.min(1, G.stage.trauma + 0.25);
  if (flat(at, G.pp) <= BOSS.toss.radius && hurtPlayer(at, "foreman crate", BOSS.toss.damage, undefined, BOSS.blunt)) bark(f, c.owner, "hurt");
  // it stays where it landed: new cover, and new bait for his charge (at most 4, never on top of you or off the yard)
  const crates = f.breakables.filter(b => b.kind === "crate");
  const keep = crates.length < 4 && flat(at, G.pp) > 1.4 && walkable(at.x, at.z) ? block(at.x, at.z, 0.6, true, true, "boss-crate") : null;
  // ...and never boxes you in: it stays only if at least half the compass round you is still open ground at 1.6 u
  if (keep && [0, 1, 2, 3, 4, 5, 6, 7].filter(i => walkable(G.pp.x + Math.sin(i * Math.PI / 4) * 1.6, G.pp.z + Math.cos(i * Math.PI / 4) * 1.6)).length < 4) unblock(keep);
  else if (keep) {
    c.obj.position.copy(at); c.obj.rotation.set(0, c.obj.rotation.y, 0);
    f.breakables.push({ kind: "crate", obj: c.obj, blockers: [keep], x: at.x, z: at.z, r: 0.6 });
    return;
  }
  c.obj.removeFromParent(); burst(at.clone().setY(at.y + 0.6), 12, "#b88a52", 1.2);
}
function phaseShift(f: Fight, e: Enemy, phase: number) {
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.55); sfx("roar"); hideDecals(f);
  for (const c of f.flying) { dropDecal(c.decal); c.obj.removeFromParent(); } f.flying.length = 0;
  if (phase === 2) { bark(f, e, "radio", true); hud.toast("Phase 2: two Hired Guns in 4 s. He hangs back, guarded, until they're down. His crates stay where they land"); }
  else { hud.toast("Phase 3: overtime. He's raging, plates locked: bait a charge into something solid to crack them. The molasses slows you, not him"); }
  floatText(phase === 2 ? "HIRED HELP!" : "OVERTIME!", e.p.clone().setY(e.p.y + e.rig.bounds.height + 0.9), phase === 2 ? "#ffb648" : "#ff4b4b", 32);
}
function spill(f: Fight, e: Enemy) {
  bark(f, e, "spill", true);
  setTimeoutSim(1.0, () => { if (fights.get(e) !== f) return; G.stage.trauma = Math.min(1, G.stage.trauma + 0.4); sfx("slam"); for (const b of [...f.breakables]) if (b.kind === "drum") breakProp(f, b); });
}
// a tiny scheduler on the raid clock (hit-stop and slow-motion safe)
const timers: { at: number; fn: () => void }[] = [];
function setTimeoutSim(s: number, fn: () => void) { timers.push({ at: G.raidT + s, fn }); }
function runTimers() { for (let i = timers.length - 1; i >= 0; i--) if (G.raidT >= timers[i].at) { const t = timers.splice(i, 1)[0]; t.fn(); } }

// ---------------------------------------------------------------- the Hired Guns (Basic tier: 70 HP, the cheap pistol)
const markers: THREE.Mesh[] = [], leaveT = new WeakMap<Enemy, number>();
function hireSpots() {
  const out: { x: number; z: number }[] = [];
  for (const s of BOSS_PROPS.hiredIn) {
    let best = s; if (!walkable(s.x, s.z)) for (let r = 0.5; r < 4; r += 0.5) { const a = [0, 1.57, 3.14, 4.71].map(t => ({ x: s.x + Math.sin(t) * r, z: s.z + Math.cos(t) * r })).find(p => walkable(p.x, p.z)); if (a) { best = a; break; } }
    out.push(best);
  }
  return out;
}
function hireMarkers(_f: Fight, on: boolean) {
  for (const m of markers) m.removeFromParent(); markers.length = 0;
  if (!on) return;
  for (const s of hireSpots()) {
    const m = flatMesh(new THREE.RingGeometry(0.75, 0.95, 32), new THREE.MeshBasicMaterial({ color: "#a9e0ed", transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    m.position.set(s.x, standHeight(s.x, s.z) + 0.07, s.z); G.stage.scene.add(m); markers.push(m);
    floatText("HIRED GUNS INBOUND", V(s.x, s.z, standHeight(s.x, s.z) + 1.6), "#a9e0ed", 18);
  }
}
function hiredStep(f: Fight, boss: Enemy, dt: number, nav: BossNav) {
  runTimers();
  for (const m of markers) { m.scale.setScalar(1 + Math.sin(G.time * 8) * 0.08); (m.material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.abs(Math.sin(G.time * 5)) * 0.4; }
  if (f.hireAt > 0 && G.raidT >= f.hireAt) {
    f.hireAt = -1; hireMarkers(f, false);
    if (f.brain.state !== "down" && f.brain.state !== "return") {
      hireSpots().forEach((s, i) => { const h = nav.hire(s.x, s.z, i); f.hired.push(h); });
      f.contractEnd = G.raidT + BOSS.hired.contract;
      if (f.hired[0]) floatText("We're already behind you.", f.hired[0].p.clone().setY(f.hired[0].p.y + 2.8), "#a9e0ed", 17);
      if (f.hired[1]) floatText("Basic tier. Flanking is Premium.", f.hired[1].p.clone().setY(f.hired[1].p.y + 3.3), "#a9e0ed", 15);
    }
  }
  // both Hired Guns down: he stops supervising and comes for you himself
  // (5 s more crates from his end of the yard, then out he comes)
  if (f.brain.supervise > 5 && f.contractEnd > 0 && f.hired.every(h => h.down)) { f.brain.supervise = 5; bark(f, boss, "myself", true); }
  const leave = f.hired.length && !f.hiredLeaving && (G.raidT >= f.contractEnd || f.brain.state === "down" || f.brain.state === "return" || boss.down);
  if (leave) {
    f.hiredLeaving = true;
    const why = boss.down || f.brain.state === "down" ? "Client's insolvent. We're out." : f.brain.state === "return" ? "Off the clock." : "Contract's up. Overtime's extra.";
    const talker = f.hired.find(h => !h.down); if (talker) floatText(why, talker.p.clone().setY(talker.p.y + 2.8), "#a9e0ed", 17);
  }
  if (!f.hiredLeaving) return;
  for (const h of [...f.hired]) {
    if (h.down) { f.hired.splice(f.hired.indexOf(h), 1); continue; }
    h.state = "return"; nav.go(h, BOSS_PROPS.hiredOut.x, BOSS_PROPS.hiredOut.z, 3.6, dt);
    const t = (leaveT.get(h) ?? 0) + dt; leaveT.set(h, t);
    if (flat(h.p, BOSS_PROPS.hiredOut) < 1.5 || t > 9 && !nav.onScreen(h.p) || t > 14) despawn(f, h);
  }
}
/** a Hired Gun walking off the job: their kit leaves with them (consumed in the raid ledger, never silently deleted) */
function despawn(f: Fight, h: Enemy) {
  f.hired.splice(f.hired.indexOf(h), 1);
  for (const inst of [...h.carry, ...h.stolen, ...Object.values(h.gear ?? {}).filter((x): x is string => !!x)]) consumeInstance(inst);
  h.carry.length = 0; h.stolen.length = 0; if (h.gear) for (const k of Object.keys(h.gear) as (keyof typeof h.gear)[]) h.gear[k] = null;
  h.rig.root.removeFromParent(); h.rig.dispose();
  const i = G.enemies.indexOf(h); if (i >= 0) G.enemies.splice(i, 1);
}
/** is this enemy a Hired Gun on the foreman's contract who is walking off (enemies.ts skips their gun brain) */
export const hiredLeaving = (e: Enemy) => e.tag === "foreman-hired" && [...fights.values()].some(f => f.hiredLeaving && f.hired.includes(e));

function knockedOut(f: Fight, e: Enemy) {
  hideDecals(f); for (const c of f.flying) { dropDecal(c.decal); c.obj.removeFromParent(); } f.flying.length = 0;
  f.koAt = G.raidT; G.slowMo = 1.4; G.stage.trauma = Math.min(1, G.stage.trauma + 0.7);
  bark(f, e, "ko", true);
  hud.banner("Foreman bonked!", "The payroll's yours. Search him before you go", { force: true });
  burst(e.p.clone().setY(e.p.y + 2), 40, "#ffd84a", 2.2, 1.8);
  if (f.stars) f.stars.visible = false;
}
export type BossThreat = { attack: BossAttack; at: { x: number; z: number }; yaw: number; target: { x: number; z: number }; left: number };
/** every marked danger area on the ground right now (the wind-up decal once it is fixed, the charge lane while he runs,
 *  each crate's landing circle) and seconds until it lands: what a player can read off the screen. core/botdrive.ts
 *  hands these to the bot, tools/bossfight.mjs to its scripted players */
export function bossThreats(): BossThreat[] {
  const out: BossThreat[] = [];
  for (const [e, f] of fights) {
    const b = f.brain, d = flat(e.p, G.pp);
    if (b.state === "windup" && (b.attack !== "charge" || b.locked)) out.push({ attack: b.attack, at: b.attack === "slam" ? { ...b.target } : { x: e.p.x, z: e.p.z }, yaw: b.lockedYaw, target: { ...b.target },
      left: b.attack === "toss" ? b.timer + BOSS.toss.flight : b.attack === "charge" ? b.timer + Math.max(0, d - 1.5) / BOSS.charge.speed : b.timer });
    if (b.state === "active" && b.attack === "charge") out.push({ attack: "charge", at: { x: e.p.x, z: e.p.z }, yaw: b.lockedYaw, target: { ...b.target }, left: Math.max(0.05, (d - 1.5) / BOSS.charge.speed) });
    for (const c of f.flying) out.push({ attack: "toss", at: { ...c.to }, yaw: 0, target: { ...c.to }, left: Math.max(0, BOSS.toss.flight - c.t) });
  }
  return out;
}
/** test and capture hook (main.ts window.__g.boss()): what a player sees of the fight right now */
export function bossDebug() {
  for (const [e, f] of fights) {
    const b = f.brain;
    return { id: e.id, x: e.p.x, z: e.p.z, hp: e.hp, max: e.max, state: b.state, phase: b.phase, attack: b.attack, timer: b.timer, yaw: b.lockedYaw, locked: b.locked,
      target: b.target, queue: [...b.queue], poise: b.poise, guarded: bossGuarded(b), rage: b.rage > 0, stats: JSON.parse(JSON.stringify(b.stats)), fightT: b.stats.fightT,
      flying: f.flying.map(c => ({ x: c.to.x, z: c.to.z, t: BOSS.toss.flight - c.t })),
      props: f.breakables.map(p => ({ kind: p.kind, x: p.x, z: p.z, r: p.r })),
      hired: f.hired.map(h => ({ id: h.id, x: h.p.x, z: h.p.z, hp: h.hp, down: h.down })), hireAt: f.hireAt, koAt: f.koAt };
  }
  return null;
}
void bubbleFor;
