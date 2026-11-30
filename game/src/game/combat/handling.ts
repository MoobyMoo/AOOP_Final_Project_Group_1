// Gun handling: scatter, recoil and aim-down-sights for the Kingpin (Moo 2026-11-15: "the recoil on the gun on our
// crosshair", "the spread that gets narrower if we don't move", "aim down sights that zooms in a bit and reduces
// spread"). Duckov's mechanism, ported from the decompiled source (POLISH_FINDINGS 16); numbers in weapons.ts
// KINGPIN_HANDLING, all live-tunable under ?tune (core/tune.ts).
//   ADS     aim amount moves toward 1 at 1/adsTime per second while the button is held and nothing else is running
//           (sprint, dash, reload, melee, healing, equipping all drop it, as Duckov's IsInAdsInput), back at >= 4/s.
//   scatter rest/max/grow/recover lerped hip -> ADS by the aim amount; grows after each shot, recovers at
//           recover x grow x shots/s; the live cone is that x the movement multiplier.
//   recoil  a screen-space kick added to the cursor before it is turned into the aim point, so the crosshair, the aim
//           yaw and the next shot all see it, then it settles back (InputManager.AddRecoil / ProcessMousePosViaRecoil).

import type { Intent } from "../core/input";
import { KINGPIN, KINGPIN_HANDLING, PLAYER } from "./weapons";
import { tuneObject } from "../core/tune";
import { refreshGun } from "./gunstats";
import type { Player } from "../core/state";
import { simRandom } from "../core/state";

// ?tune "gun" edits the Kingpin's handling row; every other gun reads its own row in guns.ts
tuneObject(
  "gun",
  KINGPIN_HANDLING,
  {
    rest: { min: 0, max: 30, step: 0.1, label: "hip scatter at rest (deg)" },
    max: { min: 0, max: 60, step: 0.5, label: "hip scatter max" },
    grow: { min: 0, max: 30, step: 0.1, label: "hip grow per shot" },
    recover: { min: 0, max: 3, step: 0.01, label: "hip recover (x grow x shots/s)" },
    restAds: { min: 0, max: 30, step: 0.1, label: "ADS scatter at rest" },
    maxAds: { min: 0, max: 60, step: 0.5, label: "ADS scatter max" },
    growAds: { min: 0, max: 30, step: 0.1, label: "ADS grow per shot" },
    recoverAds: { min: 0, max: 3, step: 0.01, label: "ADS recover" },
    walk: { min: 0, max: 4, step: 0.05, label: "moving: + x at walk speed" },
    sprint: { min: 0, max: 6, step: 0.05, label: "sprinting: + extra" },
    adsMove: { min: 0, max: 1, step: 0.05, label: "ADS keeps this much of the move penalty" },
    moveRate: { min: 0.5, max: 40, step: 0.5, label: "move penalty ease /s" },
    vMin: { min: 0, max: 3, step: 0.01, label: "recoil V min" },
    vMax: { min: 0, max: 3, step: 0.01, label: "recoil V max" },
    hMin: { min: -3, max: 3, step: 0.01, label: "recoil H min" },
    hMax: { min: -3, max: 3, step: 0.01, label: "recoil H max" },
    scaleV: { min: 0, max: 150, step: 1, label: "recoil V scale (px @1440)" },
    scaleH: { min: 0, max: 150, step: 1, label: "recoil H scale (px @1440)" },
    recoilTime: { min: 0.01, max: 0.3, step: 0.005, label: "kick time (s)" },
    recoverDelay: { min: 0, max: 0.5, step: 0.01, label: "hold before settle (s)" },
    recoverSpeed: { min: 20, max: 3000, step: 10, label: "settle speed (px/s @1440)" },
    recoilMul: { min: 0, max: 4, step: 0.05, label: "recoil multiplier" },
    first: { min: 0.3, max: 2, step: 0.01, label: "first shot's vertical kick x" },
    climb: { min: 0, max: 0.2, step: 0.005, label: "climb: + vertical kick per shot in a string" },
    zig: { min: 0, max: 1, step: 0.05, label: "zigzag: sideways kick alternates" },
    adsTime: { min: 0.05, max: 1.5, step: 0.01, label: "ADS time (s)" },
    adsWalk: { min: 0.1, max: 1, step: 0.01, label: "ADS walk multiplier" },
    adsDist: { min: 1, max: 4, step: 0.01, label: "ADS camera lead factor (bare gun)" },
    adsFov: { min: 0.6, max: 1, step: 0.005, label: "ADS FOV scale" },
  },
  { note: "Kingpin scatter / recoil / ADS (combat/handling.ts); other guns: combat/guns.ts" },
);
tuneObject("kingpin", KINGPIN, {
  interval: { min: 0.05, max: 1, step: 0.01, label: "seconds between shots" },
  damage: { min: 1, max: 80, step: 1 },
  range: { min: 4, max: 40, step: 0.5 },
  reload: { min: 0.2, max: 4, step: 0.05, label: "reload (s)" },
  magnet: { min: 0, max: 0.5, step: 0.005, label: "magnet hip (rad)" },
  magnetAds: { min: 0, max: 0.5, step: 0.005, label: "magnet ADS (rad)" },
  critMult: { min: 1, max: 4, step: 0.05 },
  noise: { min: 0, max: 30, step: 0.5 },
});

// Attachments (combat/gunstats.ts): the modded numbers come from GUN (scatter rest/max/grow, recoil scale, ADS time);
// the rest of the handling numbers are read straight from H.
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const toward = (v: number, to: number, step: number) => (Math.abs(to - v) <= step ? to : v + Math.sign(to - v) * step);
// Each player's handling state is hero.handling (combat/gun-in-hand.ts newHandling): the scatter, the aim amount, the
// movement multiplier, the recoil offset and the kick in progress. GUN below is the player's hand.stats, H its base
// handling.
const shotsPerSecond = (hero: Player) => 1 / Math.max(0.01, hero.hand.stats.interval);
export const restScatter = (hero: Player) => lerp(hero.hand.stats.rest, hero.hand.stats.restAds, hero.handling.ads);
export const maxScatter = (hero: Player) => lerp(hero.hand.stats.max, hero.hand.stats.maxAds, hero.handling.ads);
const growScatter = (hero: Player) => lerp(hero.hand.stats.grow, hero.hand.stats.growAds, hero.handling.ads);
/** degrees per second back toward rest (Duckov: lerp(rec, recADS, ads) x ScatterGrow x ShootSpeed) */
export const recoverScatter = (hero: Player) =>
  lerp(hero.hand.h.recover, hero.hand.stats.recoverAds, hero.handling.ads) * growScatter(hero) * shotsPerSecond(hero);
/** the cone a round leaves in right now, degrees (Duckov CurrentScatter = scatterBeforeControl x character
 *  multiplier) */
export const currentScatter = (hero: Player) => hero.handling.scatter * hero.handling.move;
export function resetHandling(hero: Player) {
  refreshGun(hero);
  const HS = hero.handling;
  HS.scatter = hero.hand.stats.rest;
  HS.ads = 0;
  HS.move = 1;
  HS.rx = HS.ry = 0;
  HS.shots = 0;
  HS.string = 0;
  HS.since = 1e9;
  HS.kickT = 1e9;
  HS.mouseX = HS.mouseY = NaN;
}
/** Duckov IsInAdsInput: the button, and no sprint or other action running */
const adsInput = (hero: Player, i: Intent) =>
  i.ads && !hero.sprinting && hero.rollT < 0 && hero.meleeT < 0 && hero.reloadT < 0 && !hero.useItem && !hero.equipping;
const pxScale = () => innerHeight / 1440;
/** a string of shots ends after this long without one (s), or two of the gun's intervals if that is longer */
const STRING_GAP = 0.3;
/** the climb stops adding after this many shots in a string */
const CLIMB_SHOTS = 10;

/** per sim step, before the aim point is picked */
export function updateHandling(hero: Player, dt: number, i: Intent) {
  const HS = hero.handling,
    GUN = hero.hand.stats,
    H = hero.hand.h;
  const want = adsInput(hero, i);
  hero.ads = want;
  const rate = 1 / Math.max(0.01, GUN.adsTime);
  HS.ads = toward(HS.ads, want ? 1 : 0, dt * (want ? rate : Math.max(rate, 4)));
  // scatter: clamp to max, then recover toward rest (6x when below it, after ADS lowered the floor's opposite)
  const rest = restScatter(hero),
    max = maxScatter(hero);
  if (HS.scatter > max) HS.scatter = max;
  HS.scatter = toward(HS.scatter, rest, recoverScatter(hero) * dt * (HS.scatter < rest ? 6 : 1));
  // movement multiplier: walk share of the walk speed, plus the sprint extra, eased
  const speed = Math.hypot(hero.vel.x, hero.vel.z),
    walkK = Math.min(1, speed / PLAYER.speed);
  const target = 1 + (H.walk * walkK + (hero.sprinting ? H.sprint : 0)) * lerp(1, H.adsMove, HS.ads);
  HS.move += (target - HS.move) * (1 - Math.exp(-dt * H.moveRate));
  // recoil: the kick runs over HS.kickDur, then holds, then settles at recoverSpeed
  const ndc = i.aimNdc;
  if (ndc) {
    const mx = ndc.x * innerWidth * 0.5,
      my = ndc.y * innerHeight * 0.5;
    if (Number.isFinite(HS.mouseX)) {
      // moving the mouse against the kick cancels that much of it (Duckov's counter-pull)
      const len = Math.hypot(HS.rx, HS.ry);
      if (len > 1e-3) {
        const pull = -((mx - HS.mouseX) * HS.rx + (my - HS.mouseY) * HS.ry) / len;
        if (pull > 0) {
          const k = Math.max(0, len - pull) / len;
          HS.rx *= k;
          HS.ry *= k;
        }
      }
    }
    HS.mouseX = mx;
    HS.mouseY = my;
  } else {
    HS.rx = HS.ry = 0;
    HS.mouseX = HS.mouseY = NaN;
  }
  let step = Math.min(dt, Math.max(0, HS.kickDur - HS.kickT));
  if (step > 0) {
    HS.rx += ((HS.kickX * step) / HS.kickDur) * pxScale();
    HS.ry += ((HS.kickY * step) / HS.kickDur) * pxScale();
  } else if (HS.kickT > H.recoverDelay) {
    const len = Math.hypot(HS.rx, HS.ry);
    if (len > 0) {
      step = H.recoverSpeed * pxScale() * dt;
      const k = Math.max(0, len - step) / len;
      HS.rx *= k;
      HS.ry *= k;
    }
  }
  HS.kickT += dt;
  HS.since += dt;
}
/** the cursor with the recoil offset, in NDC (what the aim point is picked from) */
export function kickedNdc(hero: Player, ndc: { x: number; y: number }) {
  const HS = hero.handling;
  return { x: ndc.x + HS.rx / (innerWidth * 0.5), y: ndc.y + HS.ry / (innerHeight * 0.5) };
}
/** one more pellet's yaw deviation (rad) inside the current cone, without growing it (a shotgun's extra pellets) */
export const scatterDev = (hero: Player) => ((simRandom() - 0.5) * currentScatter(hero) * Math.PI) / 180;
/** a shot leaves: returns its yaw deviation (rad) inside the current cone, then grows scatter and starts the kick */
export function onShot(hero: Player, heroPx: { x: number; y: number } | null): number {
  const HS = hero.handling,
    GUN = hero.hand.stats,
    H = hero.hand.h;
  const dev = scatterDev(hero);
  HS.scatter = Math.min(maxScatter(hero), Math.max(restScatter(hero), HS.scatter + growScatter(hero)));
  HS.shots++;
  HS.string = HS.since > Math.max(STRING_GAP, 2 * GUN.interval) ? 0 : HS.string + 1;
  HS.since = 0;
  // kick direction: outward along hero -> cursor on screen (V) and across it (H, Duckov's -Perpendicular)
  if (heroPx && hero.intent.aimNdc) {
    const cx = hero.intent.aimNdc.x * innerWidth * 0.5 + HS.rx - heroPx.x,
      cy = hero.intent.aimNdc.y * innerHeight * 0.5 + HS.ry - heroPx.y;
    const l = Math.hypot(cx, cy) || 1,
      nx = cx / l,
      ny = cy / l;
    // the gun's shape over the string: a first-shot kick, a climb that builds, a zigzag that swaps sides each shot
    // (the two draws stay in their old order: vertical, then sideways)
    const shape = (HS.string === 0 ? H.first : 1) * (1 + H.climb * Math.min(HS.string, CLIMB_SHOTS)),
      side = HS.string % 2 === 0 ? 1 : -1,
      hZig = side * 0.5 * (Math.abs(H.hMin) + Math.abs(H.hMax));
    const v = lerp(H.vMin, H.vMax, simRandom()) * GUN.scaleV * H.recoilMul * shape,
      h = lerp(lerp(H.hMin, H.hMax, simRandom()), hZig, H.zig) * GUN.scaleH * H.recoilMul;
    HS.kickX = nx * v + h * ny;
    HS.kickY = ny * v - h * nx;
    HS.kickDur = Math.max(0.005, Math.min(H.recoilTime, 1 / shotsPerSecond(hero)));
    HS.kickT = 0;
  }
  return dev;
}
