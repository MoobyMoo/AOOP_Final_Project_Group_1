// Enterable buildings at runtime (G1_BRIEF "Map v3" rule 3; mechanisms from the Duckov census: OcclusionFade,
// DarkRoomFade, SodaPointLight, Door, Breakable). A building is a kit_house HouseDef placed by the map:
//   - floors, wall bottoms (to 1.1 u), door frames, bars and furniture are static and go into the world chunks;
//   - the roof goes, whole and at once, when the sight line from the camera to the hero or to the aim point crosses the
//     building (Duckov footage NloRvSN2O0I 11:11.1: gone in one frame while the duck aims at the house from the yard;
//     research/look/seethrough/FINDINGS.md). The walls stay up, as in Duckov: behind one the hero shows as his
//     silhouette (render/silhouette.ts). Ours only: inside, the camera-side upper walls and the partitions go too, so
//     the room reads at our wall heights (W2's "smart" fade); the far walls always stay;
//   - inside, the daylight drops (dark-room tint) and the building's lamps come on through the light pool;
//   - doors are gates in the grid: E/F opens and closes them, locked ones need their key, plank ones can be smashed;
//   - cracked wall sections are breakable gates too: intact -> flying debris + the remains.
import * as THREE from "three";
import { preloadHouse, building, type HouseDef } from "./kit_house";
import type { Collider, Placed } from "../contracts";
import { PLACED } from "./map/grove";
import { toWorld } from "./map/types";
import type { Footprint } from "./map/scatter";
import { groundHeight } from "./terrain-height";
import { addPieces, objects, pieceRec } from "./dress-pieces";
import { kitMaterial } from "./kitutil";
import { fadeMaterial } from "../render/fade";
import { addLamp } from "./lights";
import { gate, setGate } from "./grid";
import { itemDef } from "../loot/items";
import { sfx } from "../core/audio";
import { localPlayer } from "../core/players";
import { Chunk, Crack, Door, House, doorOf, hasKey, houses, lp, toLocal } from "./buildings-live";

export { preloadHouse };
const defs = new Map<string, HouseDef>();
/** the HouseDef of a placed building (built once: the grid, the scatter and the scene all read the same one) */
export function houseDef(p: Placed): HouseDef {
  let d = defs.get(p.id!);
  if (!d) {
    const k = p.k.slice(9);
    d = building(k);
    d.colliders.push(...(FURNITURE[k] ?? []).map((c) => ({ ...c })));
    defs.set(p.id!, d);
  }
  return d;
}
/** furniture the kit's BuildingDef leaves without a collider, in building space (three z = -blender y of
 *  tools/blender/build/g_prefab.py): you walked into these chair backs and stools (G1.5 zero-glitch gate) */
const low = (x: number, z: number, r: number): Collider => ({
  t: "circle",
  x,
  z,
  r,
  move: true,
  shot: false,
  low: true,
});
const FURNITURE: Record<string, Collider[]> = {
  farmhouse: [
    low(-4.25, -0.2, 0.3),
    low(-3.6, -1.1, 0.3),
    low(-2.6, 0.55, 0.3),
    low(2.92, 2.2, 0.25), // three chairs round the table, the bedroom stool
    { t: "box", x: -1.0, z: -3.62, w: 1.0, d: 0.3, yaw: 0, move: true, shot: false, low: true },
  ], // the stove's flue box outside the back wall
  // the stool, the desk chair, the plant's outer leaves
  guard_hut: [low(-0.9, 0.2, 0.3), low(0.7, -0.6, 0.28), low(-3.05, 1.4, 0.2)],
};
const placedHouses = () => PLACED.filter((p) => p.k.startsWith("building:"));
/** world-space footprints (axis aligned after the quarter turn), for scatter, grass and the map to keep off the
 *  floors */
export function houseFootprints(): Footprint[] {
  return placedHouses().map((p) => {
    const s = houseDef(p).size,
      [x, z] = toWorld(p, s.x, s.z),
      quarter = Math.abs(Math.sin(p.yaw ?? 0)) > 0.5;
    return { x, z, hx: (quarter ? s.d : s.w) / 2, hz: (quarter ? s.w : s.d) / 2 };
  });
}
/** the floor top is 0.08 above the building's origin: sink it so the floor sits just proud of the flattened ground */
const FLOOR = 0.05;
/** add every building to the world: static pieces into the chunk store, fading and moving parts into the scene */
export function buildHouses(scene: THREE.Scene) {
  for (const p of placedHouses()) {
    const def = houseDef(p),
      y = groundHeight(p.x, p.z) - FLOOR,
      yaw = p.yaw ?? 0,
      roof = { value: 0 },
      near = { value: 0 },
      s = def.size;
    if (pieceRec.on) pieceRec.owner = { src: "house", k: p.k, x: p.x, z: p.z, yaw, s: 1, id: p.id, p };
    // the building's statics (floor, lower walls, furniture, the barrels on its porch) never go into the see-through:
    // the building fades its own roof and walls, and as one tall piece the cutout dissolved its floor and porch
    // (G1.5-12)
    addPieces(
      def.pieces.map((q) => (q.tall ? { ...q, tall: false } : q)),
      p.x,
      p.z,
      yaw,
      1,
      y,
    );
    pieceRec.owner = null;
    const root = def.parts.root;
    root.position.set(p.x, y, p.z);
    root.rotation.y = yaw;
    scene.add(root);
    root.updateMatrixWorld(true);
    // two fade uniforms per building: the roof, and the camera-side walls + partitions. The far walls (north and east
    // in world) keep the kit material: they never fade
    const mats = new Map<string, THREE.Material>(),
      roofParts: THREE.Object3D[] = [],
      nearParts: THREE.Object3D[] = [];
    const fadeAll = (o: THREE.Object3D | undefined, u: { value: number }, tag: string, list: THREE.Object3D[]) => {
      if (!o) return;
      list.push(o);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        const src = m.material as THREE.Material;
        if (src === kitMaterial("emissive")) return;
        const key = tag + src.uuid;
        m.material = mats.get(key) ?? mats.set(key, fadeMaterial(src, u)).get(key)!;
      });
    };
    fadeAll(def.parts.roof, roof, "r", roofParts);
    const sides: [string, number, number][] = [
      ["upper_s", 0, 1],
      ["upper_n", 0, -1],
      ["upper_e", 1, 0],
      ["upper_w", -1, 0],
    ];
    for (const [key, lx, lz] of sides) {
      const [wx, wz] = toWorld({ x: 0, z: 0, yaw }, lx, lz),
        isFar = wz < -0.5 || wx > 0.5;
      if (!isFar) fadeAll(def.parts[key], near, "n", nearParts);
    }
    fadeAll(def.parts.upper_i, near, "n", nearParts);
    const openIds = new Set<string>(Array.isArray(p.o?.open) ? (p.o.open as string[]) : []),
      allOpen = p.o?.open === true;
    const doors: Door[] = def.doors.map((d) => {
      const leaf = def.parts[d.leaf];
      return {
        id: d.id,
        gateId: `${p.id}:${d.id}`,
        leaf,
        closed: leaf.rotation.y,
        open: d.open,
        k: 0,
        locked: d.locked,
        startOpen: !d.locked && (allOpen || openIds.has(d.id)),
      };
    });
    const cracks: Crack[] = (def.breakables ?? []).map((b) => {
      const debris = def.parts[b.debris],
        chunks: Chunk[] = (debris?.children ?? []).map((o) => ({
          o,
          p0: o.position.clone(),
          q0: o.quaternion.clone(),
          v: new THREE.Vector3(),
          w: new THREE.Vector3(),
          rest: true,
        }));
      return {
        gateId: `${p.id}:${b.id}`,
        intact: def.parts[b.intact],
        debris,
        remains: def.parts[b.remains],
        chunks,
        t: -1,
      };
    });
    const h: House = {
      id: p.id!,
      kind: p.k.slice(9),
      p,
      def,
      y,
      roof,
      near,
      want: 0,
      inside: false,
      cx: s.x,
      cz: s.z,
      hx: s.w / 2,
      hz: s.d / 2,
      h: Math.max(3, ...def.interiors.map((i) => i.h)),
      doors,
      cracks,
      root,
      roofParts,
      nearParts,
    };
    for (const key of def.lights) {
      // lamps (W2: intensity 14, range 7): on only while the player is in or next to this building
      const pos = def.parts[key].getWorldPosition(new THREE.Vector3());
      pos.y = Math.max(pos.y, y + 1.5);
      addLamp({ pos, color: "#ffc27a", power: 14, range: 8, on: () => h.want > 0 || nearHouse(h, 5) });
    }
    houses.push(h);
    // countable objects (G1-21): the building itself, each door, each window and each piece of furniture
    objects.push({ x: p.x, z: p.z, k: p.k, big: true });
    for (const c of def.colliders) {
      if (c.id === undefined && !c.low) continue;
      const [wx, wz] = c.t === "seg" ? toWorld(p, (c.ax + c.bx) / 2, (c.az + c.bz) / 2) : toWorld(p, c.x, c.z);
      objects.push({
        x: wx,
        z: wz,
        k: c.id !== undefined ? "door" : c.t === "seg" ? "window" : "furniture",
        big: true,
      });
    }
  }
}
function nearHouse(h: House, pad: number) {
  const me = localPlayer();
  toLocal(h, me.pp, lp);
  return Math.abs(lp.x - h.cx) < h.hx + pad && Math.abs(lp.z - h.cz) < h.hz + pad;
}
export function openDoorForEnemy(gateId: string): boolean {
  const door = doorOf(gateId),
    current = gate(gateId);
  if (!door || !current || current.open || door.locked) return false;
  setGate(gateId, true);
  sfx("door");
  return true;
}
/** the prompt for a door in reach */
export function doorPrompt(gateId: string) {
  const d = doorOf(gateId),
    g = gate(gateId);
  if (!d || !g) return "";
  if (g.open) return "E · Close the door";
  if (d.locked && !hasKey(d.locked)) return `🔒 Locked: needs the ${itemDef(d.locked).name}`;
  return d.locked ? "E · Unlock the door" : "E · Open the door";
}
