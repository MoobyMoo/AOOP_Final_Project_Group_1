// Shared setup for the world's node tests (npm run test:exits, test:swamp, test:water): a check that throws on the
// first failure and counts the rest, and the walk grid built from the baked building defs (the game reads the same
// defs from the manifest at load).
import type { BuildingDef } from "../contracts";
import manifest from "../../../public/models/build/manifest.json";
import { initGrid } from "./grid";

export const tally = { passed: 0 };
export function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  tally.passed++;
}
export function initTestGrid() {
  const prefabs = manifest.groups.prefab.assets;
  initGrid((p) => JSON.parse(prefabs[p.k.slice(9) as keyof typeof prefabs].def) as BuildingDef);
}
