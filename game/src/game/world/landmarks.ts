// Code-built stand-ins for the four demo landmarks Fable will model (research/look/boss/ASSETS_NEEDED.md "Demo
// landmarks"), at the planned heights and silhouettes: Gull Point Light, Signal Rock's beacon, the plantation's water
// tower and the SOS mast by the hatch. Each is baked vertex-coloured kit geometry (kitutil bake/piece), so it merges
// into
// its 16 u chunk like any kit piece: no extra draw calls. dress.ts uses the GLB asset instead as soon as one with the
// same name is in the build kit. Colliders: map/colliders.ts.
import * as THREE from "three";
import type { KitPiece } from "../contracts";
import { bake, piece, M } from "./kitutil";
import type { Built } from "./kit_build";

type Geo = THREE.BufferGeometry;
type Paint = string | ((x: number, y: number, z: number, out: THREE.Color) => void);
const cyl = (rTop: number, rBot: number, h: number, seg = 14) => new THREE.CylinderGeometry(rTop, rBot, h, seg);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cone = (r: number, h: number, seg = 14) => new THREE.ConeGeometry(r, h, seg);
/** bake() colours after the part is moved into place, so a paint function reads piece-space positions.
 *  a part: geometry, its colour, and where it sits (x, y of its centre, z, tilt about x and z) */
type Part = { geo: Geo; paint: Paint; x?: number; y: number; z?: number; rx?: number; rz?: number; ry?: number };
const bakePart = (p: Part) => bake(p.geo, p.paint, M(p.x ?? 0, p.y, p.z ?? 0, p.rx ?? 0, p.ry ?? 0, p.rz ?? 0));
function built(matte: Part[], glow: Part[] = []): Built {
  const pieces: KitPiece[] = [piece(matte.map(bakePart), "matte", { tall: true, blocksMove: true, blocksShot: true })];
  if (glow.length) pieces.push(piece(glow.map(bakePart), "emissive"));
  return { pieces, parts: { root: new THREE.Group() } };
}
/** the palette, from ASSETS_NEEDED.md "Demo landmarks" */
const C = {
  white: "#efe8da",
  red: "#b8322a",
  iron: "#2b2a28",
  glass: "#f3e3a0",
  wood: "#8b5a2b",
  woodDark: "#5e3b1c",
  tin: "#8f9aa0",
  rope: "#c9a36a",
  shirt: "#d8e2ea",
  stripe: "#4a6f9a",
  bottle: "#3f7a4a",
  stone: "#8d877c",
  flame: "#ffb347",
};
/** Gull Point Light: a 12 u white tower with two red bands, an iron gallery, the lamp room and a red cap */
function lighthouse(): Built {
  const tower = (x: number, y: number, z: number, out: THREE.Color) => {
    out.set((y > 2.8 && y < 4) || (y > 6.2 && y < 7.4) ? C.red : C.white);
    void x;
    void z;
  };
  return built(
    [
      { geo: cyl(1.1, 1.6, 9.4, 18), paint: tower, y: 4.7 },
      { geo: cyl(1.7, 1.7, 0.4, 18), paint: C.iron, y: 0.2 },
      { geo: box(0.9, 1.7, 0.2), paint: C.woodDark, y: 0.95, z: -1.48, rx: -0.05 },
      { geo: cyl(1.55, 1.55, 0.25, 18), paint: C.iron, y: 9.52 },
      { geo: cyl(0.12, 0.12, 1.4, 6), paint: C.iron, y: 10.3, x: 0.75 },
      { geo: cyl(0.12, 0.12, 1.4, 6), paint: C.iron, y: 10.3, x: -0.75 },
      { geo: cone(1.1, 1.1, 18), paint: C.red, y: 11.5 },
      { geo: cyl(0.06, 0.06, 0.5, 6), paint: C.iron, y: 12.25 },
    ],
    [{ geo: cyl(0.78, 0.78, 1.25, 14), paint: C.glass, y: 10.3 }],
  );
}
/** the four legs of a tower: from +-base at the ground to +-top at height h, with a cross brace on each side */
function legs(base: number, top: number, h: number, thick: number, paint: string): Part[] {
  const lean = Math.atan2(base - top, h);
  const out: Part[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const mid = (base + top) / 2;
      out.push({
        geo: box(thick, Math.hypot(h, base - top), thick),
        paint,
        x: sx * mid,
        z: sz * mid,
        y: h / 2,
        rz: sx * lean,
        rx: -sz * lean,
      });
    }
  }
  const brace = Math.hypot(base * 2, h * 0.45);
  for (const [x, z, ry] of [
    [0, -1, 0],
    [0, 1, 0],
    [-1, 0, Math.PI / 2],
    [1, 0, Math.PI / 2],
  ] as const) {
    const off = (base + top) / 2 + 0.05;
    out.push({ geo: box(brace, thick * 0.7, thick * 0.7), paint, x: x * off, z: z * off, y: h * 0.42, ry, rz: 0.75 });
  }
  return out;
}
/** Signal Rock's beacon: a 9 u timber tower with a platform, a fire basket and a red signal flag */
function beaconTower(): Built {
  return built(
    [
      ...legs(1.45, 0.95, 7.4, 0.26, C.wood),
      { geo: box(2.6, 0.25, 2.6), paint: C.woodDark, y: 7.5 },
      { geo: box(2.6, 0.7, 0.1), paint: C.wood, y: 8.1, z: 1.25 },
      { geo: box(2.6, 0.7, 0.1), paint: C.wood, y: 8.1, z: -1.25 },
      { geo: cyl(0.6, 0.4, 0.6, 10), paint: C.iron, y: 7.95 },
      { geo: cyl(0.05, 0.05, 2.4, 6), paint: C.woodDark, x: 1.1, z: 1.1, y: 8.8 },
      { geo: box(0.9, 0.55, 0.04), paint: C.red, x: 1.58, z: 1.1, y: 9.6 },
    ],
    [{ geo: cone(0.48, 1.0, 8), paint: C.flame, y: 8.7 }],
  );
}
/** the plantation's water tower: an 11 u stave tank on four splayed legs, a tin cone, a ladder and the vat's pipe */
function waterTower(): Built {
  const staves = (x: number, y: number, z: number, out: THREE.Color) => {
    const a = Math.atan2(z, x);
    out.set(Math.abs(Math.sin(a * 11)) < 0.12 ? C.woodDark : C.wood);
    if (Math.abs(y - 7.2) < 0.12 || Math.abs(y - 9.0) < 0.12) out.set(C.iron);
  };
  const rungs: Part[] = [];
  for (let y = 0.6; y < 6.4; y += 0.6) rungs.push({ geo: box(0.5, 0.06, 0.06), paint: C.woodDark, x: 1.9, z: 0, y });
  return built([
    ...legs(2.1, 1.5, 6.5, 0.3, C.wood),
    { geo: box(3.4, 0.22, 3.4), paint: C.woodDark, y: 6.55 },
    { geo: cyl(2.0, 2.0, 3.0, 22), paint: staves, y: 8.1 },
    { geo: cone(2.3, 1.4, 22), paint: C.tin, y: 10.3 },
    { geo: cyl(0.05, 0.05, 6.4, 6), paint: C.woodDark, x: 1.9, z: -0.25, y: 3.2 },
    { geo: cyl(0.05, 0.05, 6.4, 6), paint: C.woodDark, x: 1.9, z: 0.25, y: 3.2 },
    ...rungs.map((r) => ({ ...r, ry: Math.PI / 2 })),
    { geo: cyl(0.14, 0.14, 6.8, 8), paint: C.iron, x: -1.2, z: 0.6, y: 3.3, rz: 0.12 },
  ]);
}
/** the SOS mast by the hatch: two lashed driftwood poles, a crosspiece, a shirt for a flag, a bottle at the top and
 *  SOS spelled in stones at its foot */
function sosMast(): Built {
  const shirt = (x: number, y: number, z: number, out: THREE.Color) => {
    out.set(Math.sin(y * 9) > 0.4 ? C.stripe : C.shirt);
    void x;
    void z;
  };
  const stones: Part[] = [];
  const letters: [number, number][] = [
    [-2.6, 1.6],
    [-2.2, 1.4],
    [-2.6, 2.0],
    [-2.2, 2.2],
    [-2.6, 2.4],
    [-1.4, 1.5],
    [-0.9, 1.5],
    [-1.4, 2.4],
    [-0.9, 2.4],
    [-1.55, 1.95],
    [-0.75, 1.95],
    [0.2, 1.6],
    [0.6, 1.4],
    [0.2, 2.0],
    [0.6, 2.2],
    [0.2, 2.4],
  ];
  for (const [x, z] of letters)
    stones.push({ geo: new THREE.SphereGeometry(0.17, 6, 4), paint: C.stone, x, z: z + 0.2, y: 0.05 });
  return built([
    { geo: cyl(0.1, 0.15, 8, 7), paint: C.wood, y: 4, rz: 0.04 },
    { geo: cyl(0.08, 0.12, 6.5, 7), paint: C.woodDark, x: 0.18, y: 3.25, rz: -0.03 },
    { geo: cyl(0.06, 0.06, 2.6, 6), paint: C.wood, y: 6.2, rz: Math.PI / 2 },
    { geo: cyl(0.04, 0.04, 1.2, 5), paint: C.rope, y: 4.4, x: 0.05, rz: 0.2 },
    { geo: box(1.2, 0.95, 0.04), paint: shirt, x: 0.72, y: 5.6 },
    { geo: cyl(0.09, 0.11, 0.42, 8), paint: C.bottle, y: 8.15 },
    ...stones,
  ]);
}
const BUILDERS: Record<string, () => Built> = {
  lighthouse,
  beacon_tower: beaconTower,
  water_tower: waterTower,
  sos_mast: sosMast,
};
/** a stand-in for a landmark the kit does not have yet, or null for any other kind */
export function standIn(name: string): Built | null {
  return BUILDERS[name]?.() ?? null;
}
