import type { SaveV1 } from "../contracts";
export const DAY_SECONDS = 420, NIGHT_SECONDS = 180, CYCLE_SECONDS = DAY_SECONDS + NIGHT_SECONDS;
export const worldClock = { elapsed: 0, enabled: false, speed: 1 };
export function beginWorldClock(elapsed: number | undefined, enabled: boolean) {
  worldClock.elapsed = typeof elapsed === "number" && Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : 0;
  worldClock.enabled = enabled; worldClock.speed = 1;
}
export const worldPhase = () => worldClock.elapsed % CYCLE_SECONDS;
export const isWorldNight = () => worldClock.enabled && worldPhase() >= DAY_SECONDS;
export function nextWorldTransition() {
  const phase = worldPhase(), night = phase >= DAY_SECONDS;
  const seconds = Math.max(0,(night ? CYCLE_SECONDS : DAY_SECONDS)-phase);
  return {next:night ? "Dawn" : "Nightfall",worldSeconds:Math.ceil(seconds),seconds:Math.ceil(seconds/Math.max(1,worldClock.speed))};
}
export const nightDamageScale = () => isWorldNight() ? 1.25 : 1;
export function stepWorldClock(save: SaveV1, dt: number) {
  if (!worldClock.enabled) return;
  worldClock.elapsed += dt * worldClock.speed;
  save.worldTime = worldClock.elapsed;
}
export function worldClockLabel() {
  const phase = worldPhase();
  const hour = phase < DAY_SECONDS ? 6 + phase / DAY_SECONDS * 12 : (18 + (phase - DAY_SECONDS) / NIGHT_SECONDS * 12) % 24;
  return `Day ${Math.floor(worldClock.elapsed / CYCLE_SECONDS) + 1} · ${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.floor(hour % 1 * 60)).padStart(2, "0")} · ${isWorldNight() ? "Night · danger increased" : "Daytime"}`;
}
export function nightBlend() {
  if (!worldClock.enabled) return 0;
  const phase = worldPhase();
  return Math.max(0, Math.min(1, (phase - DAY_SECONDS + 20) / 40, (CYCLE_SECONDS - phase) / 20));
}
