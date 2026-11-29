// The Audit Pound's wave (ai/bossfight.ts runs it): a wall of dust and clods that rolls outward from his fists. It is
// the attack itself, a thing with height and its own shadow, never a ring painted on the ground ahead of it (the
// owner's ruling against ground telegraphs, BOSS_FINDINGS 1.8; the lead's condition on FOREMAN_V2.md). It can't be
// out-walked: dash through it, or stand behind anything that blocks his line to you (it stops at cover).
import * as THREE from "three";
import { G, flat } from "../core/state";
import type { Player } from "../core/state";
import { BOSS, type BossPoint } from "./bossdata";
import { los } from "../world/grid";
import { standHeight } from "../world/terrain-height";
import { hurtPlayer } from "../actors/player-hit";
import { burst } from "../../fx";
import { sfx } from "../core/audio";
import { cosmeticRandom } from "../core/rngs";

/** the look: clods round the ring, their size (u), how high they hop, how far the wall has risen (a share of its
 *  size) by the time it sets off, how it swells and dies over its run, and how often loose dust is kicked up */
const LOOK = {
  clods: 64,
  size: 0.52,
  hop: 0.5,
  swell: 0.12,
  rise: 0.85,
  fade: 0.72,
  jitter: 0.5,
  dustEvery: 0.035,
  /** puffs of pale dust round the ring as it starts to rise */
  kick: 18,
  // dark turned earth with pale dust on its crest: it has to read on the yard's tan sand and on grass alike (tan
  // clods on tan sand were lost in the look-v2 lighting, most of all while the wall was still rising)
  color: "#6b4a2e",
  dark: "#4a321e",
  crest: "#f1e4c4",
} as const;
const W = BOSS.slam.wave;

type Wave = {
  x: number;
  z: number;
  r: number;
  /** seconds before it sets off, out of `delay` (BOSS.slam.wave.delay, or landDelay after a leap) */
  wait: number;
  delay: number;
  done: boolean;
  mesh: THREE.InstancedMesh;
  dustT: number;
  seed: number;
};
const waves: Wave[] = [];
const spare: THREE.InstancedMesh[] = [];
const clodGeo = new THREE.IcosahedronGeometry(1, 0);
const clodMat = new THREE.MeshLambertMaterial({ color: "#ffffff", flatShading: true });
const m4 = new THREE.Matrix4();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scl = new THREE.Vector3();
const euler = new THREE.Euler();
const tint = new THREE.Color();
const from = new THREE.Vector3();

function newMesh() {
  const mesh = new THREE.InstancedMesh(clodGeo, clodMat, LOOK.clods);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.name = "pound-wave";
  for (let i = 0; i < LOOK.clods; i++) {
    mesh.setColorAt(i, tint.set(i % 4 === 0 ? LOOK.crest : i % 3 ? LOOK.color : LOOK.dark));
  }
  return mesh;
}
/** stage.warm's stand-in (core/raid.ts): the clod material compiles behind the curtain; it joins the pool after */
export function waveWarmKit(): THREE.Object3D[] {
  const mesh = newMesh();
  spare.push(mesh);
  return [mesh];
}
/** the pound (or a leap-pound's landing: `delay` is then BOSS.slam.wave.landDelay) has landed at (x, z): the wall
 *  heaves up at the edge of its ring, with a kick of pale dust all round it and a rumble, then rolls */
export function startWave(x: number, z: number, delay: number = W.delay) {
  const mesh = spare.pop() ?? newMesh();
  G.stage.scene.add(mesh);
  const seed = cosmeticRandom() * 100;
  waves.push({ x, z, r: BOSS.slam.radius, wait: delay, delay, done: false, mesh, dustT: 0, seed });
  sfx("impactDirt", 0.9);
  for (let i = 0; i < LOOK.kick; i++) {
    const a = (i / LOOK.kick) * Math.PI * 2;
    const px = x + Math.sin(a) * BOSS.slam.radius;
    const pz = z + Math.cos(a) * BOSS.slam.radius;
    if (los(x, z, px, pz)) burst(pos.set(px, standHeight(px, pz) + 0.3, pz), 3, LOOK.crest, 0.9, 1.3);
  }
}
/** a new raid, a phase change or the KO: no wave left rolling */
export function clearWaves() {
  for (const w of waves) retire(w);
  waves.length = 0;
}
function retire(w: Wave) {
  w.mesh.removeFromParent();
  spare.push(w.mesh);
}
/** seconds until a wall reaches a point (`wait` s before it sets off, its front `r` u out now); null when the point
 *  is not in its way */
export function waveReach(w: { x: number; z: number; r: number; wait: number }, p: BossPoint): number | null {
  const d = Math.hypot(p.x - w.x, p.z - w.z);
  if (d < w.r || d > BOSS.slam.radius + W.reach) return null;
  return w.wait + (d - w.r) / W.speed;
}
export const waveList = (): readonly { x: number; z: number; r: number; wait: number; done: boolean }[] => waves;

/** once a frame; returns true when a wall reached the hero and hurt them */
export function updateWaves(hero: Player, dt: number): boolean {
  let hit = false;
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.wait -= dt;
    if (w.wait <= 0) w.r += W.speed * dt;
    if (!w.done && touches(w, hero)) {
      w.done = true; // one pass: a dash through it (i-frames) is a clean dodge
      from.set(w.x, hero.pp.y, w.z);
      hit = hurtPlayer(hero, from, "foreman wave", W.damage, undefined, BOSS.blunt) > 0 || hit;
    }
    draw(w, dt);
    if (w.r < BOSS.slam.radius + W.reach) continue;
    retire(w);
    waves.splice(i, 1);
  }
  return hit;
}
/** the wall's front has reached the hero, with nothing solid between them and where it started */
function touches(w: Wave, hero: Player) {
  from.set(w.x, 0, w.z);
  const d = flat(from, hero.pp);
  if (d < BOSS.slam.radius || d > w.r + W.width / 2 || d < w.r - W.width) return false;
  return los(w.x, w.z, hero.pp.x, hero.pp.z);
}
/** up fast, then holding: most of the wall is out of the ground in the first third of its rise */
const riseEase = (k: number) => 1 - (1 - Math.min(1, k)) ** 3;
/** the clods: round the ring, hopping and tumbling outward, swelling as the wall sets off and dying away at the end of
 *  its run; none where something solid stands between the pound and that stretch of the ring */
function draw(w: Wave, dt: number) {
  const run = (w.r - BOSS.slam.radius) / W.reach;
  // before it sets off the wall heaves up out of the ground where it stands (it is already the thing, not a mark)
  const rise =
    w.wait > 0
      ? LOOK.rise * riseEase(1 - w.wait / w.delay)
      : LOOK.rise + (1 - LOOK.rise) * Math.min(1, run / LOOK.swell);
  const size = LOOK.size * rise * (1 - Math.max(0, run - LOOK.fade) / (1 - LOOK.fade));
  for (let i = 0; i < LOOK.clods; i++) {
    const wob = Math.sin(w.seed + i * 12.9898) * 43758.5453;
    const n = wob - Math.floor(wob);
    const a = ((i + n * LOOK.jitter) / LOOK.clods) * Math.PI * 2;
    const r = w.r + (n - 0.5) * W.width;
    const x = w.x + Math.sin(a) * r;
    const z = w.z + Math.cos(a) * r;
    const open = size > 0 && los(w.x, w.z, x, z);
    const s = open ? size * (0.7 + n * 0.6) : 0;
    const hop = Math.abs(Math.sin(w.r * 1.7 + n * 6.28)) * LOOK.hop;
    pos.set(x, standHeight(x, z) + s * 0.8 + hop, z);
    quat.setFromEuler(euler.set(w.r * 2.2 + n * 6, a, n * 3));
    m4.compose(pos, quat, scl.set(s, s * 1.25, s));
    w.mesh.setMatrixAt(i, m4);
  }
  w.mesh.instanceMatrix.needsUpdate = true;
  w.dustT -= dt;
  if (w.dustT > 0 || size <= 0) return;
  w.dustT = LOOK.dustEvery;
  const a = cosmeticRandom() * Math.PI * 2;
  const x = w.x + Math.sin(a) * (w.r - 0.6);
  const z = w.z + Math.cos(a) * (w.r - 0.6);
  if (los(w.x, w.z, x, z)) burst(pos.set(x, standHeight(x, z) + 0.4, z), 2, LOOK.crest, 0.7, 1.1);
}
