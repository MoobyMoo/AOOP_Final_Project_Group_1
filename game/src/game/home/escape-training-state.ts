export type TrainingInput = { x: number; y: number; sprint: boolean; fire: boolean; use: boolean; reload: boolean; heal: boolean; aimX: number; aimY: number };
export const TRAINING_SCENARIOS = {
  breakout: { name: "Patrol breakout", hp: 100, seconds: 150, description: "Recover supplies, evade armed patrols and extract within 150 seconds." },
  injured: { name: "Wounded escape", hp: 35, seconds: 150, description: "Start with 35 health. Find cover, use your single first-aid kit and recover supplies before extracting." },
  cargo: { name: "Heavy cargo recovery", hp: 100, seconds: 180, description: "Recover a heavy assembly. Once collected, movement slows and sprinting is unavailable. Extract within 180 seconds." },
} as const;
export type TrainingScenario = keyof typeof TRAINING_SCENARIOS;
type Shot = { x: number; y: number; vx: number; vy: number; enemy: boolean; life: number };
export const TRAINING_COVER = [
  { x: 190, y: 235, w: 55, h: 125 }, { x: 335, y: 155, w: 70, h: 100 },
  { x: 500, y: 260, w: 95, h: 45 }, { x: 625, y: 140, w: 40, h: 80 },
];
export const TRAINING_SUPPLY = { x: 660, y: 75 };
export const TRAINING_EXIT = { x: 725, y: 350, r: 36 };
const blocked = (x: number, y: number, radius = 0) => TRAINING_COVER.some(b =>
  x > b.x - radius && x < b.x + b.w + radius && y > b.y - radius && y < b.y + b.h + radius);
export function trainingSight(x: number, y: number, tx: number, ty: number) {
  const steps = Math.ceil(Math.hypot(tx - x, ty - y) / 4);
  for (let i = 0; i <= steps; i++) if (blocked(x + (tx - x) * i / Math.max(1, steps), y + (ty - y) * i / Math.max(1, steps))) return false;
  return true;
}
export function createEscapeTraining(scenario: TrainingScenario = "breakout") {
  return {
    scenario,
    phase: "briefing" as "briefing" | "active" | "escaped" | "failed", reason: "",
    x: 70, y: 350, hp: TRAINING_SCENARIOS[scenario].hp as number, stamina: 100, rounds: 8, reload: 0, cooldown: 0, invulnerable: 0,
    medkits: 1, healLatch: false, time: 0, shots: 0, hits: 0, damage: 0,
    supply: false, search: 0, extract: 0, coveredShots: 0, notice: "",
    enemies: [
      { x: 430, y: 85, homeX: 430, homeY: 85, hp: 2, alert: 0, cooldown: 1.3 },
      { x: 690, y: 245, homeX: 690, homeY: 245, hp: 2, alert: 0, cooldown: 1.6 },
      { x: 235, y: 85, homeX: 235, homeY: 85, hp: 2, alert: 0, cooldown: 1.9 },
    ],
    bullets: [] as Shot[],
  };
}
export type EscapeTraining = ReturnType<typeof createEscapeTraining>;
export function trainingPerformance(s: EscapeTraining) {
  const escaped = s.phase === "escaped";
  const timeScore = Math.max(0, 25 * (1 - s.time / TRAINING_SCENARIOS[s.scenario].seconds));
  const safetyScore = Math.max(0, 30 - s.damage * .5);
  const coverScore = s.damage === 0 ? 10 : Math.min(10, s.coveredShots * 2);
  const score = escaped ? Math.min(100, Math.round(35 + timeScore + safetyScore + coverScore)) : 0;
  const rating = !escaped ? "Retry" : score >= 85 ? "S" : score >= 70 ? "A" : score >= 55 ? "B" : "C";
  const tips = [
    s.damage > 0 ? "Break enemy sight behind cover before healing or extracting." : "Safe route: you avoided all incoming damage.",
    s.time > TRAINING_SCENARIOS[s.scenario].seconds * .7 ? "Plan the return route before collecting supplies to save time." : "Keep this efficient route in mind for real expeditions.",
    s.coveredShots > 0 ? `Cover stopped ${s.coveredShots} incoming shots. Keep solid walls between you and patrols.` : s.damage > 0 ? "Use the marked walls to intercept bullets instead of crossing exposed ground." : "Avoiding detection is as effective as fighting from cover.",
  ];
  return { rating, score, tips };
}
export function stepEscapeTraining(s: EscapeTraining, input: TrainingInput, elapsed: number) {
  if (s.phase !== "active") return;
  const dt = Math.max(0, Math.min(.05, elapsed));
  s.time += dt;
  s.invulnerable = Math.max(0, s.invulnerable - dt); s.cooldown = Math.max(0, s.cooldown - dt);
  if (s.reload > 0) { s.reload = Math.max(0, s.reload - dt); if (!s.reload) s.rounds = 8; }
  if (input.reload && !s.reload && s.rounds < 8) s.reload = 1.2;
  if (input.heal && !s.healLatch && s.medkits && s.hp < 100) { s.hp = Math.min(100, s.hp + 35); s.medkits--; s.notice = "Practice first aid used. Find cover before continuing."; }
  s.healLatch = input.heal;
  const heavy = s.scenario === "cargo" && s.supply;
  const moving = Math.hypot(input.x, input.y), sprint = !heavy && input.sprint && moving > 0 && s.stamina > 5;
  s.stamina = Math.max(0, Math.min(100, s.stamina + (sprint ? -30 : 22) * dt));
  const speed = heavy ? 85 : sprint ? 195 : 125, length = Math.max(1, moving);
  const nx = Math.max(12, Math.min(788, s.x + input.x / length * speed * dt));
  const ny = Math.max(12, Math.min(408, s.y + input.y / length * speed * dt));
  if (!blocked(nx, s.y, 11)) s.x = nx;
  if (!blocked(s.x, ny, 11)) s.y = ny;
  const shoot = (x: number, y: number, tx: number, ty: number, enemy: boolean) => {
    const distance = Math.hypot(tx - x, ty - y) || 1, velocity = enemy ? 220 : 600;
    s.bullets.push({ x, y, vx: (tx - x) / distance * velocity, vy: (ty - y) / distance * velocity, enemy, life: 3 });
  };
  if (input.fire && s.rounds > 0 && !s.reload && !s.cooldown) {
    shoot(s.x, s.y, input.aimX, input.aimY, false); s.rounds--; s.shots++; s.cooldown = .22;
  }
  for (const [index, enemy] of s.enemies.entries()) {
    if (enemy.hp <= 0) continue;
    const sees = Math.hypot(enemy.x - s.x, enemy.y - s.y) < (sprint ? 370 : 310) && trainingSight(enemy.x, enemy.y, s.x, s.y);
    enemy.alert = Math.max(0, Math.min(1, enemy.alert + (sees ? dt * 1.5 : -dt * 1.2)));
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    if (!sees) enemy.x = enemy.homeX + Math.sin(s.time * .65 + index) * 35;
    if (sees && enemy.alert >= 1 && !enemy.cooldown) { shoot(enemy.x, enemy.y, s.x, s.y, true); enemy.cooldown = 1.25; }
  }
  let damaged = false;
  for (const bullet of s.bullets) {
    bullet.life -= dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(bullet.vx, bullet.vy) * dt / 4));
    for (let i = 0; i < steps && bullet.life > 0; i++) {
      bullet.x += bullet.vx * dt / steps; bullet.y += bullet.vy * dt / steps;
      if (blocked(bullet.x, bullet.y)) { bullet.life = 0; if (bullet.enemy) s.coveredShots++; continue; }
      if (bullet.enemy && Math.hypot(bullet.x - s.x, bullet.y - s.y) < 12) {
        bullet.life = 0;
        if (!s.invulnerable) { s.hp -= 14; s.damage += 14; s.invulnerable = .65; damaged = true; s.notice = "Incoming fire! Move behind cover to break enemy sight."; }
      } else if (!bullet.enemy) {
        const enemy = s.enemies.find(e => e.hp > 0 && Math.hypot(e.x - bullet.x, e.y - bullet.y) < 15);
        if (enemy) { enemy.hp--; bullet.life = 0; s.hits++; }
      }
    }
  }
  s.bullets = s.bullets.filter(b => b.life > 0 && b.x >= 0 && b.x <= 800 && b.y >= 0 && b.y <= 420);
  if (!s.supply) {
    s.search = input.use && Math.hypot(s.x - TRAINING_SUPPLY.x, s.y - TRAINING_SUPPLY.y) < 34 && !damaged ? s.search + dt : 0;
    if (s.search >= 1) { s.supply = true; s.notice = "Mission supplies secured. Return to the blue extraction ring."; }
  }
  s.extract = s.supply && input.use && Math.hypot(s.x - TRAINING_EXIT.x, s.y - TRAINING_EXIT.y) < TRAINING_EXIT.r && !damaged ? s.extract + dt : 0;
  if (damaged) { s.extract = 0; s.search = 0; }
  if (s.hp <= 0 || s.time >= TRAINING_SCENARIOS[s.scenario].seconds) { s.phase = "failed"; s.reason = s.hp <= 0 ? "Caught in enemy fire" : "Extraction window closed"; }
  else if (s.extract >= 3) { s.phase = "escaped"; s.reason = "Mission supplies extracted safely"; }
}
