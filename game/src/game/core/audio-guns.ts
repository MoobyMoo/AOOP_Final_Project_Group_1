// Each gun's shot as layered takes (GUN_KITS: the crack, the body, the tail, suppressed and indoor variants). Split
// from core/audio.ts (code-health C).
import { GunLayer } from "./audio-mix";

// ---- guns: one sampled layer set per class (combat/guns.ts GunDef.sound) ----
/** the layer sets: "pistol" is the Kingpin's original takes, the rest are per-class ElevenLabs takes; "zapper" is the
 *  novelty ray gun (no shell, no mechanism) */
export type GunSet = "pistol" | "smg" | "rifle" | "shotgun" | "sniper" | "lmg" | "zapper";
export type Kit = {
  core: GunLayer;
  tail?: GunLayer;
  /** the action, `mechAt` s after the shot (a bolt or pump cycles later than a gas action) */ mech?: GunLayer;
  mechAt?: number;
  dry: GunLayer;
  /** mag reload: out at 15 %, in at 65 %, close at 85 % */ out?: GunLayer;
  in?: GunLayer;
  close?: GunLayer;
  /** round reload: each round, plus open at the start and close when it ends (only when a gun sets them) */
  round?: GunLayer;
  open?: GunLayer;
};
export const GUN_KITS: Record<GunSet, Kit> = {
  pistol: {
    core: "shotCore",
    mech: "shotMech",
    mechAt: 0.035,
    tail: "shotTail",
    dry: "dry",
    out: "reloadOut",
    in: "reloadIn",
    close: "slide",
    round: "reloadRound",
  },
  smg: {
    core: "smgCore",
    mech: "smgMech",
    mechAt: 0.02,
    tail: "smgTail",
    dry: "dryLight",
    out: "smgMagOut",
    in: "smgMagIn",
    close: "slide",
  },
  rifle: {
    core: "rifleCore",
    mech: "rifleMech",
    mechAt: 0.03,
    tail: "rifleTail",
    dry: "dryHeavy",
    out: "rifleMagOut",
    in: "rifleMagIn",
    close: "slide",
  },
  shotgun: {
    core: "shotgunCore",
    tail: "shotgunTail",
    dry: "dryHeavy",
    round: "shellInsert",
    out: "rifleMagOut",
    in: "rifleMagIn",
    close: "slide",
  },
  sniper: {
    core: "sniperCore",
    mech: "boltCycle",
    mechAt: 0.45,
    tail: "sniperTail",
    dry: "dryHeavy",
    out: "rifleMagOut",
    in: "rifleMagIn",
    close: "boltCycle",
  },
  lmg: {
    core: "lmgCore",
    mech: "lmgBelt",
    mechAt: 0.025,
    tail: "lmgTail",
    dry: "dryHeavy",
    out: "lmgBoxOut",
    in: "lmgBoxIn",
    close: "lmgBelt",
  },
  zapper: { core: "zapperCore", dry: "dryLight", out: "reloadOut", in: "reloadIn", close: "slide" },
};
