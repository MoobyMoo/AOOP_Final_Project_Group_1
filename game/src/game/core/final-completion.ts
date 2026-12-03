import type { SaveV1 } from "../contracts";

export function finalClearStats(save: SaveV1) {
  const clears = (save.settlements ?? []).filter(record => record.reason === "evacuation" && record.finalMission?.outcome === "escaped");
  return { clears, count: clears.length, bestSeconds: clears.length ? Math.min(...clears.map(record => record.elapsed)) : null };
}
