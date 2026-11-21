// How a gun row becomes a GunDef (combat/guns.ts): Duckov's class medians as handling, the attachment slots, the shot
// sound, kick and aim magnet per class, and gun(), which fills a row's defaults. The sources and units are in
// guns.ts's header. Split from guns.ts (code-health D).
import type { AttSlot } from "../contracts";
import type { GunSound } from "../core/audio-guns";
import type { GunClass, GunDef, Handling, SightStyle } from "./gun-types";

const BULLET_SCALE = 0.7;
const DEG = Math.PI / 180;
/** Duckov's class medians (BALANCE_RANGES per-class tables) as handling. walk/sprint/adsMove/moveRate are ours
 *  (Duckov's player has no movement term; POLISH_FINDINGS 16) and the same for every gun. */
const BASE: Record<GunClass, Handling> = {
  pistol: {
    rest: 6,
    max: 16,
    grow: 7.8,
    recover: 0.5,
    restAds: 4.2,
    maxAds: 10.2,
    growAds: 6.35,
    recoverAds: 0.7,
    walk: 0.6,
    sprint: 1.5,
    adsMove: 0.5,
    moveRate: 8,
    vMin: 0.833,
    vMax: 1.167,
    hMin: -0.5,
    hMax: 0.5,
    scaleV: 30,
    scaleH: 30,
    recoilTime: 0.05,
    recoverDelay: 0.08,
    recoverSpeed: 550,
    recoilMul: 1,
    first: 1,
    climb: 0,
    zig: 0,
    adsTime: 0.35,
    adsWalk: 0.5,
    adsDist: 1,
    adsFov: 0.93,
  },
  smg: {
    rest: 6,
    max: 13.5,
    grow: 3.54,
    recover: 0.3,
    restAds: 3.2,
    maxAds: 9.35,
    growAds: 2.26,
    recoverAds: 0.44,
    walk: 0.6,
    sprint: 1.5,
    adsMove: 0.5,
    moveRate: 8,
    vMin: 0.778,
    vMax: 1.22,
    hMin: -0.478,
    hMax: 0.5,
    scaleV: 22.1,
    scaleH: 20.4,
    recoilTime: 0.05,
    recoverDelay: 0.1,
    recoverSpeed: 550,
    recoilMul: 1,
    first: 1,
    climb: 0,
    zig: 0,
    adsTime: 0.45,
    adsWalk: 0.55,
    adsDist: 1,
    adsFov: 0.93,
  },
  rifle: {
    rest: 9.03,
    max: 31.5,
    grow: 7.83,
    recover: 0.25,
    restAds: 2.85,
    maxAds: 8.9,
    growAds: 2.4,
    recoverAds: 0.45,
    walk: 0.6,
    sprint: 1.5,
    adsMove: 0.5,
    moveRate: 8,
    vMin: 0.891,
    vMax: 1.11,
    hMin: -0.4,
    hMax: 0.576,
    scaleV: 38.6,
    scaleH: 39.4,
    recoilTime: 0.075,
    recoverDelay: 0.12,
    recoverSpeed: 500,
    recoilMul: 1,
    first: 1,
    climb: 0,
    zig: 0,
    adsTime: 0.6,
    adsWalk: 0.45,
    adsDist: 1,
    adsFov: 0.93,
  },
  // shotgun ADS max: the class median (50) sits above the hip max (42) because the population mixes pump and semi
  // guns; ours clamps the aimed ceiling to the hip one so aiming never widens a cone
  shotgun: {
    rest: 25,
    max: 42,
    grow: 13,
    recover: 0.5,
    restAds: 20.3,
    maxAds: 42,
    growAds: 12,
    recoverAds: 0.5,
    walk: 0.6,
    sprint: 1.5,
    adsMove: 0.5,
    moveRate: 8,
    vMin: 0.857,
    vMax: 1.14,
    hMin: -0.5,
    hMax: 0.5,
    scaleV: 90,
    scaleH: 68,
    recoilTime: 0.08,
    recoverDelay: 0.2,
    recoverSpeed: 550,
    recoilMul: 1,
    first: 1,
    climb: 0,
    zig: 0,
    adsTime: 0.5,
    adsWalk: 0.6,
    adsDist: 1,
    adsFov: 0.93,
  },
  // snipers: the hip cone is huge on purpose (Duckov: 25 deg rest, 51 deg grow); the aimed rest cone is 1 deg. Our
  // FOV narrows at full aim on top of the lead factor (ours: Duckov's camera only leans)
  sniper: {
    rest: 25,
    max: 35,
    grow: 51,
    recover: 0.3,
    restAds: 1,
    maxAds: 30,
    growAds: 30,
    recoverAds: 0.7,
    walk: 0.6,
    sprint: 1.5,
    adsMove: 0.5,
    moveRate: 8,
    vMin: 0.926,
    vMax: 1.08,
    hMin: -0.455,
    hMax: 0.5,
    scaleV: 97.5,
    scaleH: 83,
    recoilTime: 0.1,
    recoverDelay: 0.15,
    recoverSpeed: 300,
    recoilMul: 1,
    first: 1,
    climb: 0,
    zig: 0,
    adsTime: 0.75,
    adsWalk: 0.4,
    adsDist: 1.54,
    adsFov: 0.8,
  },
  // the belt-fed rifles (75-round gun stat#110913): scatter = stat x ScatterFactor 39, recover from the rifle medians
  lmg: {
    rest: 12,
    max: 35.3,
    grow: 8.3,
    recover: 0.25,
    restAds: 3.5,
    maxAds: 9.9,
    growAds: 3.05,
    recoverAds: 0.45,
    walk: 0.6,
    sprint: 1.5,
    adsMove: 0.5,
    moveRate: 8,
    vMin: 0.891,
    vMax: 1.11,
    hMin: -0.4,
    hMax: 0.576,
    scaleV: 45.45,
    scaleH: 54,
    recoilTime: 0.1,
    recoverDelay: 0.12,
    recoverSpeed: 500,
    recoilMul: 1,
    first: 1,
    climb: 0,
    zig: 0,
    adsTime: 0.8,
    adsWalk: 0.4,
    adsDist: 1,
    adsFov: 0.93,
  },
};
const hand = (cls: GunClass, over: Partial<Handling> = {}): Handling => ({ ...BASE[cls], ...over });
/** attachment slots per class (POLISH_FINDINGS "Attachments" A1 and the measured slot sets): pistols Muzzle/Tec/Mag
 *  (the Kingpin takes the hand cannon's four, with a sight); a full rifle has all six; the pump shotgun Scope/Muzzle/
 *  Stock/Tec (stat#110888); bolt snipers Scope/Muzzle/Mag plus Stock (stat#110918); the belt-fed rifle all six */
const SLOTS: Record<string, readonly AttSlot[]> = {
  pistol: ["muzzle", "mag", "laser"],
  hand: ["sight", "muzzle", "mag", "laser"],
  smg: ["sight", "muzzle", "grip", "stock", "laser", "mag"],
  smgQuiet: ["sight", "grip", "stock", "laser", "mag"],
  rifle: ["sight", "muzzle", "grip", "stock", "laser", "mag"],
  rifleLow: ["sight", "muzzle", "stock", "mag"],
  shotgun: ["sight", "muzzle", "stock", "laser"],
  single: ["muzzle", "stock"],
  semiShot: ["sight", "muzzle", "grip", "stock", "laser", "mag"],
  sniper: ["sight", "muzzle", "stock", "mag"],
  lmg: ["sight", "muzzle", "grip", "stock", "laser", "mag"],
};
/** shot sound per class: each class has its own ElevenLabs layer set (research/audio/QUEUE.md "Guns by class"); the
 *  class loudness lives in the set's mix (core/audio.ts MIX), so gain stays 1; tail = how long the tail may ring (s) */
const SOUND: Record<GunClass, GunSound> = {
  pistol: { set: "pistol", gain: 1, tail: 1.4 },
  smg: { set: "smg", gain: 1, tail: 0.6 },
  rifle: { set: "rifle", gain: 1, tail: 1.3 },
  shotgun: { set: "shotgun", gain: 1, tail: 1.7 },
  sniper: { set: "sniper", gain: 1, tail: 3 },
  lmg: { set: "lmg", gain: 1, tail: 1.1 },
};
/** draw time per class (s): a gun's row may set its own. Duckov's holdStadyTime is 0.15 for every gun; ours grows
 *  with the gun's bulk so a swap to a long gun costs a beat (gun identity, 2026-11-21) */
const DRAW: Record<GunClass, number> = { pistol: 0.15, smg: 0.2, rifle: 0.3, shotgun: 0.3, sniper: 0.45, lmg: 0.6 };
const SIGHT: Record<GunClass, SightStyle> = {
  pistol: "cross",
  smg: "tee",
  rifle: "cross",
  shotgun: "brackets",
  sniper: "post",
  lmg: "tee",
};
const KICK: Record<GunClass, number> = { pistol: 1, smg: 0.55, rifle: 0.8, shotgun: 2.2, sniper: 2.6, lmg: 0.9 };
const MAGNET: Record<GunClass, [number, number]> = {
  pistol: [7, 10],
  smg: [6, 9],
  rifle: [5, 9],
  shotgun: [9, 11],
  sniper: [3, 8],
  lmg: [5, 8],
};

type Row = Omit<
  GunDef,
  | "h"
  | "slots"
  | "magnet"
  | "magnetAds"
  | "kick"
  | "sound"
  | "pellets"
  | "perRound"
  | "autoReload"
  | "pen"
  | "reloadMode"
  | "draw"
  | "sight"
> &
  Partial<Pick<GunDef, "pellets" | "perRound" | "autoReload" | "pen" | "reloadMode" | "kick" | "draw" | "sight">> & {
    h?: Partial<Handling>;
    slots: string;
    snd?: Partial<GunSound>;
  };
export function gun(r: Row): GunDef {
  const [mg, ma] = MAGNET[r.cls];
  return {
    pellets: 1,
    perRound: 0.4,
    autoReload: false,
    pen: 0,
    reloadMode: "mag",
    kick: KICK[r.cls],
    draw: DRAW[r.cls],
    sight: SIGHT[r.cls],
    ...r,
    h: hand(r.cls, r.h),
    slots: SLOTS[r.slots],
    magnet: mg * DEG,
    magnetAds: ma * DEG,
    sound: { ...SOUND[r.cls], ...r.snd },
  };
}
export const sp = (duckov: number) => Math.round(duckov * BULLET_SCALE);
