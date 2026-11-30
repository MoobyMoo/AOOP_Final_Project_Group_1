// Real-grid node-for-node equivalence test for world/grid-path.ts: keeps the pre-optimization A* implementation as the
// reference and asserts identical waypoints across hundreds of seeded pairs, doors, dynamic blockers and predicates.
import type { BuildingDef } from "../contracts";
import manifest from "../../../public/models/build/manifest.json";
import { mulberry32 } from "../loot/tables";
import { initGrid, resetRaidColliders, setGate } from "./grid";
import { block, unblock } from "./grid-block";
import { bodyPath, bodyWalk } from "./grid-body";
import { DC, DR, GH, GW, OPEN, cells, ci, cx, cz, gates, passable, walkable } from "./grid-core";
import { cornerBlock, isUnder, path, straightWalk } from "./grid-path";

/* jscpd:ignore-start */
// ---------------------------------------------------------------- Reference pre-optimization implementation
const refG = new Float32Array(GW * GH),
  refCame = new Int32Array(GW * GH),
  refStamp = new Uint32Array(GW * GH),
  refSettled = new Uint32Array(GW * GH);
let refGen = 0;

class RefHeap {
  k: number[] = [];
  v: number[] = [];
  push(key: number, val: number) {
    const k = this.k,
      v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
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
  pop() {
    const k = this.k,
      v = this.v,
      top = v[0],
      lk = k.pop()!,
      lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && k[c + 1] < k[c]) c++;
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
  get size() {
    return this.k.length;
  }
}

function refStraightWalk(ax: number, az: number, bx: number, bz: number, allow?: (x: number, z: number) => boolean) {
  const d = Math.hypot(bx - ax, bz - az),
    n = Math.max(1, Math.ceil(d / 0.25));
  for (let k = 1; k <= n; k++) {
    const t = k / n,
      x = ax + (bx - ax) * t,
      z = az + (bz - az) * t;
    if (!passable(ci(x, z)) || !walkable(x, z) || (allow && !allow(x, z))) return false;
  }
  return true;
}

function refPath(
  fx: number,
  fz: number,
  tx: number,
  tz: number,
  maxNodes = 60000,
  allow?: (x: number, z: number) => boolean,
): { x: number; z: number }[] {
  if (isUnder(fx) !== isUnder(tx)) return [];
  let g = ci(tx, tz);
  const s = ci(fx, fz);
  if (s < 0 || g < 0) return [];
  if (!passable(g)) {
    let best = -1,
      bd = 1e9;
    const gc0 = g % GW,
      gr0 = (g / GW) | 0;
    for (let dr = -3; dr <= 3; dr++)
      for (let dc = -3; dc <= 3; dc++) {
        const c = gc0 + dc,
          r = gr0 + dr;
        if (c < 0 || r < 0 || c >= GW || r >= GH) continue;
        const d = Math.hypot(cx(c) - tx, cz(r) - tz);
        if (d <= 3.2 && passable(r * GW + c) && d < bd) {
          bd = d;
          best = r * GW + c;
        }
      }
    if (best < 0) return [];
    g = best;
  }
  refGen++;
  const gc = g % GW,
    gr = (g / GW) | 0,
    H = (i: number) => {
      const dx = Math.abs((i % GW) - gc),
        dz = Math.abs(((i / GW) | 0) - gr);
      return dx + dz - 0.586 * Math.min(dx, dz);
    };
  const heap = new RefHeap();
  refStamp[s] = refGen;
  refG[s] = 0;
  refCame[s] = -1;
  heap.push(H(s), s);
  let n = 0,
    found = s === g;
  while (heap.size && n < maxNodes && !found) {
    const cur = heap.pop(),
      c = cur % GW,
      r = (cur / GW) | 0,
      gcur = refG[cur];
    if (refSettled[cur] === refGen) continue;
    refSettled[cur] = refGen;
    n++;
    for (let d = 0; d < 8; d++) {
      const dc = DC[d],
        dr = DR[d],
        nc = c + dc,
        nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= GW || nr >= GH) continue;
      const ni = nr * GW + nc;
      if (refSettled[ni] === refGen || !passable(ni) || (allow && !allow(cx(nc), cz(nr)))) continue;
      if (
        dc &&
        dr &&
        (!passable(r * GW + nc) ||
          !passable(nr * GW + c) ||
          cornerBlock[(r + (dr > 0 ? 1 : 0)) * (GW + 1) + c + (dc > 0 ? 1 : 0)])
      )
        continue;
      const ng = gcur + (dc && dr ? 1.414 : 1);
      if (refStamp[ni] !== refGen || ng < refG[ni]) {
        refStamp[ni] = refGen;
        refG[ni] = ng;
        refCame[ni] = cur;
        if (ni === g) {
          found = true;
          break;
        }
        heap.push(ng + H(ni), ni);
      }
    }
  }
  if (!found) return [];
  const out: { x: number; z: number }[] = [];
  for (let k = g; k !== s && k >= 0; k = refCame[k]) out.push({ x: cx(k % GW), z: cz((k / GW) | 0) });
  out.reverse();
  const simp: { x: number; z: number }[] = [];
  let a = { x: fx, z: fz };
  for (let k = 0; k < out.length; k++) {
    const nxt = out[k + 1];
    if (!nxt || !refStraightWalk(a.x, a.z, nxt.x, nxt.z, allow)) {
      simp.push(out[k]);
      a = out[k];
    }
  }
  return simp;
}
/* jscpd:ignore-end */

// ---------------------------------------------------------------- Test harness on the real map grid
const prefabs = manifest.groups.prefab.assets;
initGrid((placed) => JSON.parse(prefabs[placed.k.slice(9) as keyof typeof prefabs].def) as BuildingDef);

// The Foreman landed between the tree lines on the grotto hunt and stood in return for 117 seconds.
for (const start of [
  { x: -21.09, z: 51.63 },
  { x: -22.87, z: 51 },
]) {
  const radius = 0.972;
  const home = { x: 1, z: 48.5 };
  const route = bodyPath(start.x, start.z, home.x, home.z, 60000, radius);
  const end = route.at(-1);
  if (end?.x !== home.x || end.z !== home.z)
    throw new Error(`wide body could not return home from (${start.x}, ${start.z})`);
  let from = start;
  for (const to of route) {
    if (!bodyWalk(from.x, from.z, to.x, to.z, radius))
      throw new Error(`wide body could not clear the leg from (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
    from = to;
  }
}

const openSurface: { x: number; z: number }[] = [],
  blockedSurface: { x: number; z: number }[] = [],
  openUnder: { x: number; z: number }[] = [];
for (let r = 0; r < GH; r++) {
  for (let c = 0; c < GW; c++) {
    const idx = r * GW + c,
      x = cx(c),
      z = cz(r);
    if (passable(idx)) {
      if (isUnder(x)) openUnder.push({ x, z });
      else openSurface.push({ x, z });
    } else if (cells[idx] === OPEN && !isUnder(x)) {
      blockedSurface.push({ x, z });
    }
  }
}

const rng = mulberry32(20261121);
const pick = <T>(arr: T[]) => arr[Math.floor(rng() * arr.length)];
const jitter = (p: { x: number; z: number }) => ({ x: p.x + (rng() - 0.5) * 0.9, z: p.z + (rng() - 0.5) * 0.9 });

let checked = 0,
  foundCount = 0,
  emptyCount = 0;

function assertSame(
  label: string,
  fx: number,
  fz: number,
  tx: number,
  tz: number,
  maxNodes = 60000,
  allow?: (x: number, z: number) => boolean,
) {
  checked++;
  const swRef = refStraightWalk(fx, fz, tx, tz, allow),
    swNew = straightWalk(fx, fz, tx, tz, allow);
  if (swRef !== swNew) {
    throw new Error(`${label}: straightWalk mismatch (${swRef} vs ${swNew}) for (${fx},${fz}) -> (${tx},${tz})`);
  }
  const ref = refPath(fx, fz, tx, tz, maxNodes, allow),
    got = path(fx, fz, tx, tz, maxNodes, allow);
  if (ref.length !== got.length) {
    throw new Error(
      `${label}: path length mismatch (${ref.length} vs ${got.length}) for (${fx.toFixed(2)},${fz.toFixed(2)}) -> (${tx.toFixed(2)},${tz.toFixed(2)}) max=${maxNodes}`,
    );
  }
  for (let i = 0; i < ref.length; i++) {
    if (ref[i].x !== got[i].x || ref[i].z !== got[i].z) {
      throw new Error(
        `${label}: waypoint ${i} mismatch (${ref[i].x},${ref[i].z}) vs (${got[i].x},${got[i].z}) for (${fx.toFixed(2)},${fz.toFixed(2)}) -> (${tx.toFixed(2)},${tz.toFixed(2)})`,
      );
    }
  }
  if (ref.length) foundCount++;
  else emptyCount++;
}

// 1. Overworld open-to-open across varied node budgets
const budgets = [60000, 6000, 3000, 500];
for (let i = 0; i < 160; i++) {
  const a = jitter(pick(openSurface)),
    b = jitter(pick(openSurface));
  assertSame(`open#${i}`, a.x, a.z, b.x, b.z, budgets[i % budgets.length]);
}

// 2. Blocked goals and blocked starts (crates, walls, edges of closed rooms)
for (let i = 0; i < 80; i++) {
  const a = jitter(pick(i % 2 === 0 ? openSurface : blockedSurface)),
    b = jitter(pick(i % 3 === 0 ? openSurface : blockedSurface));
  assertSame(`blocked#${i}`, a.x, a.z, b.x, b.z, 6000);
}

// 3. Door-side probes (the exact fallback pattern in ai/enemy-nav.ts goTo, with all doors closed)
for (let i = 0; i < gates.length; i++) {
  const g = gates[i];
  const from = jitter(pick(openSurface));
  for (const side of [-1, 1]) {
    assertSame(`door-closed#${i}:${side}`, from.x, from.z, g.x + g.nx * side * 1.3, g.z + g.nz * side * 1.3, 6000);
  }
}

// 4. Custom `allow` predicates
for (let i = 0; i < 40; i++) {
  const a = jitter(pick(openSurface)),
    b = jitter(pick(openSurface));
  const cxCut = (a.x + b.x) * 0.5,
    czCut = (a.z + b.z) * 0.5;
  const allow = (x: number, z: number) => Math.hypot(x - cxCut, z - czCut) > 4;
  assertSame(`allow#${i}`, a.x, a.z, b.x, b.z, 6000, allow);
}

// 5. Open half the doors via setGate AND flip one directly to verify syncPassCache catches direct mutations
for (let i = 0; i < gates.length; i += 2) setGate(gates[i].id, true);
if (gates.length > 1) gates[1].open = !gates[1].open;
for (let i = 0; i < 60; i++) {
  const a = jitter(pick(openSurface)),
    b = jitter(pick(openSurface));
  assertSame(`doors-open#${i}`, a.x, a.z, b.x, b.z, 6000);
}

// 6. Dynamic blockers (block + unblock)
const added = [];
for (let i = 0; i < 10; i++) {
  const p = pick(openSurface);
  added.push(block(p.x, p.z, 1.2));
}
for (let i = 0; i < 40; i++) {
  const a = jitter(pick(openSurface)),
    b = jitter(pick(openSurface));
  assertSame(`dyn-blocked#${i}`, a.x, a.z, b.x, b.z, 6000);
}
for (const b of added) unblock(b);
for (let i = 0; i < 20; i++) {
  const a = jitter(pick(openSurface)),
    b = jitter(pick(openSurface));
  assertSame(`dyn-unblocked#${i}`, a.x, a.z, b.x, b.z, 6000);
}

// 7. Underground and cross-plane pairs
if (openUnder.length >= 2) {
  for (let i = 0; i < 30; i++) {
    const a = jitter(pick(openUnder)),
      b = jitter(pick(openUnder));
    assertSame(`under#${i}`, a.x, a.z, b.x, b.z, 6000);
  }
  for (let i = 0; i < 10; i++) {
    const a = jitter(pick(openSurface)),
      b = jitter(pick(openUnder));
    assertSame(`cross#${i}`, a.x, a.z, b.x, b.z, 6000);
  }
}

resetRaidColliders();
console.log(
  `Nav path equivalence: PASS (${checked} pairs: ${foundCount} routed, ${emptyCount} unreachable/same-cell, 100% node-for-node identical)`,
);
