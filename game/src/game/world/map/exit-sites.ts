// Where a raid's ways out can open (Moo, 2026-11-28: "we don't have random extraction point spawn points which we
// need"). Data only; world/exit-pick.ts draws each raid's set.
//
// Duckov's rule (decompiled ExitCreator.Spawn and LevelConfig, research/duckov-re/LEVEL_DESIGN_FINDINGS.md section 3):
// at level start it draws a count from minExitCount..maxExitCount, sorts every authored "Exits/*" location farthest
// from the player first, keeps the farthest 80% (rounded, never fewer than the count) and draws the count from that
// pool without replacement. Each one gets a map marker at once. Serialized counts: Ground Zero 1..1 (from one
// authored location, so its generated exit never moves), the other surface maps 2..2, 2..3, 3..3 and 7..7. The scene
// links (Ground Zero's BackToBunker) are separate and always there; ours are the cove boat, the raft and the tunnel,
// which keep their own rules (world/extraction.ts).
//
// Ours: the hatch and six Banana Express return tubes (the vault's brass mail tube has mouths all over the island;
// each raid only some have pressure). 2..3 of the seven open per raid, like Duckov's 2..3 map. Two tubes sit on a road
// node (a re-laid road carries them with it); the others are fixed points a few steps off a road's end, clear of the
// crates and landmarks there (test:exits checks every site is reachable from every landing and clear of crates).
import type { Pt } from "./types";
import { NODES } from "./roads";
import { HATCH } from "./grove-data";

type ExitSiteKind = "hatch" | "tube";
export type ExitSite = { id: string; kind: ExitSiteKind; name: string; at: Pt };
/** how many sites open per raid, and the share of the farthest sites the draw may pick from (Duckov's 0.8) */
export const EXIT_ROLL = { min: 2, max: 3, farShare: 0.8 };
export const EXIT_SITES: ExitSite[] = [
  { id: "hatch", kind: "hatch", name: "Hatch home", at: [HATCH.x, HATCH.z] },
  // on the track's bend below the light, not its end: the lighthouse door and the keeper's locker fill the end
  { id: "tube-gull", kind: "tube", name: "Gull tube", at: [29.2, 107] },
  // a few steps short of the shore's end, clear of the wreckers' crate there
  { id: "tube-east", kind: "tube", name: "Shore tube", at: [77, 102.6] },
  // on the jetty's planks short of its end, where the end's crate sits
  { id: "tube-jetty", kind: "tube", name: "Jetty tube", at: [44.4, 64.9] },
  { id: "tube-halfway", kind: "tube", name: "Halfway tube", at: NODES.halfway },
  { id: "tube-saucer", kind: "tube", name: "Saucer tube", at: NODES.saucer },
  // on the road into Signal Rock, clear of the beacon tower's legs at its end
  { id: "tube-signal", kind: "tube", name: "Signal tube", at: [-81.5, 64.2] },
];
