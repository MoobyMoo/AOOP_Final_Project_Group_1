// The vault visit's shared state: its scene, the stations you can walk up to, the hero's place and step in the
// room, the room's built pieces, and the visit's own flags (room: the open panel, the pod and launch, what is near).
// Split from home/bunker.ts (code-health C) so the room, the panels and the actions can share it.
import * as THREE from "three";
import { type StationId } from "./facilities";
import { type Pod, type Board } from "./dispatch";
import { type DeployRequest } from "../core/deployment";
import { type NpcId } from "../core/quests";

export const bunkerScene = new THREE.Scene();
/** a place you can press E at: a starter fixture or a built facility. rect = its footprint in world space */
export type Station = {
  id: StationId;
  x: number;
  z: number;
  label: string;
  rect: { x0: number; x1: number; z0: number; z1: number };
  uid?: number;
  npc?: NpcId;
};
export const stations: Station[] = [];
/** the vault visit's own state: the room as built, the pod and the board, the open panel, the hero's walk (face,
 *  dash), the launch and what is near */
export const room = {
  // ---------------------------------------------------------------- the room and what stands in it
  built: false,
  pod: null as Pod | null,
  board: null as Board | null,
  blocked: new Set<string>(),
  // Contact shade under every station and starter (G1.5 council fix round, track C: the judges found the bench, the
  // generator and the desk feet weakly seated on the pale tiles, v03b/v03c). One soft decal per footprint, the same
  // tint-blend decals as the raid's (world/decals.ts): about 20% darker at the contact line, fading out 0.25 u past the
  // footprint. One mesh, rebuilt when the layout changes.
  shades: null as THREE.Mesh | null,
  // ---------------------------------------------------------------- the home visit
  panel: null as HTMLDivElement | null,
  /** this visit's pack for the next raid was made (home/prepack.ts at the Express's confirm): once, so what you take
   *  back out stays out */
  prepacked: false,
  onDeploy: (() => {}) as (req: DeployRequest) => void,
  onMirror: (() => {}) as () => void,
  face: 0,
  launching: false,
  /** the walk into the pod (home/pod-send.ts): the gait's pace while the launch moves the hero, 0 standing */
  walk: 0,
  lift: 0,
  squish: 1,
  /** the job tracker line under the money chip (story/dialogue.ts trackerHtml), refreshed a few times a second */
  trackT: 0,
  near: null as Station | null,
  dashCd: 0,
};
export const objects = new Map<number, THREE.Object3D>(),
  trophies = new THREE.Group();
/** the stations of who has moved in, by alcove id (PROGRESSION.md section 2) */
export const alcoveObjs = new Map<string, THREE.Object3D>();
export const pp = new THREE.Vector3(),
  vel = new THREE.Vector3();

/** the camera's close shot: a focus, a distance and a pitch (degrees), blended in by w 0..1 (home/econ-ui.ts) */
// yaw (radians) null = keep the vault's
export const camShot = { w: 0, focus: new THREE.Vector3(), dist: 3, pitch: 45, yaw: null as number | null };
