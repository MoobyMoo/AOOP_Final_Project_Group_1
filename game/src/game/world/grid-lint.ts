// The nav grid's lint (?dev, tools/levelcheck.mjs): unreachable areas, pinched doors, unknown collider kinds,
// soft blockers that cut a route. Split from world/grid.ts (code-health C).
import {
  PLACED,
  PORTALS,
  CRATES,
  SPAWNS,
  POI,
  ZIPLINES,
  SUPPLY_DROPS,
  START,
  DEMO,
  inDemo,
  ROUTE_LOCKS,
  SEAL_PROBES,
  CONTAINER_SOCKETS,
  portalOpen,
} from "./map/grove";
import { ROADS } from "./map/road-paint";
import { ENCOUNTERS } from "./map/encounters";
import { EXIT_SITES } from "./map/exit-sites";
import {
  Gate,
  MOVE,
  OPEN,
  blockedAt,
  cells,
  ci,
  cols,
  gates,
  markNavDirty,
  navDyn,
  navState,
  navStatic,
  passable,
  walkable,
} from "./grid-core";
import { path, pathLength } from "./grid-path";
import { exactReach, flood } from "./grid-reach";

export const unknownKinds = new Set<string>();
export type LintReport = { errors: string[]; warnings: string[]; stats: Record<string, number>; info?: string[] };
/** reachability + gating + pacing lint. Call after initGrid() and before crates are placed. errors empty = pass.
 *  The demo slice (G1.5-13): what lies past the route locks is parked, not broken. The lint checks the opposite there:
 *  every lock has a reachable near side and an unreachable far side, nothing parked can be reached, and (exact: true)
 *  a monkey can't squeeze past any lock or sealing line at its real radius. */
export function lintReport(o: { exact?: boolean } = {}): LintReport {
  const errors: string[] = [],
    warnings: string[] = [],
    info: string[] = [],
    stats: Record<string, number> = {};
  const saved = gates.map((g) => g.open),
    saveDyn = navDyn.slice();
  navDyn.fill(0);
  markNavDirty();
  const set = (f: (g: Gate) => boolean) => {
    for (const g of gates) g.open = f(g);
  };
  const live = (x: number, z: number) => inDemo(x, z); // in the demo: on this side of the locks
  for (const k of unknownKinds) errors.push(`placed kind "${k}" has no collider entry (map/colliders.ts)`);
  // 1) a fresh raid: nothing broken, locked doors shut, plain doors openable. The exits and the key must be reachable.
  set((g) => g.kind === "door" && !g.locked);
  let reach = flood(START.x, START.z);
  if (!walkable(START.x, START.z)) errors.push("the start point is not on open ground");
  // every site a raid can open (world/map/exit-sites.ts), with the doors as a fresh raid has them
  for (const s of EXIT_SITES) if (!reach(s.at[0], s.at[1])) errors.push(`exit site ${s.id} unreachable from the start`);
  if (DEMO) {
    if (!reach(POI.coveBoat.x, POI.coveBoat.z)) errors.push("cove boat unreachable on a fresh raid");
  } else if (!reach(POI.raft.x, POI.raft.z)) errors.push("raft unreachable on a fresh raid");
  const key = CRATES.find((c) => c.fixed === "key")!;
  if (!reach(key.x, key.z, 2)) errors.push("key crate needs the key (soft-lock)");
  for (const g of gates) {
    if (g.open) continue;
    if (!live(g.x, g.z)) continue; // a parked door: the north side of the locks
    const side = (k: number) =>
      reach(g.x + g.nx * 1.6 * k, g.z + g.nz * 1.6 * k) || reach(g.x + g.nx * 2.4 * k, g.z + g.nz * 2.4 * k);
    const a = side(1),
      b = side(-1);
    if (!a && !b)
      errors.push(`${g.kind === "break" ? "breakable" : "locked/boarded door"} ${g.id} can't be reached to open it`);
    if (a && b && g.kind === "break" && !SHORTCUTS.has(g.id))
      warnings.push(`breakable ${g.id} gates nothing (both sides already reachable)`);
  }
  // what must stay gated until its gate opens
  for (const [fixed, name] of [
    ["vault", "vault crate"],
    ["secret", "shrine crate"],
  ] as const) {
    const c = CRATES.find((q) => q.fixed === fixed)!;
    if (reach(c.x, c.z, 2)) errors.push(`${name} is reachable without opening its gate`);
  }
  if (reach(POI.tunnelExit.x, POI.tunnelExit.z)) errors.push("tunnel exit is reachable without breaking the rubble");
  // 2) everything open: every live socket on open ground and reachable; every parked one out of reach (the locks hold)
  set(() => true);
  reach = flood(START.x, START.z);
  type Pnt = [string, number, number, number];
  const all: Pnt[] = [
    ["raft", POI.raft.x, POI.raft.z, 0],
    ["tunnelExit", POI.tunnelExit.x, POI.tunnelExit.z, 0],
    ...EXIT_SITES.map((s) => [s.id, s.at[0], s.at[1], 0] as Pnt),
    ["coveBoat", POI.coveBoat.x, POI.coveBoat.z, 0],
    ...CRATES.map((c, i) => [`crate${i}(${c.x},${c.z})`, c.x, c.z, 2] as Pnt),
    ...CONTAINER_SOCKETS.map((c) => [`${c.type}:${c.id}(${c.x},${c.z})`, c.x, c.z, 2] as Pnt),
    ...SPAWNS.flatMap((set_, si) => set_.map((s, i) => [`${s.kind}${si}.${i}(${s.x},${s.z})`, s.x, s.z, 0] as Pnt)),
    ...ENCOUNTERS.flatMap((e) => e.points.map(([x, z], i) => [`enc:${e.id}.${i}(${x},${z})`, x, z, 0] as Pnt)),
    ...PORTALS.filter((p) => portalOpen(p.id)).flatMap(
      (p) =>
        [
          [`${p.id}.a`, p.a.x, p.a.z, 0],
          [`${p.id}.b`, p.b.x, p.b.z, 0],
        ] as Pnt[],
    ),
    ...ZIPLINES.flatMap(
      (zl) =>
        [
          [`zip-${zl.id}.from`, zl.from.x, zl.from.z + 3.2, 0],
          [`zip-${zl.id}.to`, zl.to.x, zl.to.z + 1.6, 0],
        ] as Pnt[],
    ),
    ...SUPPLY_DROPS.map((d) => [`drop(${d.x},${d.z})`, d.x, d.z, 0] as Pnt),
  ];
  let parked = 0;
  for (const [name, x, z, near] of all) {
    if (DEMO && !live(x, z)) {
      parked++;
      if (reach(x, z, near)) errors.push(`${name} is past the route locks but reachable (a leak)`);
      continue;
    }
    if (!near && !walkable(x, z)) errors.push(`${name} not on open ground`);
    else if (!reach(x, z, near)) errors.push(`${name} unreachable`);
  }
  stats.parked = parked;
  for (const c of [...CRATES, ...CONTAINER_SOCKETS]) {
    if (!live(c.x, c.z)) continue;
    const i = ci(c.x, c.z);
    if (i < 0 || cells[i] !== OPEN) errors.push(`crate (${c.x},${c.z}) is outside the map`);
    else if (!(c as { wall?: boolean }).wall && blockedAt(i, c.x, c.z, MOVE))
      warnings.push(`crate (${c.x},${c.z}) sits inside a collider`);
  } // a wall mount's socket is on the wall's face by design (glitch.ts sockets() skips them too)
  for (const g of gates) {
    if (!live(g.x, g.z)) continue;
    if (!reach(g.x + g.nx * 1.5, g.z + g.nz * 1.5, 1) || !reach(g.x - g.nx * 1.5, g.z - g.nz * 1.5, 1))
      errors.push(`gate ${g.id}: one side is unreachable even when open`);
  }
  for (const g of gates)
    if (!passable(ci(g.x, g.z)))
      errors.push(`gate ${g.id}: its doorway cell is not passable when open (wall on a cell boundary?)`);
  // 2b) the route locks: the near side reachable, the far side not (the lead's map shows these as "route closed")
  for (const l of ROUTE_LOCKS) {
    if (!reach(l.inside[0], l.inside[1], 1))
      errors.push(`route lock ${l.id}: its near side (${l.inside}) is unreachable`);
    if (reach(l.beyond[0], l.beyond[1], 1))
      errors.push(`route lock ${l.id}: its far side (${l.beyond}) is reachable (the lock leaks)`);
  }
  for (const [x, z] of SEAL_PROBES)
    if (walkable(x, z) && reach(x, z))
      errors.push(`sealing line leaks: (${x.toFixed(1)}, ${z.toFixed(1)}) is reachable`);
  if (o.exact && DEMO) {
    // the same at the monkey's real radius, gates open (the worst case)
    const t0 = performance.now(),
      ex = exactReach(
        START.x,
        START.z,
        0.45,
        0.25,
        PORTALS.filter((q) => portalOpen(q.id)).flatMap((q) => [q.a, q.b]),
      );
    for (const l of ROUTE_LOCKS)
      if (ex(l.beyond[0], l.beyond[1], 0.6))
        errors.push(`route lock ${l.id}: a monkey can squeeze past it (exact, radius 0.45)`);
    let leaks = 0;
    for (const [x, z] of SEAL_PROBES)
      if (ex(x, z)) {
        if (leaks++ < 6) errors.push(`sealing line leaks at the monkey's radius: (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    for (const [name, x, z] of all)
      if (!live(x, z) && ex(x, z, 1.5))
        errors.push(`${name} is past the route locks but a monkey can reach it (exact)`);
    stats.exactMs = Math.round(performance.now() - t0);
  }
  // 3) time budget: the straight runs (walk speed 4.6 u/s, no looting, no fights)
  set((g) => g.kind === "door" && !g.locked);
  const run = (name: string, x: number, z: number, lo: number, hi: number) => {
    const p = path(START.x, START.z, x, z, 200000),
      l = pathLength(p, START.x, START.z);
    stats[name] = Math.round(l);
    if (!p.length) errors.push(`no path to ${name}`);
    else if (l < lo || l > hi) warnings.push(`${name} is ${Math.round(l)} u from the start (budget ${lo}-${hi} u)`);
  };
  if (DEMO) {
    // the slice: the cove boat a detour from the beach, the key and the foreman deep enough to cost a few minutes
    run("coveBoat", POI.coveBoat.x, POI.coveBoat.z, 70, 140);
    run("keyCrate", key.x, key.z, 100, 200);
    run("boss", POI.boss.x, POI.boss.z + 8, 35, 90);
    run("plantation", POI.vat.x + 3, POI.vat.z + 3, 55, 150);
  } else {
    run("raft", POI.raft.x, POI.raft.z, 190, 330);
    run("keyCrate", key.x, key.z, 100, 220);
    run("sleeper", POI.sleeperBed.x, POI.sleeperBed.z + 3, 130, 260);
  }
  const sockets = [...CRATES, ...CONTAINER_SOCKETS].filter((c) => live(c.x, c.z));
  const firstCrate = Math.min(...sockets.map((c) => Math.hypot(c.x - START.x, c.z - START.z)));
  stats.nearestCrate = Math.round(firstCrate);
  // 22 u: the checkpoint hut's weapon rack is 23 u out in a straight line, but behind the first guard and the gate
  if (firstCrate < 22)
    warnings.push(`a crate sits ${Math.round(firstCrate)} u from the start (nothing worth having next to spawn)`);
  // 4) rule 9: along every road, something to react to at least every 28 u (6 s at walk speed)
  const events: [number, number][] = [
    ...sockets.map((c) => [c.x, c.z] as [number, number]),
    ...SPAWNS.flat().map((s) => [s.x, s.z] as [number, number]),
    ...PLACED.filter((p) => !SOFT.has(p.k)).map((p) => [p.x, p.z] as [number, number]),
    ...gates.map((g) => [g.x, g.z] as [number, number]),
  ];
  let worst = 0;
  for (const r of ROADS) {
    let gap = 0,
      gapMax = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i],
        [bx, bz] = r.pts[i + 1],
        len = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < len; s += 2) {
        const x = ax + (bx - ax) * (s / len),
          z = az + (bz - az) * (s / len);
        if (!live(x, z)) {
          gap = 0;
          continue;
        }
        if (events.some(([ex, ez]) => Math.abs(ex - x) < 7.5 && Math.hypot(ex - x, ez - z) < 7.5)) gap = 0;
        else gap += 2;
        gapMax = Math.max(gapMax, gap);
      }
    }
    worst = Math.max(worst, gapMax);
    if (gapMax > 28) warnings.push(`road ${r.id}: ${gapMax} u with nothing on it (rule 9: 18-28 u)`);
  }
  stats.worstRoadGap = worst;
  stats.colliders = cols.length;
  stats.gates = gates.length;
  stats.placed = PLACED.length;
  stats.scattered = navState.scattered;
  stats.openCells = cells.reduce((a, v, i) => a + (v === OPEN && !navStatic[i] ? 1 : 0), 0);
  stats.routeLocks = ROUTE_LOCKS.length;
  stats.sealProbes = SEAL_PROBES.length;
  if (DEMO)
    info.push(
      `demo slice: ${ROUTE_LOCKS.length} route locks (${ROUTE_LOCKS.map((l) => l.id).join(", ")}), ${parked} sockets/spawns/marks parked past them`,
    );
  gates.forEach((g, i) => (g.open = saved[i]));
  navDyn.set(saveDyn);
  markNavDirty();
  return { errors, warnings, stats, info };
}
/** breakables that are shortcuts between two reachable places, not gates to somewhere new */
const SHORTCUTS = new Set(["palisade", "bow-hatch"]);
/** placed kinds too small to count as "something on the road" */
const SOFT = new Set([
  "bush",
  "fern",
  "bigleaf",
  "flowers",
  "reeds",
  "lily",
  "beachgrass",
  "litter",
  "rocks",
  "pebbles",
  "shells",
  "banana",
  "tree",
  "palm",
  "palmlean",
  "mangrove",
  "rockl",
  "boulders",
  "boardwalk_a",
  "boardwalk_b",
]);
