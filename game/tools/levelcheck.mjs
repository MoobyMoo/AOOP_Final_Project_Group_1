// The demo's level-design gates (research/look/level/DEMO_LEVEL_DESIGN.md §7): LEVEL_DESIGN_FINDINGS §5's 14 gates,
// the owner's forest checks (walkable share, corridor widths, a next destination in view from every junction) and the
// lead's proofs: blocked really is blocked (a leak flood at the hero's radius and a real-input push into the forest),
// open really is open (no collider in a corridor, every forest edge visibly dressed) and every connection works
// (junctions both ways, shortcuts in both states, the creek's crossings, the measured graph against the design).
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/levelcheck.mjs <outdir>
// Writes <outdir>/levelcheck.json, LEVELCHECK.md, leak_heatmap.svg/.png and junctions.md. Exit 1 on any failed gate.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const out = process.argv[2] ?? "/tmp/bv-level/check";
const base = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(base).port)) throw new Error("ports 5318 and 5340 are not ours");
mkdirSync(out, { recursive: true });
/** the hero's collider radius (actors/player.ts) and the flood's cell */
const HERO_R = 0.45;
const CELL = 0.5;
/** a reached cell further than this from the designed open ground is a leak (the edge's wobble is 1.3 u) */
const LEAK_U = 2.2;

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${base}/game.html?fresh=1&raid=1&peace=1&dev=1&seed=4242`);
await page.waitForFunction(() => window.__g?.world?.() && window.__g?.level, null, { timeout: 120000 });
await page.waitForTimeout(1500);
const L = (fn, ...args) => page.evaluate(([f, a]) => window.__g.level[f](...a), [fn, args]);
const D = await L("data");
const F = await L("forest");
const results = [];
/** info: a measured comparison reported beside the gates, never failing the run */
const gate = (id, name, pass, measured, details = undefined, info = false) => {
  results.push({ id, name, pass: !!pass || info, measured, details, info, inBand: !!pass });
  console.log(
    `${info ? (pass ? "INFO in band" : "INFO outside band") : pass ? "PASS" : "FAIL"} ${id} ${name}: ${measured}`,
  );
};

// ---------------------------------------------------------------- geometry
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segDist(p, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
const polyDist = (p, pts) => Math.min(...pts.slice(1).map((q, i) => segDist(p, pts[i], q)));
const polyLen = (pts) => pts.slice(1).reduce((a, q, i) => a + dist(pts[i], q), 0);
/** the point d u along a polyline */
function along(pts, d) {
  for (let i = 0; i < pts.length - 1; i++) {
    const s = dist(pts[i], pts[i + 1]);
    if (d <= s)
      return [pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * d) / s, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * d) / s];
    d -= s;
  }
  return pts[pts.length - 1];
}
const roadOf = (id) => D.roads.find((r) => r.id === id);
/** an edge's drawn polyline, oriented from node `from` */
function edgePts(e, from) {
  const pts = roadOf(e.id)?.pts ?? [D.nodes[e.a], ...e.via, D.nodes[e.b]];
  return e.a === from ? pts : [...pts].reverse();
}
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const pct = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
const inSlice = (x, z) => (x < -46 ? z > 12.5 : x <= 50 ? z > (x > 44 ? -8 : -3) : z > 14.6) && x < 120;
const demoRoads = () => D.roads.filter((r) => r.cls && r.pts.some(([x, z]) => inSlice(x, z)));

// ---------------------------------------------------------------- the designed graph
const live = (e, st) =>
  !D.locked.includes(e.a) && !D.locked.includes(e.b) && (!D.shortcuts[e.id] || st[D.shortcuts[e.id]]);
/** adjacency; the camp's gates join inside its yard (the breach only when the palisade is broken) */
function graph(st, extra = []) {
  const adj = {};
  const link = (a, b, id) => {
    (adj[a] ??= []).push([b, id]);
    (adj[b] ??= []).push([a, id]);
  };
  for (const e of D.edges) if (live(e, st)) link(e.a, e.b, e.id);
  for (const [a, b] of extra) link(a, b, `place:${a}|${b}`);
  link("camp-gate", "back-gate", "camp:yard");
  if (st.palisade) link("camp-gate", "breach", "camp:breach");
  return adj;
}
function disjoint(adj, s, t) {
  if (s === t) return 99;
  const cap = new Map();
  for (const [u, l] of Object.entries(adj)) for (const [v, id] of l) cap.set(`${u}|${v}|${id}`, 1);
  let flow = 0;
  for (;;) {
    const prev = { [s]: null };
    const q = [s];
    while (q.length && !(t in prev)) {
      const u = q.shift();
      for (const [v, id] of adj[u] ?? [])
        if (!(v in prev) && cap.get(`${u}|${v}|${id}`) > 0) {
          prev[v] = [u, id];
          q.push(v);
        }
    }
    if (!(t in prev)) return flow;
    for (let v = t; prev[v]; v = prev[v][0]) {
      const [u, id] = prev[v];
      cap.set(`${u}|${v}|${id}`, cap.get(`${u}|${v}|${id}`) - 1);
      cap.set(`${v}|${u}|${id}`, (cap.get(`${v}|${u}|${id}`) ?? 0) + 1);
    }
    flow++;
  }
}
function cycleRank(adj) {
  const nodes = Object.keys(adj);
  const edges = new Set(Object.values(adj).flatMap((l) => l.map(([, id]) => id)));
  const seen = new Set();
  let comps = 0;
  for (const n of nodes) {
    if (seen.has(n)) continue;
    comps++;
    const st = [n];
    while (st.length) {
      const u = st.pop();
      if (seen.has(u)) continue;
      seen.add(u);
      for (const [v] of adj[u]) st.push(v);
    }
  }
  return edges.size - nodes.length + comps;
}
const nearestNode = (p) =>
  Object.entries(D.nodes)
    .filter(([k]) => !D.locked.includes(k))
    .reduce((b, [k, q]) => (dist(p, q) < b[1] ? [k, dist(p, q)] : b), ["", 1e9])[0];
const STATES = [];
for (const palisade of [false, true])
  for (const hatch of [false, true])
    for (const oar of [false, true]) STATES.push({ palisade, "bow-hatch": hatch, oar });
const stateName = (st) =>
  `palisade ${st.palisade ? "broken" : "whole"}, bow hatch ${st["bow-hatch"] ? "open" : "shut"}, oar ` +
    `${st.oar ? "yes" : "no"}`;
async function setState(st) {
  await L("setGate", "palisade", !!st.palisade);
  await L("setGate", "bow-hatch", !!st["bow-hatch"]);
  await L("setGate", "hull-boards", true);
}
const path = async (a, b, avoid = []) => L("pathAvoid", a[0], a[1], b[0], b[1], avoid);

const ctx = {
  dist,
  segDist,
  polyDist,
  polyLen,
  along,
  edgePts,
  median,
  pct,
  inSlice,
  demoRoads,
  graph,
  disjoint,
  cycleRank,
  nearestNode,
  STATES,
  stateName,
  setState,
  path,
  L,
  D,
  F,
  gate,
  results,
  page,
  HERO_R,
  CELL,
  LEAK_U,
  out,
  errors,
};
const { runAll } = await import("./levelgates.mjs");
await runAll(ctx);

writeFileSync(
  `${out}/levelcheck.json`,
  JSON.stringify({ generated: new Date().toISOString(), results, errors }, null, 1),
);
const md = [
  "# Levelcheck",
  "",
  "| Gate | Result | Measured |",
  "|---|---|---|",
  ...results.map(
    (r) =>
      `| ${r.id} ${r.name} | ` +
        `${r.info ? (r.inBand ? "in band (info)" : "outside band (info)") : r.pass ? "PASS" : "FAIL"} | ` +
          `${String(r.measured).replace(/\|/g, "/")} |`,
  ),
];
writeFileSync(`${out}/LEVELCHECK.md`, md.join("\n") + "\n");
// the route graph as built (world/map/roads.ts), the table DEMO_LEVEL_DESIGN.md carries: C4 measured it against the
// grid
const graphRows = [
  "| Road | From | To | Class | Length (u) | Corridor (u) | Purpose |",
  "|---|---|---|---|---|---|---|",
  ...D.edges.map(
    (e) =>
      `| ${e.name} (\`${e.id}\`) | ${e.a} | ${e.b} | ${e.cls} | ${polyLen(edgePts(e, e.a)).toFixed(0)} | ` +
      `${e.corridor ?? D.forest.corridor[e.cls]} | ${e.why || ""} |`,
  ),
];
writeFileSync(`${out}/route_graph.md`, graphRows.join("\n") + "\n");
const svg = `${out}/leak_heatmap.svg`;
spawnSync("rsvg-convert", ["-w", "2000", "-o", `${out}/leak_heatmap.png`, svg]);
await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(
  `${results.length - failed.length}/${results.length} gates ` +
    `pass${errors.length ? `; page errors: ${errors.length}` : ""}`,
);
process.exit(failed.length || errors.length ? 1 : 0);
