// The road graph's shapes (code-health D, split from world/map/roads.ts): a road class and an edge, and E(), which
// builds one.
import type { Pt } from "./types";

export type RoadClass = "main" | "path" | "spur" | "board" | "trail";
/** a road between two nodes: id (unique, the Road id), class, waypoints between them, name, purpose */
export type RoadEdge = {
  id: string;
  a: string;
  b: string;
  cls: RoadClass;
  via: Pt[];
  name: string;
  why: string;
  /** a narrower walkable corridor than the class's (u), where a forest band must stand beside the road */
  corridor?: number;
};
export const E = (
  id: string,
  a: string,
  b: string,
  cls: RoadClass,
  via: Pt[],
  name: string,
  why = "",
  corridor?: number,
): RoadEdge => ({ id, a, b, cls, via, name, why, corridor });
