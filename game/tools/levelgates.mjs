/* eslint-disable max-lines -- standalone Playwright level gates check script */
// The gates tools/levelcheck.mjs runs, one function each (it passes the shared context: the page, the level data, the
// geometry helpers and gate()). Thresholds come from the build's own ledger (world/map/level.ts LEVEL_GATES).
import { writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

let C;
/** which open places (shore, compounds, swamp) each node stands in */
function inPoly(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** u from a point to a polygon's outline */
const edgeU = (pts, x, z) => Math.min(...pts.map((q, i) => C.segDist([x, z], q, pts[(i + 1) % pts.length])));
/** open places that touch (their aprons meet) are one place: the yard outside the plantation's gate, say */
function placeGroups() {
  const ps = C.D.places;
  const root = ps.map((_, i) => i);
  const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const near = ps[i].pts.some(
        ([x, z]) => inPoly(ps[j].pts, x, z) || edgeU(ps[j].pts, x, z) < ps[i].apron + ps[j].apron + 1,
      );
      if (near) root[find(i)] = find(j);
    }
  }
  return ps.map((_, i) => `place${find(i)}`);
}
function placeOf(n) {
  const [x, z] = C.D.nodes[n];
  const groups = placeGroups();
  return [
    ...new Set(
      C.D.places
        .map((p, i) => (inPoly(p.pts, x, z) || edgeU(p.pts, x, z) < p.apron + 4 ? groups[i] : null))
        .filter(Boolean),
    ),
  ];
}
/** pairs of nodes joined by standing in the same open place */
function placeLinks(skip = []) {
  const by = {};
  for (const n of Object.keys(C.D.nodes))
    if (!C.D.locked.includes(n)) for (const p of placeOf(n)) if (!skip.includes(p)) (by[p] ??= []).push(n);
  const out = [];
  for (const ns of Object.values(by))
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) out.push([ns[i], ns[j]]);
  return out;
}
const G = () => C.D.gates;
const walkS = (u) => u / G().walk;

// ---------------------------------------------------------------- findings §5 gates 1-14
async function gate1Population() {
  const s = C.D.sockets;
  const expected = s.reduce((a, q) => a + q.presence, 0);
  const fixed = C.D.crates.filter((c) => c.fixed).length;
  const src = readFileSync(new URL("../src/game/loot/sockets.ts", import.meta.url), "utf8");
  const stale = /61 sockets|about 43/.test(src);
  C.gate(
    "G1",
    "published population",
    !stale,
    `${s.length} typed sockets, ${expected.toFixed(2)} expected per raid, ` +
      `${fixed} fixed generic; sockets.ts comment ${stale ? "STALE" : "current"}`,
  );
}
async function gate2Exits() {
  const fails = [];
  for (const st of C.STATES) {
    await C.setState(st);
    for (const e of C.D.entries) {
      const hatch = await C.path([e.x, e.z], [C.D.poi.hatch.x, C.D.poi.hatch.z]);
      const boat = st.oar ? await C.path([e.x, e.z], [C.D.poi.coveBoat.x, C.D.poi.coveBoat.z]) : { len: -1 };
      if (hatch.len < 0 && boat.len < 0) fails.push(`${e.id} (${C.stateName(st)})`);
    }
  }
  C.gate(
    "G2",
    "every entry reaches a legal exit in every lock state",
    !fails.length,
    `${C.D.entries.length * C.STATES.length - fails.length}/${C.D.entries.length * C.STATES.length}`,
    fails,
  );
}
/** a second grid route that keeps 3 u off the first, except near both ends (shared final segments are allowed) */
async function secondRoute(a, b) {
  const first = await C.path(a, b);
  if (first.len < 0) return { first: -1, second: -1 };
  const avoid = first.pts
    .filter((p) => C.dist([p.x, p.z], a) > 16 && C.dist([p.x, p.z], b) > 16)
    .map((p) => [p.x, p.z, 3]);
  const second = await C.path(a, b, avoid);
  return { first: Math.round(first.len), second: Math.round(second.len) };
}
async function gate3Alternatives() {
  const rows = [];
  let minGraph = 99;
  let ranks = [];
  for (const st of C.STATES) {
    const adj = C.graph(st, placeLinks());
    ranks.push(C.cycleRank(C.graph(st)));
    for (const e of C.D.entries) {
      const exits = ["hatch", ...(st.oar ? ["cove-boat"] : [])];
      const best = Math.max(...exits.map((x) => C.disjoint(adj, C.nearestNode([e.x, e.z]), x)));
      minGraph = Math.min(minGraph, best);
      if (best < 2) rows.push(`graph: ${e.id} has ${best} (${C.stateName(st)})`);
    }
  }
  await C.setState({ palisade: false, "bow-hatch": false });
  for (const e of C.D.entries.filter((q) => q.group !== "beach")) {
    const r = await secondRoute([e.x, e.z], [C.D.poi.hatch.x, C.D.poi.hatch.z]);
    if (r.second < 0) rows.push(`grid: ${e.id} has no second route to the hatch (first ${r.first} u)`);
  }
  for (const p of C.D.pois.filter((q) => q.tier === 1 && q.enemies.length)) {
    const r = await secondRoute([p.x, p.z], [C.D.poi.hatch.x, C.D.poi.hatch.z]);
    if (r.second < 0) rows.push(`grid: ${p.name} has one escape approach`);
  }
  const pass = !rows.length && Math.min(...ranks) >= 2;
  C.gate(
    "G3",
    "two independent ways out per spawn and contested place; 2+ loops",
    pass,
    `graph min ${minGraph} edge-disjoint routes; cycle rank ${Math.min(...ranks)}-${Math.max(...ranks)} by lock state`,
    rows,
  );
}
async function gate4Spacing() {
  const t1 = C.D.pois.filter((p) => p.tier === 1);
  const nn = t1.map((p) => Math.min(...t1.filter((q) => q !== p).map((q) => C.dist([p.x, p.z], [q.x, q.z]))));
  const med = walkS(C.median(nn));
  const min = walkS(Math.min(...nn));
  const [lo, hi] = G().spacingS;
  C.gate(
    "G4",
    "principal places 8-16 s apart (median), none under 6 s",
    med >= lo && med <= hi && min >= G().minPrincipalS,
    `median ${med.toFixed(2)} s, closest ${min.toFixed(2)} s over ${t1.length} places`,
  );
}
function isolatedIds(thr) {
  const s = C.D.sockets;
  return s.filter((a) => s.every((b) => a === b || C.dist([a.x, a.z], [b.x, b.z]) > thr)).map((q) => q.id);
}
async function gate5Clustering() {
  const s = C.D.sockets.filter((q) => q.x < 120);
  const iso = isolatedIds(G().isolatedU).filter((id) => s.some((q) => q.id === id));
  const share = iso.length / s.length;
  const unexplained = iso.filter((id) => !C.D.isolatedWhy[id]);
  const [lo, hi] = G().isolatedShare;
  C.gate(
    "G5",
    "clusters plus isolated discoveries (7.67 u)",
    share >= lo && share <= hi && !unexplained.length,
    `${iso.length}/${s.length} = ${(share * 100).toFixed(1)}% isolated; unexplained: ` +
      `${unexplained.join(", ") || "none"}`,
  );
}
async function gate6Breadcrumbs() {
  const roads = C.demoRoads().filter((r) => r.cls !== "trail");
  const len = roads.reduce((a, r) => a + C.polyLen(r.pts), 0);
  const near = C.D.sockets.filter((s) => roads.some((r) => C.polyDist([s.x, s.z], r.pts) <= G().isolatedU)).length;
  const per = (100 * near) / len;
  const [lo, hi] = G().breadcrumbsPer100;
  C.gate(
    "G6",
    "breadcrumbs 4-8 per 100 u of road",
    per >= lo && per <= hi,
    `${near} sockets within 7.67 u of ${len.toFixed(0)} u of road = ${per.toFixed(2)}/100 u, ` +
      `${(near / (len / G().walk / 60)).toFixed(1)}/min`,
  );
}
async function gate7Detours() {
  const main = C.demoRoads().filter((r) => ["main", "path", "board"].includes(r.cls));
  const off = C.D.sockets.filter(
    (s) => C.D.discoveries.includes(s.id) && main.every((r) => C.polyDist([s.x, s.z], r.pts) > 4),
  );
  const sector = (x) => (x < -35 ? "west" : x < 25 ? "centre" : "east");
  const sectors = new Set(off.map((s) => sector(s.x)));
  const share = off.length / C.D.sockets.filter((s) => s.x < 120).length;
  const ok = share >= 0.03 && share <= 0.08 && sectors.size === 3 && off.length === C.D.discoveries.length;
  C.gate(
    "G7",
    "off-route rewards 3-8%, one in each sector",
    ok,
    `${off.length} off-route (${(share * 100).toFixed(1)}%): ${off.map((s) => s.id).join(", ")}; sectors ` +
      `${[...sectors].join(", ")}`,
  );
}
const KIND = { lunchbox: "food", toolbox: "parts", medcabinet: "medical" };
async function gate8Composition() {
  const rows = [];
  for (const p of C.D.pois.filter((q) => q.tier === 1)) {
    const types = new Set(
      C.D.sockets.filter((s) => C.dist([s.x, s.z], [p.x, p.z]) < 20).map((s) => KIND[s.type] ?? s.type),
    );
    const groups = new Set(
      C.D.encounters.filter((e) => e.points.some((q) => C.dist(q, [p.x, p.z]) < 22)).map((e) => e.id),
    );
    const landmark = C.D.landmarks.some((l) => l.poi === p.id);
    const enemiesOk = p.enemies.length ? p.enemies.every((g) => groups.has(g)) : true;
    if ((types.size < 3 && !p.spawn) || !enemiesOk || !landmark) {
      rows.push(`${p.name}: ${types.size} supply types [${[...types]}], groups [${[...groups]}], landmark ${landmark}`);
    }
  }
  C.gate(
    "G8",
    "every principal place: 3+ supply types, its enemies (or none), a landmark",
    !rows.length,
    rows.length ? `${rows.length} short` : "all nine",
    rows,
  );
}
/** every interior socket has a standing spot within 2.5 u that the hero-radius flood reached (every gate open) */
async function gate9Interiors() {
  const F = C.F;
  const ins = C.D.sockets.filter((s) => s.in && s.x < 120);
  const bad = ins
    .filter((s) => {
      for (let dz = -2.5; dz <= 2.5; dz += F.cell) {
        for (let dx = -2.5; dx <= 2.5; dx += F.cell) {
          if (Math.hypot(dx, dz) > 2.5) continue;
          const c = Math.floor((s.x + dx - F.x0) / F.cell);
          const r = Math.floor((s.z + dz - F.z0) / F.cell);
          if (reached[r * F.w + c]) return false;
        }
      }
      return true;
    })
    .map((s) => s.id);
  C.gate(
    "G9",
    "every interior socket has a walkable approach (hero radius, doors open)",
    !bad.length,
    `${ins.length - bad.length}/${ins.length}`,
    bad,
  );
}
async function gate10HighValue() {
  const need = C.D.sockets.filter((s) => s.type === "safe" || s.type === "weapon").map((s) => s.id);
  need.push("key");
  const listed = new Set(C.D.highValue.map((h) => h.id));
  const missing = need.filter((id) => !listed.has(id));
  C.gate(
    "G10",
    "every high-value reward has a stated cost",
    !missing.length,
    `${need.length - missing.length}/${need.length}`,
    missing,
  );
}
async function gate11Boss() {
  const b = C.D.boss;
  const ring = [[b.x, b.z, 22]];
  const fork = C.D.nodes.fork;
  const west = await C.path(fork, C.D.nodes["w-gate"], ring);
  const east = await C.path(fork, C.D.nodes["e-gate"], ring);
  const retreat = await C.path([b.x, b.z], [b.retreat.x, b.retreat.z]);
  const out = C.dist([b.x, b.z], [b.retreat.x, b.retreat.z]);
  const pass = west.len > 0 && east.len > 0 && retreat.len > 0 && out > b.radius;
  C.gate(
    "G11",
    "the boss is a choice: two bypasses outside his sight, a retreat out of his yard",
    pass,
    `west bypass ${Math.round(west.len)} u, east ${Math.round(east.len)} u, retreat ` +
      `${Math.round(retreat.len)} u to ${out.toFixed(1)} u out`,
  );
}
/** stand the hero at a point and let the camera settle */
async function standAt(x, z) {
  await C.page.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
  await C.page.waitForTimeout(1300);
}
/** walk from an approach point toward a landmark until it is on screen and unblocked: how far out it first shows */
async function firstSeen(l, a) {
  const gy = await C.L("groundHeight", l.x, l.z);
  const y = l.piece === "ship" ? 5 : gy + Math.max(1.5, l.height * 0.8);
  const total = C.dist(a, [l.x, l.z]);
  for (let d = total; d > 3; d -= 2) {
    const t = 1 - d / total;
    const p = [a[0] + (l.x - a[0]) * t, a[1] + (l.z - a[1]) * t];
    await standAt(p[0], p[1]);
    for (const k of [1, 0.8, 0.6, 0.4, 0.25]) {
      const s = await C.L("sees", l.x, l.piece === "ship" ? y : gy + Math.max(1.5, l.height * k), l.z);
      if (s.onScreen && s.clear) return { d, s };
    }
  }
  return { d: 0, s: null };
}
/** the ledger's landmarks that are placed world pieces (the ship, the smokes and the zip tower are not): each must
 *  stand within PLACED_U of its ledger point. A piece the road clearing drops (map/build.ts clearRoads) or a site
 *  that drifts from the ledger is otherwise invisible to the sight test, which looks at the ledger point */
const PLACED_PIECES = new Set(["sos_mast", "lighthouse", "beacon_tower", "water_tower", "ferry", "watchtower"]);
const PLACED_U = 1.5;
async function gate12Landmarks() {
  const rows = [];
  let ok = 0;
  let n = 0;
  const objects = await C.L("objects");
  for (const l of C.D.landmarks) {
    if (PLACED_PIECES.has(l.piece)) {
      n++;
      const at = objects.filter((o) => o[2] === l.piece).map((o) => C.dist([o[0], o[1]], [l.x, l.z]));
      const d = at.length ? Math.min(...at) : Infinity;
      if (d <= PLACED_U) ok++;
      rows.push(
        `${l.id}: ${l.piece} ${Number.isFinite(d) ? `stands ${d.toFixed(2)} u from its ledger point` : "is not placed"}`,
      );
    }
    for (const a of l.approaches) {
      n++;
      const r = await firstSeen(l, a);
      if (r.d >= G().landmarkSeenU) ok++;
      rows.push(
        `${l.id} (${l.height} u) approaching from (${a}): first in view ${r.d ? r.d.toFixed(0) + " u out" : "never"}`,
      );
    }
  }
  C.gate(
    "G12",
    `every landmark placed at its ledger point and in view at the gameplay camera from ${G().landmarkSeenU} u+ on both approaches`,
    ok === n,
    `${ok}/${n}`,
    rows,
  );
}
/** a route's walked polyline: grid paths between its nodes ("*node" crosses a compound) */
async function routeLine(nodes) {
  const pts = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = C.D.nodes[nodes[i].replace("*", "")];
    const b = C.D.nodes[nodes[i + 1].replace("*", "")];
    const p = await C.path(a, b);
    if (p.len < 0) return null;
    pts.push(a, ...p.pts.map((q) => [q.x, q.z]));
  }
  return pts;
}
function quietRun(line, live) {
  const g = G();
  const steps = [];
  for (let i = 0; i < line.length - 1; i++) {
    const n = Math.max(1, Math.round(C.dist(line[i], line[i + 1])));
    for (let k = 0; k < n; k++)
      steps.push([
        line[i][0] + ((line[i + 1][0] - line[i][0]) * k) / n,
        line[i][1] + ((line[i + 1][1] - line[i][1]) * k) / n,
      ]);
  }
  let best = 0;
  let cur = 0;
  steps.forEach((p, i) => {
    const quiet = live.every((q) => C.dist(p, q) > g.envelopeU) && C.dist(p, [C.D.boss.x, C.D.boss.z]) > 22;
    const inside = i >= g.padU && i < steps.length - g.padU;
    cur = quiet && inside ? cur + 1 : 0;
    best = Math.max(best, cur);
  });
  return { best, len: steps.length };
}
async function gate13Quiet() {
  await C.setState({ palisade: false, "bow-hatch": true });
  const rows = [];
  let pass = true;
  for (const [id, nodes] of Object.entries(C.D.routes)) {
    const line = await routeLine(nodes);
    if (!line) {
      rows.push(`${id}: no walkable route`);
      pass = false;
      continue;
    }
    const runs = [];
    for (let s = 0; s < G().seeds; s++)
      runs.push(quietRun(line, await C.L("roll", 4242 + s, line[0][0], line[0][1])).best);
    const okSeeds = runs.filter((u) => walkS(u) >= G().quietS).length;
    if (okSeeds < G().seeds) pass = false;
    rows.push(
      `${id}: ${walkS(quietRun(line, []).len).toFixed(0)} s walk; longest quiet min ` +
        `${walkS(Math.min(...runs)).toFixed(1)} s, ` +
        `median ${walkS(C.median(runs)).toFixed(1)} s; ${okSeeds}/${G().seeds} seeds with ${G().quietS} s+`,
    );
  }
  C.gate(
    "G13",
    "every route has a 5 s+ quiet stretch in all 20 seeds",
    pass,
    `${Object.keys(C.D.routes).length} routes`,
    rows,
  );
}
async function gate14DeadEnds() {
  const deg = {};
  for (const e of C.D.edges) {
    deg[e.a] = (deg[e.a] ?? 0) + 1;
    deg[e.b] = (deg[e.b] ?? 0) + 1;
  }
  // a spur into a compound ends in the compound, not at a dead end; the beach's spurs still count as leaves
  const shore = placeGroups()[C.D.places.findIndex((p) => p.id === "shore")];
  for (const [a, b] of placeLinks([shore])) {
    deg[a] = (deg[a] ?? 0) + 1;
    deg[b] = (deg[b] ?? 0) + 1;
  }
  for (const n of ["camp-gate", "back-gate"]) deg[n] = (deg[n] ?? 0) + 1;
  const leaves = Object.keys(deg).filter((n) => deg[n] === 1);
  const ledger = new Map(C.D.deadEnds.map((d) => [d.node, d]));
  const ids = new Set(C.D.sockets.map((s) => s.id));
  const bad = leaves.filter((n) => {
    const d = ledger.get(n);
    if (!d) return true;
    return d.kind === "payoff" && !d.pays.includes(":") && !ids.has(d.pays);
  });
  C.gate(
    "G14",
    "every dead end pays (payoff, transition or exit)",
    !bad.length,
    `${leaves.length - bad.length}/${leaves.length} leaves`,
    bad,
  );
}

// ---------------------------------------------------------------- the owner's forest gates
let walk = null;
let reached = null;
/** the walk mask over the forest raster's frame at the hero's radius, every gate open */
async function walkMaskAllOpen() {
  if (walk) return walk;
  const gates = await C.L("gates");
  for (const g of gates) await C.L("setGate", g.id, true);
  const F = C.F;
  walk = await C.L("walkMask", F.x0, F.z0, F.x0 + F.w * F.cell, F.z0 + F.h * F.cell, F.cell, C.HERO_R);
  for (const g of gates) await C.L("setGate", g.id, g.open);
  return walk;
}
/** cells reachable from every entry: 8-connected, a diagonal step only when both its sides are open too */
function flood(m) {
  const seen = new Uint8Array(m.w * m.h);
  const q = [];
  const idx = (x, z) => Math.floor((z - m.z0) / m.cell) * m.w + Math.floor((x - m.x0) / m.cell);
  for (const e of C.D.entries) {
    const i = idx(e.x, e.z);
    if (m.mask[i]) {
      seen[i] = 1;
      q.push(i);
    }
  }
  for (let h = 0; h < q.length; h++) {
    const k = q[h];
    const c = k % m.w;
    const r = (k - c) / m.w;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= m.w || nr >= m.h || (!dc && !dr)) continue;
        const n = nr * m.w + nc;
        if (seen[n] || !m.mask[n]) continue;
        if (dc && dr && !(m.mask[r * m.w + nc] && m.mask[nr * m.w + c])) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
  }
  return seen;
}
/** u from each cell to the nearest designed-open cell (a chamfer pass) */
function openDistance(F) {
  const d = new Float32Array(F.w * F.h).fill(1e9);
  for (let i = 0; i < d.length; i++) if (F.open[i]) d[i] = 0;
  const pass = (r0, r1, dr, c0, c1, dc) => {
    for (let r = r0; r !== r1; r += dr) {
      for (let c = c0; c !== c1; c += dc) {
        const k = r * F.w + c;
        for (const [ddr, ddc, w] of [
          [-dr, 0, 1],
          [0, -dc, 1],
          [-dr, -dc, 1.414],
          [-dr, dc, 1.414],
        ]) {
          const rr = r + ddr;
          const cc = c + ddc;
          if (rr < 0 || cc < 0 || rr >= F.h || cc >= F.w) continue;
          d[k] = Math.min(d[k], d[rr * F.w + cc] + w);
        }
      }
    }
  };
  pass(0, F.h, 1, 0, F.w, 1);
  pass(F.h - 1, -1, -1, F.w - 1, -1, -1);
  for (let i = 0; i < d.length; i++) d[i] *= F.cell;
  return d;
}
/** the heat map: forest dark, designed open grey, reached green, reached-but-designed-blocked red by depth */
function heatMap(F, seen, od, leaks) {
  const px = [];
  for (let r = 0; r < F.h; r++) {
    for (let c = 0; c < F.w; c++) {
      const k = r * F.w + c;
      let col = F.open[k] ? [196, 196, 186] : [38, 70, 40];
      if (seen[k]) col = od[k] > 0 ? [255, Math.max(0, 200 - od[k] * 80), 40] : [120, 205, 110];
      if (seen[k] && od[k] > C.LEAK_U) col = [230, 20, 20];
      px.push(...col);
    }
  }
  const head = Buffer.from(`P6 ${F.w} ${F.h} 255\n`);
  const ppm = `${C.out}/leak_heatmap.ppm`;
  writeFileSync(ppm, Buffer.concat([head, Buffer.from(px)]));
  const marks = leaks
    .slice(0, 200)
    .map(
      ([x, z]) =>
        `<circle cx="${((x - F.x0) / F.cell).toFixed(1)}" cy="${((z - F.z0) / F.cell).toFixed(1)}" r="6" ` +
        `fill="none" stroke="#ff0" stroke-width="2"/>`,
    );
  spawnSync("magick", [ppm, `${C.out}/leak_heatmap_base.png`]);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${F.w} ` +
    `${F.h}" width="${F.w * 2}" height="${F.h * 2}">` +
    `<image href="leak_heatmap_base.png" width="${F.w}" height="${F.h}" ` +
    `style="image-rendering:pixelated"/>${marks.join("")}</svg>`;
  writeFileSync(`${C.out}/leak_heatmap.svg`, svg);
}
async function gateLeak() {
  const F = C.F;
  const m = await walkMaskAllOpen();
  reached = flood(m);
  const od = openDistance(F);
  const leaks = [];
  for (let k = 0; k < reached.length; k++) {
    if (!reached[k]) continue;
    const x = F.x0 + ((k % F.w) + 0.5) * F.cell;
    const z = F.z0 + (Math.floor(k / F.w) + 0.5) * F.cell;
    const past = !C.inSlice(x, z) && !C.inSlice(x - 1.5, z) && !C.inSlice(x, z + 1.5) && !C.inSlice(x + 1.5, z);
    if (od[k] > C.LEAK_U || past) leaks.push([+x.toFixed(1), +z.toFixed(1), +od[k].toFixed(1)]);
  }
  heatMap(F, reached, od, leaks);
  const n = reached.reduce((a, v) => a + v, 0);
  C.gate(
    "L1",
    "blocked is blocked: nothing reachable outside the designed open ground",
    !leaks.length,
    `${n} cells reached at r ${C.HERO_R}; ${leaks.length} leak cells (deepest ` +
      `${Math.max(0, ...leaks.map((l) => l[2]))} u)`,
    leaks.slice(0, 60),
  );
}
/** our grid, measured by the same script that measured Ground Zero (tools/navmetrics.py) */
async function gateMovementSpace() {
  const F = C.F;
  const m = await walkMaskAllOpen();
  const play = [];
  const inland = [];
  const roads = [];
  const shore = C.D.places.find((p) => p.id === "shore").pts;
  const main = C.demoRoads().filter((r) => r.cls === "main");
  for (let k = 0; k < m.mask.length; k++) {
    const x = F.x0 + ((k % F.w) + 0.5) * F.cell;
    const z = F.z0 + (Math.floor(k / F.w) + 0.5) * F.cell;
    const inPlay = C.inSlice(x, z) && C.islandCells[k];
    play.push(inPlay ? 1 : 0);
    inland.push(inPlay && !inPoly(shore, x, z) ? 1 : 0);
    // Ground Zero's road width is measured between forest masses: our roads inside the beach and the compounds don't
    // count
    const between = !C.D.places.some((p) => inPoly(p.pts, x, z));
    roads.push(between && main.some((r) => C.polyDist([x, z], r.pts) < 6) ? 1 : 0);
  }
  const grid = {
    w: F.w,
    h: F.h,
    cell: F.cell,
    x0: F.x0,
    z0: F.z0,
    walk: m.mask,
    play,
    inland,
    roads,
    erode: C.HERO_R,
    pois: C.D.pois.filter((p) => p.tier === 1).map((p) => [p.x, p.z]),
  };
  writeFileSync(`${C.out}/ours-grid.json`, JSON.stringify(grid));
  spawnSync("python3", ["tools/navgrid_npz.py", `${C.out}/ours-grid.json`, `${C.out}/ours-grid.npz`]);
  const metrics = (key) => {
    const run = spawnSync("python3", ["tools/navmetrics.py", `${C.out}/ours-grid.npz`, "--play-key", key], {
      encoding: "utf8",
      maxBuffer: 1 << 26,
    });
    if (run.status !== 0) throw new Error(`navmetrics failed: ${run.stderr.slice(0, 300)}`);
    writeFileSync(`${C.out}/navmetrics-${key}.json`, run.stdout);
    // a pair joined only by a diagonal corner has no path (navmetrics writes Infinity): count it as unroutable
    return JSON.parse(run.stdout.replace(/-?\bInfinity\b/g, "1e9"));
  };
  const nm = metrics("play");
  // the path ratio is measured inland: the beach is an open coast by design, and Ground Zero has no coast
  const inlandNm = metrics("inland");
  const g = G();
  const add = nm.coarse.corridor_width_m.physical_width_add_m;
  const share = nm.fine.walkable.walkable_share;
  const masses = Object.entries(nm.blocked_masses).find(([k]) => k.startsWith("share_in_masses_gt"))?.[1] ?? 0;
  // the same method as Ground Zero's headline figures (FOREST_FINDINGS.md section 3: coarse view, cells_thickness)
  const road = nm.coarse.corridor_width_m.cells_thickness.road?.p50 + add;
  const trail = nm.coarse.corridor_width_m.cells_thickness.trail?.p50 + add;
  const ratio = inlandNm.coarse.path_ratio.ratio_path_over_octile;
  const inBand = (v, [lo, hi]) => v >= lo && v <= hi;
  C.gate(
    "F1",
    "walkable share of the play area (Ground Zero 56.6-64.6%)",
    inBand(share, g.walkableShare),
    `${(share * 100).toFixed(1)}% (target ${g.walkableShare.map((v) => Math.round(v * 100)).join("-")}%)`,
  );
  C.gate(
    "F1b",
    "blocked ground lies in big masses, not scatter (Ground Zero 82-85% in masses over 200 m²)",
    inBand(masses, g.bigMassShare),
    `${(masses * 100).toFixed(1)}% (Ground Zero band ${g.bigMassShare.map((v) => Math.round(v * 100)).join("-")}%)`,
    undefined,
    true,
  );
  C.gate(
    "F2",
    "corridor widths wall to wall through the forest (Ground Zero roads 15.5 m, trails 5.1 m, IQR 3.1-7.1)",
    inBand(road, g.roadWidthM) && inBand(trail, g.trailWidthM),
    `roads median ${road.toFixed(1)} m (target ${g.roadWidthM.join("-")}), trails median ` +
      `${trail.toFixed(1)} m (target ${g.trailWidthM.join("-")})`,
  );
  C.gate(
    "F4",
    "the forest makes you route inland (path over straight line; Ground Zero median 1.55-1.72)",
    inBand(ratio.p50, g.pathRatioMedian) && ratio.p90 <= g.pathRatioP90,
    `median ${ratio.p50}, p90 ${ratio.p90} (Ground Zero ${g.pathRatioMedian.join("-")} over its whole map; ` +
      `1.53 at our ` +
      `pair distances, research/duckov-re/FOREST_FINDINGS.md)`,
    undefined,
    true,
  );
}
/** walkable width across a road at a point: cast both ways until the hero no longer fits */
async function widthAt(p, dir) {
  return C.page.evaluate(
    ([px, pz, dx, dz]) => {
      const g = window.__g;
      const cast = (s) => {
        let d = 0;
        while (
          d < 14 &&
          g.walkable(px - dz * s * d, pz + dx * s * d) &&
          g.clearance(px - dz * s * d, pz + dx * s * d, false) > 0.05
        )
          d += 0.25;
        return d;
      };
      return cast(1) + cast(-1);
    },
    [p[0], p[1], dir[0], dir[1]],
  );
}
async function gateCorridors() {
  const by = {};
  const narrow = [];
  for (const r of C.demoRoads().filter((q) => q.cls !== "board")) {
    const len = C.polyLen(r.pts);
    for (let d = 3; d < len - 3; d += 3) {
      const p = C.along(r.pts, d);
      const q = C.along(r.pts, d + 0.5);
      const l = C.dist(p, q) || 1;
      const w = await widthAt(p, [(q[0] - p[0]) / l, (q[1] - p[1]) / l]);
      (by[r.cls] ??= []).push(w);
      if (w < r.w - 0.3) narrow.push(`${r.id} at (${p[0].toFixed(1)}, ${p[1].toFixed(1)}): ${w.toFixed(2)} u < ${r.w}`);
    }
  }
  const rows = Object.entries(by).map(
    ([k, ws]) =>
      `${k}: p10 ${C.pct(ws, 0.1).toFixed(1)}, median ${C.median(ws).toFixed(1)}, p90 ` +
      `${C.pct(ws, 0.9).toFixed(1)} u (n ${ws.length})`,
  );
  C.gate(
    "N2",
    "open is open: no collider pokes into a painted road at its width",
    !narrow.length,
    rows.join("; "),
    narrow.slice(0, 40),
  );
}
/** the branches of a node: each edge's point `d` u out */
function branches(node, d) {
  return C.D.edges
    .filter((e) => e.a === node || e.b === node)
    .map((e) => ({ id: e.id, at: C.along(C.edgePts(e, node), d), e }));
}
async function gateNextVisible() {
  const deg = {};
  for (const e of C.D.edges) {
    deg[e.a] = (deg[e.a] ?? 0) + 1;
    deg[e.b] = (deg[e.b] ?? 0) + 1;
  }
  const junctions = Object.keys(deg).filter((n) => deg[n] >= 3);
  const rows = [];
  let bad = 0;
  for (const n of junctions) {
    const [x, z] = C.D.nodes[n];
    await standAt(x, z);
    const seen = [];
    for (const b of branches(n, 7)) {
      const gy = await C.L("groundHeight", b.at[0], b.at[1]);
      const s = await C.L("sees", b.at[0], gy + 0.35, b.at[1]);
      seen.push(
        `${b.id} ${s.onScreen && s.clear ? "in view" : s.onScreen ? `hidden by ${s.hit} at ${s.hitAt}` : "off screen"}`,
      );
      if (!(s.onScreen && s.clear)) bad++;
    }
    rows.push(`${n}: ${seen.join(", ")}`);
  }
  C.gate(
    "F3",
    "from every junction each road mouth is in view",
    !bad,
    `${junctions.length} junctions, ${bad} mouths out of view`,
    rows,
  );
}
/** the real forest edge a hero can walk up to: reached cells whose centre is 0.45-1.2 u from the wobbled edge, each
 *  needing a trunk, brush or rock drawn within 2.2 u (otherwise the edge stops you with nothing to see) */
async function gateEdgeDressing() {
  const F = C.F;
  // only what looks solid counts (Moo, 2026-11-28: "bushes like these shouldnt be blocking only trees rocks etc"):
  // the forest's wall row of trunks and rocks, trees, rocks, logs, walls, fences, buildings and big props; never a
  // bush, a fern or a big leaf
  const SOLID =
    /^(forest-wall|tree|treefar|palm|palmlean|mangrove|giant|rockl|rockm|boulders|log|stump|roots|caverock|wall:|building:|fence|gate|pillar|ruin|statue|lighthouse|ferry|beacon_tower|water_tower|sos_mast|crate|barrel|sandbags|tent|watchtower|lean_to|sack_pile|rubble|tractor|vat|zip)/;
  const objs = (await C.L("objects")).filter(([, , k]) => SOLID.test(String(k)));
  const grid = new Map();
  for (const [x, z, k] of objs) {
    const key = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    (grid.get(key) ?? grid.set(key, []).get(key)).push([x, z, k]);
  }
  const near = (x, z) => {
    let best = 1e9;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [ox, oz] of grid.get(`${Math.floor(x / 4) + i},${Math.floor(z / 4) + j}`) ?? [])
          best = Math.min(best, Math.hypot(ox - x, oz - z));
    return best;
  };
  const cand = [];
  for (let r = 3; r < F.h - 3; r++) {
    for (let c = 3; c < F.w - 3; c++) {
      const k = r * F.w + c;
      if (!reached?.[k]) continue;
      let touches = false;
      for (let dr = -3; dr <= 3 && !touches; dr++)
        for (let dc = -3; dc <= 3; dc++)
          if (!F.open[(r + dr) * F.w + c + dc]) {
            touches = true;
            break;
          }
      if (touches) cand.push([F.x0 + (c + 0.5) * F.cell, F.z0 + (r + 0.5) * F.cell]);
    }
  }
  const fd = await C.page.evaluate((pts) => pts.map(([x, z]) => window.__g.level.forestDist(x, z)), cand);
  let edge = 0;
  const bare = [];
  cand.forEach(([x, z], i) => {
    if (fd[i] < 0.45 || fd[i] > 1.2) return;
    edge++;
    if (near(x, z) > 2.2) bare.push([+x.toFixed(1), +z.toFixed(1)]);
  });
  C.gate(
    "N1",
    "every forest edge you can walk up to is visibly blocked by something solid (no invisible wall, no blocking bush)",
    !bare.length,
    `${edge - bare.length}/${edge} edge points with a trunk, rock, log, wall or building within 2.2 u`,
    bare.slice(0, 60),
  );
}
/** the nearest cell to (x, z) the hero-radius flood reached, 1 u clear of the forest */
function nearestReached(x, z) {
  const F = C.F;
  let best = [x, z];
  let bd = 1e9;
  for (let k = 0; k < reached.length; k++) {
    if (!reached[k]) continue;
    const px = F.x0 + ((k % F.w) + 0.5) * F.cell;
    const pz = F.z0 + (Math.floor(k / F.w) + 0.5) * F.cell;
    const d = Math.hypot(px - x, pz - z);
    if (d < bd) {
      bd = d;
      best = [px, pz];
    }
  }
  return best;
}
async function gateRealInput() {
  await standAt(-20, 101);
  const delta = async (keys) => {
    const a = await C.page.evaluate(() => [window.__g.G.pp.x, window.__g.G.pp.z]);
    for (const k of keys) await C.page.keyboard.down(k);
    await C.page.waitForTimeout(500);
    for (const k of keys) await C.page.keyboard.up(k);
    const b = await C.page.evaluate(() => [window.__g.G.pp.x, window.__g.G.pp.z]);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const combos = [["w"], ["s"], ["a"], ["d"], ["w", "a"], ["w", "d"], ["s", "a"], ["s", "d"]];
  const dirs = [];
  for (const k of combos) {
    await standAt(-20, 101);
    dirs.push([k, await delta(k)]);
  }
  const probes = [
    [-44, 46, "between the Lookout Road and the Saucer Path"],
    [-22, 56, "between the Saucer Path and the yard"],
    [33, 22, "east of the Keeper's Trail"],
    [-80, 70, "the west jungle"],
    [10, 88, "the dune forest above the beach"],
    [-38, 30, "between the camp and the saucer"],
    [44, 12, "south of the colony road"],
    [-37, 44, "between the Saucer Path and the Lookout Road"],
    [19, 48, "east of the yard"],
  ];
  const rows = [];
  let fails = 0;
  for (let [x, z, what] of probes) {
    [x, z] = nearestReached(x, z);
    const into = await C.page.evaluate(
      ([x, z]) => {
        const L = window.__g.level;
        let best = null;
        for (let a = 0; a < 16; a++) {
          const dx = Math.cos((a * Math.PI) / 8);
          const dz = Math.sin((a * Math.PI) / 8);
          for (let d = 0.5; d < 10; d += 0.5)
            if (L.forestDist(x + dx * d, z + dz * d) < 0) {
              if (!best || d < best[2]) best = [dx, dz, d];
              break;
            }
        }
        return best;
      },
      [x, z],
    );
    if (!into) {
      rows.push(`${what}: no forest within 10 u`);
      fails++;
      continue;
    }
    const [keys] = dirs.reduce(
      (b, d) => (d[1][0] * into[0] + d[1][1] * into[1] > b[1] ? [d[0], d[1][0] * into[0] + d[1][1] * into[1]] : b),
      [null, -2],
    );
    await standAt(x, z);
    for (const k of keys) await C.page.keyboard.down(k);
    let deepest = 1e9;
    let closest = 1e9;
    for (let t = 0; t < 30; t++) {
      await C.page.waitForTimeout(110);
      const fd = await C.page.evaluate(() => window.__g.level.forestDist(window.__g.G.pp.x, window.__g.G.pp.z));
      deepest = Math.min(deepest, fd);
      closest = Math.min(closest, Math.abs(fd));
    }
    for (const k of keys) await C.page.keyboard.up(k);
    const [px, pz] = await C.page.evaluate(() => [window.__g.G.pp.x, window.__g.G.pp.z]);
    // held: never inside the mass, and stopped at it (by the edge itself or the rocks and trunks along it)
    const held = deepest > -0.8 && closest < 2;
    if (!held) fails++;
    rows.push(
      `${what} (${x}, ${z}) pushing ${keys.join("+")}: reached ${closest.toFixed(2)} u from the edge, deepest ` +
        `${deepest.toFixed(2)}, ended at (${px.toFixed(1)}, ${pz.toFixed(1)}): ` +
        `${held ? "held at the edge" : deepest <= -0.8 ? "ENTERED the forest" : "never reached the edge"}`,
    );
  }
  C.gate(
    "L2",
    "real input: the hero stops at every forest edge it is pushed into",
    !fails,
    `${probes.length - fails}/${probes.length}`,
    rows,
  );
}

/** the separators hold: with their designed openings fenced off, the two sides do not connect */
async function gateSeparators() {
  const rows = [];
  let pass = true;
  // the beach's only ways inland are the checkpoint gate, the creek gorge and the bow hatch: fence the first two, shut
  // the hatch, and nothing inland may be reachable from the sand
  // each opening is fenced along its full width (circles every metre from one side to the other)
  const fence = (a, b) =>
    Array.from({ length: Math.ceil(C.dist(a, b)) + 1 }, (_, i) => {
      const t = i / Math.ceil(C.dist(a, b));
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.4];
    });
  const openings = [...fence([-11.4, 81], [10.8, 80.6]), ...fence([-70.6, 83], [-54, 84.2])];
  await C.setState({ palisade: false, "bow-hatch": false });
  for (const [name, b] of [
    ["Palm Edge", [-30, 66]],
    ["the west jungle", [-80, 70]],
    ["the swamp", [45, 72]],
    ["Wreckers' Shore", [80, 103]],
    ["the lookout", [-40, 62]],
    ["the plantation", [2, 22]],
  ]) {
    const p = await C.path([-40, 96], b, openings);
    if (p.len >= 0) pass = false;
    rows.push(`beach to ${name}: ${p.len < 0 ? "holds" : `LEAKS (${Math.round(p.len)} u way through)`}`);
  }
  const camp = await C.path(
    [-62, 27],
    [-38, 27],
    [
      [-60, 42.4, 3.5],
      [-75.4, 39.7, 3.5],
      [-64, 12, 3.5],
    ],
  );
  if (camp.len >= 0) pass = false;
  rows.push(`palisade (whole, gates fenced): ${camp.len < 0 ? "holds" : `LEAKS (${Math.round(camp.len)} u)`}`);
  C.gate("L3", "the separators hold except at their designed openings", pass, rows.join("; "), rows);
}

// ---------------------------------------------------------------- the lead's connection proofs
async function gateJunctions() {
  await C.setState({ palisade: true, "bow-hatch": true });
  const deg = {};
  for (const e of C.D.edges) {
    deg[e.a] = (deg[e.a] ?? 0) + 1;
    deg[e.b] = (deg[e.b] ?? 0) + 1;
  }
  const table = ["| Junction | Branches | Pairs connected both ways | Worst detour |", "|---|---|---|---|"];
  let bad = 0;
  for (const n of Object.keys(deg).filter((q) => deg[q] >= 2 && !C.D.locked.includes(q))) {
    const bs = branches(n, 6);
    let ok = 0;
    let pairs = 0;
    let worst = 1;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        pairs++;
        const there = await C.path(bs[i].at, bs[j].at);
        const back = await C.path(bs[j].at, bs[i].at);
        const straight = Math.max(1, C.dist(bs[i].at, bs[j].at));
        const ratio = Math.max(there.len, back.len) / straight;
        const good = there.len > 0 && back.len > 0 && ratio < 2.5;
        if (good) ok++;
        worst = Math.max(worst, there.len > 0 && back.len > 0 ? ratio : 99);
      }
    }
    if (ok < pairs) bad++;
    table.push(
      `| ${n} | ${bs.map((b) => b.id).join(", ")} | ${ok}/${pairs} | ` +
        `${worst === 99 ? "none" : worst.toFixed(2) + "x"} |`,
    );
  }
  writeFileSync(`${C.out}/junctions.md`, table.join("\n") + "\n");
  C.gate(
    "C1",
    "every junction connects all its branches both ways at the hero's radius",
    !bad,
    `${bad} junctions short`,
    table,
  );
}
async function gateShortcuts() {
  const rows = [];
  let pass = true;
  const check = async (name, a, b, shutLong, openShort, gateId) => {
    await C.L("setGate", gateId, false);
    const shut = await C.path(a, b);
    await C.L("setGate", gateId, true);
    const open = await C.path(a, b);
    const ok = (shut.len < 0 || shut.len > shutLong) && open.len > 0 && open.len < openShort;
    if (!ok) pass = false;
    rows.push(
      `${name}: shut ${shut.len < 0 ? "no way" : Math.round(shut.len) + " u"}, open ${Math.round(open.len)} ` +
        `u: ${ok ? "ok" : "WRONG"}`,
    );
  };
  await C.setState({ palisade: false, "bow-hatch": false });
  await check("S1 palisade breach", [-50, 25.8], [-41, 25.8], 30, 14, "palisade");
  await check("S3 bow hatch", [67.6, 107], [76, 104], 60, 16, "bow-hatch");
  await check("ferry hold (stern boards)", [57.4, 101], [63, 101], 1e9, 10, "hull-boards");
  const z = C.D.ziplines[0];
  const from = await C.path([C.D.start.x, C.D.start.z], [z.from.x, z.from.z + 3.2]);
  const to = await C.path([C.D.start.x, C.D.start.z], [z.to.x, z.to.z + 1.6]);
  if (from.len < 0 || to.len < 0) pass = false;
  rows.push(
    `S2 zipline: tower ${from.len < 0 ? "unreachable" : "reachable"}, landing ` +
      `${to.len < 0 ? "unreachable" : "reachable"}`,
  );
  await C.setState({ palisade: false, "bow-hatch": false });
  for (const g of C.D.campGaps.filter((q) => q.gate)) {
    const [gx, gz] = g.at;
    const inner = [gx + (-62 - gx) * 0.12, gz + (27 - gz) * 0.12];
    const outer = [gx - (-62 - gx) * 0.12, gz - (27 - gz) * 0.12];
    if (gz < 13) continue;
    const p = await C.path(inner, outer);
    if (p.len < 0 || p.len > 12) pass = false;
    rows.push(`camp gate at (${gx}, ${gz}): ${p.len < 0 ? "no way" : Math.round(p.len) + " u"} through`);
  }
  C.gate("C2", "every shortcut works shut and open; the camp's gates pass", pass, `${rows.length} checks`, rows);
}
async function gateCreek() {
  const rows = [];
  let pass = true;
  for (const [name, a, b, max] of [
    ["ford", [-66, 64.4], [-77, 65.6], 16],
    ["bridge", [-62.5, 99.6], [-52.5, 98.8], 14],
  ]) {
    const there = await C.path(a, b);
    const back = await C.path(b, a);
    const ok = there.len > 0 && back.len > 0 && Math.max(there.len, back.len) < max;
    if (!ok) pass = false;
    rows.push(`${name}: ${Math.round(there.len)} u across, ${Math.round(back.len)} u back`);
  }
  let deepest = 0;
  let wet = 0;
  const pts = C.D.creek.pts;
  const len = C.polyLen(pts);
  for (let d = 0; d < len; d += 1) {
    const [x, z] = C.along(pts, d);
    const w = await C.L("waterDepth", x, z);
    deepest = Math.max(deepest, w);
    if (w > 0) wet++;
  }
  const ford = await C.L("waterDepth", C.D.creek.crossings[0].x, C.D.creek.crossings[0].z);
  if (deepest >= 0.66 || ford >= 0.14) pass = false;
  rows.push(
    `deepest water ${deepest.toFixed(2)} u (swimming starts at 0.66), ${wet}/${Math.round(len)} u of the ` +
      `line wet, ford ${ford.toFixed(2)} u`,
  );
  C.gate("C3", "Banana Creek: wadeable everywhere, both crossings passable both ways", pass, rows.join("; "), rows);
}
/** shortest distance between two nodes over the designed graph (edge polyline lengths) */
function graphDistances(st) {
  const adj = {};
  for (const e of C.D.edges) {
    if (C.D.locked.includes(e.a) || C.D.locked.includes(e.b) || (C.D.shortcuts[e.id] && !st[C.D.shortcuts[e.id]]))
      continue;
    const l = C.polyLen(C.edgePts(e, e.a));
    (adj[e.a] ??= []).push([e.b, l]);
    (adj[e.b] ??= []).push([e.a, l]);
  }
  for (const [a, b] of [["camp-gate", "back-gate"], ["camp-gate", "breach"], ...placeLinks()]) {
    if (b === "breach" && !st.palisade) continue;
    const l = C.dist(C.D.nodes[a], C.D.nodes[b]) * 1.2;
    (adj[a] ??= []).push([b, l]);
    (adj[b] ??= []).push([a, l]);
  }
  return (s) => {
    const d = { [s]: 0 };
    const q = [s];
    while (q.length) {
      q.sort((x, y) => d[x] - d[y]);
      const u = q.shift();
      for (const [v, l] of adj[u] ?? [])
        if ((d[v] ?? 1e9) > d[u] + l) {
          d[v] = d[u] + l;
          q.push(v);
        }
    }
    return d;
  };
}
async function gateGraphMatch() {
  const st = { palisade: false, "bow-hatch": false };
  await C.setState(st);
  const rows = [];
  for (const e of C.D.edges.filter(
    (q) => !C.D.locked.includes(q.a) && !C.D.locked.includes(q.b) && !C.D.shortcuts[q.id],
  )) {
    const pts = C.edgePts(e, e.a);
    const p = await C.path(C.D.nodes[e.a], C.D.nodes[e.b]);
    const designed = C.polyLen(pts);
    if (p.len < 0 || p.len > designed * 1.45 + 6)
      rows.push(
        `designed ${e.id} (${e.a} - ${e.b}, ${designed.toFixed(0)} u): measured ` +
          `${p.len < 0 ? "no way" : p.len.toFixed(0) + " u"}`,
      );
  }
  const from = graphDistances(st);
  const names = Object.keys(C.D.nodes).filter(
    (n) => !C.D.locked.includes(n) && !["breach", "bow-hatch", "east-beach"].includes(n),
  );
  const adjacent = new Set(
    [...C.D.edges.map((e) => [e.a, e.b]), ...placeLinks()].flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]),
  );
  for (let i = 0; i < names.length; i++) {
    const d = from(names[i]);
    for (let j = i + 1; j < names.length; j++) {
      const a = C.D.nodes[names[i]];
      const b = C.D.nodes[names[j]];
      if (adjacent.has(`${names[i]}|${names[j]}`) || C.dist(a, b) > 45 || !(d[names[j]] < 1e9)) continue;
      const p = await C.path(a, b);
      if (p.len > 0 && p.len < d[names[j]] * 0.6) {
        rows.push(
          `undesigned link ${names[i]} - ${names[j]}: measured ${p.len.toFixed(0)} u, designed ` +
            `${d[names[j]].toFixed(0)} u`,
        );
      }
    }
  }
  C.gate(
    "C4",
    "the measured route graph matches the design (no missing, no undesigned links)",
    !rows.length,
    `${rows.length} mismatches`,
    rows,
  );
}

export async function runAll(ctx) {
  C = ctx;
  const F = C.F;
  const island = await C.L("islandMask", F.x0, F.z0, F.w, F.h, F.cell);
  C.islandCells = Uint8Array.from(island);
  for (const g of [
    gate1Population,
    gate2Exits,
    gate3Alternatives,
    gate4Spacing,
    gate5Clustering,
    gate6Breadcrumbs,
    gate7Detours,
    gate8Composition,
    gateLeak,
    gate9Interiors,
    gate10HighValue,
    gate11Boss,
    gate13Quiet,
    gate14DeadEnds,
    gateSeparators,
    gateMovementSpace,
    gateCorridors,
    gateEdgeDressing,
    gateJunctions,
    gateShortcuts,
    gateCreek,
    gateGraphMatch,
    gate12Landmarks,
    gateNextVisible,
    gateRealInput,
  ]) {
    try {
      await g();
    } catch (e) {
      C.gate(g.name, "threw", false, String(e?.stack ?? e).slice(0, 400));
    }
  }
}
