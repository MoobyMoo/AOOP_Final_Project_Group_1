// How long each character clip lasts (data only, CODE_STANDARDS 3): actors/rig.ts plays them, and the boss's clip
// plan (ai/bossanim.ts) reads the same lengths without pulling in the renderer. The lengths are the clips' own, from
// tools/blender/README.md "Clips" (gorilla.glb and monkey.glb); timed clips play at actionT x dur, loops repeat dur.

/** real seconds for one play of each timed clip (the game maps actionT 0..1 over it); loops give their period */
export const CLIP_INFO: Record<string, { dur: number; loop?: boolean }> = {
  // the monkey
  idle: { dur: 2, loop: true },
  walk: { dur: 0.5, loop: true },
  run: { dur: 0.45, loop: true },
  runBack: { dur: 0.4, loop: true },
  strafeL: { dur: 0.35, loop: true },
  strafeR: { dur: 0.35, loop: true },
  aim: { dur: 1, loop: true },
  carry: { dur: 1, loop: true },
  fire: { dur: 0.25 },
  reload: { dur: 1.2 },
  melee: { dur: 0.45 },
  roll: { dur: 0.34 },
  dash: { dur: 0.34 },
  hurt: { dur: 0.35 },
  throw: { dur: 0.75 },
  use: { dur: 1.6 },
  defeat: { dur: 0.9 },
  cheer: { dur: 0.9, loop: true },
  // the monkey in deep water (Fable, research/look/boss/clips/swim*.jpg)
  swim: { dur: 0.9, loop: true },
  swimIdle: { dur: 1.6, loop: true },
  swimSprint: { dur: 0.6, loop: true },
  swimDrown: { dur: 1.2, loop: true },
  // the gorillas
  windup: { dur: 0.9 },
  slam: { dur: 0.6 },
  charge: { dur: 0.5, loop: true },
  stunned: { dur: 1.6, loop: true },
  sleep: { dur: 3.2, loop: true },
  // the foreman's fight clips (Fable, research/look/boss/clips/*.jpg)
  swipe_windup: { dur: 0.6 },
  swipe: { dur: 0.367 },
  charge_crouch: { dur: 0.767 },
  skid: { dur: 0.5 },
  toss_windup: { dur: 0.767 },
  toss: { dur: 0.3 },
  roar: { dur: 2.2 },
  radio: { dur: 1.2 },
  stun_thunk: { dur: 0.4 },
  stagger: { dur: 2.0 },
  defeat_boss: { dur: 1.2 },
  // the foreman's v2 moves (Fable, research/look/boss/FOREMAN_V2.md, strips in research/look/boss/clips/)
  swipe2: { dur: 0.767 },
  pound_windup: { dur: 1.0 },
  pound: { dur: 1.7 },
  leap_windup: { dur: 0.767 },
  leap_air: { dur: 0.9 },
  leap_land: { dur: 1.3 },
  drum_lift: { dur: 0.9 },
};

/** the beats inside the foreman's clips that gameplay lines up with (clip time 0..1, tools/blender/README.md) */
export const BOSS_BEATS = {
  /** swipe: the fist crosses his centre line (frame 3 of 11) */
  swipeContact: 0.27,
  /** toss: the hands let go of the crate (frame 3 of 9) */
  tossRelease: 0.36,
  /** toss_windup: the fists close on the crate on the ground, then it is overhead */
  tossGrip: 0.3,
  tossOverhead: 0.8,
  /** swipe2: the forehand crosses his centre line (0.45 s in: the second swing's wind-up) */
  swipe2Contact: 0.587,
  /** pound: both fists meet the ground (0.2 s in) */
  poundContact: 0.118,
  /** charge_crouch: the pawing loop runs from here to the end (frames 14 to 23) */
  crouchLoop: 0.609,
  /** radio: the walkie-talkie comes out of the plates and is tucked back */
  radioOut: 0.2,
  radioIn: 0.84,
  /** defeat_boss: on his back, breastplate up; the ledger pops out */
  ledgerOut: 0.81,
} as const;
