// The house review page's sites (code-health D, split from world/house_review.ts): the plantation, the colony and the
// landing as built in the raid.
import * as THREE from "three";
import { mat } from "../render/shading";
import type { KitPiece } from "../contracts";
import * as H from "./kit_house";
import * as K from "./kit_build";
import { NATURE } from "./kit_nature";
import { COLC, drawColliders, monkey, outline, patch, review, scene, stage } from "./house-review-draw";

export const QS = new URLSearchParams(location.search);
export const ROOF = QS.get("roof") !== "0";
export const SMART = QS.get("fade") === "smart";
export const OPEN = QS.has("open");
export const COL = QS.has("col");
const LIGHTS = QS.get("lights") !== "0";
const BROKEN = QS.has("broken");
export const pieces: KitPiece[] = [];
const M = (x = 0, z = 0, yaw = 0, y = 0) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
    new THREE.Vector3(1, 1, 1),
  );
export function put(b: H.Built | K.Built, x = 0, z = 0, yaw = 0, y = 0) {
  const m = M(x, z, yaw, y);
  for (const p of b.pieces) pieces.push({ ...p, geo: p.geo.clone().applyMatrix4(m) });
  b.parts.root.applyMatrix4(m);
  scene.add(b.parts.root);
  return b;
}
const rng = () => {
  review.seed = (review.seed * 1664525 + 1013904223) >>> 0;
  return review.seed / 4294967296;
};
function nat(type: keyof typeof NATURE, x: number, z: number, s = 1, yaw = rng() * 6.28) {
  const m = M(x, z, yaw);
  for (const p of NATURE[type](rng, s)) pieces.push({ ...p, geo: p.geo.clone().applyMatrix4(m) });
}
export function ground(color: string, size = 200) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(color, { rough: 0.95, rim: 0 }));
  g.rotation.x = -Math.PI / 2;
  g.receiveShadow = true;
  scene.add(g);
  return g;
}
export const blob = (cx: number, cz: number, rx: number, rz: number, n = 14, j = 0.18): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2,
      k = 1 + (rng() - 0.5) * 2 * j;
    return [cx + Math.cos(a) * rx * k, cz + Math.sin(a) * rz * k];
  });
export const right = new THREE.Vector3(Math.cos(stage.cam.yaw), 0, -Math.sin(stage.cam.yaw)),
  away = new THREE.Vector3(-Math.sin(stage.cam.yaw), 0, -Math.cos(stage.cam.yaw));
export const focus = new THREE.Vector3(Number(QS.get("fx") ?? 0), 0.6, Number(QS.get("fz") ?? 0));
// ---------------------------------------------------------------- one building, posed by the page flags
type Opt = { roof?: boolean; open?: boolean; col?: boolean; lights?: boolean; smart?: boolean; broken?: boolean };
export function house(id: string, x = 0, z = 0, yaw = 0, o: Opt = {}) {
  const roof = o.roof ?? ROOF,
    open = o.open ?? OPEN,
    col = o.col ?? COL,
    smart = o.smart ?? SMART;
  const b = H.building(id, { open, mergeUpper: !smart && QS.has("merge") });
  put(b, x, z, yaw, 0);
  if (!roof || smart) {
    if (b.parts.roof) b.parts.roof.visible = false;
    if (!smart) {
      if (b.parts.upper) b.parts.upper.visible = false;
    } else
      for (const k of Object.keys(b.parts))
        if (/^upper_/.test(k)) {
          // keep a wall's upper part when its outside faces away from the camera (so you look at its inner face)
          const side = k.slice(6),
            n = ({ s: [0, 1], n: [0, -1], e: [1, 0], w: [-1, 0] } as Record<string, number[]>)[side];
          if (!n) {
            b.parts[k].visible = false;
            continue;
          }
          const wx = n[0] * Math.cos(yaw) + n[1] * Math.sin(yaw),
            wz = -n[0] * Math.sin(yaw) + n[1] * Math.cos(yaw);
          b.parts[k].visible = wx * away.x + wz * away.z > 0.2;
        }
    if (o.lights ?? LIGHTS)
      for (const k of b.lights) {
        const l = new THREE.PointLight("#ffc27a", 14, 7, 1.6);
        b.parts[k].add(l);
      }
  }
  if (o.broken ?? BROKEN)
    for (const br of b.breakables) {
      b.parts[br.intact].visible = false;
      b.parts[br.debris].visible = b.parts[br.remains].visible = true;
      b.parts[br.debris].children.forEach((c, i) => {
        const r = (n: number) => (Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1;
        c.position.x += r(1) * 0.9;
        c.position.z += -(1.0 + Math.abs(r(2)) * 1.6);
        c.position.y = Math.max(0.2, c.position.y * 0.35 + Math.abs(r(3)) * 0.5);
        c.rotation.set(r(4) * 2.4, r(5) * 2.4, r(6) * 2.4);
      });
    }
  if (col) {
    drawColliders(H.placeColliders(b.colliders, x, z, yaw));
    const k = Math.cos(yaw),
      n = Math.sin(yaw);
    for (const r of b.interiors)
      outline(
        (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as [number, number][]
        ).map(([sx, sz]) => {
          const lx = r.x + (sx * r.w) / 2 - sx * 0.2,
            lz = r.z + (sz * r.d) / 2 - sz * 0.2;
          return [x + lx * k + lz * n, z - lx * n + lz * k] as [number, number];
        }),
        COLC.room,
        0.26,
        0.1,
      );
  }
  return b;
}
// ---------------------------------------------------------------- composed places (the Duckov comparison frames)
const yawOf = (ax: number, az: number, bx: number, bz: number) => Math.atan2(bx - ax, bz - az);
const wall = (kind: K.WallKind, ax: number, az: number, bx: number, bz: number) =>
  put(
    K.wallSection(kind, { length: Math.hypot(bx - ax, bz - az) }),
    (ax + bx) / 2,
    (az + bz) / 2,
    yawOf(ax, az, bx, bz),
  );
function fenceRun(ax: number, az: number, bx: number, bz: number) {
  const l = Math.hypot(bx - ax, bz - az),
    n = Math.max(1, Math.round(l / 2.5)),
    yaw = Math.atan2(-(bz - az), bx - ax);
  for (let i = 0; i < n; i++) put(K.fence(i), ax + ((bx - ax) * (i + 0.5)) / n, az + ((bz - az) * (i + 0.5)) / n, yaw);
}
export function plantation() {
  ground("#9aa35c");
  review.label = "Old Plantation: farmhouse + barn";
  patch("#c0a070", [
    [-30, 9],
    [-8, 8.2],
    [4, 9.5],
    [30, 8],
    [30, 12.5],
    [5, 13.4],
    [-9, 12.3],
    [-30, 13],
  ]);
  patch("#b8996c", blob(-6, 4.5, 6.5, 4.2));
  patch("#b8996c", blob(9.5, 2, 6, 6.5));
  house("farmhouse", -7, -2.5, 0);
  house("barn", 10, -6, 0);
  put(K.tractor(), 3.2, 4.2, 0.9);
  fenceRun(-15, 7, -2.5, 7);
  fenceRun(1, 7.2, 4.8, 7.2);
  fenceRun(-15.2, 7, -15.2, -5.5);
  put(K.well(), -13, 3.4, 0.3);
  put(K.signpost("a"), -1, 8.4, 0.2);
  put(K.crate("wood"), 5.4, 0.8, 0.3);
  put(K.barrel(0), 15.4, 1.2);
  put(K.barrel(1), 16.2, 0.5);
  put(K.sack(true), 14.8, 2.4, 0.5);
  put(K.crate("green"), -11.6, 5.2, -0.2);
  for (const [x, z, s] of [
    [-17, -8, 1.1],
    [-19, 1, 1],
    [18, -13, 1.15],
    [0.5, -9.5, 1],
    [19, 5, 1.05],
  ] as const)
    nat("palm", x, z, s);
  for (const [x, z] of [
    [-12.5, -7.5],
    [-10, -8.4],
    [-4.5, -7.8],
    [2.6, -7],
    [4.4, -11],
    [16.5, -10],
    [17.5, -2.5],
    [-17.5, 4],
  ] as const)
    nat("banana", x, z, 1 + rng() * 0.3);
  for (const [x, z] of [
    [-16, 9],
    [-3.5, 6.2],
    [6.5, 7.4],
    [16, 6.5],
    [1.8, -3.4],
    [-14.2, -3],
    [3.5, -13],
    [19.5, -6.5],
  ] as const)
    nat("bush", x, z, 0.8 + rng() * 0.5);
  for (const [x, z] of [
    [-13.5, 6.2],
    [0.4, 5.6],
    [7.5, 5.8],
    [-1.6, -0.6],
    [15.8, 3.6],
    [-9, 9.2],
    [5.6, 10.6],
    [-17, -3.5],
    [14, 7.6],
  ] as const)
    nat(rng() < 0.5 ? "fern" : "flowers", x, z, 0.9 + rng() * 0.4);
  for (const [x, z] of [
    [-2, 10.6],
    [12, 9.6],
    [-12, 11.4],
    [17.5, 11],
  ] as const)
    nat("rockS", x, z, 1);
  monkey(-4.5, 5.6, 2.8);
  monkey(7.6, 2.4, 0.6);
  if (!ROOF || SMART) {
    monkey(-9.2, -2.2, 0.8);
    monkey(10.6, -5.2, 2.2);
  }
  if (!QS.has("fx")) focus.set(1.5, 0.8, -1);
  if (!QS.has("dist")) stage.cam.dist = 46;
}
export function colony() {
  ground("#a9a26a");
  review.label = "Penal Colony: cellblock + guard hut";
  patch("#b9a27c", blob(1, 3, 17, 9.5, 18, 0.1));
  patch("#c5b08a", [
    [-30, 7.6],
    [30, 6.6],
    [30, 10.4],
    [-30, 11.2],
  ]);
  house("cellblock", 2, -3.5, 0);
  house("guard_hut", -13, 3.2, 0);
  wall("stone", -16.8, -8, -16.8, -1.5);
  wall("stone", -16.8, -8, -7.5, -8);
  wall("stone", 11.5, -8, 20, -8);
  wall("stone", 20, -8, 20, 4);
  put(K.watchtower(), 15.5, 4.5, 0.2);
  put(K.lantern(true), -8.6, 6.2, 0.4);
  put(K.lantern(true), 10.8, 6.4, 0.4);
  put(K.crate("green"), -9.6, -0.8, 0.3);
  put(K.barrel(1), -8.2, -1.6);
  put(K.barrel(2), -9, -2.5);
  put(K.crate("wood"), 12.2, -1.2, 0.2);
  put(K.sack(true), 12.6, 1.2, 0.3);
  put(K.rubblePile(), 13.4, -5.6, 0.4);
  put(K.signpost("key"), -6.4, 6.4, 0.3);
  for (const [x, z, s] of [
    [-20, -4, 1.1],
    [-19, 8.5, 1],
    [22.5, -3, 1.1],
    [7, -11.5, 1.15],
    [-9, -11, 1],
  ] as const)
    nat("palm", x, z, s);
  for (const [x, z] of [
    [-18.2, 2],
    [-10.6, 8.6],
    [5.5, 6.2],
    [13.5, 8.2],
    [21.5, 6],
    [-3, -9.4],
    [16.8, -10],
  ] as const)
    nat("bush", x, z, 0.8 + rng() * 0.4);
  for (const [x, z] of [
    [-11, 6.4],
    [-5.8, 2.6],
    [0.6, 5.4],
    [8.6, 4.2],
    [18, 7.4],
    [-15, 7.8],
    [3.8, 9.6],
  ] as const)
    nat(rng() < 0.6 ? "fern" : "beachGrass", x, z, 0.9 + rng() * 0.3);
  for (const [x, z] of [
    [-4.5, 8.8],
    [9.8, 9.4],
    [-17.6, 5.4],
  ] as const)
    nat("rockM", x, z, 0.9);
  monkey(-2.8, 3.4, 2.7);
  monkey(-10.4, 4.6, 1.2);
  if (!ROOF || SMART) {
    monkey(0, -5.4, 0.8);
    monkey(8.2, -2, 2.2);
  }
  if (!QS.has("fx")) focus.set(1, 0.8, -1);
  if (!QS.has("dist")) stage.cam.dist = 48;
}
export function landing() {
  ground("#c9b27c");
  review.label = "Raft landing: boathouse + radio shack";
  // the sea in front (toward the camera), the boathouse on its stilts over the edge
  patch(
    "#3f93a8",
    [
      [-40, 4.2],
      [-12, 3.4],
      [-2, 4.6],
      [8, 3.6],
      [40, 4.4],
      [40, 40],
      [-40, 40],
    ],
    0.02,
  );
  patch(
    "#7fc4c8",
    [
      [-40, 3.6],
      [-12, 2.8],
      [-2, 4.0],
      [8, 3.0],
      [40, 3.8],
      [40, 4.6],
      [8, 3.8],
      [-2, 4.8],
      [-12, 3.6],
      [-40, 4.4],
    ],
    0.03,
  );
  patch("#9aa35c", blob(-3, -10, 26, 6.5, 20, 0.12), 0.011);
  house("boathouse", 1, 0.5, 0);
  house("radio_shack", -11, -5.5, 0);
  put(K.raft(), 8.4, 7.4, 0.5);
  put(K.signpost("raft"), -3.6, 1.6, 0.4);
  put(K.crate("wood"), -5.4, -1.4, 0.2);
  put(K.barrel(2), -6.6, -0.6);
  put(K.crate("green"), 7.2, -2.4, -0.3);
  for (const [x, z, s] of [
    [-17, -9, 1.1],
    [-6, -10.5, 1],
    [9.5, -8, 1.15],
    [15, -3, 1],
  ] as const)
    nat("palm", x, z, s);
  nat("leaningPalm", -14.5, 1.2, 1, 2.4);
  nat("leaningPalm", 12.5, 1.6, 1, 0.8);
  for (const [x, z] of [
    [-8.4, -9],
    [-15, -3],
    [5.6, -6.4],
    [12.4, -6.2],
    [-2.6, -8],
  ] as const)
    nat("bush", x, z, 0.8 + rng() * 0.4);
  for (const [x, z] of [
    [-9, 1.6],
    [-4.4, 2.4],
    [6.4, 2.2],
    [11, 2.4],
    [-13, 2.6],
    [14.6, 2],
  ] as const)
    nat(rng() < 0.5 ? "beachGrass" : "driftwood", x, z, 1);
  for (const [x, z] of [
    [-7, 3],
    [9, 3.2],
    [-1.5, 3.4],
  ] as const)
    nat("shells", x, z, 1);
  monkey(-4.4, -3.2, 2.2);
  monkey(-9.6, -2.4, 0.8);
  if (!ROOF || SMART) {
    monkey(1.4, -0.8, 0.6);
    monkey(-11, -5.6, 2.4);
  }
  if (!QS.has("fx")) focus.set(-3, 0.8, -1);
  if (!QS.has("dist")) stage.cam.dist = 44;
}
