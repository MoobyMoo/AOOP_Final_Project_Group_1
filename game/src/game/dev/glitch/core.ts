// The glitch hunt's shared core (dev/glitch.ts runs it): findings and the allowlist, the surfaces under a point,
// colliders in world space and every placed thing (owner) with its world triangles. Read-only.
import { POI } from "../../world/map/grove";
import { PIERS } from "../../world/map/outline";
import { groundHeight, meshHeight } from "../../world/terrain-height";
import { houses } from "../../world/buildings-live";
import type { Collider } from "../../contracts";
import { toWorld } from "../../world/map/types";
import { type PieceOwner, pieceRec } from "../../world/dress-pieces";
import * as THREE from "three";
import { collidersFor } from "../../world/map/colliders";

export type Sev = "bug" | "visible" | "minor" | "accepted";
export type Finding = {
  cat: string;
  sev: Sev;
  x: number;
  y: number;
  z: number;
  k: string;
  what: string;
  v: number;
  src?: string;
  id?: string;
  why?: string;
};
export const out: Finding[] = [];
export const r2 = (v: number) => Math.round(v * 100) / 100;
/** scene objects that are not placed pieces or props: the scans skip them */
export const NOT_PROPS = ["chunk", "grass", "terrain", "water", "decals", "backdrop"];
export const NOT_PIECES = ["chunk", "grass", "terrain", "water", "decals", "glitch-cols", "backdrop"];
/** findings that are there by design (G1.5 zero-glitch gate). One entry per spot: the category, the owner label as the
 *  finding prints it (src:kind#id@x,z), what the finding says, and the reason. A match reports as "accepted" with the
 *  reason instead of "visible"/"minor". Bugs are never accepted, and no entry covers a whole category or kind. */
const ALLOW: { cat: string; at: string; what: RegExp; why: string }[] = [
  {
    cat: "collider",
    at: `placed:hatch#hatch@${POI.hatch.x},${POI.hatch.z}`,
    what: /reaches .* past its collider/,
    why: "the bunker hatch's rim and lid frame are the 0.3-0.6 u step you stand on to open it (the hatch route); the raised lid has its own collider",
  },
  {
    cat: "collider",
    at: "placed:portal_cave#cove-cave@-97,91",
    what: /reaches .* past its collider/,
    why: "the cave mouth's arch lip (1.1 u up) overhangs the mouth you walk into: walking under it is the portal into the grotto",
  },
  {
    cat: "collider",
    at: "placed:portal_cave_dark#cove-cave-back@141.5,63",
    what: /reaches .* past its collider/,
    why: "the grotto side of the same cave mouth: its arch lip overhangs the mouth you walk into to go back to the cove",
  },
  {
    cat: "ground",
    at: "placed:portal_cave_dark#cove-cave-back@141.5,63",
    what: /uphill side buried/,
    why: "the cave mouth is cut into the grotto's rock slope: its back half is meant to run into the ground",
  },
  {
    cat: "ground",
    at: "placed:portal_roots#hollow-roots-back@150,-31.4",
    what: /whole base buried/,
    why: "the root arch grows out of the floor like the nature roots (planted, never set on top); the tunnel behind it is the cave-in",
  },
  {
    cat: "collider",
    at: "placed:portal_roots#hollow-roots-back@150,-31.4",
    what: /reaches .* past its collider/,
    why: "the root curtain hangs in the hollow's mouth: it is the portal surface you push into (the cave-in lock blocks it in the demo)",
  },
  {
    cat: "ground",
    at: "placed:sos_mast@-8.8,106",
    what: /whole base buried/,
    why: "Fable's mast poles are dug 0.30 u into the sand (landmarks.glb, mesh min y -0.303), which is all this check sees as the base; the SOS stones lie on the surface (research/look/boss/wired/landmark-sos-mast-close.jpg)",
  },
];
/** the owner label appears whole in the text (so "@5,12" never matches "@5,125") */
const labelIn = (what: string, at: string) => {
  const i = what.indexOf(at);
  return i >= 0 && !/[\d.]/.test(what[i + at.length] ?? "");
};
export function add(
  cat: string,
  sev: Sev,
  x: number,
  z: number,
  k: string,
  what: string,
  v: number,
  extra: Partial<Finding> = {},
) {
  const ok = sev === "bug" ? undefined : ALLOW.find((a) => a.cat === cat && labelIn(what, a.at) && a.what.test(what));
  out.push({
    cat,
    sev: ok ? "accepted" : sev,
    x: r2(x),
    y: r2(extra.y ?? groundHeight(x, z)),
    z: r2(z),
    k,
    what,
    v: Math.round(v * 1000) / 1000,
    ...extra,
    ...(ok ? { why: ok.why } : {}),
  });
}
// ---------------------------------------------------------------- surfaces
/** the rendered terrain (terrain.ts meshHeight: the 0.8 u tile triangles, not the 1 u field) */
export const meshH = meshHeight;
export const FLOOR_TOP = 0.08;
/** the house whose footprint covers a point (pad u), or null */
export function houseAt(x: number, z: number, pad = 0) {
  for (const h of houses) {
    const dx = x - h.p.x,
      dz = z - h.p.z;
    if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
    const c = Math.cos(h.p.yaw ?? 0),
      s = Math.sin(h.p.yaw ?? 0),
      lx = dx * c - dz * s - h.cx,
      lz = dx * s + dz * c - h.cz;
    if (Math.abs(lx) <= h.hx + pad && Math.abs(lz) <= h.hz + pad) return h;
  }
  return null;
}
export const onDeck = (x: number, z: number) =>
  PIERS.some((p) => x > p.x0 - 0.45 && x < p.x1 + 0.45 && z > p.z0 - 0.3 && z < p.z1 + (p.id === "dock" ? 2.5 : 0));
/** what a thing standing at (x, z) stands on, as rendered: a floor, a pier deck or the terrain mesh */
export function surf(x: number, z: number) {
  const h = houseAt(x, z);
  if (h) return h.y + FLOOR_TOP;
  if (onDeck(x, z)) return groundHeight(x, z);
  return meshH(x, z);
}
// ---------------------------------------------------------------- colliders in world space (same maths as grid.ts)
export type W = {
  circle: boolean;
  x: number;
  z: number;
  r: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  flags?: number;
  gate?: number;
  whenOpen?: boolean;
  tag?: string;
};
export function wcol(c: Collider, tf: { x: number; z: number; yaw?: number; s?: number }, tag?: string): W {
  const k = tf.s ?? 1;
  if (c.t === "circle") {
    const [x, z] = toWorld(tf, c.x, c.z);
    return { circle: true, x, z, r: c.r * k, hx: 0, hz: 0, c: 1, s: 0, tag };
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
  const [x, z] = toWorld(tf, lx, lz),
    wy = (tf.yaw ?? 0) + yaw;
  return {
    circle: false,
    x,
    z,
    r: Math.hypot(hx, hz) * k,
    hx: hx * k,
    hz: hz * k,
    c: Math.cos(wy),
    s: Math.sin(wy),
    tag,
  };
}
export function colDist(q: W, x: number, z: number) {
  const dx = x - q.x,
    dz = z - q.z;
  if (q.circle) return Math.hypot(dx, dz) - q.r;
  const lx = Math.abs(dx * q.c - dz * q.s) - q.hx,
    lz = Math.abs(dx * q.s + dz * q.c) - q.hz;
  return lx <= 0 && lz <= 0 ? Math.max(lx, lz) : Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
}
/** points round a collider's outline every `step` u, pushed `off` u outward */
export function perimeter(q: W, step: number, off: number): [number, number][] {
  const pts: [number, number][] = [];
  if (q.circle) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * q.r) / step));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([q.x + Math.cos(a) * (q.r + off), q.z + Math.sin(a) * (q.r + off)]);
    }
    return pts;
  }
  const hx = q.hx + off,
    hz = q.hz + off,
    corners: [number, number][] = [
      [-hx, -hz],
      [hx, -hz],
      [hx, hz],
      [-hx, hz],
    ];
  for (let e = 0; e < 4; e++) {
    const [ax, az] = corners[e],
      [bx, bz] = corners[(e + 1) % 4],
      n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i < n; i++) {
      const lx = ax + ((bx - ax) * i) / n,
        lz = az + ((bz - az) * i) / n;
      pts.push([q.x + lx * q.c + lz * q.s, q.z - lx * q.s + lz * q.c]);
    }
  }
  return pts;
}
/** a bucket index of colliders (2 u cells) */
export function colIndex(list: W[]) {
  const m = new Map<number, W[]>(),
    key = (c: number, r: number) => (c + 2000) * 4000 + (r + 2000);
  // registered 1.2 u past each collider's reach, so a lookup finds everything within 1.2 u of the point
  for (const q of list)
    for (let r = Math.floor((q.z - q.r - 1.2) / 2); r <= Math.floor((q.z + q.r + 1.2) / 2); r++)
      for (let c = Math.floor((q.x - q.r - 1.2) / 2); c <= Math.floor((q.x + q.r + 1.2) / 2); c++) {
        const k = key(c, r);
        (m.get(k) ?? m.set(k, []).get(k)!).push(q);
      }
  return {
    near: (x: number, z: number) => m.get(key(Math.floor(x / 2), Math.floor(z / 2))) ?? [],
    dist(x: number, z: number, skip?: (q: W) => boolean) {
      let d = 9;
      for (const q of this.near(x, z)) {
        if (skip?.(q)) continue;
        d = Math.min(d, colDist(q, x, z));
      }
      return d;
    },
  };
}
// ---------------------------------------------------------------- owners: every placed thing with its world triangles
export type Own = {
  o: PieceOwner;
  hard: Float32Array;
  leaf: Float32Array;
  bb: number[];
  base: number;
  cols: W[];
  i: number;
};
// (the audit notice is nailed to the giant tree)
export const NO_GROUND = /^(lily|raft|boardwalk|bridge|dock|waterfall|pool|falls|audit)/;
export function owners(): Own[] {
  const by = new Map<PieceOwner, { hard: number[]; leaf: number[] }>(),
    v = new THREE.Vector3();
  for (const r of pieceRec.list) {
    const acc = by.get(r.o) ?? by.set(r.o, { hard: [], leaf: [] }).get(r.o)!,
      dst = r.mat === "foliage" ? acc.leaf : acc.hard;
    const pos = r.geo.attributes.position,
      idx = r.geo.index,
      n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(r.m);
      dst.push(v.x, v.y, v.z);
    }
  }
  const list: Own[] = [];
  for (const [o, a] of by) {
    const bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (const arr of [a.hard, a.leaf])
      for (let i = 0; i < arr.length; i += 3)
        for (let k = 0; k < 3; k++) {
          bb[k] = Math.min(bb[k], arr[i + k]);
          bb[k + 3] = Math.max(bb[k + 3], arr[i + k]);
        }
    const cols =
      o.src === "house"
        ? houses.find((h) => h.id === o.id)!.def.colliders.map((c) => wcol(c, o.p!, c.id))
        : o.p
          ? (collidersFor(o.k, o.p.o) ?? []).map((c) => wcol(c, o.p!))
          : [];
    const base = o.src === "house" ? houses.find((h) => h.id === o.id)!.y + FLOOR_TOP : surf(o.x, o.z);
    list.push({ o, hard: new Float32Array(a.hard), leaf: new Float32Array(a.leaf), bb, base, cols, i: list.length });
  }
  return list;
}
export const label = (w: Own) => `${w.o.src}:${w.o.k}${w.o.id ? "#" + w.o.id : ""}@${r2(w.o.x)},${r2(w.o.z)}`;
