// The vault cast's shared state and shapes (code-health D, split from story/vault.ts).
import * as THREE from "three";
import { type Mover, type NpcId } from "../core/quests";
import { npcRig } from "./npcs";

export type NpcRig = ReturnType<typeof npcRig>;
export type Placed = { id: NpcId; rig: NpcRig; free: boolean; at: THREE.Vector3; yaw: number };
/** The vault cast's state: where each NPC stands, the vault's callbacks (initVault), who has work for you, the
arrival playing, the speech bubble, the chat counter and the extra rows a giver's panel adds. */
export const vs = {
  placed: [] as Placed[],
  api: null as VaultApi | null,
  workT: 0,
  work: new Set<NpcId>(),
  primary: null as NpcId | null,
  arrival: null as Arrival | null,
  // ---------------------------------------------------------------- barks
  bubble: null as HTMLDivElement | null,
  bubbleFor: null as Placed | null,
  bubbleT: 0,
  // ---------------------------------------------------------------- dialogue and job actions
  chat: 0,
  extras: {} as Extras,
};
export type VaultApi = { show(html: string, cls?: string): void; close(): void; refresh(): void; money(): void };
// ---------------------------------------------------------------- moving in (PROGRESSION.md section 2)
export type CamShot = { w: number; focus: THREE.Vector3; dist: number; pitch: number; yaw: number | null };
export type Arrival = {
  id: Mover;
  t: number;
  walk: number;
  speed: number;
  path: THREE.Vector3[];
  to: THREE.Vector3;
  who: Placed | null;
  wheel: THREE.Object3D | null;
  dropped: boolean;
  barked: boolean;
  cam: CamShot;
  drop: () => void;
  done: () => void;
};
/** the extra rows under an NPC's jobs (the vault fills in Sal's shop and the Fence's counter) */
export type Extras = Partial<Record<NpcId, () => string>>;
