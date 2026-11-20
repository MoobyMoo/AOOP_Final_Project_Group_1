// The class silhouettes of the placeholder guns: pistol, SMG, rifle, shotgun, sniper and LMG, built from the kit
// (combat/gun-placeholders.ts) in a gun's own colours.
import type { AttSlot } from "../contracts";
import * as THREE from "three";
import type { GunDef } from "./guns";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// ================================================================================================ placeholder kit
export const BODY = 0,
  MOVER = 1,
  MAG = 2;
type Part = typeof BODY | typeof MOVER | typeof MAG;
export type Sock = { slot: AttSlot; p: THREE.Vector3; rides: Part; rx: number };
// palette: dielectric albedos (the stage sun shows a lit dielectric at about 2.5x, kp_common.py), matched by eye to the
// Kingpin's gunmetal, graphite, steel and ivory under the same light
export const C = {
  gunmetal: "#2b2f3d",
  graphite: "#34363f",
  dark: "#16171d",
  steel: "#5b616b",
  walnut: "#56331b",
  oak: "#7a4f2a",
  poly: "#262830",
  olive: "#3c4629",
  tin: "#6f747c",
  rust: "#6a4b37",
  pipe: "#5e5a55",
  gold: "#a8741c",
  brass: "#9c7a34",
  bead: "#d8c9a0",
};
export type Style = {
  metal: string;
  frame: string;
  furn: string;
  furn2: string;
  mag: string;
  accent: string;
  scale: number;
};
/** paint a geometry one colour (vertex colours), non-indexed, no uv, so the parts merge */
export function paint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const gg = g.index ? g.toNonIndexed() : g;
  if (gg !== g) g.dispose();
  gg.deleteAttribute("uv");
  const c = new THREE.Color(hex),
    n = gg.attributes.position.count,
    arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  gg.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return gg;
}
export class Kit {
  parts: THREE.BufferGeometry[][] = [[], [], []];
  sockets: Sock[] = [];
  muzzle = new THREE.Vector3();
  eject = new THREE.Vector3();
  constructor(readonly def: GunDef) {}
  /** a rounded box centred at (x, y, z), turned rx about x (positive = the bottom swings back) */
  box(part: Part, hex: string, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, r = 0.03) {
    const g = new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.3, h * 0.3, d * 0.3));
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    this.parts[part].push(paint(g, hex));
  }
  /** a cylinder along z (or x) centred at (x, y, z); rFront != r tapers it toward +z */
  cyl(
    part: Part,
    hex: string,
    r: number,
    len: number,
    x: number,
    y: number,
    z: number,
    n = 12,
    axis: "z" | "x" = "z",
    rFront = r,
  ) {
    const g = new THREE.CylinderGeometry(rFront, r, len, n);
    if (axis === "z") g.rotateX(Math.PI / 2);
    else g.rotateZ(-Math.PI / 2);
    g.translate(x, y, z);
    this.parts[part].push(paint(g, hex));
  }
  ball(part: Part, hex: string, r: number, x: number, y: number, z: number) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    this.parts[part].push(paint(g, hex));
  }
  /** a named socket, only for a slot the gun has (rx: turned about x like the part under it, e.g. a curved mag's
   *  foot) */
  socket(slot: AttSlot, x: number, y: number, z: number, rides: Part = BODY, rx = 0) {
    if (this.def.slots.includes(slot)) this.sockets.push({ slot, p: new THREE.Vector3(x, y, z), rides, rx });
  }
  /** shared bits: a pistol grip at the origin and a trigger guard in front of it */
  grip(st: Style, h: number, rake: number, y = 0, z = -0.12) {
    this.box(BODY, st.furn, 0.165, h, 0.21, 0, y, z, rake, 0.05);
  }
  guard(st: Style, y: number, z0: number, z1: number) {
    const zc = (z0 + z1) / 2;
    this.box(BODY, st.frame, 0.045, 0.032, z1 - z0, 0, y, zc, 0, 0.012);
    this.box(BODY, st.frame, 0.045, 0.13, 0.032, 0, y + 0.06, z1, 0, 0.012);
    this.box(BODY, C.dark, 0.03, 0.09, 0.03, 0, y + 0.075, zc - 0.02, -0.25, 0.01);
  }
}
export function pistol(k: Kit, st: Style) {
  const by = 0.35;
  k.box(BODY, st.frame, 0.19, 0.15, 0.8, 0, 0.215, 0.17); // frame / dust cover, z -0.23..0.57
  k.box(MOVER, st.metal, 0.21, 0.2, 0.98, 0, 0.37, 0.17, 0, 0.045); // slide, z -0.32..0.66
  for (const z of [-0.26, -0.21, -0.16]) k.box(MOVER, C.dark, 0.214, 0.12, 0.022, 0, 0.385, z, 0, 0.006); // serrations
  k.box(MOVER, st.accent, 0.216, 0.206, 0.05, 0, 0.37, 0.52, 0, 0.012); // tier band
  k.box(MOVER, C.dark, 0.04, 0.045, 0.04, 0, 0.485, 0.6, 0, 0.01); // front sight
  k.box(MOVER, C.dark, 0.13, 0.05, 0.05, 0, 0.485, -0.27, 0, 0.012); // rear sight
  k.cyl(BODY, C.steel, 0.058, 0.05, 0, by, 0.665); // barrel crown
  k.cyl(BODY, C.dark, 0.034, 0.02, 0, by, 0.685);
  k.box(BODY, st.frame, 0.17, 0.09, 0.1, 0, 0.2, -0.26, 0, 0.03); // beavertail
  k.box(BODY, st.furn, 0.2, 0.52, 0.26, 0, -0.05, -0.12, 0.2, 0.06); // grip
  k.box(BODY, st.frame, 0.205, 0.05, 0.27, 0, -0.05, -0.12, 0.2, 0.012); // grip band (a panel line)
  k.guard(st, 0.005, 0.0, 0.27);
  k.box(MAG, C.steel, 0.15, 0.46, 0.2, 0, -0.07, -0.12, 0.2, 0.02); // magazine, hidden in the grip until it drops
  k.box(MAG, st.mag, 0.205, 0.06, 0.28, 0, -0.33, -0.177, 0.2, 0.02); // baseplate
  k.muzzle.set(0, by, 0.7);
  k.eject.set(0.11, 0.43, 0.15);
  k.socket("muzzle", 0, by, 0.67);
  k.socket("sight", 0, 0.47, 0.15, MOVER);
  k.socket("laser", 0, 0.14, 0.45);
  k.socket("mag", 0, -0.36, -0.18, MAG);
}
export function smg(k: Kit, st: Style, can: boolean) {
  const by = 0.32;
  k.box(BODY, st.metal, 0.2, 0.26, 0.78, 0, by, 0.1, 0, 0.04); // receiver, z -0.29..0.49
  k.box(BODY, st.frame, 0.14, 0.04, 0.6, 0, 0.465, 0.08, 0, 0.015); // top cover
  if (can) {
    // integral suppressor
    k.cyl(BODY, C.dark, 0.105, 0.62, 0, by, 0.78, 14);
    k.cyl(BODY, st.frame, 0.09, 0.04, 0, by, 1.1, 14);
    k.cyl(BODY, st.accent, 0.11, 0.05, 0, by, 0.58, 14);
    k.cyl(BODY, st.accent, 0.11, 0.03, 0, by, 1.0, 14);
    k.muzzle.set(0, by, 1.13);
  } else {
    k.cyl(BODY, st.frame, 0.075, 0.28, 0, by, 0.63, 8); // barrel shroud
    k.cyl(BODY, st.accent, 0.08, 0.04, 0, by, 0.53, 8);
    k.cyl(BODY, C.steel, 0.042, 0.09, 0, by, 0.81);
    k.box(BODY, C.dark, 0.04, 0.08, 0.04, 0, 0.42, 0.72, 0, 0.01);
    k.muzzle.set(0, by, 0.87);
  }
  k.grip(st, 0.44, 0.22, -0.01, -0.07);
  k.guard(st, 0.04, 0.0, 0.2);
  // stubby wire stock and a butt pad
  k.cyl(BODY, C.dark, 0.025, 0.36, 0, 0.4, -0.45, 8);
  k.cyl(BODY, C.dark, 0.025, 0.36, 0, 0.24, -0.45, 8);
  k.box(BODY, st.furn, 0.13, 0.3, 0.07, 0, 0.32, -0.64, 0, 0.03);
  // bolt: the carrier showing in the port on +x and the cocking knob on -x
  k.box(MOVER, C.steel, 0.02, 0.1, 0.2, 0.101, 0.34, 0.15, 0, 0.008);
  k.box(MOVER, C.dark, 0.07, 0.05, 0.06, -0.12, 0.38, 0.26, 0, 0.015);
  // forward magazine
  k.box(MAG, st.mag, 0.12, 0.5, 0.17, 0, -0.02, 0.32, -0.08, 0.02);
  k.box(MAG, C.dark, 0.14, 0.05, 0.19, 0, -0.27, 0.34, -0.08, 0.015);
  k.eject.set(0.11, 0.38, 0.18);
  const under = can ? 0.215 : 0.245;
  k.socket("muzzle", 0, by, 0.85);
  k.socket("sight", 0, 0.485, 0.05);
  k.socket("laser", 0, under, can ? 0.9 : 0.68);
  k.socket("grip", 0, under, can ? 0.62 : 0.56);
  k.socket("stock", 0, by, -0.29);
  k.socket("mag", 0, -0.3, 0.34, MAG);
}
export function rifle(k: Kit, st: Style) {
  const by = 0.35;
  k.box(BODY, st.metal, 0.2, 0.28, 0.72, 0, 0.33, 0.04, 0, 0.04); // receiver, z -0.32..0.40
  k.box(BODY, C.dark, 0.12, 0.035, 0.6, 0, 0.485, 0.04, 0, 0.012); // top rail
  k.box(BODY, st.furn2, 0.2, 0.2, 0.52, 0, 0.32, 0.66, 0, 0.05); // handguard, z 0.40..0.92
  k.box(BODY, st.accent, 0.21, 0.21, 0.04, 0, 0.32, 0.43, 0, 0.012);
  k.box(BODY, C.dark, 0.06, 0.12, 0.06, 0, 0.45, 0.95, 0, 0.015); // front sight block
  k.cyl(BODY, C.steel, 0.042, 0.3, 0, by, 1.07); // barrel, to 1.22
  k.grip(st, 0.42, 0.28, 0.0, -0.13);
  k.guard(st, 0.06, -0.02, 0.2);
  k.box(BODY, st.furn, 0.16, 0.26, 0.5, 0, 0.3, -0.56, -0.06, 0.05); // stock, z -0.81..-0.31
  k.box(BODY, C.dark, 0.17, 0.32, 0.05, 0, 0.29, -0.83, -0.06, 0.02); // butt pad
  k.box(MOVER, C.steel, 0.05, 0.06, 0.15, 0.12, 0.38, 0.0, 0, 0.015); // charging handle (+x)
  k.box(MOVER, C.dark, 0.015, 0.09, 0.2, 0.1, 0.33, 0.14, 0, 0.005); // bolt in the port
  k.box(MAG, st.mag, 0.13, 0.3, 0.19, 0, 0.1, 0.25, -0.1, 0.025); // banana-curved magazine
  k.box(MAG, st.mag, 0.13, 0.26, 0.19, 0, -0.12, 0.32, -0.38, 0.025);
  k.box(MAG, st.mag, 0.13, 0.2, 0.19, 0, -0.3, 0.42, -0.62, 0.025);
  k.box(MAG, C.dark, 0.145, 0.04, 0.2, 0, -0.385, 0.48, -0.62, 0.012);
  k.muzzle.set(0, by, 1.25);
  k.eject.set(0.11, 0.38, 0.1);
  k.socket("muzzle", 0, by, 1.22);
  k.socket("sight", 0, 0.5, 0.0);
  k.socket("laser", 0, 0.22, 0.82);
  k.socket("grip", 0, 0.22, 0.58);
  k.socket("stock", 0, 0.33, -0.32);
  k.socket("mag", 0, -0.4, 0.49, MAG, -0.62);
}
export function shotgun(k: Kit, st: Style, kind: "pump" | "box" | "single") {
  const by = 0.38;
  if (kind === "single") {
    // a pipe, a nail and hope
    k.box(BODY, st.frame, 0.17, 0.24, 0.58, 0, 0.32, 0.0, 0, 0.04); // receiver block, z -0.29..0.29
    k.cyl(BODY, st.metal, 0.072, 1.04, 0, by, 0.79, 12);
    for (const z of [0.3, 0.86, 1.27]) k.cyl(BODY, C.dark, 0.088, 0.07, 0, by, z, 8); // pipe couplings
    k.cyl(BODY, st.accent, 0.08, 0.04, 0, by, 0.42, 12);
    k.box(BODY, st.furn2, 0.15, 0.12, 0.42, 0, 0.25, 0.55, 0, 0.04); // fore-end plank
    k.box(BODY, C.dark, 0.05, 0.1, 0.07, 0, 0.47, -0.16, -0.5, 0.015); // hammer
    k.muzzle.set(0, by, 1.33);
  } else {
    k.box(BODY, st.metal, 0.19, 0.26, 0.56, 0, 0.32, 0.0, 0, 0.04); // receiver, z -0.28..0.28
    k.cyl(BODY, C.steel, 0.055, 1.02, 0, by, 0.79); // long barrel, to 1.30
    k.box(BODY, C.bead, 0.03, 0.03, 0.03, 0, 0.45, 1.27, 0, 0.01);
    k.muzzle.set(0, by, 1.33);
    if (kind === "pump") {
      k.cyl(BODY, C.dark, 0.045, 0.8, 0, 0.255, 0.68); // magazine tube
      k.cyl(BODY, C.steel, 0.05, 0.04, 0, 0.255, 1.09);
      k.box(BODY, st.accent, 0.07, 0.22, 0.05, 0, 0.32, 1.02, 0, 0.015); // barrel clamp in the tier colour
      k.cyl(MOVER, st.furn2, 0.085, 0.38, 0, 0.27, 0.62, 8); // pump
      for (const z of [0.5, 0.58, 0.66, 0.74]) k.cyl(MOVER, C.dark, 0.088, 0.018, 0, 0.27, z, 8);
    } else {
      k.box(BODY, st.furn2, 0.18, 0.18, 0.5, 0, 0.3, 0.55, 0, 0.05); // fixed handguard
      k.box(BODY, st.accent, 0.19, 0.19, 0.04, 0, 0.3, 0.31, 0, 0.012);
      k.box(MOVER, C.steel, 0.05, 0.06, 0.12, 0.115, 0.36, 0.02, 0, 0.015); // bolt handle
      k.box(MAG, st.mag, 0.15, 0.3, 0.24, 0, 0.09, 0.33, 0, 0.03); // box magazine, ahead of the guard
      k.box(MAG, C.dark, 0.16, 0.04, 0.25, 0, -0.06, 0.33, 0, 0.012);
    }
  }
  k.grip(st, 0.4, 0.3, 0.0, -0.13);
  k.guard(st, 0.06, -0.04, 0.15);
  k.box(BODY, st.furn, 0.17, 0.28, 0.56, 0, 0.27, -0.56, -0.08, 0.05); // stock, z -0.84..-0.28
  k.box(BODY, C.dark, 0.18, 0.34, 0.06, 0, 0.245, -0.86, -0.08, 0.02);
  k.eject.set(0.1, 0.4, 0.05);
  k.socket("muzzle", 0, by, 1.3);
  k.socket("sight", 0, 0.45, 0.0);
  k.socket("laser", 0, 0.21, kind === "pump" ? 0.95 : 0.7);
  k.socket("grip", 0, 0.21, 0.5);
  k.socket("stock", 0, 0.32, -0.28);
  k.socket("mag", 0, -0.08, 0.33, MAG);
}
export function sniper(k: Kit, st: Style, long: boolean) {
  const by = 0.36,
    bl = long ? 1.34 : 1.2,
    bz = 0.33 + bl / 2;
  k.box(BODY, st.metal, 0.17, 0.22, 0.62, 0, 0.34, 0.02, 0, 0.04); // receiver, z -0.29..0.33
  k.box(BODY, C.dark, 0.12, 0.07, 0.46, 0, 0.48, 0.02, 0, 0.025); // scope riser (the hump)
  for (const z of [-0.14, 0.18]) k.box(BODY, st.frame, 0.15, 0.06, 0.06, 0, 0.495, z, 0, 0.015);
  k.cyl(BODY, C.steel, 0.042, bl, 0, by, bz, 12, "z", 0.03); // long thin barrel, tapered
  k.cyl(BODY, C.dark, 0.042, 0.05, 0, by, 0.33 + bl - 0.025, 12); // crown
  k.box(BODY, st.furn2, 0.16, 0.15, 0.64, 0, 0.27, 0.63, 0, 0.05); // fore-end
  k.box(BODY, st.accent, 0.165, 0.155, 0.04, 0, 0.27, 0.9, 0, 0.012);
  k.grip(st, 0.4, 0.3, 0.02, -0.12);
  k.guard(st, 0.08, -0.03, 0.16);
  k.box(BODY, st.furn, 0.16, 0.24, 0.62, 0, 0.32, -0.6, -0.04, 0.05); // stock, z -0.91..-0.29
  k.box(BODY, st.furn, 0.13, 0.08, 0.34, 0, 0.46, -0.6, 0, 0.03); // cheek riser
  k.box(BODY, st.furn, 0.15, 0.18, 0.32, 0, 0.16, -0.76, 0, 0.05); // deep butt
  k.box(BODY, C.dark, 0.17, 0.4, 0.05, 0, 0.27, -0.93, 0, 0.02); // butt pad
  // bolt: the handle out to +x with a ball knob, and the bolt shroud behind the receiver
  k.cyl(MOVER, C.steel, 0.018, 0.16, 0.16, 0.38, -0.12, 8, "x");
  k.ball(MOVER, C.steel, 0.042, 0.25, 0.38, -0.12);
  k.cyl(MOVER, C.steel, 0.05, 0.12, 0, by, -0.31, 10);
  const mh = long ? 0.22 : 0.14;
  k.box(MAG, st.mag, 0.12, mh, 0.24, 0, 0.24 - mh / 2, 0.1, 0, 0.02);
  k.box(MAG, C.dark, 0.13, 0.035, 0.25, 0, 0.24 - mh, 0.1, 0, 0.01);
  k.muzzle.set(0, by, 0.33 + bl + 0.03);
  k.eject.set(0.1, 0.4, 0.1);
  k.socket("muzzle", 0, by, 0.33 + bl);
  k.socket("sight", 0, 0.515, 0.02);
  k.socket("stock", 0, 0.34, -0.29);
  k.socket("laser", 0, 0.195, 0.75);
  k.socket("grip", 0, 0.195, 0.55);
  k.socket("mag", 0, 0.22 - mh, 0.1, MAG);
}
export function lmg(k: Kit, st: Style) {
  const by = 0.36;
  k.box(BODY, st.metal, 0.26, 0.34, 0.84, 0, 0.33, 0.04, 0, 0.05); // receiver, z -0.38..0.46
  k.box(BODY, st.frame, 0.24, 0.07, 0.5, 0, 0.53, 0.06, 0, 0.025); // feed cover
  k.cyl(BODY, st.frame, 0.09, 0.62, 0, by, 0.77, 10); // barrel shroud, z 0.46..1.08
  for (const z of [0.62, 0.72, 0.82, 0.92, 1.02]) k.cyl(BODY, C.dark, 0.094, 0.035, 0, by, z, 10);
  k.cyl(BODY, st.accent, 0.096, 0.05, 0, by, 0.52, 10);
  k.cyl(BODY, C.steel, 0.045, 0.24, 0, by, 1.2); // barrel, to 1.32
  k.box(BODY, C.dark, 0.05, 0.1, 0.05, 0, 0.47, 1.0, 0, 0.012); // front sight
  // folded bipod under the barrel
  k.box(BODY, C.dark, 0.16, 0.05, 0.06, 0, 0.29, 1.06, 0, 0.015);
  for (const x of [-0.06, 0.06]) k.box(BODY, C.dark, 0.035, 0.035, 0.26, x, 0.29, 1.2, 0, 0.012);
  k.grip(st, 0.42, 0.25, 0.0, -0.12);
  k.guard(st, 0.05, -0.02, 0.18);
  k.box(BODY, st.furn, 0.18, 0.3, 0.48, 0, 0.3, -0.62, 0, 0.05); // stock, z -0.86..-0.38
  k.box(BODY, C.dark, 0.19, 0.38, 0.06, 0, 0.28, -0.88, 0, 0.02);
  k.box(MOVER, C.steel, 0.08, 0.05, 0.08, 0.17, 0.38, 0.12, 0, 0.015); // charging handle (+x)
  // ammo box under the gun and the brass belt into the feed on -x
  k.box(MAG, st.mag, 0.3, 0.32, 0.34, -0.02, 0.0, 0.25, 0, 0.035);
  k.box(MAG, C.dark, 0.31, 0.04, 0.35, -0.02, 0.12, 0.25, 0, 0.012);
  k.box(MAG, C.brass, 0.05, 0.22, 0.14, -0.15, 0.24, 0.25, 0, 0.015);
  k.muzzle.set(0, by, 1.34);
  k.eject.set(0.14, 0.4, 0.15);
  k.socket("muzzle", 0, by, 1.32);
  k.socket("sight", 0, 0.565, 0.0);
  k.socket("laser", 0, 0.27, 0.8);
  k.socket("grip", 0, 0.27, 0.6);
  k.socket("stock", 0, 0.33, -0.38);
  k.socket("mag", 0, -0.16, 0.25, MAG);
}
