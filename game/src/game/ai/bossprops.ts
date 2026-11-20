// The foreman's props from Fable's boss kit (models/build/boss.glb; tools/blender/README.md "The Foreman's props"):
// kit objects for the yard, the thrown crate on a pivot at its middle, what a prop leaves when it breaks (the burst
// drum, the slumped sandbags, the cracked crate, a crate's planks flung into a heap), the walkie-talkie for the radio
// call and the ledger that falls out of his plates on the KO. Every object here is per-raid (core/raid.ts clears it).
import * as THREE from "three";
import { G } from "../core/state";
import { asset, buildReady } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";
import { standHeight } from "../world/terrain-height";
import { cosmeticRandom } from "../core/rngs";

/** the crate's middle above its foot (crate_thrown's `center` point; the cracked crate shares it) */
const CRATE_CENTER = 0.41;
/** the planks' fling (s, u), and the ledger's drop off his chest to the ground beside him */
const FLING = { time: 0.55, hop: 0.9, spread: 0.5 };
/** side: clear of his spread arms (about 2 u). A high, slow arc and 1.5x size so the drop reads at the gameplay
 *  camera (it was a small brown flick, Fable's wiring review 2026-11-20) */
const LEDGER = { time: 0.8, hop: 2.2, side: 2.6, scale: 1.5 };
const STAND_IN = { size: 1, color: "#8a6a3a" };

/** one kit asset as a single object: its static pieces merged, its moving parts under it (userData.parts). A plain
 *  box until the kit has loaded (headless tests) */
function kitObject(name: string): THREE.Object3D {
  if (!buildReady()) {
    const size = STAND_IN.size;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, size),
      new THREE.MeshStandardMaterial({
        color: STAND_IN.color,
      }),
    );
    box.userData.parts = {};
    return box;
  }
  const b = asset(name);
  const obj = mergePieces(b.pieces);
  obj.add(b.parts.root);
  obj.userData.parts = b.parts;
  return obj;
}
function addToRaid(obj: THREE.Object3D) {
  obj.userData.perRaid = true;
  G.stage.scene.add(obj);
  return obj;
}
/** a kit asset standing on the ground at (x, z), for this raid */
export function prop(name: string, x: number, z: number, yaw: number, scale = 1) {
  const obj = kitObject(name);
  obj.position.set(x, standHeight(x, z), z);
  obj.rotation.y = yaw;
  obj.scale.setScalar(scale);
  return addToRaid(obj);
}
/** what a broken prop leaves: `name` at the same place, turn and scale (the kit authors each on the same origin) */
export function remains(name: string, from: THREE.Object3D) {
  const obj = kitObject(name);
  obj.position.copy(from.position);
  obj.quaternion.copy(from.quaternion);
  obj.scale.copy(from.scale);
  from.removeFromParent();
  return addToRaid(obj);
}

// ---------------------------------------------------------------- the thrown crate
/** a crate on a pivot at its middle: it tumbles about its middle in flight and rests on its foot */
export function crateProp(name: "crate_thrown" | "crate_thrown_cracked" = "crate_thrown") {
  const pivot = new THREE.Group();
  pivot.name = name;
  const body = kitObject(name);
  body.position.y = -CRATE_CENTER;
  pivot.add(body);
  return addToRaid(pivot);
}
/** where a resting crate's pivot goes: its middle over the ground at (x, z) */
export const crateRestY = (ground: number) => ground + CRATE_CENTER;
/** a crate that landed and stays: the cracked one takes its place */
export function crackCrate(pivot: THREE.Object3D) {
  const cracked = crateProp("crate_thrown_cracked");
  cracked.position.copy(pivot.position);
  cracked.rotation.copy(pivot.rotation);
  pivot.removeFromParent();
  return cracked;
}

type Plank = {
  obj: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  spin: THREE.Quaternion;
  rest: THREE.Quaternion;
};
type Fling = { planks: Plank[]; t: number; time: number; hop: number };
const flung: Fling[] = [];
/** a crate breaks: its planks fly out of it and settle into crate_debris's heap round (x, z), yaw turned */
export function shatterCrate(x: number, z: number, yaw: number) {
  const heap = prop("crate_debris", x, z, yaw);
  const parts = heap.userData.parts as Record<string, THREE.Object3D>;
  const planks: Plank[] = [];
  for (const [key, obj] of Object.entries(parts)) {
    if (!/^piece\d+$/.test(key)) continue;
    const s = FLING.spread;
    const from = new THREE.Vector3((cosmeticRandom() - 0.5) * s, CRATE_CENTER, (cosmeticRandom() - 0.5) * s);
    const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(cosmeticRandom() * 6, cosmeticRandom() * 6, 0));
    planks.push({ obj, from, to: obj.position.clone(), spin, rest: obj.quaternion.clone() });
  }
  flung.push({ planks, t: 0, time: FLING.time, hop: FLING.hop });
  updateFling(flung[flung.length - 1], 0);
}
/** the ledger falls out of his plates onto the ground beside him (cosmetic: his pockets hold the item) */
export function dropLedger(from: THREE.Vector3, yaw: number) {
  const side = LEDGER.side;
  const x = from.x + Math.cos(yaw) * side;
  const z = from.z - Math.sin(yaw) * side;
  const book = prop("foreman_ledger", x, z, yaw + 0.6, LEDGER.scale);
  const ground = book.position.clone();
  book.position.copy(from);
  const rest = book.quaternion.clone();
  const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.4, yaw, 0.8));
  const planks: Plank[] = [{ obj: book, from: from.clone(), to: ground, spin, rest }];
  flung.push({ planks, t: 0, time: LEDGER.time, hop: LEDGER.hop });
  updateFling(flung[flung.length - 1], 0);
}
function updateFling(f: Fling, dt: number) {
  f.t += dt;
  const k = Math.min(1, f.t / f.time);
  const ease = 1 - (1 - k) * (1 - k);
  for (const p of f.planks) {
    p.obj.position.lerpVectors(p.from, p.to, k);
    p.obj.position.y += Math.sin(k * Math.PI) * f.hop;
    p.obj.quaternion.slerpQuaternions(p.spin, p.rest, ease);
  }
  return k >= 1;
}
/** planks and the ledger in the air, once per sim step */
export function updateBossProps(dt: number) {
  for (let i = flung.length - 1; i >= 0; i--) if (updateFling(flung[i], dt)) flung.splice(i, 1);
}
export function resetBossProps() {
  flung.length = 0;
}

// ---------------------------------------------------------------- the radio
/** the walkie-talkie in his right fist (aerial to the thumb side, speaker along the knuckles): made once, shown
 *  while the radio clip has it out */
export function walkieIn(hand: THREE.Object3D, shown: boolean) {
  let w = hand.getObjectByName("walkie_talkie");
  if (!w && !shown) return;
  if (!w) {
    w = kitObject("walkie_talkie");
    w.name = "walkie_talkie";
    hand.add(w);
  }
  w.visible = shown;
}
