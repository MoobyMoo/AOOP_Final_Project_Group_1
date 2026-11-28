// The hero in the sea: steps the player's own SwimState (hero.swim, actors/swim-state.ts) and turns the step's events
// into sounds, rings, bubbles, the blue edge and the raid log. The HUD lines are the controller's (actors/player.ts
// reads the returned events), so this module stays out of the HUD's import graph. Each player has its own state; only
// the local player's screen shows the tint.
import * as THREE from "three";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { floatText } from "../../fx";
import { waterSurface } from "../world/terrain-height";
import { createSwimEvents, resetSwim, updateSwim, drownTint, type SwimEvents } from "./swim";
import { ring, bubbles, setTint, updateSwimFx } from "./swimfx";
import type { Player } from "../core/state";
import { cosmeticRandom } from "../core/rngs";

const ev = createSwimEvents();
const glubAt = new THREE.Vector3();

/** start of a raid */
export function resetHeroSwim(hero: Player) {
  resetSwim(hero.swim);
  setTint(0);
}
/** once per sim step after the hero moved; returns the step's events (shared, valid until the next step) */
export function stepHeroSwim(hero: Player, dt: number, sprinting: boolean, moving: boolean): SwimEvents {
  updateSwim(hero, hero.swim, dt, sprinting, moving, ev);
  if (ev.entered) enterDeep(hero);
  if (ev.left) sfx("impactWater", 0.6);
  if (ev.damage > 0) recordDrown(hero, ev.damage);
  if (ev.glub) glub(hero);
  if (ev.gasp) sfx("hurt", 0.8);
  if (ev.drowned) G.factionLog.deathCause = "sea";
  if (ev.wake > 0) ring(G.stage.scene, hero.pp.x, hero.pp.z, ev.wake, ev.wake > 0.6 ? 0.4 : 0.55);
  setTint(drownTint(hero, hero.swim));
  updateSwimFx(dt);
  return ev;
}
function enterDeep(hero: Player) {
  sfx("splash", 0.5);
  ring(G.stage.scene, hero.pp.x, hero.pp.z, 1.2, 0.9);
}
function recordDrown(hero: Player, n: number) {
  hero.log.hurt += n;
  G.factionLog.damage.sea = (G.factionLog.damage.sea ?? 0) + n;
}
function glub(hero: Player) {
  bubbles(G.stage.scene, hero.pp.x, hero.pp.z, 5);
  sfx("impactWater", 0.45);
  glubAt.set(hero.pp.x, waterSurface(hero.pp.x, hero.pp.z) + 1.6, hero.pp.z);
  floatText("glub", glubAt, "#d6f4ff", 18, (cosmeticRandom() - 0.5) * 30);
}
/** a wading step: a plop and a quiet splash instead of sand, and a small ring */
export function wadeStep(hero: Player) {
  sfx("impactWater", 0.35);
  sfx("splash", 0.18);
  ring(G.stage.scene, hero.pp.x, hero.pp.z, 0.35, 0.5);
}
