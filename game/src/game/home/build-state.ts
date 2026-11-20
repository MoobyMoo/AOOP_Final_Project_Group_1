// Build mode's shared state (code-health D, split from home/basebuild.ts).
import * as THREE from "three";
import { type FacilityDef, type Item } from "./facilities";

// ---------------------------------------------------------------- build mode
type Mode = "off" | "browse" | "place" | "move";
export type Host = {
  scene: THREE.Scene;
  objects: Map<number, THREE.Object3D>;
  sync(): void; // rebuild facility objects from the save
  money(): void; // refresh the money chip
  exit(): void; // build mode closed (restore the walk HUD)
};
/** Build mode's state: the vault it builds in (host), the mode, what is picked or moving or selected, its rotation,
the ghost and the floor tiles, the cursor cell, the camera's focus, the reserved alcoves, the open card and the
flash line. */
export const bm = {
  host: null as Host | null,
  mode: "off" as Mode,
  pick: null as FacilityDef | null,
  rot: 0,
  moving: null as Item | null,
  selected: null as Item | null,
  ghost: null as THREE.Object3D | null,
  ghostId: "",
  tiles: null as THREE.InstancedMesh | null,
  grid: null as THREE.LineSegments | null,
  ui: null as HTMLDivElement | null,
  cursor: { x: 0, z: 0, ok: false, reason: "" },
  camFocus: new THREE.Vector3(0, 0, -1),
  lastHover: -1,
  /** the empty alcoves, shaded so you can see where people will move in (PROGRESSION.md section 5). Taken once when
   *  build mode opens: nobody moves in while you build */
  reserved: [] as { x: number; z: number; c: THREE.Color }[],
  /** the catalog's state: the card you clicked to read (it takes the top slot), and whether "All blueprints" is open */
  focusId: null as string | null,
  moreOpen: false,
  flashMsg: "",
  flashT: 0,
};
