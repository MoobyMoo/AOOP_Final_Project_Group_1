// The raid's story state (storyRun), shared by the Keeper, the plants and the tracker. Split from story/raid.ts
// (code-health C).
import * as THREE from "three";
import { npcRig } from "./npcs";

/** the raid's story state: where it was deployed, the area you are in, the tracker's clock, the Keeper and his camp,
 *  the open panel, the plants seen */
export const storyRun = {
  dest: "beach",
  lastArea: "",
  trackT: 0,
  dirty: false,
  radioT: -1,
  warned: false,
  keeper: null as { rig: ReturnType<typeof npcRig>; camp: THREE.Object3D; x: number; z: number; yaw: number } | null,
  cellar: null as THREE.Object3D | null,
  panel: null as HTMLDivElement | null,
  stock: {} as Record<string, number>,
  /** the Keeper's "!" (story/marks.ts): a job on offer or ready to hand over, full size when it's the cue's purpose.
   *  Rechecked every half second, like the vault's marks */
  markT: 0,
  keeperWork: false,
  keeperPrimary: false,
  shownTrack: "",
  // ---------------------------------------------------------------- the story bible's raid plants (section 8)
  plantSeen: new Set<string>(),
  voucherCard: null as THREE.Object3D | null,
};
