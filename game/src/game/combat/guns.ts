// THE ARSENAL: every gun is a row in GUNS (Moo 2026-11-15: "weapon types like Duckov: pistol, SMG, AR, sniper";
// "for each gun there should be variety, not just one pistol, one shotgun"). Pure data, no three.js: safe in saves,
// the loot sim, node tests and AI shooters (Sol's armed enemies read the same rows through fireGun).
//
// SOURCES. Every number starts from a Duckov class band in research/duckov-re/BALANCE_RANGES.md ("Class summaries" and
// the per-class tables; balance_ranges.json categories.guns.by_class, p10 / median / p90) and moves only where a gun's
// tier or its one trait says so; each deviation is written next to the number. Tier rule (lead, 2026-11-15): low near
// the class's weak end (p10 damage and rate, p90 scatter, recoil and reload), mid at the median, high near the strong
// end. Reference guns named in comments are the measured Duckov rows (scratch gun_handling_metadata.json) the shape
// was checked against; nothing else of theirs (names, art, models) is used.
//  - Scatter is the effective cone in degrees (Duckov stat x ScatterFactor), recoil scales are px at 1440 tall.
//  - BULLET SPEED: ours = Duckov x BULLET_SCALE (0.7). The Kingpin has flown at 48 u/s since G1 (Duckov's pistol p10)
//    so the round is visible on screen; every gun keeps Duckov's relative speeds by the same factor.
//  - Damage is integer per round (ours; enemies have small integer HP). A shotgun's damage is the shot budget, split
//    over its pellets as in Duckov (Damage / ShotCount per projectile).
//  - "LMG": the analysis tool's "LMG" class (n=3) is Duckov's magnum family (caliber MAG: the hand cannon and a heavy
//    bullpup; 10-round median), not belt-fed guns. Duckov's real light machine guns are two rifle-class guns on rifle
//    ammo (75 and 135 rounds, 5.7-5.8 s reloads). Hostile Takeover is built from those, and the gunfeel report shows it
//    against both bands.
//  - Fire modes (combat/trigger.ts): "auto" fires while the trigger is held, at the gun's interval; "semi" fires one
//    round per pull (playtester 2026-11-20: "pistols should be semi auto not full auto fire"; until then every gun
//    repeated while held), capped by the interval; "burst" fires `burst` rounds per pull then pauses `burstGap`; "bolt"
//    is semi with the cycle shown as a bolt throw. Duckov's TriggerMode 0/1/2 is auto/semi/bolt-or-pump.
// The rows live by class in guns-short.ts and guns-long.ts, built by gun() (gun-build.ts); the types are
// gun-types.ts. GUNS lists them in the arsenal's order (code-health D).
import type { GunClass, GunDef } from "./gun-types";
import { SHORT_GUNS } from "./guns-short";
import { LONG_GUNS } from "./guns-long";

export type { FireMode, GunClass, GunDef, Handling, ReloadMode } from "./gun-types";

export const GUNS: Record<string, GunDef> = { ...SHORT_GUNS, ...LONG_GUNS };

export const GUN_IDS = Object.keys(GUNS);
/** the guns drawn from public/models/guns/<id>.glb: all but the Kingpin, which has its own (combat/kingpin.ts).
 *  tools/blender/guns builds them (roster.py ORDER, manifest.json); tools/rulescheck.mjs checks those lists */
export const GLB_GUN_IDS = GUN_IDS.filter((id) => id !== "kingpin45");
/** the fourteen kit guns: each also has a palette-baked ground model (loot/ground.ts), an icon (ui/icons.ts) and a
 *  placeholder look (combat/gun-placeholders.ts KIT_LOOKS). The Zapper (Factions v0.2) has its GLB but none of those
 *  three: on the ground it lies as its in-hand model (ground.ts modelKey's "gun:" route; checked in the game,
 *  code-health C) */
export const KIT_GUN_IDS = GLB_GUN_IDS.filter((id) => id !== "zapper");
/** item types that name a gun row under another id: the bound Kingpin's instance has been "kingpin@uuid" since
 *  boundWeapons (core/settlement.ts), and its row/model/icon id is kingpin45 */
const GUN_ALIAS: Record<string, string> = { kingpin: "kingpin45" };
/** the gun row id for an item type or instance string ("kingpin@uuid" -> "kingpin45"), or null if it isn't a gun */
export function gunId(inst: string | null | undefined): string | null {
  if (!inst) return null;
  const type = inst.replace(/@[a-zA-Z0-9_-]+$/, "").split(/[#~]/)[0],
    id = GUN_ALIAS[type] ?? type;
  return Object.hasOwn(GUNS, id) ? id : null;
}
export const gunOf = (inst: string | null | undefined): GunDef | undefined => {
  const id = gunId(inst);
  return id ? GUNS[id] : undefined;
};
export const isGunId = (type: string): boolean => gunId(type) !== null;
export const CLASS_LABEL: Record<GunClass, string> = {
  pistol: "Pistol",
  smg: "SMG",
  rifle: "Assault rifle",
  shotgun: "Shotgun",
  sniper: "Sniper",
  lmg: "Light machine gun",
};
