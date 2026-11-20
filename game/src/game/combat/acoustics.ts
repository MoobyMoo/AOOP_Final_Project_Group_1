// Where a sound is, as the player hears it (G1.5 council fix round, track D): the distance from the listener (the
// hero), the left-right pan from its place on screen, and whether it is indoors (inside a building's rooms, the
// Warden's Vault, or anywhere underground), so a gunshot picks an interior tail and a far one blends into its distant
// layer through a low-pass instead of only getting quieter (core/audio.ts gunShot). Read-only over world data.
import * as THREE from "three";
import { G } from "../core/state";
import { houses, insideHouse } from "../world/buildings-live";
import { zoneAt } from "../world/grid";
import type { Acoustic } from "../core/audio";
import { localPlayer } from "../core/players";

const v = new THREE.Vector3();
/** indoors: a building's interior rooms, the Warden's Vault, or an underground zone (the grotto, the tunnel) */
function indoors(x: number, z: number) {
  const zn = zoneAt(x, z);
  if (zn?.under || zn?.id === "vault") return true;
  v.set(x, 0, z);
  for (const h of houses) if (insideHouse(h, v, 0.1)) return true;
  return false;
}
/** distance, screen pan (-0.85..0.85) and indoor flag of a sound at p; own = the player's own gun (it keeps the
 *  suppressor) */
export function acousticAt(p: { x: number; y?: number; z: number }, own = false): Acoustic {
  const me = localPlayer();
  const dist = Math.hypot(p.x - me.pp.x, p.z - me.pp.z);
  v.set(p.x, p.y ?? me.pp.y + 1, p.z).project(G.stage.camera);
  const pan = dist < 0.5 ? 0 : Math.max(-0.85, Math.min(0.85, v.x * 0.85));
  return { dist, pan, interior: indoors(p.x, p.z), own };
}
