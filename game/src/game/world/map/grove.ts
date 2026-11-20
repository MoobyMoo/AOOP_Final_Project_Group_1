// Banana Grove v3, the G1 raid map, authored as placements (G1_BRIEF "Map v3"). Open ground is the default; the
// things placed here are what block you. Mechanism sources: research/duckov-re MAP_FINDINGS (every raid subscene
// carries Door, Breakable, OcclusionFade, DarkRoomFade, point lights, teleporters) and research/duckov-map section 2
// (built places joined by funnelled connectors) + rule 9 (break every connector each 4-6 s). Layout, names and gags
// are ours (LORE.md); nothing here copies a Duckov layout.
//
// x = east, z = south (toward the camera). Overworld x -104..104, z -116..114; the grotto sub-level is at x 136..200.
// Metrics (combat/weapons.ts): walk 4.6 u/s, sprint 6.6, roll 3.2 u, player radius 0.45, pistol range 16, sight 9-11.
//   A doorway is 1.4 u, a gate 3 u, a road 3-4 u; cover is 0.9-1.1 u high; 4-6 s of walking = 18-28 u.
// Time budget (human; bot = / 1.33): chicken run to the hatch 2.5-3.5 min, raft run 5-6.5 min. Nothing worth having
// sits next to the spawn: the first crates are 30+ u out, gold and the key are 100+ u out behind guards.
// Buildings stand at half-integer coordinates with yaw in quarter turns, so walls and doorways land on nav cells.
//
// This file runs the place calls in order (each area is its own module) and builds the sockets that read the placed
// pieces. The helpers are grove-kit.ts; the data is grove-data.ts, grove-paths.ts and grove-sockets.ts.
import type { Wall, CrateSocket } from "./types";
import type { Placed } from "../../contracts";
import { P, WALLS_ } from "./grove-kit";
import { placeCoast } from "./grove-coast";
import { placeWest } from "./grove-west";
import { placeMiddle } from "./grove-middle";
import { placeNorth } from "./grove-north";
import { placeDemoSlice } from "./grove-demo";
import { placeLevelPass } from "./grove-level";
import { crateSockets, containerSockets, type ContainerSocket } from "./grove-sockets";
import { HATCH } from "./grove-data";

export { BORDER_BANDS, COVE_BOAT, DEMO, ROUTE_LOCKS, SEAL_PROBES, inDemo } from "./grove-demo";
export { DEMO_BORDER } from "./grove-level";
export type { RouteLock } from "./grove-demo";
export type { ContainerSocket } from "./grove-sockets";
export { PATHS } from "./grove-paths";
export {
  BOSS_ARENA,
  BOSS_PROPS,
  DOOR,
  LANDMARKS,
  POI,
  PORTALS,
  SPAWNS,
  START,
  STORY_SOCKETS,
  SUPPLY_DROPS,
  ZIPLINES,
  portalOpen,
} from "./grove-data";

placeCoast();
placeWest();
placeMiddle();
placeNorth();
placeDemoSlice();
placeLevelPass();
export const PLACED: Placed[] = P;
export const WALLS: Wall[] = WALLS_;
export const CRATES: CrateSocket[] = crateSockets();
export const CONTAINER_SOCKETS: ContainerSocket[] = containerSockets();
/** the story bible's two new reads (section 8 props 1 and 2): the corroded brass plate on the hatch frame, and the
 *  Thrift & Trust paperweight on the foreman's desk beside the office safe (world/props.ts reads them) */
export const STORY_READS = { brassPlate: { x: HATCH.x - 2.1, z: HATCH.z + 0.4 }, paperweight: { x: 0, z: 0 } };
{
  const safe = CONTAINER_SOCKETS.find((q) => q.id === "office-safe");
  if (safe) STORY_READS.paperweight = { x: safe.x - 2.25, z: safe.z - 2.5 };
} // the office desk: clear of every container (2.4 m) and door (3.4 m), which take E first
