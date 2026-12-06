import { createEscapeTraining, stepEscapeTraining, trainingSight, trainingPerformance, TRAINING_SUPPLY, TRAINING_EXIT, type TrainingInput } from "./escape-training-state";

const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const input: TrainingInput = { x: 0, y: 0, sprint: false, fire: false, use: false, reload: false, heal: false, aimX: 0, aimY: 0 };
const quiet = () => {
  const state = createEscapeTraining(); state.phase = "active";
  state.enemies.forEach(enemy => { enemy.hp = 0; });
  return state;
};
const run = (s: ReturnType<typeof quiet>, seconds: number, change: Partial<TrainingInput> = {}) => {
  for (let i = 0; i < Math.ceil(seconds / .02); i++) stepEscapeTraining(s, { ...input, ...change }, .02);
};
{
  assert(!trainingSight(300, 180, 440, 180), "Cover must break enemy line of sight");
  assert(trainingSight(300, 120, 440, 120), "An open route should remain visible");
  const state = quiet(); state.x = 170; state.y = 280;
  run(state, 2, { x: 1 });
  assert(state.x <= 179, "Movement must not pass through cover");
  state.bullets.push({ x: 330, y: 180, vx: 220, vy: 0, enemy: true, life: 2 });
  run(state, .2);
  assert(!state.bullets.length && state.coveredShots === 1, "Cover must stop an incoming projectile");
}
{
  const state = quiet(); state.x = TRAINING_EXIT.x; state.y = TRAINING_EXIT.y;
  run(state, 4, { use: true });
  assert(state.phase === "active" && state.extract === 0, "Extraction must require the mission supplies");
  state.x = TRAINING_SUPPLY.x; state.y = TRAINING_SUPPLY.y;
  run(state, .5, { use: true }); run(state, .1);
  assert(state.search === 0, "Releasing Interact cancels searching");
  run(state, 1.1, { use: true }); assert(state.supply, "Holding Interact should secure the supplies");
  state.x = TRAINING_EXIT.x; state.y = TRAINING_EXIT.y;
  run(state, 1, { use: true });
  state.bullets.push({ x: state.x, y: state.y, vx: 0, vy: 0, enemy: true, life: 1 });
  stepEscapeTraining(state, { ...input, use: true }, .02);
  assert(state.extract === 0 && state.hp === 86, "Damage must reset extraction progress");
  run(state, 3.1, { use: true });
  assert(state.phase === "escaped", "A complete uninterrupted extraction should succeed");
  const finished = state.time; run(state, 1, { fire: true });
  assert(state.time === finished && state.shots === 0, "Finished scenarios must stop simulating");
}
{
  const state = quiet(); state.hp = 40;
  run(state, .2, { heal: true }); assert(state.hp === 75 && state.medkits === 0, "Practice first aid is single-use per attempt");
  state.rounds = 2; run(state, 1.4, { reload: true }); assert(state.rounds === 8, "Practice ammunition reloads independently");
  state.hp = 14; state.bullets.push({ x: state.x, y: state.y, vx: 0, vy: 0, enemy: true, life: 1 });
  run(state, .1); assert(state.phase === "failed", "Lethal enemy fire must fail the attempt");
  const retry = createEscapeTraining();
  assert(retry.hp === 100 && retry.rounds === 8 && retry.medkits === 1 && !retry.supply && retry.time === 0, "Retry must restore only the independent practice state");
  const timed = quiet(); timed.time = 149.99; run(timed, .1);
  assert(timed.phase === "failed" && timed.reason === "Extraction window closed", "Missing the extraction deadline must fail the attempt");
}
{
  const state = createEscapeTraining(); state.phase = "active"; state.x = 690; state.y = 350;
  run(state, 2.5);
  assert(state.hp < 100 || state.bullets.some(bullet => bullet.enemy), "An exposed player must face actual incoming enemy fire");
}
console.log("PASS escape training: detection, cover, collision, supplies, interrupted extraction, success, failure, retry and isolated consumables");
{
  const clean = quiet(); clean.phase = "escaped"; clean.time = 30;
  const cleanScore = trainingPerformance(clean);
  const damaged = { ...clean, damage: 56, time: 120 };
  assert(cleanScore.rating === "S" && cleanScore.score > trainingPerformance(damaged).score, "Fast safe escapes should rate above slow damaged escapes");
  const covered = trainingPerformance({ ...damaged, coveredShots: 3 });
  assert(covered.score > trainingPerformance(damaged).score, "Cover protection should contribute to the rating");
  assert(trainingPerformance({ ...clean, phase: "failed" }).rating === "Retry", "A failed escape must not earn a passing grade");
  assert(covered.tips.some(tip => tip.includes("healing")), "Damage should produce actionable survival advice");
}
{
  const injured = createEscapeTraining("injured"); injured.phase = "active";
  assert(injured.hp === 35, "Wounded escape must start injured");
  stepEscapeTraining(injured, { ...input, heal: true }, .02);
  assert(injured.hp === 70 && injured.medkits === 0, "Wounded scenario first aid must work independently");
  const cargo = createEscapeTraining("cargo"); cargo.phase = "active"; cargo.enemies = [];
  const start = cargo.x; run(cargo, .1, { x: 1, sprint: true }); const normalDistance = cargo.x - start;
  cargo.supply = true; const loadedStart = cargo.x; run(cargo, .1, { x: 1, sprint: true });
  assert(cargo.x - loadedStart < normalDistance / 2, "Heavy mission cargo must prevent sprinting and slow movement");
  cargo.time = 151; run(cargo, .1); assert(cargo.phase === "active", "Cargo scenario must allow its longer extraction window");
  assert(createEscapeTraining("cargo").scenario === "cargo", "Retry must preserve selected scenario");
}
