// Map v3 data types (G1-22). A map is placed kit instances + zones + roads + a boundary + gameplay sockets.
// Zones and roads never decide walkability: open ground is the default and placed things block you.

export type Ground = "grass" | "sand" | "dirt" | "stone" | "cave" | "plank" | "mud";
export type Pt = [number, number];
/** what the world edge is made of along a boundary edge: sea / river (water, shots pass), cliff (rock), jungle (dense
 *  foliage on a berm) */
export type EdgeKind = "coast" | "river" | "cliff" | "jungle";
/** scatter rule set used inside a zone (dress.ts BIOMES) */
export type Biome = "beach" | "jungle" | "yard" | "farm" | "swamp" | "ruin" | "crash" | "hollow" | "falls" | "cave";
/** named area: id/name for banners and the map, ground paint, scatter biome. flat = no terrain undulation (built
 *  places) */
export type Zone = {
  id: string;
  name: string;
  pts: Pt[];
  ground: Ground;
  biome: Biome;
  under?: boolean;
  flat?: boolean;
  label?: Pt;
  water?: number;
};
/** painted path (ground type only). raise = lift the terrain to this height along it (causeways through the swamp) */
export type Road = {
  id: string;
  pts: Pt[];
  w: number;
  ground: Ground;
  raise?: number;
  /** road class (map/roads.ts) */ cls?: string;
  /** walkable corridor width override (u) */ corridor?: number;
  /** bounds padded by the width (filled in by the map file) */ bb: [number, number, number, number];
};
/** the walkable outline: the overworld polygon (each vertex names the edge that starts there) and cave shapes */
export type Shape =
  | { t: "poly"; pts: [number, number, EdgeKind][]; under?: boolean }
  | { t: "ellipse"; x: number; z: number; rx: number; rz: number; under?: boolean }
  | { t: "capsule"; pts: Pt[]; w: number; under?: boolean };
export type Wall = {
  id: string;
  pts: Pt[];
  kind: "palisade" | "stone" | "hull" | "rock" | "fence";
  breakable?: { hp: number; persist: boolean; reveals: string };
};
export type Portal = {
  id: string;
  a: { x: number; z: number };
  b: { x: number; z: number };
  label: string;
  oneWay?: boolean;
};
export type CrateSocket = {
  x: number;
  z: number;
  tier: "wood" | "green" | "gold";
  fixed?: "key" | "vault" | "sleeper" | "secret" | "radio";
  y?: number;
  in?: string;
};
export type SpawnKind = "wild" | "bandit" | "brute" | "sleeper";
export type Spawn = {
  kind: SpawnKind;
  x: number;
  z: number;
  group?: string;
  tag?: "lemon" | "plantation-foreman" | "foreman-escort-0" | "foreman-escort-1";
  /** an item this one carries and drops when bonked (a key) */ carry?: string;
  faction?: import("../../contracts").Faction;
  gun?: string;
};
/** a point, possibly with extra fields after x and z */
export type PtLike = readonly [number, number, ...unknown[]];

export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const abx = bx - ax,
    abz = bz - az,
    t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz || 1)));
  return Math.hypot(x - ax - abx * t, z - az - abz * t);
}
export function inPoly(pts: readonly PtLike[], x: number, z: number) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0],
      zi = pts[i][1],
      xj = pts[j][0],
      zj = pts[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** signed distance to a closed polygon: > 0 inside */
export function polySigned(pts: readonly PtLike[], x: number, z: number) {
  let d = 1e9;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    d = Math.min(d, segDist(x, z, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  return inPoly(pts, x, z) ? d : -d;
}
/** local (piece space) -> world for a placed instance: rotation.y = yaw, uniform scale s */
export function toWorld(p: { x: number; z: number; yaw?: number; s?: number }, lx: number, lz: number): Pt {
  const c = Math.cos(p.yaw ?? 0),
    s = Math.sin(p.yaw ?? 0),
    k = p.s ?? 1;
  return [p.x + (lx * c + lz * s) * k, p.z + (-lx * s + lz * c) * k];
}
export type WorldCollider = {
  circle: boolean;
  x: number;
  z: number;
  r: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
};
/** transform a piece-local Collider into world space (optional minHalf clamps box/seg thickness for shot checks) */
export function toWorldCollider(
  c: import("../../contracts").Collider,
  tf: { x: number; z: number; yaw?: number; s?: number },
  minHalf = 0,
): WorldCollider {
  const k = tf.s ?? 1;
  if (c.t === "circle") {
    const [x, z] = toWorld(tf, c.x, c.z);
    return { circle: true, x, z, r: c.r * k, hx: 0, hz: 0, c: 1, s: 0 };
  }
  let lx: number, lz: number, hx: number, hz: number, yaw: number;
  if (c.t === "box") {
    lx = c.x;
    lz = c.z;
    hx = c.w / 2;
    hz = c.d / 2;
    yaw = c.yaw ?? 0;
  } else {
    lx = (c.ax + c.bx) / 2;
    lz = (c.az + c.bz) / 2;
    hx = c.thick / 2;
    hz = Math.hypot(c.bx - c.ax, c.bz - c.az) / 2;
    yaw = Math.atan2(c.bx - c.ax, c.bz - c.az);
  }
  if (minHalf > 0) {
    hx = Math.max(hx, minHalf / k);
    hz = Math.max(hz, minHalf / k);
  }
  const [x, z] = toWorld(tf, lx, lz),
    wy = (tf.yaw ?? 0) + yaw;
  return { circle: false, x, z, r: Math.hypot(hx, hz) * k, hx: hx * k, hz: hz * k, c: Math.cos(wy), s: Math.sin(wy) };
}
/** signed distance from a point to a world-space collider's surface (<= 0 means inside) */
export function colliderDist(q: WorldCollider, x: number, z: number) {
  const dx = x - q.x,
    dz = z - q.z;
  if (q.circle) return Math.hypot(dx, dz) - q.r;
  const lx = Math.abs(dx * q.c - dz * q.s) - q.hx,
    lz = Math.abs(dx * q.s + dz * q.c) - q.hz;
  return lx <= 0 && lz <= 0 ? Math.max(lx, lz) : Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
}
