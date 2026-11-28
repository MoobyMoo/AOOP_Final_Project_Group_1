// The authored map areas a tracked task can point at (the audit's G7 and quest UI spec 4: only the selected task's
// area, from explicit world data, never guessed from scene names). A task's `at` (core/quest-data.ts) is one of:
//   <container socket id>   the container the job item is placed in (world/map/grove.ts CONTAINER_SOCKETS): a search
//                           area round it, not an exact pin, because the player still has to search
//   ring:<group id>         an encounter's ring (GROUP_RINGS: the foreman's yard, the gang camp, the plantation)
//   keeper                  the Grove Keeper's camp (a raid giver's turn-in)
//   exit:<exit id>          a way out (an extract task's `via`: the cove boat)
import { CONTAINER_SOCKETS, POI, STORY_SOCKETS } from "../world/map/grove";
import { GROUP_RINGS } from "../world/map/wildlife";

export type QuestArea = { x: number; z: number; r: number };
/** the search radius round a known container (m): the building it stands in, not the exact shelf */
const SEARCH_R = 9;
/** the Keeper's deck and jetty (m) */
const KEEPER_R = 7;
/** a way out's ring on the map (m): the exit and the shore round it */
const EXIT_R = 6;
const EXIT_AT: Record<string, { x: number; z: number }> = { boat: POI.coveBoat, hatch: POI.hatch };

export function questArea(at: string | undefined): QuestArea | null {
  if (!at) return null;
  if (at === "keeper") {
    const k = STORY_SOCKETS.keeperCamp;
    return { x: k.x, z: k.z, r: KEEPER_R };
  }
  if (at.startsWith("exit:")) {
    const p = EXIT_AT[at.slice(5)];
    return p ? { x: p.x, z: p.z, r: EXIT_R } : null;
  }
  if (at.startsWith("ring:")) {
    const ring = GROUP_RINGS[at.slice(5)];
    return ring ? { x: ring.x, z: ring.z, r: ring.r } : null;
  }
  const c = CONTAINER_SOCKETS.find((s) => s.id === at);
  return c ? { x: c.x, z: c.z, r: SEARCH_R } : null;
}
