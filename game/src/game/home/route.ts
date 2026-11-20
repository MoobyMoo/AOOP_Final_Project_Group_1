// The first-station material route (DUCKOV_PLAYER_PAIN.md #3 and F3; research/look/vault/PROGRESSION.md section 3):
// two fixed containers on the way out of the hatch that always hold a plank while your first plank builds (the
// workbench, the supply shelves) aren't up. Both sit on the critical path of the first raid, so the workbench's
// 2 planks never wait on a lucky roll. The level-design pass keeps these two sockets (world/map/grove.ts
// CONTAINER_SOCKETS).
import type { FacilityId } from "./vault-layout";

export type RouteStop = {
  /** a CONTAINER_SOCKETS id: always present and always holding `item` while the route is on */
  container: string;
  item: string;
  n: number;
  where: string;
};
export const FIRST_ROUTE: readonly RouteStop[] = [
  { container: "beach-wreck", item: "plank", n: 1, where: "the wreck's flotsam on Exile Beach, east of the hatch" },
  { container: "hut-bench", item: "plank", n: 1, where: "the checkpoint hut's workbench at Palm Edge, round the back" },
];
/** the route runs until every one of these is built (it feeds them) */
export const ROUTE_UNTIL: readonly FacilityId[] = ["bench", "shelf"];
