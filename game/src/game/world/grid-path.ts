// Path planning on the nav grid: A* over the cells with corner rules (path), path length, and a straight walk
// test. Split from world/grid.ts (code-health C). Uses preallocated typed-array heap, cached passability and lazy
// connected-component pruning to keep per-search work allocation-free while returning node-for-node identical paths.
import { UNDER_X } from "./map/outline";
import { DC, DR, GH, GW, MOVE, blockedAt, ci, cx, cz, navState, passCache, syncPassCache } from "./grid-core";
import { clearance } from "./grid-collide";
import { NAV_PROF, navProfPath } from "./nav-prof";

export const cornerBlock = new Uint8Array((GW + 1) * (GH + 1));
export const isUnder = (x: number) => x > UNDER_X;

const GRID_N = GW * GH;
const CORNER_W = GW + 1;
const PROBE_AT = 128;
const PROBE_LIMIT = 2048;
const FULL_AT = 2048;

// ---------------------------------------------------------------- Reusable typed-array search workspaces
const gScore = new Float32Array(GRID_N),
  came = new Int32Array(GRID_N),
  stamp = new Uint32Array(GRID_N),
  settled = new Uint32Array(GRID_N),
  rawPath = new Int32Array(GRID_N);

// Reusable binary min-heap (Float64 keys preserve exact IEEE 754 tie-breaking with the original JS number[] heap)
let heapK = new Float64Array(8192),
  heapV = new Int32Array(8192),
  heapSize = 0;

function heapPush(key: number, val: number) {
  if (heapSize === heapK.length) {
    const nextK = new Float64Array(heapK.length * 2),
      nextV = new Int32Array(heapV.length * 2);
    nextK.set(heapK);
    nextV.set(heapV);
    heapK = nextK;
    heapV = nextV;
  }
  const k = heapK,
    v = heapV;
  let i = heapSize++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (k[p] <= key) break;
    k[i] = k[p];
    v[i] = v[p];
    i = p;
  }
  k[i] = key;
  v[i] = val;
}

function heapPop() {
  const k = heapK,
    v = heapV,
    top = v[0],
    n = --heapSize;
  if (n > 0) {
    const lk = k[n],
      lv = v[n];
    let i = 0;
    for (;;) {
      let c = (i << 1) + 1;
      if (c >= n) break;
      if (c + 1 < n && k[c + 1] < k[c]) c++;
      if (k[c] >= lk) break;
      k[i] = k[c];
      v[i] = v[c];
      i = c;
    }
    k[i] = lk;
    v[i] = lv;
  }
  return top;
}

function nextGen() {
  navState.gen = (navState.gen + 1) >>> 0;
  if (navState.gen === 0) {
    navState.gen = 1;
    stamp.fill(0);
    settled.fill(0);
  }
  return navState.gen;
}

// ---------------------------------------------------------------- Lazy connected-component cache (by navVer)
const compStamp = new Uint32Array(GRID_N),
  compId = new Int32Array(GRID_N),
  probeStamp = new Uint32Array(GRID_N),
  bfsQ = new Int32Array(GRID_N),
  startAdj = new Int32Array(8),
  probeAdj = new Int32Array(8);
let compVer = -1,
  compGen = 0,
  nextCompId = 0,
  probeGen = 0,
  startAdjCount = 0;

function diagBlocked(c: number, r: number, dc: number, dr: number, nc: number, nr: number, rowBase: number) {
  return (
    !passCache[rowBase + nc] ||
    !passCache[nr * GW + c] ||
    cornerBlock[(r + (dr > 0 ? 1 : 0)) * CORNER_W + c + (dc > 0 ? 1 : 0)] !== 0
  );
}

function stepNeighbor(c: number, r: number, rowBase: number, d: number) {
  const dc = DC[d],
    dr = DR[d],
    nc = c + dc,
    nr = r + dr;
  if (nc < 0 || nr < 0 || nc >= GW || nr >= GH) return -1;
  const ni = nr * GW + nc;
  if (!passCache[ni] || (d >= 4 && diagBlocked(c, r, dc, dr, nc, nr, rowBase))) return -1;
  return ni;
}

function fillAdj(cell: number, out: Int32Array) {
  const c = cell % GW,
    r = (cell / GW) | 0,
    rowBase = r * GW;
  let count = 0;
  for (let d = 0; d < 8; d++) {
    const ni = stepNeighbor(c, r, rowBase, d);
    if (ni >= 0) out[count++] = ni;
  }
  return count;
}

function syncCompVersion() {
  if (compVer === navState.navVer) return;
  compVer = navState.navVer;
  compGen = (compGen + 1) >>> 0;
  if (compGen === 0) {
    compGen = 1;
    compStamp.fill(0);
  }
  nextCompId = 0;
}

function collectStartAdj(s: number) {
  startAdjCount = fillAdj(s, startAdj);
  return startAdjCount;
}

/** O(1) check against already-discovered complete components for the current navVer */
function knownDisconnected(s: number, g: number): boolean {
  syncCompVersion();
  if (passCache[s]) {
    const sKnown = compStamp[s] === compGen,
      gKnown = compStamp[g] === compGen;
    if (sKnown && gKnown) return compId[s] !== compId[g];
    return sKnown || gKnown;
  }
  const count = collectStartAdj(s);
  if (count === 0) return true;
  if (compStamp[g] === compGen) {
    const gid = compId[g];
    for (let k = 0; k < count; k++) {
      const u = startAdj[k];
      if (compStamp[u] === compGen && compId[u] === gid) return false;
    }
    return true;
  }
  for (let k = 0; k < count; k++) if (compStamp[startAdj[k]] !== compGen) return false;
  return true;
}

/** BFS from a passable cell up to `limit` pops; stamps the entire component if exhausted.
 *  Returns 1 if any target was reached, -1 if component exhausted without hitting target, 0 if capped at `limit`. */
function probeComponent(start: number, target: number, matchStartAdj: boolean, limit: number): number {
  probeGen = (probeGen + 1) >>> 0;
  if (probeGen === 0) {
    probeGen = 1;
    probeStamp.fill(0);
  }
  const pg = probeGen;
  let head = 0,
    tail = 0,
    popped = 0;
  probeStamp[start] = pg;
  bfsQ[tail++] = start;
  while (head < tail) {
    if (popped >= limit) return 0;
    const cur = bfsQ[head++];
    popped++;
    if (matchStartAdj) {
      for (let k = 0; k < startAdjCount; k++) if (cur === startAdj[k]) return 1;
    } else if (cur === target) return 1;
    const deg = fillAdj(cur, probeAdj);
    for (let k = 0; k < deg; k++) {
      const ni = probeAdj[k];
      if (probeStamp[ni] === pg) continue;
      probeStamp[ni] = pg;
      bfsQ[tail++] = ni;
    }
  }
  const id = ++nextCompId;
  for (let i = 0; i < tail; i++) {
    const cell = bfsQ[i];
    compStamp[cell] = compGen;
    compId[cell] = id;
  }
  return -1;
}

function probeDisconnected(s: number, g: number, limit: number): boolean {
  const sPass = passCache[s] !== 0;
  if (!sPass) collectStartAdj(s);
  if (compStamp[g] !== compGen) {
    const res = probeComponent(g, s, !sPass, limit);
    if (res === -1) return true;
    if (res === 1) return false;
  }
  if (sPass && compStamp[s] !== compGen) {
    const res = probeComponent(s, g, false, limit);
    if (res === -1) return true;
  }
  return false;
}

type ClearLeg = (ax: number, az: number, bx: number, bz: number) => boolean;

/** shortest walkable route as waypoints (cell centres, string-pulled). Open doors are passable, closed ones are not */
export function path(
  fx: number,
  fz: number,
  tx: number,
  tz: number,
  maxNodes = 60000,
  allow?: (x: number, z: number) => boolean,
  clearLeg?: ClearLeg,
): { x: number; z: number }[] {
  const t0 = NAV_PROF ? performance.now() : 0;
  let blockedGoal = false;
  if (isUnder(fx) !== isUnder(tx)) {
    if (NAV_PROF) navProfPath(0, performance.now() - t0, false, true, false);
    return [];
  }
  let g = ci(tx, tz);
  const s = ci(fx, fz);
  if (s < 0 || g < 0) {
    if (NAV_PROF) navProfPath(0, performance.now() - t0, false, true, false);
    return [];
  }
  syncPassCache();
  if (!passCache[g] || (clearLeg && allow?.(cx(g % GW), cz((g / GW) | 0)) === false)) {
    blockedGoal = true;
    // a blocked goal (a crate, a tree): aim for the nearest open cell within 3 u
    let best = -1,
      bd = 1e9;
    const gc0 = g % GW,
      gr0 = (g / GW) | 0;
    for (let dr = -3; dr <= 3; dr++) {
      const r = gr0 + dr;
      if (r < 0 || r >= GH) continue;
      const rBase = r * GW,
        rz = cz(r) - tz;
      for (let dc = -3; dc <= 3; dc++) {
        const c = gc0 + dc;
        if (c < 0 || c >= GW) continue;
        const idx = rBase + c;
        if (!passCache[idx] || (clearLeg && allow?.(cx(c), cz(r)) === false)) continue;
        const d = Math.hypot(cx(c) - tx, rz);
        if (d <= 3.2 && d < bd) {
          bd = d;
          best = idx;
        }
      }
    }
    if (best < 0) {
      if (NAV_PROF) navProfPath(0, performance.now() - t0, blockedGoal, true, false);
      return [];
    }
    g = best;
  }
  if (s === g) {
    if (clearLeg && clearLeg(fx, fz, cx(g % GW), cz((g / GW) | 0))) return [{ x: cx(g % GW), z: cz((g / GW) | 0) }];
    if (NAV_PROF) navProfPath(0, performance.now() - t0, blockedGoal, false, false);
    return [];
  }
  if (!allow && knownDisconnected(s, g)) {
    if (NAV_PROF) navProfPath(0, performance.now() - t0, blockedGoal, true, false);
    return [];
  }
  const gen = nextGen();
  const gc = g % GW,
    gr = (g / GW) | 0;
  const sc = s % GW,
    sr = (s / GW) | 0,
    sdx = sc > gc ? sc - gc : gc - sc,
    sdz = sr > gr ? sr - gr : gr - sr;
  heapSize = 0;
  stamp[s] = gen;
  gScore[s] = 0;
  came[s] = -1;
  heapPush(sdx + sdz - 0.586 * (sdx < sdz ? sdx : sdz), s);
  let n = 0,
    found = false,
    probedShort = false,
    probedFull = false;
  while (heapSize && n < maxNodes && !found) {
    if (!allow) {
      if (!probedShort && n === PROBE_AT) {
        probedShort = true;
        if (probeDisconnected(s, g, PROBE_LIMIT)) break;
      } else if (!probedFull && n === FULL_AT) {
        probedFull = true;
        if (probeDisconnected(s, g, GRID_N)) break;
      }
    }
    const cur = heapPop();
    if (settled[cur] === gen) continue;
    settled[cur] = gen;
    n++;
    const c = cur % GW,
      r = (cur / GW) | 0,
      rowBase = r * GW,
      gcur = gScore[cur];
    for (let d = 0; d < 8; d++) {
      const ni = stepNeighbor(c, r, rowBase, d);
      if (ni < 0 || settled[ni] === gen) continue;
      const nc = c + DC[d],
        nr = r + DR[d];
      if (allow && !allow(cx(nc), cz(nr))) continue;
      if (clearLeg && !clearLeg(cur === s ? fx : cx(c), cur === s ? fz : cz(r), cx(nc), cz(nr))) continue;
      const ng = gcur + (d >= 4 ? 1.414 : 1);
      if (stamp[ni] !== gen || ng < gScore[ni]) {
        stamp[ni] = gen;
        gScore[ni] = ng;
        came[ni] = cur;
        if (ni === g) {
          found = true;
          break;
        }
        const dx = nc > gc ? nc - gc : gc - nc,
          dz = nr > gr ? nr - gr : gr - nr;
        heapPush(ng + (dx + dz - 0.586 * (dx < dz ? dx : dz)), ni);
      }
    }
  }
  if (!found) {
    if (!allow && heapSize === 0 && n < maxNodes && passCache[s] && compStamp[s] !== compGen) {
      probeComponent(s, -1, false, n + 1);
    }
    if (NAV_PROF) navProfPath(n, performance.now() - t0, blockedGoal, true, n >= maxNodes);
    return [];
  }
  let rawLen = 0;
  for (let k = g; k !== s && k >= 0; k = came[k]) rawPath[rawLen++] = k;
  const simp: { x: number; z: number }[] = [];
  let ax = fx,
    az = fz;
  for (let j = rawLen - 1; j >= 0; j--) {
    const cell = rawPath[j],
      px = cx(cell % GW),
      pz = cz((cell / GW) | 0);
    if (j === 0) {
      simp.push({ x: px, z: pz });
    } else {
      const nextCell = rawPath[j - 1],
        nx = cx(nextCell % GW),
        nz = cz((nextCell / GW) | 0);
      if (!(clearLeg ? clearLeg(ax, az, nx, nz) : straightWalk(ax, az, nx, nz, allow))) {
        simp.push({ x: px, z: pz });
        ax = px;
        az = pz;
      }
    }
  }
  if (NAV_PROF) navProfPath(n, performance.now() - t0, blockedGoal, false, false);
  return simp;
}
/** true if a straight walk from a to b stays on open nav cells and clear of every collider */
export function straightWalk(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  allow?: (x: number, z: number) => boolean,
) {
  syncPassCache();
  const d = Math.hypot(bx - ax, bz - az),
    n = Math.max(1, Math.ceil(d / 0.25));
  for (let k = 1; k <= n; k++) {
    const t = k / n,
      x = ax + (bx - ax) * t,
      z = az + (bz - az) * t,
      idx = ci(x, z);
    // passCache[idx] already guarantees idx >= 0, cells[idx] === OPEN and navDyn[idx] === 0
    if (idx < 0 || !passCache[idx] || blockedAt(idx, x, z, MOVE) || (allow && !allow(x, z))) return false;
  }
  return true;
}
/** Sample the whole leg against the same solid props, doors, crates and ground used by body collision. */
export function bodyWalk(ax: number, az: number, bx: number, bz: number, radius: number) {
  if (isUnder(ax) !== isUnder(bx)) return false;
  const dx = bx - ax,
    dz = bz - az;
  const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
  // A body pushed against two colliders can start slightly in contact. The first steps must ease it out.
  const contact = Math.max(radius - 0.06, clearance(ax, az, true, radius));
  for (let i = 1; i <= count; i++) {
    const x = ax + (dx * i) / count,
      z = az + (dz * i) / count;
    const needed = i <= 2 && i < count ? contact : radius;
    if (ci(x, z) < 0 || clearance(x, z, true, needed) < needed - 1e-6) return false;
  }
  return true;
}

/** Radius-aware navigation on the same grid, with room for the wide body's turns at cell centres. */
export function bodyPath(ax: number, az: number, bx: number, bz: number, nodes: number, radius: number) {
  const stand = radius + 0.08;
  const footprint = (x: number, z: number) => clearance(x, z, true, stand) >= stand;
  const leg: ClearLeg = (fx, fz, tx, tz) => bodyWalk(fx, fz, tx, tz, radius);
  const route = path(ax, az, bx, bz, nodes, footprint, leg);
  const end = route.at(-1);
  if (end && Math.hypot(end.x - bx, end.z - bz) > 0.15 && leg(end.x, end.z, bx, bz)) route.push({ x: bx, z: bz });
  return route;
}
export function pathLength(pts: { x: number; z: number }[], fx: number, fz: number) {
  let l = 0,
    x = fx,
    z = fz;
  for (const p of pts) {
    l += Math.hypot(p.x - x, p.z - z);
    x = p.x;
    z = p.z;
  }
  return l;
}
