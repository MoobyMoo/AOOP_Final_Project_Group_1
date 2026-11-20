// Wildlife (G1.5 population pass). Moo: "wild animals and stuff can exist too". Our own system; Duckov has animals too,
// but nothing of theirs is copied. Two kinds:
//  - ambient and harmless: crabs on the sand (scuttle sideways, burrow), parrots perched in palms (flush with a squawk:
//    that squawk is a noise event at your position, so a flushed parrot gives you away), frogs at the swamp's water and
//    in the grotto (hop off). They scatter when you come near and when gunfire goes off in a radius.
//  - wildlife that can hurt you, run as G.enemies entries so bullets, the briefcase, damage numbers, knockouts and the
//    searchable body (loot/bodies.ts, the shared loot screen) all work unchanged: boars graze in the plantation fields
//    and on the jungle edge, neutral until you come close or hit one, then charge after a telegraph (the "!" cue, a
//    pawing windup); crocs lurk in the mangrove water and ambush you at the water's edge, bite once and sink back.
// Their calm states are named like the monkeys' ("patrol", "return") so the HUD's health bars, threat arrows and the
// combat music only react once an animal is actually coming for you (windup, charge, bite).
// Enemies and animals ignore each other (the simple option the brief offers): the monkeys' perception only ever looks
// at you. Animals hear through makeNoise (combat.ts calls faunaHear) and see you by distance.
// Models: Fable's rigged fauna_<id> nodes in public/models/fauna.glb when the file is there (cloned with their
// skeletons, clips matched by name), else clean code-built stand-ins (a few lit shapes per animal).
import * as THREE from "three";
import { own } from "../loot/instances"; // settlement: every item is an owned instance
import { G, V, flat, type Enemy, simRandom } from "../core/state";
import { walkable } from "../world/grid-core";
import { groundHeight } from "../world/terrain-height";
import { sfx } from "../core/audio";
import { PLACED } from "../world/map/grove";
import { FAUNA_SPAWNS, type FaunaId } from "../world/map/wildlife";
import type { Player } from "../core/state";
import { targetFor } from "../core/players";
import { FAUNA, boar, croc, models } from "./fauna-hostile";
import { GLB, animalRig, fromGlb, standIn } from "./fauna-model";
import { Ambient, crab, faunaState, frog, nearestPalm, parrot, scare } from "./fauna-critters";

export type { FaunaId };
const model = (id: FaunaId) => fromGlb(id) ?? standIn(id);
const ambient: Ambient[] = [];
const hostiles: Enemy[] = [];
export const faunaStats = (hero: Player) => ({
  ambient: ambient.length,
  hostile: hostiles.filter((e) => !e.down).length,
  glb: !!GLB,
  near: ambient.filter((a) => flat(a.p, hero.pp) < 32).length + hostiles.filter((e) => !e.down && e.active).length,
});
export const faunaList = () => ({
  ambient: ambient.map((a) => ({ id: a.id, x: a.p.x, y: a.p.y, z: a.p.z, state: a.state })),
  hostile: hostiles.map((e) => ({ id: e.fauna, x: e.p.x, z: e.p.z, state: e.state, hp: e.hp, down: e.down })),
});
/** dev and captures only (ui/devhooks.ts): one boar or croc at its first open authored point (tools/bossshots.mjs) */
export function spawnBeast(id: "boar" | "croc", idn: number) {
  const f = FAUNA_SPAWNS.find((s) => s.id === id);
  if (!f) return null;
  const at = f.points.find(([x, z]) => walkable(x, z));
  if (!at) return null;
  spawnHostile(id, at[0], at[1], idn);
  return G.enemies[G.enemies.length - 1];
}
/** a raid's wildlife: seeded from the raid rng, from the authored spawn areas (grove.ts FAUNA_SPAWNS) */
export function spawnFauna(nextId: () => number) {
  for (const a of ambient) a.m.root.removeFromParent();
  ambient.length = 0;
  hostiles.length = 0;
  models.clear();
  faunaState.palms = PLACED.filter((p) => (p.k === "palm" || p.k === "palmlean") && Math.abs(p.x) < 110 && p.z > 0).map(
    (p) => ({
      x: p.x,
      z: p.z,
      y: groundHeight(p.x, p.z) + 4.4 * (p.s ?? 1),
    }),
  );
  const used = new Set<(typeof faunaState.palms)[number]>(); // one parrot a palm
  for (const f of FAUNA_SPAWNS) {
    const n = f.min + Math.floor(simRandom() * (f.max - f.min + 1)),
      pts = [...f.points];
    for (let k = 0; k < n && pts.length; k++) {
      const [px, pz] = pts.splice(Math.floor(simRandom() * pts.length), 1)[0];
      // on open ground near the authored point (a mangrove's roots or a rock can sit on it)
      let x = px,
        z = pz;
      for (let r = 0, a = simRandom() * 6.28; r < 3.5 && !walkable(x, z); r += 0.35, a += 2.4) {
        x = px + Math.cos(a) * r;
        z = pz + Math.sin(a) * r;
      }
      if (f.id === "boar" || f.id === "croc") {
        if (walkable(x, z)) spawnHostile(f.id, x, z, nextId());
        continue;
      }
      const m = model(f.id);
      G.stage.scene.add(m.root);
      let y = groundHeight(x, z),
        perchY = 0,
        hx = x,
        hz = z;
      if (f.id === "parrot") {
        const palm = nearestPalm(x, z, undefined, 0, 20, used);
        if (!palm) {
          m.root.removeFromParent();
          continue;
        }
        used.add(palm);
        hx = palm.x + 0.3;
        hz = palm.z;
        y = perchY = palm.y;
      } else if (!walkable(x, z)) {
        m.root.removeFromParent();
        continue;
      }
      ambient.push({
        id: f.id,
        m,
        p: V(hx, hz, y),
        home: V(hx, hz, y),
        face: simRandom() * 6.28,
        state: f.id === "parrot" ? "perch" : "idle",
        t: simRandom() * 3,
        v: new THREE.Vector3(),
        perchY,
        seed: simRandom() * 10,
      });
    }
  }
}
function spawnHostile(id: "boar" | "croc", x: number, z: number, idn: number) {
  const m = model(id),
    rig = animalRig(id, m),
    d = FAUNA[id];
  const e: Enemy = {
    id: idn,
    kind: "wild",
    fauna: id,
    rig,
    p: V(x, z),
    vel: new THREE.Vector3(),
    face: simRandom() * 6.28,
    hp: d.hp,
    max: d.hp,
    state: id === "boar" ? "patrol" : "patrol",
    t: simRandom() * 3,
    actionT: 0,
    home: V(x, z),
    path: [],
    repath: 0,
    flash: 0,
    stolen: [],
    carry: d.drops.map(own),
    zs: 3,
    quiet: 0,
    lastSeen: null,
    lostT: 0,
    rang: null,
    active: false,
    down: false,
    downT: 0,
    wakeAt: 0,
  };
  rig.root.position.set(x, groundHeight(x, z), z);
  G.stage.scene.add(rig.root);
  G.enemies.push(e);
  hostiles.push(e);
  models.set(e, m);
  (e as Enemy & { hpSeen?: number }).hpSeen = e.hp;
}

// ---------------------------------------------------------------- hearing (combat.ts makeNoise calls this)
/** gunfire and other loud noises scatter the ambient animals within their hearing; a hit or a shot close by sets a boar
 *  off */
export function faunaHear(hero: Player, at: THREE.Vector3, r: number, kind: string) {
  const loud = kind === "shot" || kind === "smash" || kind === "melee";
  for (const a of ambient) {
    const d = flat(a.p, at);
    if (d < Math.min(FAUNA[a.id].hear, r * 1.4) || (loud && d < FAUNA[a.id].hear)) scare(hero, a, at);
  }
  for (const e of hostiles)
    if (
      !e.down &&
      e.fauna === "boar" &&
      kind === "shot" &&
      flat(e.p, at) < FAUNA.boar.noticeShot &&
      e.state === "patrol"
    ) {
      e.state = "windup";
      e.t = FAUNA.boar.wind;
      sfx("grunt");
    }
}

/** combat.ts hands its makeNoise in here (no import cycle) */
export const setFaunaNoise = (f: typeof faunaState.noiseHook) => {
  faunaState.noiseHook = f;
};
/** one step for the animals: each reacts to the nearest player (core/players.ts targetFor) */
export function updateFauna(dt: number) {
  for (const a of ambient) {
    const hero = targetFor(a.p),
      sprint = hero.sprinting,
      d = flat(a.p, hero.pp);
    a.t += dt;
    a.m.root.visible = d < 46;
    if (d > 46 && a.state !== "fly") continue;
    if (d < 34 || a.state === "fly") a.m.mixer?.update(dt); // past the screen's reach the pose can wait
    if (a.id === "crab") crab(hero, a, d, dt, sprint);
    else if (a.id === "frog") frog(hero, a, d, dt);
    else parrot(hero, a, d, dt, sprint);
    a.m.root.position.copy(a.p);
    a.m.root.rotation.y = a.face;
  }
  for (const e of hostiles) {
    const hero = targetFor(e.p),
      m = models.get(e);
    if (m?.mixer && e.rig.root.visible && flat(e.p, hero.pp) < 34) m.mixer.update(dt);
    if (e.down || !e.active) continue;
    const hpSeen = (e as Enemy & { hpSeen?: number }).hpSeen ?? e.hp,
      hurt = e.hp < hpSeen;
    (e as Enemy & { hpSeen?: number }).hpSeen = e.hp;
    if (e.fauna === "boar") boar(hero, e, dt, hurt);
    else croc(hero, e, dt, hurt);
  }
}
