// Glitch hunt (G1.5-12; Moo: "no glitching for assets and stuff"). Loaded only with ?glitch=1 (main.ts), after the
// raid world is built with dress.ts's piece recorder on. run() tests the built world in code and returns findings:
//   ground   props whose bottom floats (> 0.06 u) or is buried (> 0.25 u) against the rendered ground or a floor
//   overlap  static meshes inside each other's solid volume, scatter inside buildings, on roads, in doorways
//   zfight   coplanar overlapping faces: inside each GLB, between placed pieces, floors and decals vs the terrain mesh
//   collider invisible walls (collider perimeter with no mesh near it) and walk-into meshes (mesh far outside
//   colliders)
//   door     open leaves through walls or props, gaps round closed leaves
//   socket   crates, spawns and marks inside colliders or out of reach; enemy patrol rings in walls; stranded nav
//            pockets
//   coast    walkable sea (open cells you can stand on under more than ankle-deep sea or river) and dry holes (ground
//            under the sea's level along the coast with no water drawn over it: the sea bed showing)
// tools/glitchcheck.mjs drives it in the built preview and writes the report. Everything here is read-only.
import * as THREE from "three";
import { groundHeight } from "../world/terrain-height";
import { debugGrid } from "../world/grid";
import { NATURE_VARIANTS } from "../world/map/colliders";
import { natureTypes } from "../world/kit_nature";
import { G } from "../core/state";
import { CUT } from "../render/cutout";
import { add, type W, perimeter, out, owners, type Finding } from "./glitch/core";
import { doors } from "./glitch/doors";
import { sockets } from "./glitch/sockets";
import { lines } from "./glitch/lines";
import { coast } from "./glitch/coast";
import { grounding } from "./glitch/ground";
import { overlaps } from "./glitch/overlaps";
import { zfight, assetFaces } from "./glitch/zfight";
// window.__glitch is this module's namespace (main.ts): the scripted fight and the console probes live in their own
// files and are reached through here
export { fightStart, fightStop } from "./glitch/fight";
export { measureNature, sliceNature, fitNature } from "./glitch/nature-probes";
export { flatFaces, ownerFlats, occlTest, clearSpot, partBox, localProfile, walkInto, assetCut } from "./glitch/probes";
import { colliderMismatch } from "./glitch/colliders";

// ---------------------------------------------------------------- run
export function run(o: { assets?: boolean } = {}) {
  out.length = 0;
  const t0 = performance.now(),
    scene = G.stage.scene,
    list = owners(),
    t1 = performance.now();
  grounding(list);
  const t2 = performance.now();
  overlaps(list);
  const t3 = performance.now();
  zfight(list, scene);
  const t4 = performance.now();
  colliderMismatch(list, scene);
  const t5 = performance.now();
  doors();
  sockets();
  lines();
  coast();
  const t6 = performance.now();
  for (const t of natureTypes())
    if (NATURE_VARIANTS[t.type] !== undefined && NATURE_VARIANTS[t.type] !== t.variants)
      add(
        "collider",
        "bug",
        0,
        0,
        t.type,
        `colliders.ts NATURE_V has ${NATURE_VARIANTS[t.type]} variants of ${t.type}, the GLB has ${t.variants}`,
        t.variants,
        { y: 0, src: "asset" },
      );
  const assets = o.assets === false ? [] : assetFaces();
  for (const a of assets)
    add(
      "zfight",
      a.area > 0.02 ? "visible" : "minor",
      0,
      0,
      a.asset,
      `${a.asset}: ${a.pairs} pairs of coplanar overlapping faces (${a.area} m2), e.g. near local ${a.at.join(", ")}`,
      a.area,
      { src: "asset", y: 0 },
    );
  const ms = {
    owners: t1 - t0,
    ground: t2 - t1,
    overlap: t3 - t2,
    zfight: t4 - t3,
    collider: t5 - t4,
    doors_sockets: t6 - t5,
    assets: performance.now() - t6,
  };
  const count = (k: keyof Finding) =>
    out.reduce(
      (m, f) => {
        const v = String(f[k]);
        m[v] = (m[v] ?? 0) + 1;
        return m;
      },
      {} as Record<string, number>,
    );
  return {
    findings: out.slice(),
    bySev: count("sev"),
    byCat: count("cat"),
    owners: list.length,
    ms: Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, Math.round(v)])),
  };
}
/** screen position of a world point in the current frame (for crops) */
export function screenOf(x: number, y: number, z: number) {
  const v = new THREE.Vector3(x, y, z).project(G.stage.camera),
    el = G.stage.renderer.domElement;
  return {
    x: Math.round((v.x * 0.5 + 0.5) * el.clientWidth),
    y: Math.round((-v.y * 0.5 + 0.5) * el.clientHeight),
    on: Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1,
  };
}
/** draw every movement collider as a red outline 0.12 u above the ground (crops for the register) */
let overlay: THREE.LineSegments | null = null;
export function showColliders(on = true) {
  if (overlay) {
    overlay.removeFromParent();
    overlay.geometry.dispose();
    overlay = null;
  }
  if (!on) return;
  const dg = debugGrid() as unknown as { cols: W[] },
    pos: number[] = [];
  for (const q of dg.cols) {
    if (!(q.flags! & 1)) continue;
    const pts = perimeter(q, 0.15, 0);
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      pos.push(ax, groundHeight(ax, az) + 0.12, az, bx, groundHeight(bx, bz) + 0.12, bz);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  overlay = new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({ color: "#ff2050", depthTest: false, transparent: true, opacity: 0.9 }),
  );
  overlay.renderOrder = 10;
  overlay.name = "glitch-cols";
  G.stage.scene.add(overlay);
}
/** the see-through cut round the hero and the aim point off/on (crops show the thing itself, not the hole) */
export function cutout(on: boolean) {
  CUT.uCutOn.value = on ? 1 : 0;
}
