// What tools/levelcheck.mjs reads from a running build (?dev=1 or any page, via window.__g.level): the level ledger,
// the forest raster, the nav grid at the player's radius, grid paths that avoid circles, the real encounter roller and
// camera sight lines. Read-only except gate states, which the caller restores.
import * as THREE from "three";
import { G } from "../core/state";
import { setGate, los, navPassable } from "../world/grid";
import { inOutline } from "../world/grid-outline";
import { clearance } from "../world/grid-collide";
import { path, pathLength } from "../world/grid-path";
import { walkable, gates } from "../world/grid-core";
import { forestDist, forestRaster, shorePolygon } from "../world/forest";
import { groundHeight, waterDepth } from "../world/terrain-height";
import { objects } from "../world/dress-pieces";
import { rollEncounters } from "../ai/encounters";
import { mulberry32 } from "../loot/tables";
import { NODES, EDGES, ROAD_CLASS, LOCKED_ENDS, SHORTCUT_EDGES } from "../world/map/roads";
import {
  LEVEL_GATES,
  DEAD_ENDS,
  HIGH_VALUE,
  ISOLATED_WHY,
  ENTRIES,
  CREEK,
  TREE_LINES,
  CAMP_GAPS,
  DISCOVERIES,
} from "../world/map/level";
import { FOREST, OUTCROPS } from "../world/map/level-forest";
import { POIS, LANDMARKS_LEVEL } from "../world/map/level-places";
import { ROUTES } from "../world/map/level-routes";
import {
  CONTAINER_SOCKETS,
  CRATES,
  START,
  POI,
  STORY_SOCKETS,
  STORY_READS,
  ZIPLINES,
  inDemo,
} from "../world/map/grove";
import { ROADS } from "../world/map/road-paint";
import { ZONES, AREA_LABELS } from "../world/map/zones";
import { BOSS_ENCOUNTER } from "../world/map/boss-encounter";
import { ENCOUNTERS } from "../world/map/encounters";
import { CONTAINERS, type ContainerType } from "../loot/containers";

/** every number the level gates read, as plain data */
function data() {
  return {
    gates: LEVEL_GATES,
    nodes: NODES,
    edges: EDGES,
    roadClass: ROAD_CLASS,
    locked: [...LOCKED_ENDS],
    shortcuts: SHORTCUT_EDGES,
    roads: ROADS.map((r) => ({ id: r.id, pts: r.pts, w: r.w, cls: r.cls ?? null, ground: r.ground })),
    pois: POIS,
    landmarks: LANDMARKS_LEVEL,
    deadEnds: DEAD_ENDS,
    highValue: HIGH_VALUE,
    isolatedWhy: ISOLATED_WHY,
    routes: ROUTES,
    entries: ENTRIES,
    discoveries: DISCOVERIES,
    creek: CREEK,
    forest: FOREST,
    outcrops: OUTCROPS,
    treeLines: TREE_LINES,
    campGaps: CAMP_GAPS,
    boss: { x: BOSS_ENCOUNTER.x, z: BOSS_ENCOUNTER.z, radius: BOSS_ENCOUNTER.radius, retreat: BOSS_ENCOUNTER.retreat },
    sockets: CONTAINER_SOCKETS.filter((s) => inDemo(s.x, s.z)).map((s) => ({
      id: s.id,
      type: s.type,
      x: s.x,
      z: s.z,
      in: s.in ?? null,
      always: !!s.always,
      presence: s.always ? 1 : CONTAINERS[s.type as ContainerType].presenceChance,
    })),
    crates: CRATES.filter((c) => inDemo(c.x, c.z)).map((c) => ({
      x: c.x,
      z: c.z,
      tier: c.tier,
      fixed: c.fixed ?? null,
    })),
    encounters: ENCOUNTERS.map((e) => ({ id: e.id, points: e.points, min: e.min, max: e.max })),
    start: START,
    poi: POI,
    story: STORY_SOCKETS,
    reads: STORY_READS,
    ziplines: ZIPLINES,
    /** open places: inside one, every node reaches every other by design (the beach, the yards, the swamp) */
    places: [
      { id: "shore", pts: shorePolygon(), apron: 0 },
      ...[...ZONES, ...AREA_LABELS]
        .filter((z) => FOREST.zoneApron[z.id] !== undefined)
        .map((z) => ({ id: z.id, pts: z.pts, apron: FOREST.zoneApron[z.id] })),
    ],
  };
}
/** the forest raster: 1 = designed open */
function forest() {
  const r = forestRaster();
  return { w: r.w, h: r.h, cell: r.cell, x0: r.x0, z0: r.z0, open: Array.from(r.open) };
}
/** evaluate a predicate over cell centres in a grid box */
function fillMask(x0: number, z0: number, w: number, h: number, cell: number, pred: (x: number, z: number) => boolean) {
  const mask = new Array<number>(w * h).fill(0);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const x = x0 + (c + 0.5) * cell;
      const z = z0 + (r + 0.5) * cell;
      if (pred(x, z)) mask[r * w + c] = 1;
    }
  }
  return mask;
}
/** where a hero of radius rad can stand, on a cell grid over a box: 1 = walkable with that clearance */
function walkMask(x0: number, z0: number, x1: number, z1: number, cell: number, rad: number) {
  const w = Math.round((x1 - x0) / cell);
  const h = Math.round((z1 - z0) / cell);
  const mask = fillMask(x0, z0, w, h, cell, (x, z) => walkable(x, z) && clearance(x, z, false) >= rad);
  return { w, h, cell, x0, z0, mask };
}
/** the island inside the outline over a box (1 = land or shallows inside the outline) */
function islandMask(x0: number, z0: number, w: number, h: number, cell: number) {
  return fillMask(x0, z0, w, h, cell, (x, z) => inOutline(x, z) && waterDepth(x, z) < 0.66);
}
/** a grid path that keeps out of some circles ([x, z, r]); its length, or -1 when there is none */
function pathAvoid(ax: number, az: number, bx: number, bz: number, avoid: [number, number, number][] = []) {
  const allow = avoid.length
    ? (x: number, z: number) => avoid.every(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) > cr)
    : undefined;
  const pts = path(ax, az, bx, bz, 200000, allow);
  if (!pts.length) return { len: -1, pts: [] as { x: number; z: number }[] };
  return { len: pathLength(pts, ax, az), pts };
}
/** the real encounter roller for a seed, from a deploy point */
function roll(seed: number, x: number, z: number) {
  return rollEncounters(mulberry32(seed >>> 0), { x, z }).flatMap((r) => r.spawns.map((s) => [s.x, s.z]));
}
const ray = new THREE.Raycaster();
/** grass tufts, ground decals, animals (a parrot flying past) and an open exit's see-through light column
 *  (world/exit-tubes.ts buildBeacon) never hide a landmark or a road mouth */
const SEE_THROUGH = /grass|decal|parrot|crab|frog|boar|croc|exit-beacon/i;
const ndc = new THREE.Vector3();
/** can the gameplay camera see a point (on screen, nothing in front of it)? the camera must already be placed */
function sees(x: number, y: number, z: number) {
  const cam = G.stage.camera;
  cam.updateMatrixWorld();
  ndc.set(x, y, z).project(cam);
  const onScreen = Math.abs(ndc.x) < 0.96 && Math.abs(ndc.y) < 0.96 && ndc.z < 1;
  const target = new THREE.Vector3(x, y, z);
  const dir = target.clone().sub(cam.position);
  const dist = dir.length();
  ray.set(cam.position, dir.normalize());
  ray.far = dist + 2;
  ray.camera = cam;
  const hits: THREE.Intersection[] = [];
  G.stage.scene.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (o as THREE.Points).isPoints || SEE_THROUGH.test(o.name)) return;
    try {
      m.raycast(ray, hits);
    } catch {
      /* skinned and special meshes: skip */
    }
  });
  hits.sort((a, b) => a.distance - b.distance);
  const first = hits[0];
  const clear = !first || first.distance >= dist - 2.2;
  const hitAt = first
    ? [Math.round(first.point.x * 10) / 10, Math.round(first.point.y * 10) / 10, Math.round(first.point.z * 10) / 10]
    : null;
  return {
    onScreen,
    clear,
    ndc: [Math.round(ndc.x * 100) / 100, Math.round(ndc.y * 100) / 100],
    hit: first?.object.name ?? null,
    hitAt,
  };
}
export const levelHooks = {
  data,
  forest,
  walkMask,
  islandMask,
  pathAvoid,
  roll,
  sees,
  forestDist,
  waterDepth,
  groundHeight,
  los,
  gates: () => gates.map((g) => ({ id: g.id, kind: g.kind, x: g.x, z: g.z, open: g.open })),
  setGate,
  navPassable,
  objects: () => objects.map((o) => [o.x, o.z, o.k]),
};
