// Glitch check 6, sockets: crates, spawns and marks inside colliders or out of reach, enemy patrol rings in
// walls, and stranded nav pockets.
import { debugGrid } from "../../world/grid";
import { flood } from "../../world/grid-reach";
import { path } from "../../world/grid-path";
import { gates, walkable } from "../../world/grid-core";
import { type W, colIndex, add, r2, surf, colDist } from "./core";
import {
  START,
  CRATES,
  inDemo,
  CONTAINER_SOCKETS,
  SPAWNS,
  POI,
  PORTALS,
  portalOpen,
  ZIPLINES,
  SUPPLY_DROPS,
} from "../../world/map/grove";
import { ENCOUNTERS } from "../../world/map/encounters";
import { groundHeight } from "../../world/terrain-height";
import { G } from "../../core/state";
import * as THREE from "three";

// ---------------------------------------------------------------- 6. sockets, spawns, enemies, nav
export function sockets() {
  const dg = debugGrid() as unknown as { cols: W[] },
    idx = colIndex(dg.cols.filter((q) => q.flags! & 1 && !q.whenOpen && (q.gate === undefined || q.gate < 0)));
  for (const g of gates) g.open = true;
  const reach = flood(START.x, START.z);
  // crates: a crate spawns at any yaw outdoors; its box reaches 0.85 u from its centre (crate_green 0.85 x 0.51 half)
  // the demo slice (G1.5-13): sockets, spawns and marks past the route locks are parked, not stranded
  for (const c of [
    ...CRATES.filter((q) => inDemo(q.x, q.z)),
    ...CONTAINER_SOCKETS.map((q) => ({ ...q, tier: q.type === "weapon" ? "green" : "wood", fixed: undefined, y: q.y })),
  ]) {
    if ((c as { wall?: boolean }).wall) continue; // hung on a wall: its socket is the wall's face by design
    const clear = idx.dist(c.x, c.z),
      need = c.in ? 0.55 : c.tier === "green" ? 0.99 : 0.85;
    if (clear < 0)
      add(
        "socket",
        "bug",
        c.x,
        c.z,
        "crate",
        `crate socket ${c.tier}${c.fixed ? "/" + c.fixed : ""} inside a collider (${r2(clear)})`,
        -clear,
      );
    else if (clear < need - 0.1)
      add(
        "socket",
        clear < need - 0.35 ? "visible" : "minor",
        c.x,
        c.z,
        "crate",
        `crate socket ${c.tier}${c.fixed ? "/" + c.fixed : ""} has ${r2(clear)} u clear: a turned crate can poke into the next collider`,
        need - clear,
      );
    if (!reach(c.x, c.z, 1))
      add(
        "socket",
        "bug",
        c.x,
        c.z,
        "crate",
        `crate socket ${c.tier}${c.fixed ? "/" + c.fixed : ""} unreachable from the start with every gate open`,
        0,
      );
    const gap = groundHeight(c.x, c.z) + (c.y ?? 0) - surf(c.x, c.z);
    if (Math.abs(gap) > 0.06 && !c.y)
      add(
        "socket",
        "minor",
        c.x,
        c.z,
        "crate",
        `crate socket sits ${r2(gap)} u off the surface under it`,
        Math.abs(gap),
      );
  }
  for (const c of G.crates) {
    // this raid's crates at their real yaw bodies lie where they fell; a wall cabinet hangs 0.82 up against its wall on
    // purpose (sockets with a y stand on a platform: the tower, the vault plinth)
    if (c.kind === "body" || CONTAINER_SOCKETS.some((q) => q.id === c.socket && q.wall)) continue;
    const b = new THREE.Box3().setFromObject(c.obj);
    let depth = 0;
    const cx = (b.min.x + b.max.x) / 2,
      cz = (b.min.z + b.max.z) / 2;
    for (const [px, pz] of [
      [b.min.x, b.min.z],
      [b.max.x, b.min.z],
      [b.min.x, b.max.z],
      [b.max.x, b.max.z],
      [cx, b.min.z],
      [cx, b.max.z],
      [b.min.x, cz],
      [b.max.x, cz],
    ])
      for (const q of idx.near(px, pz)) depth = Math.max(depth, -colDist(q, (px + cx * 2) / 3, (pz + cz * 2) / 3));
    if (depth > 0.08)
      add(
        "socket",
        "visible",
        c.x,
        c.z,
        "crate",
        `spawned ${c.tier} crate ${c.id} overlaps a collider by ${r2(depth)} u`,
        depth,
      );
    const sock = CRATES.find((q) => q.x === c.x && q.z === c.z);
    if (sock?.y) continue;
    const lift = b.min.y - surf(c.x, c.z);
    if (lift > 0.06 || lift < -0.2)
      add(
        "socket",
        lift > 0.06 ? "visible" : "minor",
        c.x,
        c.z,
        "crate",
        `spawned ${c.tier} crate ${c.id} ${lift > 0 ? "floats" : "sinks"} ${r2(Math.abs(lift))} u`,
        Math.abs(lift),
      );
  }
  // enemies: home on open ground, a patrol ring that is mostly walkable, a way to the player
  const seenHome = new Set<string>();
  [
    ...SPAWNS.flat(),
    ...ENCOUNTERS.flatMap((e) =>
      e.points.map(([x, z]) => ({
        kind: e.weightedRoles.some(([k]) => k === "brute") ? ("brute" as const) : ("bandit" as const),
        x,
        z,
      })),
    ),
  ]
    .filter((s) => inDemo(s.x, s.z))
    .forEach((s) => {
      const key = `${s.x},${s.z}`;
      if (seenHome.has(key)) return;
      seenHome.add(key);
      const rad = s.kind === "brute" ? 0.72 : 0.36,
        clear = idx.dist(s.x, s.z);
      if (!walkable(s.x, s.z) || clear < rad * 0.5)
        add(
          "socket",
          "bug",
          s.x,
          s.z,
          s.kind,
          `${s.kind} spawn ${r2(s.x)},${r2(s.z)} inside a collider (${r2(clear)} u clear)`,
          clear,
        );
      else if (!reach(s.x, s.z))
        add(
          "socket",
          "bug",
          s.x,
          s.z,
          s.kind,
          `${s.kind} spawn ${r2(s.x)},${r2(s.z)} stranded: no nav path to the start`,
          0,
        );
      if (s.kind !== "sleeper") {
        let ok = 0;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2,
            x = s.x + Math.cos(a) * 3,
            z = s.z + Math.sin(a) * 3;
          if (walkable(x, z) && path(s.x, s.z, x, z, 4000).length) ok++;
        }
        if (ok < 8)
          add(
            "socket",
            ok < 4 ? "visible" : "minor",
            s.x,
            s.z,
            s.kind,
            `${s.kind} at ${r2(s.x)},${r2(s.z)}: only ${ok}/16 patrol points walkable (it stands still or scrapes walls)`,
            16 - ok,
          );
      }
    });
  const marks: [string, number, number][] = [
    ["start", START.x, START.z],
    ["hatch", POI.hatch.x, POI.hatch.z],
    ["coveBoat", POI.coveBoat.x, POI.coveBoat.z],
    ["raft", POI.raft.x, POI.raft.z],
    ["tunnel", POI.tunnelExit.x, POI.tunnelExit.z],
    ...PORTALS.filter((p) => portalOpen(p.id)).flatMap(
      (p) =>
        [
          [p.id + ":a", p.a.x, p.a.z],
          [p.id + ":b", p.b.x, p.b.z],
        ] as [string, number, number][],
    ),
    ...ZIPLINES.flatMap(
      (z) =>
        [
          [z.id + ":from", z.from.x, z.from.z + 3.2],
          [z.id + ":to", z.to.x, z.to.z],
        ] as [string, number, number][],
    ),
    ...SUPPLY_DROPS.map((q, i) => ["drop" + i, q.x, q.z] as [string, number, number]),
  ];
  for (const [n, x, z] of marks) {
    if (!inDemo(x, z)) continue;
    if (!walkable(x, z)) add("socket", "bug", x, z, n, `${n} mark is not walkable`, 0);
    else if (!reach(x, z)) add("socket", "bug", x, z, n, `${n} mark unreachable from the start`, 0);
  }
  // stranded nav pockets: open cells the start can't reach (everything open), 4+ cells big
  // (cells under a raid-time blocker, such as the Keeper's deck, are solid ground, not a pocket)
  const dgr = debugGrid() as unknown as {
      cells: Uint8Array;
      navStatic: Uint8Array;
      navDyn: Uint8Array;
      minX: number;
      minZ: number;
    },
    GWd = 316,
    seen = new Uint8Array(dgr.cells.length);
  for (let i = 0; i < dgr.cells.length; i++) {
    if (seen[i] || dgr.cells[i] !== 1 || dgr.navStatic[i] || dgr.navDyn[i]) continue;
    const x = dgr.minX + (i % GWd) + 0.5,
      z = dgr.minZ + Math.floor(i / GWd) + 0.5;
    if (reach(x, z) || !inDemo(x, z)) continue;
    const q = [i];
    seen[i] = 1;
    let n = 0;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      n++;
      for (const d of [1, -1, GWd, -GWd]) {
        const k = cur + d;
        if (
          k >= 0 &&
          k < seen.length &&
          !seen[k] &&
          dgr.cells[k] === 1 &&
          !dgr.navStatic[k] &&
          !dgr.navDyn[k] &&
          !reach(dgr.minX + (k % GWd) + 0.5, dgr.minZ + Math.floor(k / GWd) + 0.5)
        ) {
          seen[k] = 1;
          q.push(k);
        }
      }
    }
    if (n >= 4)
      add(
        "socket",
        "minor",
        x,
        z,
        "nav",
        `${n}-cell nav pocket the start can't reach (an enemy pushed in there is stuck)`,
        n,
      );
  }
  for (const g of gates) g.open = false;
}
