// Each gun's shot as layered takes (GUN_KITS: the crack, the body, the tail, suppressed and indoor variants). Split
// from core/audio.ts (code-health C).
import type { GunLayer } from "./audio-mix";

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
/** a gun's sound: its class set, a gain on top of the set's mix, the tail's longest ring (s), and per-gun overrides of
 *  the kit (its own core or tail takes, a pump gun's rack as its mechanism and reload close, a break action's clunk as
 *  its reload open). The voicing (gun identity, 2026-11-21; Moo: "sound effects too right"), all on the near layers
 *  only, so a far shot still reads by its class's distant layer:
 *   rate      core and tail playback rate (pitch and length: above 1 is smaller and snappier, below 1 bigger)
 *   coreGain, mechGain, tailGain   the layers' balance (x on top of MIX)
 *   hp, lp    a high-pass (thin) and a low-pass (dark) on the core and tail, Hz; 0 = none */
export type GunSound = { set: GunSet; gain: number; tail: number } & Partial<
  Pick<Kit, "core" | "mech" | "mechAt" | "open" | "close">
> & {
    tailLayer?: GunLayer;
    rate?: number;
    coreGain?: number;
    mechGain?: number;
    tailGain?: number;
    hp?: number;
    lp?: number;
  };
export const kitOf = (s: GunSound): Kit => ({
  ...GUN_KITS[s.set],
  ...(s.core ? { core: s.core } : {}),
  ...(s.tailLayer ? { tail: s.tailLayer } : {}),
  ...(s.mech ? { mech: s.mech, mechAt: s.mechAt } : {}),
  ...(s.mechAt !== undefined ? { mechAt: s.mechAt } : {}),
  ...(s.open ? { open: s.open } : {}),
  ...(s.close ? { close: s.close } : {}),
});
/** the gun's own tone on its near layers: a high-pass and/or a low-pass in front of `out` */
export function toneAt(ctx: AudioContext, s: GunSound, out: AudioNode): AudioNode {
  let head = out;
  for (const [type, hz] of [
    ["lowpass", s.lp],
    ["highpass", s.hp],
  ] as const) {
    if (!hz) continue;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = 0.6;
    f.connect(head);
    head = f;
  }
  return head;
}
