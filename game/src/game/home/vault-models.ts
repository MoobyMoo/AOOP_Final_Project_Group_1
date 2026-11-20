// The vault's models (code-health D, split from home/basebuild.ts): the room itself (buildVault, with its ceiling
// lamps), each facility's model, the locker-or-mirror split and the facilities' idle animation.
import * as THREE from "three";
import { mat } from "../render/shading";
import { AREA, STARTERS } from "./facilities";
import { defOf } from "./facilities-place";
import { buildShell, sconce, vaultModel, vaultModelSplit, SCONCES_N, SCONCES_E } from "./vaultkit";
import { radioDeskModel, armchairModel, shelvesModel, marketBoardModel } from "../story/props";
import { lineModel, fenceProps } from "./factory-models";
import { isLine } from "./factory";

// ---------------------------------------------------------------- models
/** facility id -> vault kit asset (the "blueprints" starter is fac_blueprint; the rest are fac_<id>) */
const MODEL: Record<string, string> = { blueprints: "fac_blueprint" };
/** nodes that stay hidden until something is bought (home/bunker.ts refreshFixtures shows them) */
const HIDDEN = ["fx_mag", "fx_pack", "fx_heart", "neon"];
/** moving parts: [node, rotation axis, radians per second, runs only with the generator built] */
const SPIN: [string, "x" | "z", number, boolean][] = [
  ["press_wheel", "x", 2.6, true],
  ["gen_wheel", "z", -5.2, false],
];
type Spinner = { o: THREE.Object3D; axis: "x" | "z"; speed: number; power: boolean };
/** one facility's model: origin at its footprint centre (rotation 0), front +z, floor y 0, inside w x d.
 *  Named nodes: fx_mag, fx_pack, fx_heart (bench) and neon (Sal) are the visible upgrades home/bunker.ts toggles;
 *  slot0..8 (trophy wall) are the shelf points; press_wheel and gen_wheel turn (animateFacilities). */
export function facilityModel(id: string): THREE.Group {
  if (id === "radio") return radioDeskModel();
  // Uncle Barney's corner (story/props.ts) // the Radio Operator's desk is procedural (story/props.ts), not in the
  // vault kit
  if (id === "armchair") return armchairModel();
  if (id === "shelf") return shelvesModel();
  if (id === "market") return marketBoardModel();
  if (id === "locker" || id === "mirror") {
    const g = lockerOrMirror(id);
    if (g.children.length) return g;
  }
  // factory lines: the vault kit's fac_<id>, with their own moving parts (home/factory-models.ts)
  if (isLine(id)) return lineModel(id);
  const g = new THREE.Group();
  g.name = `fac_${id}`;
  try {
    const m = vaultModel(MODEL[id] ?? `fac_${id}`);
    g.add(m);
    for (const n of HIDDEN) {
      const f = m.getObjectByName(n);
      if (f) f.visible = false;
    }
    const spin: Spinner[] = [];
    for (const [n, axis, speed, power] of SPIN) {
      const o = m.getObjectByName(n);
      if (o) spin.push({ o, axis, speed, power });
    }
    if (spin.length) g.userData.spin = spin;
    const lamp = m.getObjectByName("gen_lamp");
    if (lamp) g.userData.lamp = lamp;
    if (id === "fence") g.add(fenceProps()); // the Fence's roulette wheel and coin (Double or Nothing), on his counter
  } catch (e) {
    console.warn(`facility model ${id}: vault kit missing, blockout`, e);
  }
  if (!g.children.length) {
    const d = defOf(id) ?? STARTERS.find((s) => s.id === id) ?? { w: 1, d: 1 };
    const m = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.2, 1, d.d - 0.2), mat("#8a7a64"));
    m.position.y = 0.5;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
/** the kit's fac_locker is two lockers and a cheval mirror in one asset: the lockers start in the vault (2 cells, model
 *  x -1.5..0.2, re-centred), the mirror is a build (1 cell, model x 0.3..1.5, re-centred). PROGRESSION.md section 1 */
const LOCKER_SPLIT_X = 0.25,
  LOCKER_SHIFT = { locker: 0.65, mirror: -0.86 } as const;
function lockerOrMirror(id: "locker" | "mirror") {
  const g = new THREE.Group();
  g.name = `fac_${id}`;
  const mine = (x: number) => (id === "locker" ? x < LOCKER_SPLIT_X : x >= LOCKER_SPLIT_X);
  const part = (n: string) => (id === "mirror") === (n === "mirror_glass");
  try {
    const m = vaultModelSplit("fac_locker", mine, part);
    m.position.x = LOCKER_SHIFT[id];
    g.add(m);
  } catch (e) {
    console.warn(`facility model ${id}: vault kit missing, blockout`, e);
  }
  return g;
}
/** flywheels and the generator's lamp (home/bunker.ts calls this every frame with the built facilities) */
export function animateFacilities(objects: Iterable<THREE.Object3D>, dt: number, time: number, powered: boolean) {
  for (const o of objects) {
    const spin = o.userData.spin as Spinner[] | undefined;
    if (spin) for (const s of spin) if (!s.power || powered) s.o.rotation[s.axis] += s.speed * dt;
    const lamp = o.userData.lamp as THREE.Object3D | undefined;
    if (lamp) lamp.scale.setScalar(1 + 0.07 * Math.sin(time * 9));
    const bob = o.userData.bob as { o: THREE.Object3D; amp: number; speed: number; y: number }[] | undefined;
    if (bob) for (const b of bob) b.o.position.y = b.y - b.amp * (0.5 + 0.5 * Math.sin(time * b.speed));
  }
}
// ---------------------------------------------------------------- the room shell
export const LAMPS: THREE.PointLight[] = [];
/** the vault: a 33 x 25 m marble floor (one square = one build cell), panelled walls on the back and east sides (the
 *  camera side is cut away: a kerb marks it), the round vault door, sconces on the pilasters. All of it is the vault
 *  kit's shell pieces, placed by vaultkit.ts shellLayout(). */
export function buildVault(scene: THREE.Scene) {
  try {
    scene.add(buildShell());
  } catch (e) {
    // the kit did not load: a plain floor, so the base still works
    console.warn("vault shell: kit missing, blockout floor", e);
    const W = AREA.maxX - AREA.minX + 1,
      D = AREA.maxZ - AREA.minZ + 1;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat("#c9b490", { rim: 0, cookie: false }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
  }
  // wall sconces and their lights, in two banks: the generator switches on the second
  const lamp = (
    at: THREE.Vector3,
    bank: number,
    bulb: THREE.Object3D,
    power = 24,
    reach = 16,
    decay = 1.3,
    color = "#ffcf94",
  ) => {
    const l = new THREE.PointLight(color, power, reach, decay);
    l.position.copy(at);
    l.userData.bank = bank;
    l.userData.bulb = bulb;
    scene.add(l);
    LAMPS.push(l);
  };
  for (const [list, q] of [
    [SCONCES_N, 0],
    [SCONCES_E, -1],
  ] as const)
    for (const [along, bank] of list) {
      try {
        const s = sconce(along, q);
        scene.add(s.obj);
        lamp(s.light, bank, s.bulb);
      } catch {
        lamp(
          q ? new THREE.Vector3(AREA.maxX - 0.7, 3.6, along) : new THREE.Vector3(along, 3.6, AREA.minZ + 0.7),
          bank,
          new THREE.Object3D(),
        );
      }
    }
  // unseen fill lights over the middle of the floor (the ceiling is out of frame)
  for (const [x, z, bank] of [
    [-6, 2, 0],
    [6, 2, 1],
    [-13, 6, 0],
    [-13, -4, 1],
  ] as const)
    lamp(new THREE.Vector3(x, 5, z), bank, new THREE.Object3D(), 30, 20, 1.2, "#ffd6a8");
}
