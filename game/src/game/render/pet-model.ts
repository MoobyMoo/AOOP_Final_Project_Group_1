import * as THREE from "three";
import { PET_SPECIES, type PetSpecies } from "../core/pets";

/** Species have different skeleton silhouettes; age changes their proportions and details. */
export function buildPetModel(kind: PetSpecies, stage: number) {
  const age = Math.max(0, Math.min(4, stage)) / 4, group = new THREE.Group();
  group.name = `pet-${kind}-stage-${stage}`;
  group.userData.petStage = stage;
  const mat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: .85 });
  const coat = mat(PET_SPECIES[kind].color), dark = mat("#233039"), cream = mat("#fff0d2"), pink = mat("#e7ad97");
  const add = (name: string, geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, material); mesh.name = name; mesh.position.set(x, y, z); mesh.castShadow = true; group.add(mesh); return mesh;
  };
  const ball = (name: string, material: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = add(name, new THREE.SphereGeometry(1, 12, 8), material, x, y, z); mesh.scale.set(sx, sy, sz); return mesh;
  };
  if (kind === "fox") {
    ball("fox-body", coat, 0, .29, -.05, .22 + age * .04, .23, .25 + age * .12);
    const head = .28 - age * .045;
    ball("fox-head", coat, 0, .52, .27, head, head, head * .9);
    ball("fox-muzzle", cream, 0, .43, .43 + age * .03, .14, .09, .10 + age * .08);
    ball("fox-nose", dark, 0, .46, .53 + age * .10, .045, .035, .035);
    for (const side of [-1, 1]) {
      const ear = add("fox-ear", new THREE.ConeGeometry(.10, .16 + age * .18, 3), coat, side * .16, .76 + age * .035, .26); ear.rotation.z = -side * .15;
      const inner = add("fox-inner-ear", new THREE.ConeGeometry(.06, .11 + age * .13, 3), pink, side * .16, .77 + age * .035, .29); inner.rotation.z = ear.rotation.z;
      ball("fox-eye", dark, side * .115, .55, .46, .036 - age * .006, .042, .02);
      for (const z of [-.22, .16]) ball("fox-boot", dark, side * .16, .09, z, .07, .10 + age * .025, .10);
    }
    const tail = ball("fox-tail", coat, .07, .29, -.40 - age * .08, .12 + age * .07, .12 + age * .06, .20 + age * .18); tail.rotation.x = -.25;
    ball("fox-tail-tip", cream, .07, .35, -.57 - age * .24, .09 + age * .06, .10 + age * .04, .11);
    if (stage >= 2) ball("fox-chest-ruff", cream, 0, .31, .19, .17, .16 + age * .03, .10);
  } else if (kind === "owl") {
    ball("owl-body", coat, 0, .35, 0, .26, .28 + age * .08, .22);
    ball("owl-head", coat, 0, .67, .03, .30 - age * .035, .26, .22);
    const gold = mat("#e4bd64");
    for (const side of [-1, 1]) {
      ball("owl-face-disc", cream, side * .125, .69, .21, .13, .15, .045);
      ball("owl-iris", gold, side * .125, .70, .25, .065, .073, .025);
      ball("owl-eye", dark, side * .125, .70, .275, .033, .045, .018);
      const wing = ball("owl-wing", coat, side * .28, .38, -.03, .10, .15 + age * .15, .10); wing.rotation.z = side * .18;
      for (let i = 0; i < stage + 1; i++) ball("owl-flight-feather", i % 2 ? cream : coat, side * (.28 + i * .012), .30 - i * .035, -.09 - i * .025, .055, .11, .055);
      ball("owl-talon", gold, side * .10, .065, .10, .08, .045, .11);
      if (stage >= 2) add("owl-ear-tuft", new THREE.ConeGeometry(.075, .11 + age * .12, 3), coat, side * .22, .91, .01);
    }
    const beak = add("owl-beak", new THREE.ConeGeometry(.06, .13, 4), gold, 0, .60, .26); beak.rotation.x = Math.PI;
    if (stage <= 1) for (const x of [-.08, 0, .08]) ball("owl-down", cream, x, .91, 0, .055, .06, .045);
  } else {
    const shell = mat(stage >= 3 ? "#375f45" : "#6f9e67"), lines = mat("#bbd892");
    ball("turtle-belly", cream, 0, .16, -.04, .29, .09, .31 + age * .05);
    ball("turtle-shell", shell, 0, .30, -.05, .31 + age * .04, .16 + age * .11, .33 + age * .05);
    ball("turtle-head", coat, 0, .24, .35, .17 - age * .015, .13, .16 + age * .035);
    for (const side of [-1, 1]) {
      ball("turtle-eye", dark, side * .10, .29, .47, .025, .034, .02);
      for (const z of [-.24, .16]) { const foot = ball("turtle-flipper", coat, side * .29, .08, z, .13 + age * .025, .06, .12); foot.rotation.y = side * .35; }
    }
    add("turtle-center-scute", new THREE.CylinderGeometry(.11, .11, .02, 6), lines, 0, .47 + age * .10, -.05);
    for (let i = 0; i < 3 + stage * 2; i++) {
      const angle = i * Math.PI * 2 / (3 + stage * 2);
      add("turtle-shell-scute", new THREE.CylinderGeometry(.055, .055, .016, 6), lines, Math.sin(angle) * .21, .41 + age * .09, -.05 + Math.cos(angle) * .22);
    }
    const tail = add("turtle-tail", new THREE.ConeGeometry(.04, .13 + age * .06, 5), coat, 0, .12, -.42); tail.rotation.x = -Math.PI / 2;
  }
  return group;
}
