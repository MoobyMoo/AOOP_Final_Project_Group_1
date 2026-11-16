// Where the Rum Runners' ship rides at anchor (a demo teaser, LORE "Regions own their factions"): data only, so the
// sea (actors/swim.ts) and the visitors (ai/raid-events.ts anchorShip) read one place without importing each other.

/** the ship's anchorage: the one place to move it. Owned by the coast (organic coast pass, 2026-11-16): its keel
 *  about 10 u off the cove's new waterline (the cove's shore runs z 106-110 for x -94..-80), so the gameplay camera,
 *  which shows about 10 u of sea below a hero standing at the water, frames it from the cove's sand and from the west
 *  end of Exile Beach. yaw 1.05 lays the hull broadside to the camera (yaw -30 deg). Clear of the offshore rocks (the
 *  cove arm's round (-67.6, 120.8), the headland's round (-105.8, 122.8)) and of the headland itself (7 u). The sea
 *  keeps swimmers off it: actors/swim.ts turns them back with the current before SHIP_KEEP and never lets them inside
 *  it. No collider. */
export const RUM_SHIP_ANCHOR = { x: -83, z: 119.2, yaw: 1.05 };
/** the hull along its keel: half its length and a keep-out radius round that line (actors/swim.ts) */
export const SHIP_KEEP = { half: 8.2, r: 3.6 };
