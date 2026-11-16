// The hero in the sea: steps the hero's own SwimState (actors/hero-water.ts) and turns the step's events into sounds,
// rings, bubbles, the blue edge and the raid log. The HUD lines are the controller's (actors/player.ts reads the
// returned events), so this module stays out of the HUD's import graph. A co-op player would get a state of its own
// and only its own screen would show these.
import * as THREE from "three";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { floatText } from "../../fx";
import { SEA_Y } from "../world/terrain";
import { createSwimEvents, resetSwim, updateSwim, drownTint, type Swimmer, type SwimEvents } from "./swim";
import { heroSwim } from "./hero-water";
import { ring, bubbles, setTint, updateSwimFx } from "./swimfx";

const ev = createSwimEvents();
const glubAt = new THREE.Vector3();

/** start of a raid */
export function resetHeroSwim() {
  resetSwim(heroSwim);
  setTint(0);
}
/** once per sim step after the hero moved; returns the step's events (shared, valid until the next step) */
export function stepHeroSwim(dt: number, sprinting: boolean, moving: boolean): SwimEvents {
  updateSwim(G as unknown as Swimmer, heroSwim, dt, sprinting, moving, ev);
  if (ev.entered) enterDeep();
  if (ev.left) sfx("impactWater", 0.6);
  if (ev.damage > 0) recordDrown(ev.damage);
  if (ev.glub) glub();
  if (ev.gasp) sfx("hurt", 0.8);
  if (ev.drowned) G.factionLog.deathCause = "sea";
  if (ev.wake > 0) ring(G.stage.scene, G.pp.x, G.pp.z, ev.wake, ev.wake > 0.6 ? 0.4 : 0.55);
  setTint(drownTint(G as unknown as Swimmer, heroSwim));
  updateSwimFx(dt);
  return ev;
}
function enterDeep() {
  sfx("splash", 0.5);
  ring(G.stage.scene, G.pp.x, G.pp.z, 1.2, 0.9);
}
function recordDrown(n: number) {
  G.log.hurt += n;
  G.factionLog.damage.sea = (G.factionLog.damage.sea ?? 0) + n;
}
function glub() {
  bubbles(G.stage.scene, G.pp.x, G.pp.z, 5);
  sfx("impactWater", 0.45);
  glubAt.set(G.pp.x, SEA_Y + 1.6, G.pp.z);
  floatText("glub", glubAt, "#d6f4ff", 18, (Math.random() - 0.5) * 30);
}
/** a wading step: a plop and a quiet splash instead of sand, and a small ring */
export function wadeStep() {
  sfx("impactWater", 0.35);
  sfx("splash", 0.18);
  ring(G.stage.scene, G.pp.x, G.pp.z, 0.35, 0.5);
}
