// The shape of a gun row (combat/guns.ts GUNS) and its handling. Types only (split from guns.ts, code-health D).
import type { AttSlot, Rarity } from "../contracts";
import type { Caliber } from "./calibers";
import type { GunSound } from "../core/audio-guns";

/** the crosshair's look for a gun (ui/reticle.css): the ticks still sit at the live cone, the shape is the gun's */
export type SightStyle =
  "cross" | "dot" | "chevron" | "ring" | "tee" | "holo" | "open" | "brackets" | "post" | "duplex";
export type GunClass = "pistol" | "smg" | "rifle" | "shotgun" | "sniper" | "lmg";
export type FireMode = "semi" | "auto" | "burst" | "bolt";
export type ReloadMode = "mag" | "round";
/** handling: scatter, recoil and ADS (combat/handling.ts reads these; units as KINGPIN_HANDLING in weapons.ts) */
export type Handling = {
  rest: number;
  max: number;
  grow: number;
  recover: number;
  restAds: number;
  maxAds: number;
  growAds: number;
  recoverAds: number;
  walk: number;
  sprint: number;
  adsMove: number;
  moveRate: number;
  vMin: number;
  vMax: number;
  hMin: number;
  hMax: number;
  scaleV: number;
  scaleH: number;
  recoilTime: number;
  recoverDelay: number;
  recoverSpeed: number;
  recoilMul: number;
  /** recoil shape over a string of shots (combat/handling.ts onShot; ours, Duckov kicks every shot alike): the first
   *  shot's vertical kick x `first`; each later shot in the string adds `climb` x the vertical kick, up to
   *  CLIMB_SHOTS; `zig` 0..1 pulls the sideways kick toward a left-right zigzag (1 = alternate every shot) */
  first: number;
  climb: number;
  zig: number;
  adsTime: number;
  adsWalk: number;
  adsDist: number;
  adsFov: number;
};
export type GunDef = {
  id: string;
  name: string;
  cls: GunClass;
  tier: Rarity;
  caliber: Caliber;
  fire: FireMode;
  burst?: number;
  burstGap?: number;
  /** per round (a shotgun: the whole shot, split over `pellets`) */ damage: number;
  pellets: number;
  interval: number;
  mag: number;
  reload: number;
  reloadMode: ReloadMode;
  perRound: number;
  autoReload: boolean;
  range: number;
  bulletSpeed: number;
  critMult: number;
  pen: number;
  noise: number;
  /** Duckov MoveSpeedMultiplier while the gun is out */ move: number;
  magnet: number;
  magnetAds: number;
  /** camera kick on a shot, x FEEL.shotKick */ kick: number;
  /** seconds after a draw before the gun is live (combat/arsenal.ts drawing; Duckov holdStadyTime is 0.15 for all) */
  draw: number;
  /** the crosshair's look (ui/reticle.css) */
  sight: SightStyle;
  slots: readonly AttSlot[];
  h: Handling;
  /** sale value (bananas), kg */ value: number;
  weight: number;
  /** integrally suppressed: plays and carries like a gun with the Hush Can on, and has no muzzle slot */
  suppressed?: boolean;
  /** shot and handling sound (core/audio.ts GUN_KITS): the class's sampled layer set, a gain on top of the set's mix,
   *  how long the tail may ring (s), and per-gun overrides of the set's layers (a pump rack, a break-action clunk) */
  sound: GunSound;
  trait: string;
  blurb: string;
  bound?: boolean;
};
