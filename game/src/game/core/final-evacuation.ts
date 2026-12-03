export const FINAL_SITES = {
  activate: { x: -76.4, z: 98.6 }, pickup: { x: -74.5, z: 97.7 }, dock: { x: -81.5, z: 94.2 },
} as const;
export const FINAL_TIME_LIMIT = 300, FINAL_DEFEND_SECONDS = 60;
export type FinalPhase = "activate" | "pickup" | "deliver" | "defend" | "board" | "complete" | "failed";
export type FinalRun = { raid: string; phase: FinalPhase; elapsed: number; defended: number; contested?: boolean; waves?: number };
export const finalWaveTarget = (run: FinalRun) => ["activate", "failed", "complete"].includes(run.phase) ? 0
  : run.phase === "board" || run.defended >= 30 ? 3 : run.phase === "defend" ? 2 : 1;
export const finalMission = { run: null as FinalRun | null };
export const FINAL_PROOF = ["final:deployment", "final:activated", "final:picked-up", "final:loaded", "final:defended", "final:waves-cleared", "final:completed"];
export const hasFinalProof = (feats: readonly string[] = []) => FINAL_PROOF.every(feat => feats.includes(feat)) && !feats.includes("final:failed");
export const finalTarget = (run: FinalRun) => run.phase === "activate" ? FINAL_SITES.activate : run.phase === "pickup" ? FINAL_SITES.pickup : FINAL_SITES.dock;
export function advanceFinalMission(run: FinalRun, dt: number, player: {
  x: number; z: number; alive: boolean; interact: boolean; threats: number; canAct?: boolean;
}): FinalPhase | null {
  if (run.phase === "complete" || run.phase === "failed" || !Number.isFinite(dt) || dt < 0) return null;
  run.elapsed += dt;
  run.contested = player.threats > 0;
  if (!player.alive || run.elapsed >= FINAL_TIME_LIMIT) { run.phase = "failed"; return run.phase; }
  if (player.canAct === false) return null;
  const target = finalTarget(run);
  const distance = Math.hypot(player.x - target.x, player.z - target.z);
  if (run.phase === "defend") {
    if (distance <= 10 && player.threats === 0) run.defended = Math.min(FINAL_DEFEND_SECONDS, run.defended + dt);
    if (run.defended >= FINAL_DEFEND_SECONDS) { run.phase = "board"; return run.phase; }
  } else if (player.interact && distance <= 2.8) {
    const next = { activate: "pickup", pickup: "deliver", deliver: "defend", board: "complete" } as const;
    if (run.phase === "board" && player.threats > 0) return null;
    run.phase = next[run.phase]; return run.phase;
  }
  return null;
}
