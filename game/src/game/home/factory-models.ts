// The factory lines and the Fence's gambling props (Progression v0.2): the vault kit's models (Fable;
// tools/blender/build/vault_factory.py -> public/models/build/vault.glb), dressed for the game here. Origin at the
// footprint centre, front +z, floor y 0, inside w x d, like every facility. home/factory-models.md is the contract.
//
// Named nodes the game drives (each a direct child of its model, found with getObjectByName):
//   every line   conveyor, roller_0..n (spin), hopper (the input bin), output_tray (the tray you collect from),
//                tray_slot0..5 (one finished batch each, shown as the tray fills: home/bunker.ts), machine (the body)
//   ripen        ripening_racks, heat_lamp (glows)
//   bottler      bottle_line, filler_nozzle (bobs)
//   scrappress   press_ram (bobs), press_bed
//   coupon       printer_roller_0..1 (spin, on power), coupon_stack, ink_tank
//   the Fence    roulette_wheel (the bowl) with roulette_top (the rotor: spin it about y for a red/black roll),
//                fence_coin (origin at its centre, 0.24 across and 0.05 thick, heads up)
import * as THREE from "three";
import { mat } from "../render/shading";
import { defOf } from "./facilities-place";
import { vaultModel } from "./vaultkit";

type Spin = { o: THREE.Object3D; axis: "x" | "z"; speed: number; power: boolean };
type Bob = { o: THREE.Object3D; amp: number; speed: number; y: number };
/** parts that bob: [node, travel down from its rest height in metres, speed] (animateFacilities in
 *  home/basebuild.ts) */
const BOBS: Record<string, [string, number, number]> = {
  bottler: ["filler_nozzle", 0.08, 4],
  scrappress: ["press_ram", 0.22, 3],
};

/** a production line: its kit model with the moving parts listed in userData (spin, bob, lamp) and an empty tray */
export function lineModel(id: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `fac_${id}`;
  const spin: Spin[] = [],
    bob: Bob[] = [];
  try {
    const m = vaultModel(`fac_${id}`);
    g.add(m);
    // the conveyor's rollers turn the work toward the tray; the coupon press's two printing rollers counter-rotate, on
    // power
    for (let i = 0, r; (r = m.getObjectByName(`roller_${i}`)); i++)
      spin.push({ o: r, axis: "z", speed: -4, power: false });
    for (let i = 0, r; (r = m.getObjectByName(`printer_roller_${i}`)); i++)
      spin.push({ o: r, axis: "x", speed: i ? 5 : -5, power: true });
    const b = BOBS[id],
      o = b && m.getObjectByName(b[0]);
    if (b && o) bob.push({ o, amp: b[1], speed: b[2], y: o.position.y });
    const lamp = m.getObjectByName("heat_lamp");
    if (lamp) g.userData.lamp = lamp;
    showTray(g, 0);
  } catch (e) {
    // the kit did not load: a plain block, so the base still works
    console.warn(`factory line ${id}: vault kit missing, blockout`, e);
    const d = defOf(id) ?? { w: 3, d: 2 };
    const box = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.2, 1, d.d - 0.2), mat("#31594a"));
    box.position.y = 0.5;
    box.castShadow = box.receiveShadow = true;
    g.add(box);
  }
  g.userData.spin = spin;
  g.userData.bob = bob;
  g.userData.line = id;
  return g;
}
/** the tray's look: one slot shown per filled batch (up to six) */
export function showTray(o: THREE.Object3D, batches: number) {
  for (let i = 0; i < 6; i++) {
    const s = o.getObjectByName(`tray_slot${i}`);
    if (s) s.visible = i < batches;
  }
}
/** where the gambling props sit on the Fence's counter, in his model's space (the marble top is at y 1.07): the wheel
 *  at the right end between the bell and the lamp, the coin flat under the scales' right pan */
const FENCE_PROPS = { wheel: [1.42, 1.07, 0.22], coin: [-0.98, 1.095, 0.3] } as const;
/** the Fence's gambling props on his counter: the roulette wheel and his big coin, parented to his window. Throws if
 *  the vault kit is not loaded (home/basebuild.ts catches it with the rest of the facility). */
export function fenceProps(): THREE.Group {
  const g = new THREE.Group();
  g.name = "fence_props";
  const wheel = vaultModel("fence_roulette");
  wheel.name = "roulette_wheel";
  wheel.position.set(...FENCE_PROPS.wheel);
  g.add(wheel);
  const coin = vaultModel("fence_coin");
  coin.name = "fence_coin";
  coin.position.set(...FENCE_PROPS.coin);
  coin.rotation.y = 0.35;
  g.add(coin);
  return g;
}
