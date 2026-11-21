// The sound board's data: every sound effect's name (Sfx) and its mix line (MIX: file, volume, pitch spread, how many
// may play at once). core/audio.ts plays them. Split from core/audio.ts (code-health C).

/** every sound the game plays; each one is an ElevenLabs sample set (public/audio/sfx/manifest.json, built by
 *  tools/audio/build_sfx.mjs). "shot" layers shotCore + shotMech + shotTail; "step" is the generic footstep (stepOn
 *  picks the surface). There is no synth: a kind with no samples plays nothing and warns once in dev. */
export type Sfx =
  | "shot"
  | "shell"
  | "dry"
  | "reloadOut"
  | "reloadIn"
  | "slide"
  | "reloadRound"
  | "swing"
  | "bonk"
  | "hit"
  | "hitCrit"
  | "kill"
  | "killCrit"
  | "impactDirt"
  | "impactWood"
  | "impactMetal"
  | "impactFoliage"
  | "impactStone"
  | "dash"
  | "ko"
  | "hurt"
  | "heal"
  | "step"
  | "crateTick"
  | "crate"
  | "pop"
  | "rare"
  | "pick"
  | "throw"
  | "whirr"
  | "windup"
  | "slam"
  | "roar"
  | "thunk"
  | "notice"
  | "snatch"
  | "tick"
  | "extract"
  | "cash"
  | "buy"
  | "nope"
  | "ui"
  | "door"
  | "murmurBarney"
  | "murmurSal"
  | "murmurFence"
  | "murmurDial"
  | "murmurWren"
  | "murmurForeman" // dialogue voices
  | "koOof"
  | "koWhoops"
  | "koNighty"
  | "koBonked" // a knocked-out monkey's voice, matched to its floater line (combat.ts knockOut)
  | "squawk"
  | "grunt"
  | "squeal"
  | "splash"
  | "scuttle" // wildlife (ai/fauna.ts): parrot flush, boar telegraph + charge, croc lunge, crab
  | "coinFlip"
  | "coinLand"
  | "rouletteSpin"
  | "lockboxOpen" // the Fence's games and lockboxes (home/econ-ui.ts)
  | "pencilTick" // the unexplained tick (story/tick.ts)
  | "flyby"
  | "hitArmour"
  | "impactSand"
  | "impactWater"
  | "impactMud"
  | "shellWood"
  | "shellSoft";
export type GunLayer =
  | "tailInLight"
  | "tailInMid"
  | "tailInHeavy"
  | "distLight"
  | "distHeavy"
  | "shotCore"
  | "shotMech"
  | "shotTail"
  | "smgCore"
  | "smgMech"
  | "smgTail"
  | "rifleCore"
  | "rifleMech"
  | "rifleTail"
  | "shotgunCore"
  | "shotgunTail"
  | "sniperCore"
  | "sniperTail"
  | "lmgCore"
  | "lmgBelt"
  | "lmgTail"
  | "zapperCore"
  | "pocketCore"
  | "goldenCore"
  | "peelCore"
  | "bootlegCore"
  | "boardCore"
  | "auditCore"
  | "ledgerCore"
  | "pumpRack"
  | "boltCycle"
  | "breakClunk"
  | "smgMagOut"
  | "smgMagIn"
  | "rifleMagOut"
  | "rifleMagIn"
  | "shellInsert"
  | "lmgBoxOut"
  | "lmgBoxIn"
  | "dryHeavy"
  | "dryLight"
  | "dry"
  | "reloadOut"
  | "reloadIn"
  | "slide"
  | "reloadRound";
// ---- samples ----
/** per-kind mix: gain, pitch jitter, voice cap, optional hard length cap. The gains level every kind against the gun:
 *  each is set from the kind's measured punch (loudest 100 ms RMS of its peak-normalised takes) plus a role offset in
 *  dB relative to shotCore, which stays at 0.42 (about -7.5 dB): hit-confirms -1..-3, boss cues +1, gun handling
 *  -8..-10, impacts -9, UI -6..-12, footsteps -16/-17, wildlife -1..-3 (crab -18), guns by class: smg -2, rifle/lmg +1,
 *  shotgun +2, sniper +3, zapper -1 (their actions, tails and reloads -4..-10). Re-derive them when takes change
 *  (research/audio/QUEUE.md, "Mix"). */
type Mix = { g: number; jit?: number; cap?: number; max?: number; climb?: boolean };
export const MIX: Partial<Record<Sfx | GunLayer | StepKind | HumKind, Mix>> = {
  shotCore: { g: 0.42, jit: 0.05, cap: 6, max: 0.9 },
  shotMech: { g: 0.29, jit: 0.06, cap: 4, max: 0.35 },
  shotTail: { g: 0.24, jit: 0.04, cap: 3, max: 1.4 },
  shell: { g: 0.18, jit: 0.1, cap: 3, max: 0.6 },
  dry: { g: 0.39, cap: 1 },
  reloadOut: { g: 0.35, cap: 1 },
  reloadIn: { g: 0.5, cap: 1 },
  slide: { g: 0.24, cap: 1 },
  reloadRound: { g: 0.2, jit: 0.06, cap: 2 },
  hit: { g: 0.26, jit: 0.08, cap: 4, max: 0.4 },
  hitCrit: { g: 0.32, jit: 0.04, cap: 3, max: 0.5 },
  kill: { g: 0.27, cap: 2, max: 0.8 },
  killCrit: { g: 0.27, cap: 2, max: 1.0 },
  ko: { g: 0.1, jit: 0.05, cap: 2, max: 1.2 },
  murmurBarney: { g: 0.16, jit: 0.07, cap: 2, max: 0.25 },
  murmurSal: { g: 0.16, jit: 0.07, cap: 2, max: 0.25 },
  murmurFence: { g: 0.17, jit: 0.06, cap: 2, max: 0.25 },
  murmurDial: { g: 0.15, jit: 0.08, cap: 2, max: 0.25 },
  murmurWren: { g: 0.15, jit: 0.06, cap: 2, max: 0.25 },
  murmurForeman: { g: 0.18, jit: 0.06, cap: 2, max: 0.25 },
  koOof: { g: 0.2, jit: 0.04, cap: 2, max: 1 },
  koWhoops: { g: 0.2, jit: 0.04, cap: 2, max: 1.1 },
  koNighty: { g: 0.2, jit: 0.03, cap: 2, max: 1.5 },
  koBonked: { g: 0.2, jit: 0.04, cap: 2, max: 1.3 },
  bonk: { g: 0.51, jit: 0.06, cap: 2, max: 0.7 },
  swing: { g: 0.18, jit: 0.08, cap: 2, max: 0.5 },
  impactDirt: { g: 0.15, jit: 0.12, cap: 4, max: 0.4 },
  impactWood: { g: 0.26, jit: 0.1, cap: 4, max: 0.45 },
  impactMetal: { g: 0.22, jit: 0.08, cap: 3, max: 0.6 },
  impactFoliage: { g: 0.32, jit: 0.15, cap: 3, max: 0.45 },
  impactStone: { g: 0.37, jit: 0.1, cap: 4, max: 0.45 },
  dash: { g: 0.07, jit: 0.05, cap: 1, max: 0.6 },
  hurt: { g: 0.18, jit: 0.06, cap: 1, max: 0.7 },
  heal: { g: 0.23, cap: 1, max: 1.5 },
  step: { g: 0.14, jit: 0.15, cap: 2, max: 0.35 },
  windup: { g: 0.17, cap: 2, max: 1.0 },
  throw: { g: 0.14, jit: 0.06, cap: 2, max: 0.8 },
  roar: { g: 0.35, cap: 1, max: 2.5 },
  slam: { g: 0.23, cap: 1, max: 1.5 },
  notice: { g: 0.27, cap: 2, max: 0.7 },
  snatch: { g: 0.12, cap: 1, max: 0.7 },
  thunk: { g: 0.19, cap: 2, max: 1.0 },
  crate: { g: 0.27, cap: 1, max: 1.2 },
  crateTick: { g: 0.2, cap: 2, max: 0.35, climb: true },
  door: { g: 0.06, cap: 2, max: 1.5 },
  extract: { g: 0.2, cap: 1, max: 3 },
  tick: { g: 0.26, cap: 1, max: 0.3 },
  whirr: { g: 0.28, cap: 1, max: 1.0 },
  pick: { g: 0.4, cap: 3, max: 0.4, climb: true },
  rare: { g: 0.21, cap: 1, max: 2 },
  cash: { g: 0.38, cap: 3, max: 0.8, climb: true },
  buy: { g: 0.24, cap: 1, max: 1.2 },
  ui: { g: 0.28, cap: 2, max: 0.25 },
  pop: { g: 0.21, cap: 3, max: 0.4, climb: true },
  nope: { g: 0.41, cap: 1, max: 0.5 },
  // guns by class (GUN_KITS): cores rotate takes; voice caps let auto fire overlap; gains from measured punch (QUEUE.md
  // "Mix")
  smgCore: { g: 0.47, jit: 0.05, cap: 8, max: 0.5 },
  rifleCore: { g: 0.38, jit: 0.04, cap: 6, max: 0.7 },
  shotgunCore: { g: 0.31, jit: 0.03, cap: 3, max: 1.0 },
  sniperCore: { g: 0.53, jit: 0.03, cap: 2, max: 1.0 },
  lmgCore: { g: 0.26, jit: 0.05, cap: 8, max: 0.6 },
  zapperCore: { g: 0.29, jit: 0.06, cap: 4, max: 0.8 },
  // a gun's own core (gun identity, 2026-11-21, QUEUE.md "Gun identity"): each takes its class core's punch, so the
  // class loudness holds; golden and board are short spiky takes, capped below the punch match (1.04, 0.83)
  pocketCore: { g: 0.55, jit: 0.05, cap: 6, max: 0.6 },
  goldenCore: { g: 0.8, jit: 0.04, cap: 6, max: 0.6 },
  peelCore: { g: 0.49, jit: 0.05, cap: 8, max: 0.5 },
  bootlegCore: { g: 0.34, jit: 0.05, cap: 6, max: 0.7 },
  boardCore: { g: 0.7, jit: 0.04, cap: 6, max: 0.6 },
  auditCore: { g: 0.45, jit: 0.03, cap: 3, max: 0.8 },
  ledgerCore: { g: 0.24, jit: 0.03, cap: 2, max: 1.0 },
  smgMech: { g: 0.24, jit: 0.08, cap: 4, max: 0.3 },
  rifleMech: { g: 0.24, jit: 0.06, cap: 4, max: 0.35 },
  lmgBelt: { g: 0.24, jit: 0.08, cap: 4, max: 0.4 },
  pumpRack: { g: 0.23, jit: 0.03, cap: 1, max: 0.9 },
  boltCycle: { g: 0.26, jit: 0.03, cap: 1, max: 1.1 },
  breakClunk: { g: 0.35, jit: 0.04, cap: 1, max: 0.9 },
  smgTail: { g: 0.14, jit: 0.05, cap: 3, max: 0.9 },
  rifleTail: { g: 0.36, jit: 0.04, cap: 3, max: 1.6 },
  shotgunTail: { g: 0.21, jit: 0.03, cap: 2, max: 1.9 },
  sniperTail: { g: 0.33, jit: 0.02, cap: 2, max: 3.2 },
  lmgTail: { g: 0.27, jit: 0.04, cap: 3, max: 1.3 },
  smgMagOut: { g: 0.24, jit: 0.04, cap: 1 },
  smgMagIn: { g: 0.43, jit: 0.04, cap: 1 },
  rifleMagOut: { g: 0.27, jit: 0.04, cap: 1 },
  rifleMagIn: { g: 0.28, jit: 0.04, cap: 1 },
  shellInsert: { g: 0.39, jit: 0.06, cap: 2 },
  lmgBoxOut: { g: 0.22, jit: 0.04, cap: 1 },
  lmgBoxIn: { g: 0.17, jit: 0.04, cap: 1, max: 1.1 },
  dryHeavy: { g: 0.27, cap: 1 },
  dryLight: { g: 0.23, cap: 1 },
  // the economy (home/econ-ui.ts): coin -6/-5, roulette -6, lockbox -4; factory hums -20 at their closest (factoryHum)
  coinFlip: { g: 0.21, jit: 0.05, cap: 1, max: 1.0 },
  coinLand: { g: 0.35, jit: 0.05, cap: 1, max: 1.2 },
  rouletteSpin: { g: 0.74, cap: 1, max: 3.6 },
  lockboxOpen: { g: 0.43, cap: 1, max: 2 },
  // council fix round D: flyby -4, armour -3, impacts -9, casings -14/-16, interior tails -6, distant layers -10/-8
  flyby: { g: 0.25, jit: 0.06, cap: 3, max: 0.5 },
  hitArmour: { g: 0.31, jit: 0.05, cap: 3, max: 0.5 },
  impactSand: { g: 0.18, jit: 0.1, cap: 4, max: 0.45 },
  impactWater: { g: 0.35, jit: 0.1, cap: 4, max: 0.55 },
  impactMud: { g: 0.1, jit: 0.1, cap: 4, max: 0.45 },
  shellWood: { g: 0.11, jit: 0.1, cap: 3, max: 0.6 },
  shellSoft: { g: 0.12, jit: 0.1, cap: 3, max: 0.5 },
  tailInLight: { g: 0.27, jit: 0.03, cap: 3, max: 1.1 },
  tailInMid: { g: 0.14, jit: 0.03, cap: 3, max: 1.3 },
  tailInHeavy: { g: 0.17, jit: 0.03, cap: 2, max: 1.5 },
  distLight: { g: 0.14, jit: 0.04, cap: 4, max: 1.6 },
  distHeavy: { g: 0.12, jit: 0.04, cap: 4, max: 2.1 },
  // the tick: a little above the UI click (role -10 vs ui -12), dry
  pencilTick: { g: 0.19, jit: 0.04, cap: 1, max: 0.4 },
  facRipen: { g: 0.02 },
  facBottler: { g: 0.06 },
  facScrappress: { g: 0.03 },
  facCoupon: { g: 0.04 },
  // wildlife (ai/fauna.ts): squawk -1 (it gives you away, so it carries), grunt -2 (the charge warning), squeal -3,
  // splash -2, scuttle -18
  squawk: { g: 0.38, jit: 0.06, cap: 2, max: 0.8 },
  grunt: { g: 0.36, jit: 0.06, cap: 2, max: 0.8 },
  squeal: { g: 0.18, jit: 0.05, cap: 2, max: 0.7 },
  splash: { g: 0.15, jit: 0.05, cap: 1, max: 1.2 },
  scuttle: { g: 0.1, jit: 0.15, cap: 2, max: 0.5 },
  // footsteps per ground (stepOn): low under everything, wide jitter so a walk never repeats exactly
  stepDirt: { g: 0.14, jit: 0.12, cap: 2, max: 0.35 },
  stepSand: { g: 0.07, jit: 0.12, cap: 2, max: 0.5 },
  stepGrass: { g: 0.1, jit: 0.12, cap: 2, max: 0.5 },
  stepPlank: { g: 0.1, jit: 0.1, cap: 2, max: 0.35 },
  stepStone: { g: 0.08, jit: 0.1, cap: 2, max: 0.35 },
  stepMud: { g: 0.11, jit: 0.1, cap: 2, max: 0.4 },
  stepCave: { g: 0.1, jit: 0.1, cap: 2, max: 0.45 },
};
// ---- factory hums (home/bunker.ts): one looping voice per line, faded toward the level the bunker sets each frame
// ----
export type HumKind = "facRipen" | "facBottler" | "facScrappress" | "facCoupon";
export type StepKind = "stepDirt" | "stepSand" | "stepGrass" | "stepPlank" | "stepStone" | "stepMud" | "stepCave";
