// What each player keeps about the gun in its hand (co-op prep, code-health D; ARCHITECTURE.md "The players"). These
// used to be module singletons, so a second player would have shared the first one's gun. Every Player now holds its
// own (core/state.ts createPlayer), and the systems act on the player they are handed:
// - hand: the gun row in hand, its base handling, the live stats with the fitted attachments, and the reload loop's
//   view of it (combat/gunstats.ts refreshGun fills it);
// - handling: the scatter, the aim amount, the movement multiplier and the recoil kick (combat/handling.ts);
// - reloadLoop: the reload in progress (combat/reload.ts).
// A leaf module (data imports only), so core/state.ts can build them without an import cycle.
import { GUNS } from "./guns";
import type { GunDef, Handling } from "./gun-types";
import type { GunSound } from "../core/audio";

/** the Kingpin's numbers until refreshGun has run (the empty slot reads as the Kingpin too, so readers always see a
 *  valid gun; stats.armed says if one is in hand) */
export function newGunInHand() {
  const arm: GunDef = GUNS.kingpin45;
  const h: Handling = arm.h;
  return {
    /** the gun row in hand (combat/guns.ts) */
    arm,
    /** its base handling */
    h,
    /** the live, modified stats. Scatter and recoil are already multiplied through (rest/max/grow, scaleV/scaleH) */
    stats: {
      id: "kingpin45",
      armed: true,
      rest: h.rest,
      max: h.max,
      grow: h.grow,
      restAds: h.restAds,
      maxAds: h.maxAds,
      growAds: h.growAds,
      recoverAds: h.recoverAds,
      scaleV: h.scaleV,
      scaleH: h.scaleH,
      adsTime: h.adsTime,
      adsDist: h.adsDist,
      adsFov: h.adsFov,
      range: arm.range,
      bulletSpeed: arm.bulletSpeed,
      noise: arm.noise,
      mag: arm.mag,
      reload: arm.reload,
      critMult: arm.critMult,
      moveSpeed: 1,
      damage: arm.damage,
      pellets: arm.pellets,
      interval: arm.interval,
      pen: arm.pen,
      /** Duckov ItemAgent_Gun.Silenced: sound range below 0.95 x the gun's own; the shot then plays muffled */
      suppressed: false,
    },
    /** the reload loop's view of the gun (combat/reload.ts startReload) */
    def: {
      mag: arm.mag,
      reload: arm.reload,
      reloadMode: arm.reloadMode,
      perRound: arm.perRound,
      autoReload: arm.autoReload,
      sound: arm.sound,
    },
  };
}
export type GunInHand = ReturnType<typeof newGunInHand>;
/** the live stats of a gun in hand (combat/gunstats.ts statsFor plus the row's damage, pellets, interval, pen) */
export type GunStats = GunInHand["stats"];

/** live handling state (read by the HUD, the camera and the capture tools; combat/handling.ts writes it) */
export function newHandling() {
  return {
    /** Duckov scatterBeforeControl: degrees, before the movement multiplier */
    scatter: 6,
    /** aim amount 0..1 */
    ads: 0,
    /** movement multiplier on the cone */
    move: 1,
    /** recoil offset of the cursor, CSS px, y up */
    rx: 0,
    ry: 0,
    shots: 0,
    /** the kick in progress (px at 1440 tall, over kickDur seconds; kickT since it started) */
    kickX: 0,
    kickY: 0,
    kickT: 1e9,
    kickDur: 0.06,
    /** the cursor last step (CSS px), for the counter-pull; NaN when there is none */
    mouseX: NaN,
    mouseY: NaN,
  };
}
export type HandlingState = ReturnType<typeof newHandling>;

/** the reload in progress (combat/reload.ts) */
export function newReloadLoop() {
  return {
    elapsed: 0,
    need: 0,
    inserted: 0,
    mode: "mag" as GunDef["reloadMode"],
    /** G.time of the last dry click (at most one per 200 ms) */
    lastDry: -1,
    snd: { set: "pistol", gain: 1, tail: 1 } as GunSound,
  };
}
