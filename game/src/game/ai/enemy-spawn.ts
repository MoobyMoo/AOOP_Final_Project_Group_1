// Putting enemies into a raid: the encounters rolled for the raid and the fixed patrols (spawnEnemies), a test
// dummy for the tutorial, an armed faction member (spawnFaction: the Hired Guns, the Rum Runners) and the ids they all
// share. Out of ai/enemies.ts (code-health C).
import * as THREE from "three";
import { G, V, type Enemy } from "../core/state";
import { ENEMY } from "../combat/weapons";
import { createRig } from "../actors/rig";
import { SPAWNS } from "../world/layout";
import { inDemo, DEMO } from "../world/map/grove";
import { demoSpawns } from "./encounters";
import { spawnFauna } from "./fauna";
import type { Spawn } from "../world/map/types";
import { standHeight } from "../world/terrain";
import { enemyGear } from "../loot/equipment";
import { BOSS, bossPockets, createBossBrain, isBoss, registerBoss } from "./boss";
import { initBossFight, resetBossFight } from "./bossfight";
import { resetBossPose } from "./bosspose";
import { seedEnemyInventory } from "../loot/bodies";
import { armEnemy } from "./gunners";
import type { Faction } from "../contracts";
import { clearTells } from "./telegraph";
import { bossBrains, sharedAlerts } from "./senses";
import { simRandom } from "../core/state";

const QS_NOFAUNA = typeof location !== "undefined" && /[?&]nofauna\b/.test(location.search);
let nextId = 1;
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
      face: simRandom() * 6.28,
      hp: st.hp,
      max: st.hp,
      state: s.kind === "sleeper" ? "sleep" : "patrol",
      t: simRandom() * 2,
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
