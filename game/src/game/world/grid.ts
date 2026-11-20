// Collision, navigation and line of sight for map v3 (G1_BRIEF "Map v3" rule 2: collision comes from pieces).
// Open ground is the default: a point is walkable when it is inside the map outline and not inside a collider.
//   - Colliders (circle / box / segment, flags move + shot + low) come from every placed piece (map/colliders.ts) and
//     from each building's BuildingDef. Movement and shots test them exactly, through a per-cell index.
//   - A 1 u nav grid is rasterized from the same colliders for A* (binary heap), flood fill and the lint.
//   - Static colliders are built once. Per-raid state lives apart and is reset every raid (pacing report issue 4):
//     gates (doors, breakable walls, the vine door) and dynamic blockers (crates, the supply drop).
// Low cover blocks walking but not shots or sight. Water outside the coast lets shots through; cliffs and jungle don't.
import type { Collider, Placed, BuildingDef } from "../contracts";
import { PLACED, WALLS, DOOR } from "./map/grove";
import { ROADS } from "./map/road-paint";
import { ZONES, AREA_LABELS } from "./map/zones";
import { BOUNDS } from "./map/outline";
import { collidersFor, RAM } from "./map/colliders";
import { inPoly, segDist, toWorld, type EdgeKind, type Zone } from "./map/types";
import {
  Blocker,
  GH,
  GW,
  Gate,
  MOVE,
  OPEN,
  PAD,
  RAMF,
  SHOT,
  VOID,
  WATER,
  WCol,
  blockedAt,
  blockers,
  cells,
  ci,
  colDist,
  cols,
  cx,
  cz,
  gateOf,
  gates,
  labelOf,
  navDyn,
  navState,
  navStatic,
  passable,
  placeOf,
  shotAny,
  walkable,
  zoneOf,
} from "./grid-core";
import { cornerBlock } from "./grid-path";
import { unknownKinds } from "./grid-lint";
import { edgeDist } from "./grid-outline";
/** which named area a point is in: a zone, else a label-only area (map/grove.ts AREA_LABELS), else "" */
export function areaAt(x: number, z: number) {
  const i = ci(x, z);
  return i < 0 ? "" : zoneOf[i] >= 0 ? ZONES[zoneOf[i]].id : labelOf[i] >= 0 ? AREA_LABELS[labelOf[i]].id : "";
}
/** the place to name on the HUD: the area you are in, else the nearest one by walking distance over the open cells (the
 *  jungle between places reads as the place you are near, not "Exile Beach"). Never the secret shrine ("???") */
export function placeAt(x: number, z: number) {
  const a = areaAt(x, z);
  if (a) return a;
  const i = ci(x, z),
    k = i >= 0 ? placeOf[i] : -1;
  return k < 0 ? "" : k < ZONES.length ? ZONES[k].id : AREA_LABELS[k - ZONES.length].id;
}
export function zoneAt(x: number, z: number): Zone | null {
  const i = ci(x, z);
  return i >= 0 && zoneOf[i] >= 0 ? ZONES[zoneOf[i]] : null;
}
/** distance to the nearest painted road (1e9 if none within reach) */
export function roadDist(x: number, z: number, out?: { road: (typeof ROADS)[number] | null }) {
  let d = 1e9;
  if (out) out.road = null;
  for (const r of ROADS) {
    if (x < r.bb[0] || x > r.bb[1] || z < r.bb[2] || z > r.bb[3]) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const q = segDist(x, z, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]) - r.w / 2;
      if (q < d) {
        d = q;
        if (out) out.road = r;
      }
    }
  }
  return d;
}
const gateIdx = new Map<string, number>();
export const gate = (id: string) => gates[gateIdx.get(id) ?? -1] as Gate | undefined;
function addGate(g: Gate) {
  gateIdx.set(g.id, gates.length);
  gates.push(g);
  return gates.length - 1;
}
/** open or close a gate (door opened/closed, wall broken). Collision, A* and sight follow at once */
export function setGate(id: string, open: boolean) {
  const g = gate(id);
  if (g) g.open = open;
}
export const state = {
  get doorOpen() {
    return !!gate("vine")?.open;
  },
};
export const breakWall = (id: string) => setGate(id, true);

function addCollider(
  c: Collider,
  tf: { x: number; z: number; yaw?: number; s?: number },
  gateI = -1,
  ram = false,
  whenOpen = false,
) {
  const k = tf.s ?? 1,
    flags = (c.move ? MOVE : 0) | (c.shot && !c.low ? SHOT : 0) | (ram ? RAMF : 0);
  if (!flags) return;
  if (c.t === "circle") {
    const [x, z] = toWorld(tf, c.x, c.z);
    cols.push({ circle: true, x, z, r: c.r * k, hx: 0, hz: 0, c: 1, s: 0, flags, gate: gateI, whenOpen });
    return;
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
  // shots step 0.2 u: keep anything that stops them at least 0.3 thick so no bullet steps over it
  if (flags & SHOT) {
    hx = Math.max(hx, 0.15 / k);
    hz = Math.max(hz, 0.15 / k);
  }
  cols.push({
    circle: false,
    x,
    z,
    r: Math.hypot(hx, hz) * k,
    hx: hx * k,
    hz: hz * k,
    c: Math.cos(wy),
    s: Math.sin(wy),
    flags,
    gate: gateI,
    whenOpen,
  });
}
/** register a per-raid solid prop (a crate). Static scenery never goes through here */
export function block(x: number, z: number, r: number, shots = true, ram = false, id?: string) {
  const b = { x, z, r, shots, ram, id };
  blockers.push(b);
  for (let gz = Math.floor(z - r - 1); gz <= z + r + 1; gz++)
    for (let gx = Math.floor(x - r - 1); gx <= x + r + 1; gx++) {
      const i = ci(gx + 0.5, gz + 0.5);
      if (i >= 0 && Math.hypot(gx + 0.5 - x, gz + 0.5 - z) < r + 0.2) navDyn[i]++;
    }
  return b;
}
/** take a per-raid blocker away again (a prop the foreman smashed, ai/bossfight.ts): collision and A* free its cells */
export function unblock(b: Blocker) {
  const k = blockers.indexOf(b);
  if (k < 0) return;
  blockers.splice(k, 1);
  const { x, z, r } = b;
  for (let gz = Math.floor(z - r - 1); gz <= z + r + 1; gz++) {
    for (let gx = Math.floor(x - r - 1); gx <= x + r + 1; gx++) {
      const i = ci(gx + 0.5, gz + 0.5);
      const inside = Math.hypot(gx + 0.5 - x, gz + 0.5 - z) < r + 0.2;
      if (i >= 0 && inside && navDyn[i] > 0) navDyn[i]--;
    }
  }
}
/** start of a raid: every gate shut and unbroken, no crates. The caller then re-applies what the save keeps open */
export function resetRaidColliders() {
  blockers.length = 0;
  navDyn.fill(0);
  for (const g of gates) g.open = false;
}

// the outline and the zones are plain data: rasterized at import, so scatter rules and the terrain can ask at once
{
  const info = { kind: "jungle" as EdgeKind | "cave" };
  for (let r = 0; r < GH; r++)
    for (let c = 0; c < GW; c++) {
      const x = cx(c),
        z = cz(r),
        d = edgeDist(x, z, info);
      cells[r * GW + c] = d > 0 ? OPEN : info.kind === "coast" || info.kind === "river" ? WATER : VOID;
    }
  ZONES.forEach((zn, zi) => {
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (const [x, z] of zn.pts) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    for (let z = Math.floor(z0); z <= z1; z++)
      for (let x = Math.floor(x0); x <= x1; x++) {
        const i = ci(x + 0.5, z + 0.5);
        if (i >= 0 && zoneOf[i] < 0 && inPoly(zn.pts, x + 0.5, z + 0.5)) zoneOf[i] = zi;
      }
  });
  AREA_LABELS.forEach((a, li) => {
    for (let i = 0; i < cells.length; i++)
      if (zoneOf[i] < 0 && labelOf[i] < 0 && inPoly(a.pts, cx(i % GW), cz(Math.floor(i / GW)))) labelOf[i] = li;
  });
  // nearest named place for every open cell: a breadth-first flood over the open cells from every area cell at once
  const q = new Int32Array(cells.length);
  let n = 0;
  for (let i = 0; i < cells.length; i++) {
    const k =
      zoneOf[i] >= 0
        ? ZONES[zoneOf[i]].id === "shrine"
          ? -1
          : zoneOf[i]
        : labelOf[i] >= 0
          ? ZONES.length + labelOf[i]
          : -1;
    if (k >= 0 && cells[i] === OPEN) {
      placeOf[i] = k;
      q[n++] = i;
    }
  }
  for (let h = 0; h < n; h++) {
    const i = q[h],
      c = i % GW;
    for (const j of [c > 0 ? i - 1 : -1, c < GW - 1 ? i + 1 : -1, i - GW, i + GW])
      if (j >= 0 && j < cells.length && placeOf[j] < 0 && cells[j] === OPEN) {
        placeOf[j] = placeOf[i];
        q[n++] = j;
      }
  }
}

/** build collision and navigation from the map. houseDef gives each placed building's colliders and doors (kit_house /
 *  the stub); extra = rule-scattered pieces (map/scatter.ts) that are not in the authored list */
export function initGrid(
  houseDef: (p: Placed) => Pick<BuildingDef, "colliders" | "doors" | "breakables" | "parts">,
  extra: Placed[] = [],
) {
  if (navState.ready) return;
  navState.ready = true;
  // colliders: placed pieces, buildings (their doors become gates), breakable walls, the vine door
  navState.scattered = extra.length;
  for (const p of [...PLACED, ...extra]) {
    if (p.k.startsWith("building:")) {
      const def = houseDef(p),
        ids = new Map<string, number>();
      // where a door or a cracked wall section stands in the world, from its collider (a box or a segment)
      const geom = (id: string) => {
        const c = def.colliders.find((q) => q.id === id);
        if (!c || c.t === "circle") return null;
        const [ax, az] =
          c.t === "seg"
            ? toWorld(p, c.ax, c.az)
            : toWorld(p, c.x - (c.w >= c.d ? c.w / 2 : 0), c.z - (c.w >= c.d ? 0 : c.d / 2));
        const [bx, bz] =
          c.t === "seg"
            ? toWorld(p, c.bx, c.bz)
            : toWorld(p, c.x + (c.w >= c.d ? c.w / 2 : 0), c.z + (c.w >= c.d ? 0 : c.d / 2));
        const w = Math.hypot(bx - ax, bz - az) || 1;
        return { x: (ax + bx) / 2, z: (az + bz) / 2, nx: -(bz - az) / w, nz: (bx - ax) / w, w };
      };
      for (const d of def.doors) {
        const g = geom(d.id);
        if (g)
          ids.set(
            d.id,
            addGate({
              id: `${p.id}:${d.id}`,
              kind: "door",
              ...g,
              hp: d.breakable ? 5 : undefined,
              reveals: undefined,
              mat: "wood",
              locked: d.locked,
              building: p.id,
              open: false,
            }),
          );
      }
      for (const k of def.breakables ?? []) {
        const g = geom(k.id);
        if (g)
          ids.set(
            k.id,
            addGate({
              id: `${p.id}:${k.id}`,
              kind: "break",
              ...g,
              hp: 8,
              persist: true,
              reveals: "A secret room!",
              mat: "stone",
              building: p.id,
              open: false,
            }),
          );
      }
      for (const c of def.colliders) addCollider(c, p, c.id !== undefined ? (ids.get(c.id) ?? -1) : -1);
      // the swung-open leaf: a thin slab from its hinge (leaves hinge at their -x jamb, kit_build/kit_house), solid
      // while the door is open so you can't walk through the door itself (Moo: "door has no collision"). Movement only:
      // no shots, no nav.
      for (const d of def.doors) {
        const leaf = def.parts?.[d.leaf],
          gi = ids.get(d.id),
          gd = gi !== undefined ? gates[gi] : undefined;
        if (!leaf?.position || gd === undefined) continue; // (the sim loads JSON defs without parts)
        const len = Math.min(gd.w, 1.8) * 0.92,
          ax = leaf.position.x,
          az = leaf.position.z,
          dx = Math.cos(d.open) * len,
          dz = -Math.sin(d.open) * len;
        // some leaves are authored mirrored (hinge on the +x jamb): the open leaf is the side whose middle sits farther
        // from the doorway
        const far = (sx: number) => {
          const [mx, mz] = toWorld(p, ax + sx * dx * 0.5, az + sx * dz * 0.5);
          return Math.hypot(mx - gd.x, mz - gd.z);
        };
        const sg = far(1) >= far(-1) ? 1 : -1;
        addCollider(
          { t: "seg", ax, az, bx: ax + sg * dx, bz: az + sg * dz, thick: 0.14, move: true, shot: false },
          p,
          gi,
          false,
          true,
        );
      }
      continue;
    }
    const list = collidersFor(p.k, p.o);
    if (!list) {
      unknownKinds.add(p.k);
      continue;
    }
    for (const c of list) addCollider(c, p, -1, RAM.has(p.k));
  }
  for (const w of WALLS) {
    if (!w.breakable) continue;
    const [ax, az] = w.pts[0],
      [bx, bz] = w.pts[1],
      len = Math.hypot(bx - ax, bz - az),
      thick = w.kind === "rock" ? 1.1 : w.kind === "stone" ? 0.65 : 0.5;
    const g = addGate({
      id: w.id,
      kind: "break",
      x: (ax + bx) / 2,
      z: (az + bz) / 2,
      nx: -(bz - az) / len,
      nz: (bx - ax) / len,
      w: len,
      hp: w.breakable.hp,
      persist: w.breakable.persist,
      reveals: w.breakable.reveals,
      mat: w.kind,
      open: false,
    });
    addCollider({ t: "seg", ax, az, bx, bz, thick, move: true, shot: true }, { x: 0, z: 0 }, g);
  }
  {
    const g = addGate({
      id: "vine",
      kind: "door",
      x: DOOR.x,
      z: DOOR.z,
      nx: Math.sin(DOOR.yaw),
      nz: Math.cos(DOOR.yaw),
      w: DOOR.w,
      locked: "vine_key",
      mat: "wood",
      open: false,
    });
    addCollider({ t: "box", x: 0, z: 0, w: DOOR.w + 0.4, d: 0.6, move: true, shot: true }, DOOR, g);
  }
  // per-cell index + nav raster
  const count = new Int32Array(GW * GH + 1);
  const span = (q: WCol, pad: number, f: (i: number, c: number, r: number) => void) => {
    const c0 = Math.max(0, Math.floor(q.x - q.r - pad - BOUNDS.minX)),
      c1 = Math.min(GW - 1, Math.floor(q.x + q.r + pad - BOUNDS.minX)),
      r0 = Math.max(0, Math.floor(q.z - q.r - pad - BOUNDS.minZ)),
      r1 = Math.min(GH - 1, Math.floor(q.z + q.r + pad - BOUNDS.minZ));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) f(r * GW + c, c, r);
  };
  const touches = (q: WCol, c: number, r: number) =>
    colDist(
      q,
      Math.max(c + BOUNDS.minX, Math.min(q.x, c + 1 + BOUNDS.minX)),
      Math.max(r + BOUNDS.minZ, Math.min(q.z, r + 1 + BOUNDS.minZ)),
    ) <= 0.05 || colDist(q, cx(c), cz(r)) <= 0.75;
  for (const q of cols)
    span(q, 0.1, (i, c, r) => {
      if (touches(q, c, r)) count[i + 1]++;
    });
  for (let i = 0; i < GW * GH; i++) count[i + 1] += count[i];
  navState.cellStart = count.slice();
  navState.cellItems = new Int32Array(count[GW * GH]);
  const fill = count.slice();
  cols.forEach((q, k) =>
    span(q, 0.1, (i, c, r) => {
      if (touches(q, c, r)) {
        navState.cellItems[fill[i]++] = k;
        if (q.flags & SHOT) shotAny[i] = 1;
      }
    }),
  );
  const mark = (q: WCol, i: number) => {
    if (q.gate >= 0) {
      if (gateOf[i] < 0) gateOf[i] = q.gate;
    } else navStatic[i] = 1;
  };
  for (const q of cols) {
    if (!(q.flags & MOVE) || q.whenOpen) continue; // open leaves push actors out but leave the nav grid alone
    span(q, PAD, (i, c, r) => {
      if (colDist(q, cx(c), cz(r)) < PAD) mark(q, i);
    });
    if (!q.circle) {
      // a thin wall on a cell boundary still has to be a closed line of cells
      const long = Math.max(q.hx, q.hz),
        ax = q.hz >= q.hx ? q.s : q.c,
        az = q.hz >= q.hx ? q.c : -q.s;
      for (let t = -long; t <= long; t += 0.35) {
        const i = ci(q.x + ax * t, q.z + az * t);
        if (i >= 0) mark(q, i);
      }
    }
    if (q.gate < 0) {
      // corners a diagonal step must not cut (posts, wall ends)
      const c0 = Math.floor(q.x - q.r - 0.4 - BOUNDS.minX),
        c1 = Math.ceil(q.x + q.r + 0.4 - BOUNDS.minX),
        r0 = Math.floor(q.z - q.r - 0.4 - BOUNDS.minZ),
        r1 = Math.ceil(q.z + q.r + 0.4 - BOUNDS.minZ);
      for (let r = Math.max(0, r0); r <= Math.min(GH, r1); r++)
        for (let c = Math.max(0, c0); c <= Math.min(GW, c1); c++)
          if (colDist(q, c + BOUNDS.minX, r + BOUNDS.minZ) < 0.35) cornerBlock[r * (GW + 1) + c] = 1;
    }
  }
  for (let i = 0; i < GW * GH; i++) if (navStatic[i]) gateOf[i] = -1;
}
/** the 1 u nav grid's passable cells over a box (tools/levelcheck.mjs: the lint's own flood, made visible) */
export function navPassable(x0: number, z0: number, x1: number, z1: number) {
  const out: number[] = [];
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) out.push(passable(ci(x + 0.5, z + 0.5)) ? 1 : 0);
  return out;
}
export const isWall = (x: number, z: number) => !walkable(x, z);
/** off the land, by the sea (swimming, 2026-11-16): a cell past a coast or river edge with no collider in it. Past
 *  the grid it is open water. Only swimmers use this (actors/swim.ts); enemies, animals and the bot keep to
 *  walkable() */
export function waterCell(x: number, z: number) {
  const i = ci(x, z);
  if (i < 0) return true;
  return cells[i] === WATER && !blockedAt(i, x, z, MOVE);
}
/** a closed breakable thing (wall section or boarded door) at or right next to a point */
export function wallAt(x: number, z: number): Gate | null {
  const i = ci(x, z);
  if (i < 0) return null;
  for (let k = navState.cellStart[i]; k < navState.cellStart[i + 1]; k++) {
    const q = cols[navState.cellItems[k]];
    if (q.gate >= 0) {
      const g = gates[q.gate];
      if (!g.open && g.hp !== undefined && colDist(q, x, z) <= 0.35) return g;
    }
  }
  return null;
}
/** a closed door (not the vine door) within reach of a point, for the interact prompt */
export function doorNear(x: number, z: number, reach = 1.7): Gate | null {
  let best: Gate | null = null,
    bd = reach;
  for (const g of gates) {
    if (g.kind !== "door" || g.id === "vine") continue;
    const d = Math.hypot(x - g.x, z - g.z);
    if (d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}
/** distance a shot travels before something that stops shots (len if clear). Low cover and open water don't stop it */
export function rayShot(x: number, z: number, dx: number, dz: number, len: number) {
  for (let s = 0.3; s < len; s += 0.2) {
    const px = x + dx * s,
      pz = z + dz * s,
      i = ci(px, pz);
    if (i < 0 || cells[i] === VOID) return s;
    if (shotAny[i] && blockedAt(i, px, pz, SHOT)) return s;
    if (navDyn[i]) for (const b of blockers) if (b.shots && Math.hypot(px - b.x, pz - b.z) < b.r) return s;
  }
  return len;
}
export const los = (ax: number, az: number, bx: number, bz: number) => {
  const d = Math.hypot(bx - ax, bz - az);
  return d < 0.01 || rayShot(ax, az, (bx - ax) / d, (bz - az) / d, d) >= d - 0.3;
};
/** raw data for debug overlays and the blockout dump */
export const debugGrid = () => ({
  cells,
  navStatic,
  navDyn,
  gateOf,
  cols,
  zoneOf,
  minX: BOUNDS.minX,
  minZ: BOUNDS.minZ,
});
