// Foreman Knucklebark's numbers and words: data only (CODE_STANDARDS 3-4). The brain is ai/boss.ts, the fight in the
// world ai/bossfight.ts. Sources: research/duckov-re/BOSS_FINDINGS.md (section numbers below) and BALANCE_RANGES
// "Boss presets". Duckov has no phase engine, stun, poise or ground telegraph in code (BOSS_FINDINGS 1.2, 1.5, 1.8):
// those mechanics and their numbers are ours, tuned with tools/bossfight.mjs and tools/botrun.mjs. It has no leash or
// give-up rule either (1.6), and neither do we: once he has seen you he hunts you for the raid (Moo, 2026-11-20).
export type BossPoint = { x: number; z: number };
/** the attacks that hit (each has one telegraph); combo and charge2 are plan entries made of them */
export type BossAttack = "swipe" | "slam" | "charge" | "toss";
export type BossMove = BossAttack | "combo" | "charge2";
export type BossPhase = 1 | 2 | 3;
type ByPhase = readonly [number, number, number];

export const BOSS = {
  id: "plantation-foreman",
  name: "Foreman Knucklebark",
  title: "Plantation Payroll",
  /** inside Duckov's boss band (60-2,000, median 350, BOSS_FINDINGS 1.1). 800 keeps the campaign's Kingpin-armed
   *  prepared bot within its ammo budget (880 failed the prepared-clear gate twice in four campaigns) */
  hp: 800,
  /** Duckov bosses react in 0.2-0.3 s (BOSS_FINDINGS 1.1, POLISH 14) */
  reaction: 0.3,
  sight: 22,
  /** a multiplier on a sound's radius, like Duckov's hearingAbility (bosses 0.75-3) */
  hearing: 1.5,
  escortHp: 75,
  /** his yard, u from home (world/map/grove.ts BOSS_ENCOUNTER.radius): the office, the drums and his crates belong to
   *  it. Before he has seen you a noise from outside it doesn't draw him out; after, he follows you anywhere */
  yard: 30,
  /** the hunt. Out of sight he heads for where he last saw or heard you; recheck s later, or once he gets within
   *  reach u of that spot, he roughly knows where you went again (Duckov re-paths its trace every 0.15 s and never
   *  gives up, BOSS_FINDINGS 1.6). Supervising away from his office he follows superviseGap u behind his Hired Guns
   *  (their distance from you counted up to gunLead u, about a Hired Gun's fighting range) */
  hunt: { recheck: 3, reach: 2, superviseGap: 10, gunLead: 12 },
  /** armour on Duckov's rule 2/(A - pen + 2) (BALANCE_RANGES): 3 on his front 140 degrees (0.4 at pen 0, 0.5 at pen 1),
   *  0.35 on his back, flanks and skull (0.85, none at pen 1). The briefcase takes a flat 30% off anywhere */
  plates: { front: 3, back: 0.35, head: 0.35, briefcase: 0.3, arc: (70 * Math.PI) / 180 },
  /** damage taken while guarded: supervising his Hired Guns (phase 2 opening) or raging (phase 3 opening) */
  guarded: 0.3,
  /** chase speed per phase, u/s: the bandit's 4.4 x 1.15, then x1.1 enraged (Duckov boss move 1.15-1.5x); the hero
   *  walks 4.6 and sprints 6.6 */
  speed: [5.06, 5.06, 5.6] as ByPhase,
  /** HP fractions where phase 2 and 3 start, and his last words */
  phaseAt: [0.6, 0.25] as const,
  lastWordsAt: 0.1,
  /** his blows are blunt: armour counts half (Warden's Kevlar 4 acts as 2) */
  blunt: 0.5,
  /** a stunned foreman's plates hang loose (no plate factor) and every hit counts 1.1x */
  stunBonus: 1.1,
  /** the stagger meter: damage fills it (plated hits 30%, the briefcase 2x); full = a stagger. It drains after a quiet
   *  spell, and he can't be staggered again for staggerLock s */
  poise: 220,
  poiseDrain: 12,
  poiseDelay: 2.5,
  staggerTime: 2.0,
  staggerLock: 6,
  /** a charge that ends in something solid */
  chargeStun: 2.8,
  /** the phase change: roar, radio (phase 2) or the drum smash (phase 3); no attacks during it. His HP holds at each
   *  phase mark until the change plays. 7 s (was 6.5) and superviseAfterHired 7 (was 5) put the skilled fixture's
   *  fastest clears back over 60 s by pacing, not HP (lead, G1.5 boss pass) */
  roarTime: 7,
  /** the first sighting: a stomp-and-bark intro before the first attack */
  introTime: 5,
  /** phase 2 opens with him supervising from his end of the yard: a crate every superviseToss s, guarded, until his
   *  Hired Guns are down (then superviseAfterHired s more) or supervise s pass */
  supervise: 18,
  superviseToss: 2.6,
  superviseAfterHired: 7,
  /** phase 3 opens in a rage: guarded until a charge thunks into something solid, or rage s */
  rage: 18,
  /** wind-ups (s) are reaction + a step at least (BOSS_FINDINGS 2.1); they grew 0.1 s where a ground decal used to help
   *  (the owner's call against ground telegraphs, BOSS_FINDINGS 1.8) */
  swipe: { windup: [0.6, 0.55, 0.45] as ByPhase, reach: 3.0, arc: 2.1, damage: 26, recover: 0.75, start: 2.7 },
  slam: { windup: [1.1, 1.05, 0.9] as ByPhase, radius: 4.2, damage: 40, recover: 1.6, start: 3.3 },
  charge: {
    aim: [0.75, 0.65, 0.55] as ByPhase,
    lock: 0.45,
    speed: 13,
    length: 15,
    halfWidth: 0.9,
    damage: 36,
    recover: 1.1,
    min: 4.5,
    max: 16,
  },
  toss: { windup: 0.75, flight: 1.05, radius: 2.1, damage: 30, recover: 0.7, min: 5, max: 18 },
  comboGap: 0.25,
  /** chasing this long without reaching you, he closes the gap his way */
  chaseGive: 2.6,
  /** you hide out of sight (but on screen) this long: he lobs a crate over the cover */
  flushAfter: 4,
  /** a chase that starts nothing this long forces an attack (no dead zones) */
  stallAfter: 4,
  /** the radio call: two Basic-tier Hired Guns walk in after `delay` s; each fires in a `window` s slot of every
   *  `cycle` s, at `damage` x the Hired Guns preset; they follow his hunt and leave when the contract runs out, he
   *  falls or you're down */
  hired: { delay: 4, contract: 35, hp: 70, gun: "pocket_change", window: 1.2, cycle: 3, damage: 0.6 },
  /** the learnable patterns: worked through in order and looped (a step he can't do from where you stand is skipped) */
  plans: {
    1: ["swipe", "charge", "swipe", "slam"],
    2: ["toss", "swipe", "charge", "slam", "toss", "charge"],
    3: ["charge2", "combo", "toss", "combo", "charge"],
  } as Record<BossPhase, readonly BossMove[]>,
  progressionItem: "plantation_seal",
} as const;

/** his pockets (BOSS_FINDINGS 2.4): the seal and the official ledger always, a Machined Part half the time. npm run
 *  sim keeps the boss route's haul and Sal's 300-haul wager at their old odds (a 10% rare-pistol roll took it to
 *  EV 1.06) */
export const BOSS_POCKETS = {
  always: [BOSS.progressionItem, "note_foreman_tally"],
  part: "machine_parts",
  partChance: 0.5,
};

/** the tells on his body (no ground marks): pose targets at the end of a wind-up (scale y, scale xz, lean in rad;
 *  positive leans in), how often dust kicks up, and how long before the hit the glint pops. The swipe, the toss and
 *  the charge's crouch carry their read in Fable's clips (ai/bossanim.ts), so no code push goes on top of them (it
 *  doubled the twist and tipped his feet into the ground); the pound still rears on the old windup clip and the run
 *  on the old charge loop, so those keep theirs */
export const BOSS_TELLS = {
  pose: {
    slam: { sy: 0.16, sxz: -0.06, lean: -0.1 },
    swipe: { sy: 0, sxz: 0, lean: 0 },
    toss: { sy: 0, sxz: 0, lean: 0 },
    charge: { sy: 0, sxz: 0, lean: 0 },
    active: { sy: -0.12, sxz: 0.05, lean: 0.22 },
  },
  poseBlend: 18,
  dustEvery: { charge: 0.11, slam: 0.14 },
  glintBefore: 0.22,
  sfx: { swipe: ["grunt", 0.9], slam: ["windup", 1], charge: ["roar", 0.6], toss: ["whirr", 1] },
} as const;

/** his barks (STORY_BIBLE: "a bellow that gets quieter the more trouble he is in"): phase 1 shouts in capitals,
 *  phase 2 talks, phase 3 mutters in lowercase (ai/bossfight.ts voice). Four words or so, two lines at most (Moo,
 *  2026-11-20: "way too verbose... like the fight with foreman") */
export const BOSS_BARKS = {
  intro: ["WHO SIGNED YOU IN?!", "OFF MY YARD!"],
  hunt: ["NO CLOCKING OUT!"],
  swipe: ["DOCKED!"],
  slam: ["AUDIT!"],
  charge: ["YOU'RE FIRED!"],
  toss: ["SIGN FOR THIS!"],
  combo: ["DOUBLE SHIFT!"],
  stunCharge: ["...who put that THERE."],
  stagger: ["Ow. Noted."],
  miss: ["ROUNDING ERROR!", "MISSED A SPOT!"],
  hurt: ["DEDUCTED!"],
  radio: ["Hired Guns! Earn it!"],
  overtime: ["fine. overtime."],
  lastWords: ["i keep TWO ledgers..."],
  ko: ["...that's a bonk."],
  myself: ["Useless. I'll do it."],
} as const;
export type BossBark = keyof typeof BOSS_BARKS;
/** he speaks at most once every `gap` s (a bark bubble lasts 2.4 s, ui/hud.ts); the phase changes and the KO cut in */
export const BOSS_VOICE: { gap: number; override: readonly BossBark[] } = {
  gap: 7,
  override: ["radio", "overtime", "ko"],
};

/** the Hired Guns' lines (STORY_BIBLE: "We're already behind you"); the first to arrive speaks. Four words or fewer,
 *  like his barks (Fable's hunt review 2026-11-20: the five-word first-sighting line ran long and slid under the
 *  bar) */
export const HIRED_LINES = {
  arrive: ["We're already behind you."],
  /** the first time one of them sees you (story/raid.ts) */
  firstSight: "It's just a subscription.",
  insolvent: "Client's insolvent. We're out.",
  offClock: "Off the clock.",
  contractUp: "Contract's up.",
  inbound: "HIRED GUNS INBOUND",
} as const;

/** the fight's on-screen words beyond the bar (Duckov shows the name and the HP bar and almost nothing else): one
 *  short hint in phase 1 if your shots keep glancing, the KO banner. Phases 2 and 3 say it with the bar's status line
 *  and his body */
export const BOSS_HINTS = {
  plates: "Plates glance. Aim for his head.",
  koTitle: "Foreman bonked!",
  koSub: "Search him.",
} as const;
