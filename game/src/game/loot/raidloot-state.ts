// The raid loot's running state (lootRun), shared by the crates, the pickups and the search. Split from
// loot/raidloot.ts (code-health C).
import * as THREE from "three";
import { type Crate, type Pickup } from "../core/state";

/** the raid loot's running state: the next crate id, the crate being searched, the pickup E would take, the bot's
 *  planned needs */
export const lootRun = {
  nid: 1,
  markGeo: null as THREE.BufferGeometry | null,
  searching: null as Crate | null,
  // ---------------------------------------------------------------- per sim step
  selected: null as Pickup | null,
  /** can this item go into the pack (or onto you) right now. The lead's looting screen asks before take() */
  botHealingReserve: 0,
  /** what the pacing bot's pinned plan still needs this raid (core/needs.ts shortfall, set at deploy) */
  botPlanNeeds: {} as Readonly<Record<string, number>>,
};
