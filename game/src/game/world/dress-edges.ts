// The forest and cliff edges along the walkable outline (dressEdges). Split from world/dress.ts (code-health C).
import type { KitPiece } from "../contracts";
import { edgeDist, inside } from "./grid-outline";
import { groundHeight, terrainHeight } from "./terrain-height";
import { BOUNDS } from "./map/outline";
import type { EdgeKind } from "./map/types";
import { naturePiece } from "./kit_nature";
import { LEVEL_PALETTE } from "./level-palette";
import { addPieces, crownOf, objects, pieceRec } from "./dress-pieces";

// ------------------------------------------- the world edge (rule-dressed: visual only, it stands outside the outline)
const N = (type: string, rng: () => number, s: number) => naturePiece(type, rng, s);
/** a forest wall's own piece: its foliage in the wall's shade (world/level-palette.ts) */
const wall = (type: string, rng: () => number, s: number) =>
  naturePiece(type, rng, s, { shade: LEVEL_PALETTE.wallTreeShade });
export function dressEdges(rng: () => number) {
  const rr = (a: number, b: number) => a + rng() * (b - a),
    info = { kind: "jungle" as EdgeKind | "cave" };
  let n = 0;
  /** edge pieces are in the frame too: they count as objects (G1-21) */
  const add = (ps: KitPiece[], x: number, z: number, yaw: number, k: string) => {
    crownOf(ps, x, z, yaw, groundHeight(x, z) - 0.04);
    if (pieceRec.on) pieceRec.owner = { src: "edge", k: info.kind + ":" + k, x, z, yaw, s: 1 };
    addPieces(ps, x, z, yaw);
    objects.push({ x, z, k, big: true });
    n++;
  };
  const STEP = 1.9;
  for (let gz = BOUNDS.minZ - 14; gz < BOUNDS.maxZ + 14; gz += STEP)
    for (let gx = BOUNDS.minX - 14; gx < BOUNDS.maxX + 6; gx += STEP) {
      const x = gx + rng() * STEP,
        z = gz + rng() * STEP,
        d = edgeDist(x, z, info),
        band = -d,
        f = rng(),
        yaw = rng() * 6.28;
      if (band < 0.3 || band > 16) continue;
      const kind = info.kind;
      if (kind === "cave") {
        if (band < 2.6) {
          if (f < 0.7) {
            add(N("caverock", rng, rr(0.9, 1.5) * (1 + band * 0.35)), x, z, yaw, "edge");
          } else if (f < 0.85) {
            add(N("stalagmite", rng, rr(0.9, 1.6)), x, z, yaw, "edge");
          }
        } else if (band < 7 && f < 0.16) {
          add(N("caverock", rng, rr(1.8, 2.8)), x, z, yaw, "edge");
        }
        continue;
      }
      if (kind === "coast") {
        if (band < 5 && f < 0.035) {
          add(N(f < 0.02 ? "rockm" : "rockl", rng, rr(0.8, 1.3)), x, z, yaw, "edge");
        }
        continue;
      }
      if (kind === "river") {
        if (band < 2.2 && f < 0.3 && terrainHeight(x, z) > -0.5) {
          add(N(f < 0.2 ? "reeds" : "rockm", rng, rr(0.9, 1.4)), x, z, yaw, "edge");
        }
        continue;
      }
      const front = inside(x + 2.1, z - 3.6) || inside(x + 3.9, z - 6.7);
      if (kind === "cliff") {
        if (band < 4.2) {
          if (f < 0.62) {
            add(
              N(f < 0.2 ? "boulders" : "rockl", rng, (front ? rr(1.0, 1.5) : rr(1.6, 2.7)) * (f < 0.2 ? 0.8 : 1)),
              x,
              z,
              yaw,
              "edge",
            );
          } else if (f < 0.8 && !front) {
            add(N(f < 0.7 ? "bush" : "fern", rng, rr(1, 1.5)), x, z, yaw, "edge");
          }
        } else if (f < (front ? 0.1 : 0.2)) {
          add(N(f < 0.06 ? "rockl" : "treefar", rng, f < 0.06 ? rr(1.6, 2.6) : rr(1.3, 1.8)), x, z, yaw, "edge");
        }
        continue;
      }
      // jungle: the wall is the canopy (world/backdrop.ts packs its round crowns right up to the edge) over the trunk
      // line forestedge.ts plants; here only the undergrowth at their feet and a few palms breaking the crowns' line,
      // so it reads as a solid mass of trees you can't walk into (Moo, 2026-11-28; Duckov frame NloRvSN2O0I 17:57)
      if (band < 1.8) {
        if (f < (front ? 0.35 : 0.5)) add(wall(f < 0.3 ? "fern" : "bigleaf", rng, rr(1, 1.4)), x, z, yaw, "edge");
      } else if (band < 6 && f < 0.12) {
        add(wall("palm", rng, rr(1.05, 1.4)), x, z, yaw, "edge");
      }
    }
  pieceRec.owner = null;
  return n;
}
