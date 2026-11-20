// Ground hazards that change how you move (G1.5 boss pass): the molasses puddles from the foreman's burst drums
// (ai/bossfight.ts; the vat egg's "sticky puddle slows everyone", LORE). A puddle slows the hero to 55% walking
// speed; the dash still covers its full distance, so the skilled way through is a dash. The foreman ignores it ("he's
// used to it"). Puddles are per-raid: cleared when a fight starts and with the raid scene.
import * as THREE from "three";
import { G } from "../core/state";
import { standHeight } from "./terrain-height";

export const MOLASSES = { slow: 0.55, grow: 0.8 };
type Puddle = { x: number; z: number; r: number; t: number; mesh: THREE.Mesh };
const puddles: Puddle[] = [];
let mat: THREE.MeshStandardMaterial | null = null;
/** a lumpy amber disc (seeded wobble so two puddles never match) */
function puddleGeo(r: number, seed: number) {
  const shape = new THREE.Shape(),
    n = 28;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2,
      w = 1 + 0.12 * Math.sin(a * 3 + seed) + 0.07 * Math.sin(a * 7 + seed * 2.3),
      x = Math.cos(a) * r * w,
      y = Math.sin(a) * r * w;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}
function molassesMat() {
  mat ??= new THREE.MeshStandardMaterial({
    color: "#a2560f",
    roughness: 0.18,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  return mat;
}
/** stage.warm's stand-in (core/raid.ts): the molasses material compiles behind the curtain, not at the drum smash */
export function puddleWarmKit(): THREE.Object3D[] {
  const mesh = new THREE.Mesh(puddleGeo(0.5, 0), molassesMat());
  mesh.receiveShadow = true;
  return [mesh];
}
export function addPuddle(x: number, z: number, r: number) {
  const mesh = new THREE.Mesh(puddleGeo(r, x * 1.3 + z), molassesMat());
  mesh.renderOrder = 2;
  mesh.name = "molasses";
  mesh.position.set(x, standHeight(x, z) + 0.04, z);
  mesh.scale.setScalar(0.05);
  mesh.receiveShadow = true;
  G.stage.scene.add(mesh);
  puddles.push({ x, z, r, t: 0, mesh });
}
export function clearPuddles() {
  for (const p of puddles) {
    p.mesh.removeFromParent();
    p.mesh.geometry.dispose();
  }
  puddles.length = 0;
}
export function updatePuddles(dt: number) {
  for (const p of puddles) {
    p.t += dt;
    p.mesh.scale.setScalar(Math.min(1, 0.05 + p.t / MOLASSES.grow));
  }
}
/** walking speed multiplier at a point (1 = dry ground) */
export function slowAt(x: number, z: number): number {
  for (const p of puddles)
    if (Math.hypot(x - p.x, z - p.z) < p.r * Math.min(1, 0.05 + p.t / MOLASSES.grow)) return MOLASSES.slow;
  return 1;
}
export const puddleList = () =>
  puddles.map((p) => ({ x: p.x, z: p.z, r: p.r * Math.min(1, 0.05 + p.t / MOLASSES.grow) }));
