import * as THREE from "three";
import type { Player } from "../core/state";
import { RAW } from "../loot/ground-models";
import { ITEM_ASSET_ALIAS } from "../loot/items";
import { itemType } from "../loot/instances";
import { selectedQuick } from "../ui/held-items";
import { quickStack } from "../ui/quickslots";

const views = new WeakMap<Player, { type: string; root: THREE.Group }>();
export function renderHeldItem(hero: Player, visible: boolean) {
  const selected = selectedQuick(hero), inst = selected === null ? null : quickStack(selected);
  const type = inst ? itemType(inst) : "";
  let view = views.get(hero);
  if (view && view.type !== type) { view.root.removeFromParent(); views.delete(hero); view = undefined; }
  if (!view && type && hero.rig) {
    const source = RAW.get(ITEM_ASSET_ALIAS[type] ?? type);
    if (source) {
      const root = new THREE.Group(), model = source.clone(true);
      root.name = `held-item:${type}`;
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const scale = .48 / Math.max(.001, size.x, size.y, size.z);
      const pivot = new THREE.Group(); pivot.add(model); pivot.position.copy(center).multiplyScalar(-1);
      const scaled = new THREE.Group(); scaled.add(pivot); scaled.scale.setScalar(scale); root.add(scaled);
      root.position.set(0, 0, .1); hero.rig.sockets.handR.add(root);
      view = { type, root }; views.set(hero, view);
    }
  }
  if (view) view.root.visible = visible && !!type;
}
