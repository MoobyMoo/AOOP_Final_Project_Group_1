import * as THREE from "three";
import { STORY_PART_ART } from "./story-part-art";
export function storyPartModel(id: string) {
  const root = new THREE.Group();
  const casing = new THREE.MeshStandardMaterial({ color: STORY_PART_ART[id].color, roughness: .65, metalness: .3 });
  const dark = new THREE.MeshStandardMaterial({ color: "#263541", roughness: .7 });
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, mat = casing) => {
    const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); root.add(mesh); return mesh;
  };
  if (id === "launch_navigation") {
    add(new THREE.CylinderGeometry(.3, .3, .12, 16), 0, .08, 0);
    const needle = add(new THREE.ConeGeometry(.06, .35, 3), 0, .16, 0, dark); needle.rotation.x = Math.PI / 2;
  } else if (id === "comms_antenna") {
    add(new THREE.BoxGeometry(.35, .12, .25), 0, .06, 0, dark);
    add(new THREE.CylinderGeometry(.015, .025, .65, 6), 0, .4, 0);
    for (const y of [.35, .5, .65]) add(new THREE.BoxGeometry(.4, .025, .025), 0, y, 0);
  } else {
    add(new THREE.BoxGeometry(.5, id === "launch_fuel" ? .6 : .35, .3), 0, .3, 0);
    if (id === "launch_engine") for (const x of [-.18, -.06, .06, .18]) add(new THREE.BoxGeometry(.03, .43, .35), x, .3, 0, dark);
    else if (id === "comms_receiver") {
      const dial = add(new THREE.CylinderGeometry(.1, .1, .05, 12), .12, .3, .18, dark); dial.rotation.x = Math.PI / 2;
      add(new THREE.BoxGeometry(.2, .1, .03), -.12, .35, .17, dark);
    } else if (id === "launch_fuel") { add(new THREE.BoxGeometry(.25, .07, .1), 0, .66, 0, dark); }
    else { add(new THREE.BoxGeometry(.14, .1, .15), 0, .53, 0, dark); }
  }
  return root;
}
