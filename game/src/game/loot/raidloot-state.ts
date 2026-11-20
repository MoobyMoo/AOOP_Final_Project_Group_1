// The raid loot's running state (lootRun), shared by the crates, the pickups and the search. Split from
// loot/raidloot.ts (code-health C).
import * as THREE from "three";

/** the raid loot's running state: the next crate id and the crate marks' geometry. What each player is searching and
 *  would pick up, and the bot's reserve and plan, are on the Player (core/state.ts; code-health D) */
export const lootRun = {
  nid: 1,
  markGeo: null as THREE.BufferGeometry | null,
};
