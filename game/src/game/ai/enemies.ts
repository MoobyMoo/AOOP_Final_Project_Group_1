// Enemy brains. Behaviour, not HP, separates the four kinds (CODE_FINDINGS rules 9-12, LORE roster):
// wild monkey = keeps distance, throws an out-and-back banana boomerang, rooted until it returns;
// bandit = "!" notice cue, chases, swipe steals a loose pack item, flees to camp;
// brute = slow, 0.9 s flashing wind-up with a ground ring, 2.6 u slam (also smashes breakable walls);
// the Sleeper = sleeps (3 Z's), noise pops Z's, roars, crouches and aims (dust, a glint at the lock), charges until
// he rams something; only stunned hits count.
// Activation: only enemies within 32 u think; at most 6 engaged at once. No wind-up may start off-screen (advisor 15).
import * as THREE from "three";
import { G, V, flat, type Enemy } from "../core/state";
import { ENEMY, PLAYER, aimRang } from "../combat/weapons";
import { makeRangVisual } from "../combat/rangfx";
import { createRig } from "../actors/rig";
import { SPAWNS, GROUP_RINGS } from "../world/layout";
import { inDemo, DEMO, portalOpen } from "../world/map/grove";
import { demoSpawns } from "./encounters";
import { spawnFauna } from "./fauna";
const QS_NOFAUNA = typeof location !== "undefined" && /[?&]nofauna\b/.test(location.search);
import type { Spawn } from "../world/map/types";
import {
  path as findPath,
  pathLength,
  los,
  collide,
  walkable,
  ramAt,
  gates,
  straightWalk,
  zoneAt,
} from "../world/grid";
import { standHeight } from "../world/terrain";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { hurtPlayer } from "../actors/player";
import { damage, hitWall } from "../combat/combat";
import { hud } from "../ui/hud";
import { enemyGear, gearStats } from "../loot/equipment";
import { openDoorForEnemy } from "../world/buildings";
import {
  BOSS,
  bossPockets,
  createBossBrain,
  stepBoss,
  isBoss,
  bossMarker,
  escortMayAttack,
  registerBoss,
  bossInYard,
  type BossBrain,
  type BossEvent,
  type BossView,
} from "./boss";
import { initBossFight, bossFrame, bossLaneClear, hiredLeaving, resetBossFight, type BossNav } from "./bossfight";
import { bodyLane } from "./bosstells";
import { isHired } from "./bosshired";
import { landNear, newUnstick, portalFor, superviseRange, superviseSpot, wedged, type Unstick } from "./bosshunt";
import { poseBoss, resetBossPose } from "./bosspose";
import { updatePuddles } from "../world/hazards";
import { BOSS_PROPS } from "../world/map/grove";
import { seedEnemyInventory } from "../loot/bodies";
import { armEnemy, stepGunner } from "./gunners";
import { AI_PRESETS } from "./factions";
import type { Faction } from "../contracts";
import { threatCue, impactRing, updateTells, clearTells } from "./telegraph";

const bossBrains = new Map<Enemy, BossBrain>();
export function bossMarkers() {
  return [...bossBrains].map(([enemy, brain]) => bossMarker(brain, enemy.p));
}
const FIGHTING: readonly string[] = ["notice", "chase", "windup", "active", "recover", "stunned", "roar"];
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

let nextId = 1;
const sharedAlerts = new Map<Enemy, { delay: number; at: THREE.Vector3 }>();
// Cue badges sit up and to the right of the head, like a speech bubble, so they never share pixels with the health bar
// (centred over the head) or the damage numbers (rising from the head): G1 council fix 5, "separate anchors".
// "!" on a yellow bubble = noticed you. A red spiky burst with claw marks = the hit is coming (wind-up).
const CUE_CENTER = new THREE.Vector2(-0.42, 0.18),
  CUE_Y = 0.35;
const cueCanvas = (draw: (x: CanvasRenderingContext2D) => void) => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  x.lineJoin = "round";
  x.lineCap = "round";
  draw(x);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
const markTex = cueCanvas((x) => {
  x.fillStyle = "#ffd84a";
  x.strokeStyle = "#2a1a12";
  x.lineWidth = 9;
  x.beginPath();
  x.moveTo(12, 118);
  x.lineTo(34, 78);
  x.lineTo(58, 98);
  x.closePath();
  x.stroke();
  x.fill(); // the tail points at the head
  x.beginPath();
  x.arc(70, 56, 44, 0, 7);
  x.stroke();
  x.fill();
  x.beginPath();
  x.moveTo(34, 78);
  x.lineTo(58, 98);
  x.lineTo(60, 80);
  x.closePath();
  x.fill(); // hide the outline where the tail joins
  x.fillStyle = "#2a1a12";
  x.font = "bold 72px Trebuchet MS";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText("!", 70, 60);
});
/** the attack-ready cue: pops in when a wind-up starts, swells and beats faster until the hit lands */
// everyone, the foreman too: ai/telegraph.ts (the small symbol and the tells at the attacker; no ground marks)
function windCue(e: Enemy) {
  threatCue(e, ENEMY.sleeper.aim * 0.5);
}
const zTex = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#e8f2ff";
  x.strokeStyle = "#3a4a6a";
  x.lineWidth = 5;
  x.font = "bold 50px Trebuchet MS";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.strokeText("Z", 32, 34);
  x.fillText("Z", 32, 34);
  return new THREE.CanvasTexture(c);
})();

export function spawnEnemies(set: number) {
  sharedAlerts.clear();
  bossBrains.clear();
  resetBossFight();
  resetBossPose();
  clearTells();
  for (const e of G.enemies) e.rig.dispose();
  G.enemies = [];
  // the demo slice rolls its encounters once per raid (G1.5 population pass, A05); the full map keeps its two patrol
  // sets
  const demo = DEMO ? demoSpawns(G.rng) : null;
  G.encounters = demo ? demo.rolled.map((r) => ({ id: r.id, count: r.count })) : [];
  const list: (Spawn & { wake?: number })[] = demo ? demo.spawns : SPAWNS[set % SPAWNS.length];
  if (!QS_NOFAUNA) spawnFauna(() => nextId++); // the slice's wildlife (ai/fauna.ts): boars and crocs join G.enemies
  for (const [index, s] of list.entries()) {
    if (!inDemo(s.x, s.z)) continue; // past the demo's route locks: parked in the data (G1.5-13)
    const plan = s.kind === "brute" || s.kind === "sleeper" ? "gorilla" : "monkey";
    const gearSeed = G.seed ^ Math.imul(index + 1, 7),
      gear = enemyGear(gearSeed, s.kind);
    if (s.tag === BOSS.id) {
      gear.head = null;
      gear.body = "leaf_vest";
    } else if (s.group === "plantation-boss") {
      gear.head = "guard_helmet";
      gear.body = index % 2 ? "guard_plate" : "peel_jacket";
    } // the escorts wear (and drop) the foreman's guard kit
    const rig = createRig(plan, { kind: s.kind, seed: gearSeed });
    rig.setGear?.(gear);
    const st = ENEMY[s.kind];
    const e: Enemy = {
      id: nextId++,
      kind: s.kind,
      rig,
      p: V(s.x, s.z),
      vel: new THREE.Vector3(),
      face: G.rng() * 6.28,
      hp: st.hp,
      max: st.hp,
      state: s.kind === "sleeper" ? "sleep" : "patrol",
      t: G.rng() * 2,
      actionT: 0,
      home: V(s.x, s.z),
      group: s.group,
      tag: s.tag,
      path: [],
      repath: 0,
      flash: 0,
      stolen: [],
      carry: [],
      gear,
      gearSeed,
      zs: 3,
      quiet: 0,
      lastSeen: null,
      lostT: 0,
      rang: null,
      active: false,
      down: false,
      downT: 0,
    };
    e.wakeAt = s.wake ?? 0;
    if (s.carry) e.carry.push(s.carry); // e.g. the Radio Shack Key on the lemon bandit: bonk him and it drops
    if (isBoss(e)) {
      rig.dressBoss?.();
      e.hp = e.max = BOSS.hp;
      const brain = createBossBrain(e.home);
      bossBrains.set(e, brain);
      registerBoss(e, brain);
      initBossFight(e, brain);
      seedEnemyInventory(e, G.rng, { pockets: bossPockets(G.rng) });
    } else if (s.gun && s.faction) {
      armEnemy(e, s.faction, s.gun);
    } else {
      if (s.group === "plantation-boss") e.hp = e.max = BOSS.escortHp;
      seedEnemyInventory(e, G.rng);
    }
    rig.root.position.copy(e.p);
    G.stage.scene.add(rig.root);
    if (s.kind === "sleeper")
      for (let i = 0; i < 3; i++) {
        const z = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, depthTest: false }));
        z.name = "z" + i;
        z.scale.setScalar(0.6 + i * 0.15);
        z.position.set(0.5 + i * 0.35, rig.bounds.height + 0.3 + i * 0.45, 0);
        z.renderOrder = 20;
        rig.root.add(z);
      }
    G.enemies.push(e);
  }
}
/** a target that never wakes (wakeAt far away keeps it inactive and still; bullets still hit it): tools/gunfeel.mjs
 *  measures each gun's time-to-kill against one. Dev only (devhooks.ts) */
export function spawnDummy(x: number, z: number, hp = 48): Enemy {
  const rig = createRig("monkey", { kind: "bandit", seed: 7 });
  const e: Enemy = {
    id: nextId++,
    kind: "bandit",
    rig,
    p: V(x, z, standHeight(x, z)),
    vel: new THREE.Vector3(),
    face: Math.PI,
    hp,
    max: hp,
    state: "patrol",
    t: 0,
    actionT: 0,
    home: V(x, z),
    path: [],
    repath: 0,
    flash: 0,
    stolen: [],
    carry: [],
    zs: 3,
    quiet: 0,
    lastSeen: null,
    lostT: 0,
    rang: null,
    active: false,
    down: false,
    downT: 0,
    wakeAt: 1e9,
  };
  rig.root.position.copy(e.p);
  G.stage.scene.add(rig.root);
  G.enemies.push(e);
  return e;
}
/** dev and captures only (ui/devhooks.ts): one plain enemy of a kind at a point, awake now (tools/bossshots.mjs puts a
 *  brute next to the hero to film its slam tell) */
export function spawnOne(kind: Enemy["kind"], x: number, z: number): Enemy {
  const rig = createRig(kind === "brute" || kind === "sleeper" ? "gorilla" : "monkey", { kind, seed: 77 });
  const hp = ENEMY[kind].hp;
  const e: Enemy = {
    id: nextId++,
    kind,
    rig,
    p: V(x, z, standHeight(x, z)),
    vel: new THREE.Vector3(),
    face: 0,
    hp,
    max: hp,
    state: "patrol",
    t: 0,
    actionT: 0,
    home: V(x, z),
    path: [],
    repath: 0,
    flash: 0,
    stolen: [],
    carry: [],
    zs: 3,
    quiet: 0,
    lastSeen: null,
    lostT: 0,
    rang: null,
    active: false,
    down: false,
    downT: 0,
    wakeAt: G.raidT,
  };
  rig.root.position.copy(e.p);
  G.stage.scene.add(rig.root);
  G.enemies.push(e);
  return e;
}
export function spawnFaction(x: number, z: number, faction: Faction, gun: string, group: string, melee = false) {
  const enemy = spawnDummy(x, z);
  enemy.wakeAt = G.raidT;
  enemy.group = group;
  enemy.face = Math.PI;
  enemy.gear = enemyGear(G.seed ^ enemy.id, "bandit");
  armEnemy(enemy, faction, gun, melee);
  enemy.rig.setGear?.(enemy.gear);
  return enemy;
}
// scratch vectors for the per-frame AI (PERF_PLAN follow-ups 5 and 10: no allocation per enemy per frame)
const scr = { screen: new THREE.Vector3(), want: new THREE.Vector3(), tp: new THREE.Vector3() };
const onScreen = (p: THREE.Vector3) => {
  const v = scr.screen
    .copy(p)
    .setY(p.y + 1)
    .project(G.stage.camera);
  return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.92 && v.z < 1;
};
/** the flat offset to the player, in a scratch vector: use it before the next call, clone it to keep it */
const toPlayer = (e: Enemy) => scr.tp.set(G.pp.x - e.p.x, 0, G.pp.z - e.p.z);
function sees(e: Enemy, range: number) {
  if (!G.alive || G.zipping) return false;
  const d = flat(e.p, G.pp);
  if (d > range * gearStats(G.gear).notice) return false;
  const tp = toPlayer(e).normalize();
  const facing = tp.x * Math.sin(e.face) + tp.z * Math.cos(e.face);
  return (facing > -0.25 || d < 3.5) && los(e.p.x, e.p.z, G.pp.x, G.pp.z);
}
function mark(e: Enemy) {
  if (!e.alertMark) {
    e.alertMark = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex, depthTest: false }));
    e.alertMark.renderOrder = 21;
    e.alertMark.center.copy(CUE_CENTER);
    e.rig.root.add(e.alertMark);
  }
  e.alertMark.position.set(0, e.rig.bounds.height + CUE_Y, 0);
  e.alertMark.scale.setScalar(0.01);
  e.alertMark.visible = true;
  const m = e.alertMark;
  let k = 0;
  const grow = () => {
    k += 0.08;
    m.scale.setScalar(Math.min(0.85, k * 1.8));
    if (k < 1) requestAnimationFrame(grow);
    else setTimeout(() => (m.visible = false), 700);
  };
  grow();
}
/** the notice cue (rule 9) + local group alert (rule 11) */
export function alertEnemy(e: Enemy, direct = false) {
  if (e.down || e.fauna) return;
  const boss = bossBrains.get(e);
  if (boss) {
    boss.alerted = true;
    if (e.state === "patrol" || e.state === "return") {
      boss.state = "notice";
      boss.timer = BOSS.reaction;
      e.state = "notice";
      mark(e);
    }
    return;
  }
  if (e.kind === "sleeper") {
    if (e.state === "sleep") {
      e.zs = 0;
      wake(e);
    }
    return;
  }
  if (e.state === "patrol" || e.state === "return") {
    e.state = "notice";
    e.t = e.armed ? AI_PRESETS[e.armed.faction].reaction : e.kind === "bandit" ? ENEMY.bandit.notice : 0.35;
    mark(e);
    sfx("notice", 0.7);
    if (direct && e.group && GROUP_RINGS[e.group]) {
      const ring = GROUP_RINGS[e.group];
      if (flat(e.p, ring) < ring.r)
        for (const ally of G.enemies)
          if (
            ally !== e &&
            ally.group === e.group &&
            flat(ally.p, ring) < ring.r &&
            !ally.down &&
            ["patrol", "return"].includes(ally.state)
          ) {
            sharedAlerts.set(ally, { delay: 0.45 + G.rng() * 0.35, at: (e.lastSeen ?? e.p).clone() });
          }
    }
  }
}
export function hearNoise(e: Enemy, loud: number, at?: THREE.Vector3) {
  if (e.down || e.fauna) return; // animals hear through ai/fauna.ts
  if (e.kind === "sleeper") {
    if (e.state !== "sleep") return;
    const before = Math.ceil(e.zs);
    e.zs = Math.max(0, e.zs - loud);
    e.quiet = 0;
    for (let i = Math.ceil(e.zs); i < before; i++) {
      const z = e.rig.root.getObjectByName("z" + i);
      if (z) {
        z.visible = false;
        burst(z.getWorldPosition(new THREE.Vector3()), 6, "#cfe8ff", 0.5);
      }
    }
    if (Math.ceil(e.zs) < before)
      floatText(e.zs > 0 ? `💤 ${Math.ceil(e.zs)} left` : "uh oh...", e.p.clone().setY(4.4), "#5a4a6a", 20);
    if (e.zs <= 0) wake(e);
    return;
  }
  const boss = bossBrains.get(e);
  if (boss && at) {
    boss.lastKnown.x = at.x;
    boss.lastKnown.z = at.z;
    boss.unseenT = 0;
  } // he heads for what he heard
  if ((e.state === "patrol" || e.state === "return") && at) {
    e.lastSeen = at.clone();
    if (e.armed) e.armed.memoryAt = G.raidT;
    alertEnemy(e, true);
  }
}
function wake(e: Enemy) {
  for (let i = 0; i < 3; i++) {
    const z = e.rig.root.getObjectByName("z" + i);
    if (z) z.visible = false;
  }
  e.state = "roar";
  e.t = ENEMY.sleeper.roar;
  sfx("roar");
  G.stage.trauma = Math.min(1, G.stage.trauma + 0.6);
  floatText("ROOAAR!", e.p.clone().setY(4.2), "#c0392b", 38);
  hud.toast("The Sleeper's awake! Dodge his charge into a tree. Hit him while he's dizzy.");
}
/** a straight line you can walk on the exact colliders (straightWalk also wants open 1 u nav cells, which a pocket by
 *  sandbags or crates does not have) */
function openWalk(ax: number, az: number, bx: number, bz: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
  for (let k = 1; k <= n; k++) if (!walkable(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return false;
  return true;
}
/** walk toward a point along the nav grid. `far` (a hunter across the map, ai/bosshunt.ts) searches the whole map and
 *  re-plans less often, since a long route changes little between plans */
function goTo(e: Enemy, tx: number, tz: number, speed: number, dt: number, far = false) {
  if (e.state !== "patrol" && e.state !== "return")
    for (const door of gates) {
      if (
        door.kind === "door" &&
        !door.locked &&
        !door.open &&
        Math.hypot(door.x - e.p.x, door.z - e.p.z) < 2.4 &&
        openDoorForEnemy(door.id)
      ) {
        e.path = [];
        e.repath = 0;
      }
    }
  e.repath -= dt;
  if (e.repath <= 0 || !e.path.length) {
    e.repath = (far ? HUNT_NAV.repath : 0.45) + G.rng() * 0.2;
    const nodes = far ? HUNT_NAV.nodes : 6000;
    e.path = straightWalk(e.p.x, e.p.z, tx, tz) ? [{ x: tx, z: tz }] : findPath(e.p.x, e.p.z, tx, tz, nodes);
    // the target can stand where you can walk but its 1 u nav cell is blocked (against sandbags or a crate): A* then
    // ends at the nearest open cell, often on the far side of the cover, and the chaser waits there forever (G1.5-12
    // bot softlock). Aim at an open spot beside the target that has a clear straight walk to it instead.
    const end = e.path[e.path.length - 1];
    if (
      e.state !== "patrol" &&
      e.state !== "return" &&
      Math.hypot(e.p.x - tx, e.p.z - tz) > 1.0 &&
      (!end || Math.hypot(end.x - tx, end.z - tz) > 0.9)
    ) {
      let best = Infinity;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2,
          x = tx + Math.cos(a) * 1.2,
          z = tz + Math.sin(a) * 1.2;
        if (!walkable(x, z) || !openWalk(x, z, tx, tz)) continue;
        const via = openWalk(e.p.x, e.p.z, x, z) ? [{ x, z }] : findPath(e.p.x, e.p.z, x, z, 3000),
          last = via[via.length - 1];
        // (a pocket narrower than a nav cell: walk the last bit straight)
        if (!last || (Math.hypot(last.x - x, last.z - z) > 0.6 && !openWalk(last.x, last.z, x, z))) continue;
        const cost = pathLength(via, e.p.x, e.p.z) + Math.hypot(last.x - x, last.z - z);
        if (cost < best) {
          best = cost;
          e.path = [...via, { x, z }, { x: tx, z: tz }];
        }
      }
    }
    if (!e.path.length && e.state !== "patrol" && e.state !== "return") {
      let best = Infinity;
      for (const door of gates)
        if (door.kind === "door" && !door.locked && !door.open && flat(e.p, door) < 16)
          for (const side of [-1, 1]) {
            const x = door.x + door.nx * side * 1.3,
              z = door.z + door.nz * side * 1.3;
            const approach = findPath(e.p.x, e.p.z, x, z, 6000);
            const cost = pathLength(approach, e.p.x, e.p.z) + Math.hypot(door.x - tx, door.z - tz);
            if (approach.length && cost < best) {
              best = cost;
              e.path = approach;
            }
          }
    }
  }
  const w = e.path[0];
  if (!w) {
    e.vel.multiplyScalar(0.8);
    return;
  }
  const d = Math.hypot(w.x - e.p.x, w.z - e.p.z);
  if (d < 0.5) {
    e.path.shift();
    return;
  }
  const want = scr.want.set(((w.x - e.p.x) / d) * speed, 0, ((w.z - e.p.z) / d) * speed);
  e.vel.lerp(want, Math.min(1, dt * 8));
  e.face = Math.atan2(e.vel.x, e.vel.z);
}
/** a hunter's long walk: the A* node budget for a route across the whole map (the overworld is ~57,000 cells), how
 *  often it re-plans past `farFrom` u, how close to a cave mouth counts as taking it */
const HUNT_NAV = { nodes: 60000, repath: 1.1, farFrom: 24, mouth: 1.6 } as const;
const huntScr = { goal: { x: 0, z: 0 }, from: { x: 0, z: 0 } };
const unsticks = new WeakMap<Enemy, Unstick>();
/** the foreman and his crew on the hunt (ai/bosshunt.ts): through the cave you took, to the nearest land when you're
 *  swimming (the path goes round by the bridge), and along his path when he wedges on something off screen */
function huntGo(e: Enemy, tx: number, tz: number, speed: number, dt: number) {
  const goal = huntScr.goal;
  huntScr.from.x = e.p.x;
  huntScr.from.z = e.p.z;
  goal.x = tx;
  goal.z = tz;
  const mouth = portalFor(huntScr.from, goal, portalOpen);
  if (mouth && Math.hypot(mouth.from.x - e.p.x, mouth.from.z - e.p.z) < HUNT_NAV.mouth) {
    e.p.x = mouth.to.x; // through the cave, as you went
    e.p.z = mouth.to.z;
    e.path = [];
    e.repath = 0;
    return;
  }
  if (mouth) {
    goal.x = mouth.from.x;
    goal.z = mouth.from.z;
  } else if (!landNear(goal, huntScr.from, goal)) return;
  goTo(e, goal.x, goal.z, speed, dt, flat(e.p, goal) > HUNT_NAV.farFrom);
  unwedge(e, goal, dt);
}
/** after a walk step toward `goal`: no headway for a while (ai/bosshunt.ts wedged) and he steps along his path off
 *  screen or to one side on it */
function unwedge(e: Enemy, goal: { x: number; z: number }, dt: number) {
  let u = unsticks.get(e);
  if (!u) unsticks.set(e, (u = newUnstick()));
  if (!wedged(u, e.p, goal, dt)) return;
  const next = e.path[0];
  if (next && !onScreen(e.p) && walkable(next.x, next.z)) {
    // never seen to jump: only off screen
    e.p.x = next.x;
    e.p.z = next.z;
    e.path.shift();
  } else if (!sidestep(e, goal)) e.repath = 0;
}
/** on screen and wedged on something the 1 u nav grid lets through (a rock his body catches on): a step to one side
 *  his whole body can take, then on to the goal. Before the charge lane check he got loose by charging into it and
 *  stunning himself; without a sidestep he stood (bosshunt sea run, 11.7 s) */
const SIDESTEP = { out: [2.5, 4] as const, back: 0.5, hold: 1.5 };
function sidestep(e: Enemy, goal: { x: number; z: number }) {
  const dx = goal.x - e.p.x,
    dz = goal.z - e.p.z,
    d = Math.hypot(dx, dz) || 1;
  const fx = dx / d,
    fz = dz / d,
    reach = e.rig.bounds.radius * 0.8;
  for (const r of SIDESTEP.out)
    for (const side of [1, -1]) {
      const x = e.p.x + fz * r * side - fx * SIDESTEP.back,
        z = e.p.z - fx * r * side - fz * SIDESTEP.back;
      if (!walkable(x, z) || !bodyLane(null, e.p, { x, z }, reach) || !bodyLane(null, { x, z }, goal, reach)) continue;
      e.path = [
        { x, z },
        { x: goal.x, z: goal.z },
      ];
      e.repath = SIDESTEP.hold;
      return true;
    }
  return false;
}
/** the boss whose hunt is on (he and his crew stay awake however far you run), or null */
function huntingBoss(): Enemy | null {
  for (const [e, brain] of bossBrains) if (brain.hunting && !e.down) return e;
  return null;
}
const huntsWith = (e: Enemy, boss: Enemy | null) =>
  !!boss && (e === boss || e.group === boss.group || (isHired(e) && !hiredLeaving(e)));
// only enemies that are thinking count: one left frozen mid-swing out past 32 u held a slot for good (G1.5-12 bot run)
const ENGAGING: readonly string[] = ["windup", "swipe", "slam", "throwing", "charge"];
function engaged() {
  let n = 0;
  for (const e of G.enemies) if (!e.down && e.active && ENGAGING.includes(e.state)) n++;
  return n;
}
/** bodies don't pass through each other or the hero: overlapping pairs are pushed apart along the line between them */
function separate() {
  const live = G.enemies.filter((e) => e.active && !e.down);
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
    // the player: a light body is pushed off them; a heavy one (a brute, the foreman) holds its ground and the player
    // is pushed instead (the hero was drawn inside Foreman Knucklebark, G1.5 council c05b)
    const dx = a.p.x - G.pp.x,
      dz = a.p.z - G.pp.z,
      d = Math.hypot(dx, dz),
      m = playerGap(a);
    if (d < m && !(a.kind === "sleeper" && a.state === "charge") && !heavy(a)) {
      const nx = d > 1e-4 ? dx / d : 1,
        nz = d > 1e-4 ? dz / d : 0;
      a.p.x += nx * (m - d);
      a.p.z += nz * (m - d);
    }
  }
  for (const e of live) {
    collide(e.p, e.rig.bounds.radius * 0.8);
    e.p.y = waterlineOr(e, standHeight(e.p.x, e.p.z));
    e.rig.root.position.copy(e.p);
  }
  // then whatever overlap is left (a heavy body, or a light one the walls pushed back) moves the player out, last, so
  // no character is ever drawn inside another. Not on the zipline, and not through the Sleeper's charge (it rams you)
  if (!G.alive || G.zipping) return;
  for (let pass = 0; pass < 2; pass++)
    for (const a of live) {
      if (a.kind === "sleeper" && a.state === "charge") continue;
      const dx = G.pp.x - a.p.x,
        dz = G.pp.z - a.p.z,
        d = Math.hypot(dx, dz),
        m = playerGap(a);
      if (d >= m - 0.01) continue;
      const nx = d > 1e-4 ? dx / d : Math.sin(G.moveYaw + Math.PI),
        nz = d > 1e-4 ? dz / d : Math.cos(G.moveYaw + Math.PI);
      G.pp.x += nx * (m - d);
      G.pp.z += nz * (m - d);
      collide(G.pp, PLAYER.radius);
      G.pp.y = standHeight(G.pp.x, G.pp.z);
    }
  for (const a of live) unpin(a);
}
/** the player pinned between a body and a wall or a prop (the foreman's yard drums, G1.5 boss pass glitch probe:
 *  0.09 u deep): the wall undid the push-out, so the body gives way by what is left. In the open a heavy body still
 *  holds its ground (the passes above move the player first) */
function unpin(a: Enemy) {
  if (a.kind === "sleeper" && a.state === "charge") return;
  const dx = a.p.x - G.pp.x;
  const dz = a.p.z - G.pp.z;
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
    const d = flat(e.p, G.pp);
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
      if (boss) bossFrame(e, boss.state === "down" ? NO_EVENTS : stepDown(e, boss, dt), dt, bossNav);
      e.downT += dt;
      poseRig(e, dt);
      let stars = e.rig.root.getObjectByName("body-stars");
      if (!stars) {
        stars = koStars();
        e.rig.root.add(stars);
      }
      stars.position.y = 0.8;
      stars.rotation.y += dt * 2;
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
        const nx = e.p.x + e.vel.x * dt,
          nz = e.p.z + e.vel.z * dt;
        if (walkable(nx, nz)) {
          e.p.x = nx;
          e.p.z = nz;
        }
        e.vel.multiplyScalar(Math.exp(-dt * 8));
        e.p.y = standHeight(e.p.x, e.p.z);
        e.rig.root.position.copy(e.p);
      }
      poseRig(e, dt);
      continue;
    }
    if (e.fauna) {
      // a boar or a croc: ai/fauna.ts runs its states and sets its velocity; this moves and poses it
      const nx = e.p.x + e.vel.x * dt,
        nz = e.p.z + e.vel.z * dt;
      if (walkable(nx, nz)) {
        e.p.x = nx;
        e.p.z = nz;
      } else e.vel.multiplyScalar(0.3);
      collide(e.p, e.rig.bounds.radius * 0.8);
      e.p.y = waterlineOr(e, standHeight(e.p.x, e.p.z));
      poseRig(e, dt);
      continue;
    }
    e.t -= dt;
    if (isBoss(e)) updateBoss(e, dt);
    else if (hiredLeaving(e)) {
      /* ai/bossfight.ts walks them off the job */
    } else if (e.armed) {
      const go = huntsWith(e, hunter) ? huntGo : goTo; // a Hired Gun on his hunt walks the long way with him
      stepGunner(e, dt, { go, patrol, alert: alertEnemy, onScreen });
    } else if (e.group === "plantation-boss") updateEscort(e, dt, d);
    else
      switch (e.kind) {
        case "wild":
          wild(e, dt, d);
          break;
        case "bandit":
          bandit(e, dt, d);
          break;
        case "brute":
          brute(e, dt, d);
          break;
        case "sleeper":
          sleeper(e, dt, d);
          break;
      }
    if (e.kind !== "sleeper" || e.state !== "charge") {
      const nx = e.p.x + e.vel.x * dt,
        nz = e.p.z + e.vel.z * dt;
      if (walkable(nx, nz)) {
        e.p.x = nx;
        e.p.z = nz;
      } else e.vel.multiplyScalar(0.3);
      collide(e.p, e.rig.bounds.radius * 0.8);
    }
    e.vel.multiplyScalar(
      e.state === "chase" ||
        e.state === "flee" ||
        e.state === "kite" ||
        e.state === "return" ||
        e.state === "patrol" ||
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
/** the dizzy stars over a KO'd body: one shared geometry and material (made once, warmed with the raid), so a KO
 *  uploads nothing new (PERF_PLAN follow-up 10) */
const KO_STAR = { geo: new THREE.OctahedronGeometry(0.11), mat: new THREE.MeshBasicMaterial({ color: "#ffd84a" }) };
function koStars() {
  const stars = new THREE.Group();
  stars.name = "body-stars";
  for (let index = 0; index < 3; index++) {
    const star = new THREE.Mesh(KO_STAR.geo, KO_STAR.mat);
    const angle = (index * Math.PI * 2) / 3;
    star.position.set(Math.cos(angle) * 0.45, 0, Math.sin(angle) * 0.45);
    stars.add(star);
  }
  return stars;
}
const poseScr = { support: new THREE.Vector3(), socket: new THREE.Quaternion(), turn: new THREE.Quaternion() };
const UP = new THREE.Vector3(0, 1, 0);
const longHold = { support: poseScr.support, reach: 0, bore: 0.3, scale: 0.7 };
function poseRig(e: Enemy, dt: number) {
  const r = e.rig;
  r.root.position.copy(e.p);
  r.root.rotation.y = e.face;
  const boss = bossBrains.get(e);
  if (boss) {
    if (e.down) r.root.visible = true;
    poseBoss(e, boss);
    return;
  }
  let action: string = "idle",
    at = 0;
  const sp = Math.hypot(e.vel.x, e.vel.z);
  switch (e.state) {
    case "down":
      action = "defeat";
      at = Math.min(1, e.downT / 0.9);
      r.root.visible = true;
      break;
    case "windup":
      action = e.kind === "brute" ? "windup" : e.kind === "wild" ? "throw" : "melee";
      at =
        1 -
        Math.max(0, e.t) /
          (e.kind === "brute" ? ENEMY.brute.wind : e.kind === "wild" ? ENEMY.wild.wind : ENEMY.bandit.wind);
      at *= e.kind === "brute" ? 0.6 : 0.3;
      break;
    case "slam":
      action = "slam";
      at = 0.6 + (1 - Math.max(0, e.t) / 0.25) * 0.4;
      break;
    case "swipe":
      action = "melee";
      at = 0.3 + (1 - Math.max(0, e.t) / 0.3) * 0.7;
      break;
    case "throwing":
      action = "throw";
      at = 0.3 + (1 - Math.max(0, e.t) / 0.2) * 0.7;
      break;
    case "sleep":
      action = "sleep";
      break;
    case "roar":
      action = "windup";
      at = 0.5;
      break;
    case "aim":
      action = "windup";
      at = 0.3;
      break;
    case "charge":
      action = "charge";
      break;
    case "stunned":
      action = "stunned";
      break;
    default:
      action = sp > 0.3 ? (e.kind === "brute" || e.kind === "sleeper" ? "walk" : "run") : "idle";
  }
  const armed = e.armed,
    view = armed?.view,
    blade = !!armed?.blade?.visible,
    long = !blade && view?.hold === "two" && !!view.support;
  let hold: typeof longHold | null = null;
  if (long) {
    view!.root.worldToLocal(view!.support!.getWorldPosition(poseScr.support));
    longHold.reach = view!.stockReach ?? 0;
    hold = longHold;
  }
  if (armed && !e.down) {
    action =
      e.state === "reload"
        ? "reload"
        : e.state === "cutlass"
          ? "melee"
          : armed.fireT < 1
            ? "fire"
            : sp > 0.3
              ? "run"
              : "idle";
    at = e.state === "cutlass" ? 1 - Math.max(0, e.t) / 0.6 : e.state === "reload" ? 0.5 : armed.fireT;
  }
  r.pose({
    time: G.time + e.id,
    speed: sp,
    moveYaw: e.face,
    faceYaw: e.face,
    action: action as never,
    actionT: at,
    armed: armed && !blade ? (long ? "long" : "pistol") : "none",
    hold,
    flash: e.flash > 0 ? 1 : 0,
  });
  if (view && !e.down) {
    r.root.updateMatrixWorld(true);
    const socket = r.sockets.handR.getWorldQuaternion(poseScr.socket);
    view.root.quaternion.copy(socket.invert()).multiply(poseScr.turn.setFromAxisAngle(UP, e.face));
    view.root.scale.setScalar(0.7);
  }
  void dt;
}

// ---------------------------------------------------------------- wild monkey
function wild(e: Enemy, dt: number, d: number) {
  const s = ENEMY.wild;
  switch (e.state) {
    case "patrol":
      patrol(e, dt, 1.6);
      if (sees(e, s.sight)) {
        e.lastSeen = G.pp.clone();
        alertEnemy(e, true);
      }
      break;
    case "notice":
      e.vel.set(0, 0, 0);
      e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "kite";
        e.t = 0.8 + G.rng();
      }
      break;
    case "kite": {
      if (!G.alive) {
        e.state = "return";
        break;
      }
      const tp = toPlayer(e).normalize();
      e.face = Math.atan2(tp.x, tp.z);
      const want = d < s.keep[0] ? -1 : d > s.keep[1] ? 1 : 0;
      const sway = Math.sin(G.time * 0.9 + e.id) * 0.8 * s.speed * 0.6;
      const goal = scr.want.set(tp.x * want * s.speed - tp.z * sway, 0, tp.z * want * s.speed + tp.x * sway);
      e.vel.lerp(goal, Math.min(1, dt * 5));
      if (d > 14 && !los(e.p.x, e.p.z, G.pp.x, G.pp.z)) {
        goTo(e, G.pp.x, G.pp.z, s.speed, dt);
      }
      if (e.t <= 0 && d < s.rangMax + 1 && los(e.p.x, e.p.z, G.pp.x, G.pp.z) && onScreen(e.p) && engaged() < 6) {
        e.state = "windup";
        e.t = s.wind;
        e.vel.set(0, 0, 0);
        sfx("windup", 0.5);
      }
      if (d > 26) e.state = "return";
      break;
    }
    case "windup":
      e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) {
        throwRang(e);
        e.state = "throwing";
        e.t = 0.2;
      }
      break;
    case "throwing":
      if (e.t <= 0) e.state = "rooted";
      break;
    case "rooted":
      e.vel.set(0, 0, 0);
      if (!e.rang) {
        e.state = "kite";
        e.t = s.recover + G.rng() * 1.2;
      }
      break;
    case "return":
      goTo(e, e.home.x, e.home.z, 2.5, dt);
      if (flat(e.p, e.home) < 1) e.state = "patrol";
      if (sees(e, 7)) alertEnemy(e);
      break;
  }
}
function throwRang(e: Enemy, angle = 0) {
  const holder = makeRangVisual();
  G.stage.scene.add(holder); // the readable look lives in combat/rangfx.ts (G1.5 row 19)
  const flight = e.group ? Math.min(0.5, flat(e.p, G.pp) / ENEMY.wild.rangSpeed) : 0;
  const target = toPlayer(e).clone().addScaledVector(G.vel, flight);
  const out = Math.min(ENEMY.wild.rangMax, flat(e.p, G.pp) + 1.5);
  const aim = aimRang(target.x, target.z, out),
    dir = e.group ? V(aim.x, aim.z) : target.normalize();
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  const r = {
    p: e.p.clone().setY(e.p.y + 1.1),
    from: e.p.clone(),
    dir,
    t: 0,
    out,
    mesh: holder,
    owner: e,
    hitDone: false,
    back: false,
  };
  e.rang = r;
  G.rangs.push(r);
  sfx("throw");
}
function updateRangs(dt: number) {
  for (let i = G.rangs.length - 1; i >= 0; i--) {
    const r = G.rangs[i];
    r.t += dt;
    const sp = ENEMY.wild.rangSpeed,
      travelled = r.t * sp;
    // out along dir with a sideways curve, then home to the owner along a mirrored curve
    if (!r.back && travelled > r.out) {
      r.back = true;
      r.hitDone = false;
    }
    if (!r.back) {
      const k = travelled / r.out;
      r.p.set(
        r.from.x + r.dir.x * travelled - r.dir.z * Math.sin(k * Math.PI) * 1.6,
        r.from.y + 1.1,
        r.from.z + r.dir.z * travelled + r.dir.x * Math.sin(k * Math.PI) * 1.6,
      );
    } else {
      const tgt = r.owner.p;
      const dx = tgt.x - r.p.x;
      const dz = tgt.z - r.p.z;
      const L = Math.hypot(dx, dz);
      if (L < 0.8) {
        remove(i, r, r.owner.down);
        continue;
      }
      r.p.x += ((dx + dz * 0.35) / L) * sp * dt;
      r.p.z += ((dz - dx * 0.35) / L) * sp * dt;
    }
    r.mesh.position.copy(r.p);
    r.mesh.rotation.y += dt * 22;
    // it keeps flying: dodge the throw and the return
    if (flat(r.p, G.pp) < 0.8 && !r.hitDone && hurtPlayer(r.p, "boomerang", ENEMY.wild.dmg)) r.hitDone = true;
    if (r.t > 4) remove(i, r, true);
  }
  function remove(i: number, r: (typeof G.rangs)[number], drop: boolean) {
    G.stage.scene.remove(r.mesh);
    G.rangs.splice(i, 1);
    if (r.owner.rang === r) r.owner.rang = null;
    void drop;
  }
}

// ---------------------------------------------------------------- bandit snatcher
function bandit(e: Enemy, dt: number, d: number) {
  const s = ENEMY.bandit;
  switch (e.state) {
    case "patrol":
      patrol(e, dt, 1.6);
      if (sees(e, s.sight * (e.group === "landing" || e.group === "ruin" ? 1.4 : 1))) {
        e.lastSeen = G.pp.clone();
        alertEnemy(e, true);
      }
      break;
    case "notice":
      e.vel.set(0, 0, 0);
      e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) e.state = "chase";
      break;
    case "chase":
      if (!G.alive) {
        e.state = "return";
        break;
      }
      if (sees(e, 24)) {
        e.lastSeen = G.pp.clone();
        e.lostT = 0;
      }
      goTo(e, e.lastSeen?.x ?? e.home.x, e.lastSeen?.z ?? e.home.z, s.speed, dt);
      if (d < s.reach + 0.3 && los(e.p.x, e.p.z, G.pp.x, G.pp.z) && onScreen(e.p) && engaged() < 6) {
        e.state = "windup";
        e.t = s.wind;
        e.vel.set(0, 0, 0);
        sfx("windup", 0.4);
        e.flash = 0.05;
      }
      if (d > 24 || !los(e.p.x, e.p.z, G.pp.x, G.pp.z)) {
        e.lostT += dt;
        if (e.lostT > (e.group === "landing" || e.group === "ruin" ? 9 : 6)) {
          e.state = "return";
          e.lostT = 0;
        }
      } else e.lostT = 0;
      break;
    case "windup":
      e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "swipe";
        e.t = 0.3;
        if (flat(e.p, G.pp) < s.reach + 0.4 && los(e.p.x, e.p.z, G.pp.x, G.pp.z)) {
          if (hurtPlayer(e.p, "swipe", s.dmg, e) && e.stolen.length) {
            e.state = "flee";
            e.t = 3.5;
            sfx("snatch");
            floatText("YOINK!", e.p.clone().setY(2.6), "#c0392b", 24);
          }
        }
      }
      break;
    case "swipe":
      if (e.t <= 0) {
        e.state = "recover";
        e.t = s.recover;
      }
      break;
    case "recover":
      e.vel.set(0, 0, 0);
      if (e.t <= 0) e.state = "chase";
      break;
    case "flee": {
      const away = toPlayer(e).normalize().multiplyScalar(-6);
      goTo(e, e.p.x + away.x, e.p.z + away.z, s.flee, dt);
      if (e.t <= 0) e.state = "chase";
      break;
    }
    case "return":
      goTo(e, e.home.x, e.home.z, 2.6, dt);
      if (flat(e.p, e.home) < 1) e.state = "patrol";
      if (sees(e, 7)) alertEnemy(e);
      break;
  }
}
// ---------------------------------------------------------------- gorilla brute
function brute(e: Enemy, dt: number, d: number) {
  const s = ENEMY.brute;
  switch (e.state) {
    case "patrol":
      patrol(e, dt, 1.2);
      if (sees(e, s.sight)) alertEnemy(e);
      break;
    case "notice":
      e.vel.set(0, 0, 0);
      e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "chase";
        sfx("roar", 0.5);
      }
      break;
    case "chase":
      if (!G.alive) {
        e.state = "return";
        break;
      }
      goTo(e, G.pp.x, G.pp.z, s.speed, dt);
      if (d < s.slam - 0.2 && onScreen(e.p)) {
        e.state = "windup";
        e.t = s.wind;
        e.vel.set(0, 0, 0);
        sfx("windup");
      }
      if (d > 22) {
        e.lostT += dt;
        if (e.lostT > 3) e.state = "return";
      } else e.lostT = 0;
      break;
    case "windup": {
      // (no ground ring: fists up, dust at his feet and the lock glint carry the telegraph, ai/telegraph.ts)
      if (e.t <= 0) {
        e.state = "slam";
        e.t = 0.25;
        impactRing(e.p, s.slam + 0.3);
        sfx("slam");
        G.stage.trauma = Math.min(1, G.stage.trauma + 0.45);
        burst(e.p.clone().setY(0.3), 22, "#c9a46a", 1.4, 2.2);
        if (flat(e.p, G.pp) < s.slam + 0.3 && los(e.p.x, e.p.z, G.pp.x, G.pp.z)) hurtPlayer(e.p, "slam", s.dmg);
        for (const g of gates)
          if (g.hp !== undefined && !g.open && Math.hypot(g.x - e.p.x, g.z - e.p.z) < s.slam + 1.5 + g.w * 0.25)
            hitWall(g.id, 3, V(g.x, g.z, 1)); // the slam smashes breakable walls and boarded doors
        for (const o of G.enemies)
          if (o !== e && !o.down && flat(o.p, e.p) < s.slam)
            damage(o, 20, "slam", o.p.clone().sub(e.p).setY(0).normalize());
      }
      break;
    }
    case "slam":
      if (e.t <= 0) {
        e.state = "recover";
        e.t = s.recover;
      }
      break;
    case "recover":
      e.vel.set(0, 0, 0);
      if (e.t <= 0) e.state = "chase";
      break;
    case "return":
      goTo(e, e.home.x, e.home.z, 2.2, dt);
      if (flat(e.p, e.home) < 1.2) e.state = "patrol";
      if (sees(e, 6)) alertEnemy(e);
      break;
  }
}
// ---------------------------------------------------------------- the Sleeper
function sleeper(e: Enemy, dt: number, d: number) {
  const s = ENEMY.sleeper;
  const inHollow = flat(G.pp, e.home) < 17;
  switch (e.state) {
    case "sleep":
      e.vel.set(0, 0, 0);
      e.quiet += dt;
      if (d < 2.2) hearNoise(e, dt * 0.8); // walking right up to him slowly wakes him too
      if (e.zs < 3 && e.quiet > 12) {
        e.quiet = 0;
        const i = Math.ceil(e.zs);
        const z = e.rig.root.getObjectByName("z" + Math.min(2, i));
        if (z) z.visible = true;
        e.zs = Math.min(3, Math.floor(e.zs) + 1);
      }
      break;
    case "roar":
      e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "aim";
        e.t = s.aim;
      }
      break;
    case "aim": {
      if (!inHollow || !G.alive) {
        e.state = "back";
        break;
      }
      if (e.t > s.aim * 0.5) e.face = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
      if (e.t <= 0) {
        e.state = "charge";
        e.t = 2.2;
      }
      break;
    }
    case "charge": {
      const fx = Math.sin(e.face),
        fz = Math.cos(e.face),
        step = s.charge * dt;
      const nx = e.p.x + fx * step,
        nz = e.p.z + fz * step;
      const ram = ramAt(nx, nz, 1.0);
      if (ram || !walkable(nx + fx * 0.9, nz + fz * 0.9)) {
        if (ram || e.t < 2.0) {
          e.state = "stunned";
          e.t = s.stun;
          sfx("thunk");
          G.stage.trauma = Math.min(1, G.stage.trauma + 0.55);
          G.hitStop = 0.08;
          floatText("THUNK! Get him now!", e.p.clone().setY(4), "#8a5a34", 28);
          burst(e.p.clone().setY(2), 18, "#7cc24f", 1.2);
        } else {
          e.state = "aim";
          e.t = s.aim;
        }
        e.vel.set(0, 0, 0);
        break;
      }
      e.p.x = nx;
      e.p.z = nz;
      e.vel.set(fx * s.charge, 0, fz * s.charge);
      if (d < 1.6) hurtPlayer(e.p, "charge", s.dmg);
      if (e.t <= 0) {
        e.state = "aim";
        e.t = s.aim + 0.4;
        e.vel.set(0, 0, 0);
        floatText("skrrt", e.p.clone().setY(3.4), "#5a4a6a", 18);
      }
      break;
    }
    case "stunned":
      e.vel.set(0, 0, 0);
      if (e.t <= 0) {
        e.state = "aim";
        e.t = s.aim;
      }
      break;
    case "back":
      goTo(e, e.home.x, e.home.z, 3.5, dt);
      if (flat(e.p, e.home) < 0.8) {
        e.state = "sleep";
        e.zs = 3;
        e.vel.set(0, 0, 0);
        for (let i = 0; i < 3; i++) {
          const z = e.rig.root.getObjectByName("z" + i);
          if (z) z.visible = true;
        }
      }
      if (inHollow && G.alive && d < 13) {
        e.state = "aim";
        e.t = s.aim;
      }
      break;
  }
}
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
  laneClear: () => !viewBoss || bossLaneClear(viewBoss),
};
const NO_EVENTS: readonly BossEvent[] = [];
/** facing decides what his plates cover (ai/bossrules.ts plateFactor): he turns at most this fast while he squares
 *  up to you, so you can still circle him */
const BOSS_TURN = 5;
/** he walks to his office at this share of his speed while he supervises the Hired Guns; away from the yard he stops
 *  within SUPERVISE_HOLD u of his supervising spot (ai/bosshunt.ts superviseSpot) */
const SUPERVISE_PACE = 0.8;
const SUPERVISE_HOLD = 1.5;
const superviseScr = { spot: { x: 0, z: 0 }, guns: { x: 0, z: 0 } };
function updateBoss(e: Enemy, dt: number) {
  const brain = bossBrains.get(e)!;
  const before = brain.state;
  const v = bossView;
  viewBoss = e;
  v.hp = e.hp;
  v.position = e.p;
  v.target = G.pp;
  v.visible = G.alive && !G.zipping && flat(e.p, G.pp) <= BOSS.sight && los(e.p.x, e.p.z, G.pp.x, G.pp.z);
  v.onScreen = onScreen(e.p);
  v.alive = G.alive;
  v.escortsBusy = escortsBusy(e);
  v.inYard = bossInYard(brain, e.p) && bossInYard(brain, G.pp);
  const events = stepBoss(brain, v, dt);
  e.state = brain.state;
  e.t = brain.timer;
  bossWalk(e, brain, dt);
  bossFacing(e, brain, dt);
  if (brain.state === "notice" && before !== "notice") {
    mark(e);
    sfx("notice");
  }
  bossFrame(e, events, dt, bossNav);
}
/** a KO'd foreman's brain still steps once to raise the "down" event */
function stepDown(e: Enemy, brain: BossBrain, dt: number) {
  const v = bossView;
  v.hp = 0;
  v.position = e.p;
  v.target = G.pp;
  v.visible = false;
  v.onScreen = false;
  v.alive = G.alive;
  v.escortsBusy = false;
  v.inYard = bossInYard(brain, e.p);
  return stepBoss(brain, v, dt);
}
/** one of his monkeys is mid-throw (he holds his own attacks so the area never stacks: ai/bossrules.ts) */
function escortsBusy(e: Enemy) {
  for (const ally of G.enemies) {
    if (ally === e || ally.group !== e.group || ally.down) continue;
    if (ally.state === "windup" || ally.state === "throwing" || ally.rang) return true;
  }
  return false;
}
/** out of his yard he walks to where he last saw or heard you (brain.lastKnown: never idle, ai/bossbrain.ts track);
 *  supervising, to his office in the yard, or BOSS.hunt.superviseGap u behind his Hired Guns away from it */
function bossWalk(e: Enemy, brain: BossBrain, dt: number) {
  const speed = BOSS.speed[brain.phase - 1];
  const face0 = e.face;
  const office = BOSS_PROPS.office;
  if (brain.state === "chase" && brain.supervise > 0 && bossView.inYard) {
    if (flat(e.p, office) > 0.8) goTo(e, office.x, office.z, speed * SUPERVISE_PACE, dt);
    else e.vel.set(0, 0, 0);
    e.face = face0;
  } else if (brain.state === "chase" && brain.supervise > 0) {
    // out of his yard he follows BOSS.hunt.superviseGap u behind his Hired Guns: never standing while you leave, and
    // never backing off as you come at him
    // (out of sight he walks right up to where he last saw you, so his tracking catches up: ai/bossbrain.ts track)
    const hero = brain.lastKnown;
    const guns = hiredMiddle();
    const seen = brain.unseenT === 0;
    const toGuns = guns && seen ? Math.hypot(guns.x - hero.x, guns.z - hero.z) : 0;
    const range = seen ? superviseRange(BOSS.hunt.superviseGap, toGuns, BOSS.hunt.gunLead) : 0;
    const spot = superviseSpot(hero, e.p, range, superviseScr.spot);
    if (flat(e.p, hero) > range + SUPERVISE_HOLD) huntGo(e, spot.x, spot.z, speed, dt);
    else e.vel.set(0, 0, 0);
    e.face = face0;
  } else if (brain.state === "chase") {
    // in his yard he closes on you as the tuned fight always had him (tools/bossfight.mjs); out on the hunt he trails
    // where he last saw or heard you
    if (bossView.inYard) {
      goTo(e, G.pp.x, G.pp.z, speed, dt);
      // the yard reaches 30 u, so the hero can stand on its rim while he walks into a block the 1 u nav grid lets
      // through: he walked in place there for 650 s (12-gate matrix, seed 11; tools/bosshunt.mjs rim)
      unwedge(e, G.pp, dt);
    } else huntGo(e, brain.lastKnown.x, brain.lastKnown.z, speed, dt);
    e.face = face0; // goTo faces the way he walks; he faces you instead (bossFacing)
  } else if (brain.state === "return") huntGo(e, e.home.x, e.home.z, speed, dt);
  else e.vel.set(0, 0, 0);
}
/** the middle of the Hired Guns still on his contract, or null when none are up */
function hiredMiddle() {
  const m = superviseScr.guns;
  let n = 0;
  m.x = 0;
  m.z = 0;
  for (const h of G.enemies) {
    if (!isHired(h) || h.down || hiredLeaving(h)) continue;
    m.x += h.p.x;
    m.z += h.p.z;
    n++;
  }
  if (!n) return null;
  m.x /= n;
  m.z /= n;
  return m;
}
/** he squares up to you while he chases, roars or notices you, and stays committed to the locked direction from
 *  wind-up to recovery */
function bossFacing(e: Enemy, brain: BossBrain, dt: number) {
  if (brain.state === "windup" || brain.state === "active") {
    e.face = brain.lockedYaw;
    return;
  }
  const squaring = brain.state === "chase" || brain.state === "roar" || brain.state === "notice";
  if (!squaring || !G.alive) return;
  const want = Math.atan2(G.pp.x - e.p.x, G.pp.z - e.p.z);
  const d = Math.atan2(Math.sin(want - e.face), Math.cos(want - e.face));
  e.face += Math.sign(d) * Math.min(Math.abs(d), BOSS_TURN * dt);
}
const bossNav: BossNav = {
  go: goTo,
  onScreen,
  mark,
  hire: (x, z, index) => {
    const h = spawnFaction(x, z, "hired", BOSS.hired.gun, "plantation-hired");
    h.tag = "foreman-hired";
    h.hp = h.max = BOSS.hired.hp;
    h.face = Math.atan2(G.pp.x - x, G.pp.z - z);
    h.lastSeen = G.pp.clone();
    alertEnemy(h);
    h.t = 0.6 + index * 0.5;
    mark(h);
    return h;
  },
};
/** past this, an escort on his hunt walks to you instead of kiting (ENEMY.wild keep and range are inside it) */
const ESCORT_CATCH_UP = 20;
function updateEscort(e: Enemy, dt: number, distance: number) {
  const leader = [...bossBrains].find(([boss]) => boss.group === e.group);
  if (!leader) {
    wild(e, dt, distance);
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
    huntGo(e, G.pp.x, G.pp.z, ENEMY.wild.speed, dt);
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
    const target = toPlayer(e).normalize();
    e.face = Math.atan2(target.x, target.z);
    if (distance > 8.5) goTo(e, G.pp.x, G.pp.z, ENEMY.wild.speed, dt);
    else e.vel.copy(target).multiplyScalar(distance < 7 ? -1.5 : 0);
    return;
  }
  wild(e, dt, distance);
}
function patrol(e: Enemy, dt: number, speed: number) {
  if (e.t <= 0) {
    e.t = 1.5 + G.rng() * 2.5;
    const a = G.rng() * 6.28;
    e.path = [];
    e.lastSeen = V(e.home.x + Math.cos(a) * 3, e.home.z + Math.sin(a) * 3);
  }
  if (e.lastSeen && flat(e.p, e.lastSeen) > 0.6 && walkable(e.lastSeen.x, e.lastSeen.z))
    goTo(e, e.lastSeen.x, e.lastSeen.z, speed, dt);
  else e.vel.multiplyScalar(0.85);
}
