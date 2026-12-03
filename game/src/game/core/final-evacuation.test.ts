import { advanceFinalMission, FINAL_SITES, FINAL_DEFEND_SECONDS, type FinalRun } from "./final-evacuation";
let checks = 0;
function assert(value: unknown, text: string): asserts value { checks++; if (!value) throw new Error(text); }
const run = (): FinalRun => ({ raid: "final-test", phase: "activate", elapsed: 0, defended: 0 });
{
  const mission = run();
  const act = (site: { x: number; z: number }, dt = .1, threats = 0) => advanceFinalMission(mission, dt, { ...site, alive: true, interact: true, threats });
  act({ x: 0, z: 0 }); assert(mission.phase === "activate", "remote interaction cannot activate launch");
  act(FINAL_SITES.activate); assert(String(mission.phase) === "pickup", "activation enables supply pickup");
  act(FINAL_SITES.dock); assert(String(mission.phase) === "pickup", "supplies must be picked up before loading");
  act(FINAL_SITES.pickup); assert(String(mission.phase) === "deliver", "pickup starts transport");
  act(FINAL_SITES.dock); assert(String(mission.phase) === "defend", "loading starts dock protection");
  act(FINAL_SITES.dock, 5, 1); assert(mission.defended === 0, "nearby enemies contest protection");
  act(FINAL_SITES.dock, FINAL_DEFEND_SECONDS); assert(String(mission.phase) === "board", "protecting the dock opens boarding");
  act(FINAL_SITES.dock, .1, 1); assert(String(mission.phase) === "board", "contested boarding is refused");
  act(FINAL_SITES.dock); assert(String(mission.phase) === "complete", "boarding completes the operation");
}
{
  const mission = run(); mission.phase = "defend";
  const player = { ...FINAL_SITES.dock, alive: true, interact: false, threats: 0, canAct: false };
  advanceFinalMission(mission, 5, player);
  assert(mission.elapsed === 5 && mission.defended === 0, "sleeping cannot advance defense or stop the deadline");
  advanceFinalMission(mission, 5, { ...player, canAct: true, threats: 1 });
  assert(mission.contested && mission.defended === 0, "contested defense is visible without granting progress");
  advanceFinalMission(mission, 290, player);
  assert(String(mission.phase) === "failed", "deadline expires even without interaction");
}
console.log(`Final evacuation: ${checks} checks passed`);
