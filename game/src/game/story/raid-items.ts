// The story's items in a raid: which job items and lore notes turn up, and in which containers (code-health C: out of
// story/raid.ts, so loot/raidloot.ts can ask while filling containers without importing the story module, which
// imports the raid loot back: an import cycle).
import { G } from "../core/state";
import { homeItems, qs, wantedItems, wantsNote } from "../core/quests";
import { FIRST_ROUTE, ROUTE_UNTIL } from "../home/route";
import { has as built } from "../home/facilities";
import { STORY_SOCKETS } from "../world/map/grove";
import { isNote } from "../loot/storyitems";
import { itemType, own } from "../loot/instances";
import { localPlayer } from "../core/players";

/** what the story has put out this raid (story/raid.ts clears it at raid start and adds the loose notes) */
export const spawned = new Set<string>();

// ---------------------------------------------------------------- what turns up where
const ownedAnywhere = (type: string) => {
  const me = localPlayer();
  return [...homeItems(G.save), ...(G.save.satchel?.items ?? []), ...me.pack].some((inst) => itemType(inst) === type);
};
/** a job item turns up while its job is on and you don't already have one; a note until you've read it */
export function wanted(type: string) {
  if (isNote(type)) return !qs(G.save).notes.includes(type) && !ownedAnywhere(type);
  return wantedItems(G.save).includes(type) && !ownedAnywhere(type);
}
/** the first-station route is on while a plank build it feeds isn't up (home/route.ts) */
const routeOn = () => ROUTE_UNTIL.some((id) => !built(G.save, id));
/** containers a job or the first-station route needs present this raid (loot/sockets.ts selectContainers) */
export function storyForced(): Set<string> {
  const out = new Set<string>();
  for (const s of STORY_SOCKETS.items)
    if (s.container && wanted(s.item) && (!isNote(s.item) || wantsNote(G.save, s.item))) out.add(s.container);
  if (routeOn()) for (const stop of FIRST_ROUTE) out.add(stop.container);
  return out;
}
/** the story items hidden in a container (once per raid each), and the route's guaranteed material */
export function storyExtras(socket: string): string[] {
  const out: string[] = [];
  for (const s of STORY_SOCKETS.items)
    if (s.container === socket && !spawned.has(s.item) && wanted(s.item)) {
      spawned.add(s.item);
      out.push(own(s.item));
    }
  const stop = FIRST_ROUTE.find((r) => r.container === socket);
  if (stop && routeOn() && !spawned.has(`route:${socket}`)) {
    spawned.add(`route:${socket}`);
    for (let k = 0; k < stop.n; k++) out.push(own(stop.item));
  }
  return out;
}
