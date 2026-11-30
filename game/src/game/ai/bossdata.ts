// Foreman Knucklebark's numbers and words: data only (CODE_STANDARDS 3-4). The brain is ai/boss.ts, the fight in the
// world ai/bossfight.ts. Sources: research/duckov-re/BOSS_FINDINGS.md (section numbers below) and BALANCE_RANGES
// "Boss presets". Duckov has no phase engine, stun, poise or ground telegraph in code (BOSS_FINDINGS 1.2, 1.5, 1.8):
// those mechanics and their numbers are ours, tuned with tools/bossfight.mjs and tools/botrun.mjs. The moveset is
// research/look/boss/FOREMAN_V2.md (Moo, 2026-11-28: "its moveset has to be fun not just charge over at u"); its
// section 9 records what was built against what was designed. HP is 900 with heavier plates outside his punish
// windows, not the design's 620: with the guarded stretches gone 620 fell in 16 to 38 s, and 1,000 left a skilled
// player on their last magazine. The hunt is ours too (Duckov's code has no leash or give-up rule, 1.6): he chases
// while he has you, searches where he lost you, then gives up and walks home (Moo, 2026-11-28: "the boss shouldnt
// just chase u forever"; STATUS 37). That reversed the hunt-for-the-raid of 2026-11-20.
export type BossPoint = { x: number; z: number };
/** the attacks that hit (each has one telegraph): swipe2 is the second swing of the backhand, drum the throw that
 *  ends a Spill */
export type BossAttack = "swipe" | "swipe2" | "slam" | "charge" | "leap" | "toss" | "drum";
/** what a plan step asks for: an attack on its own, or a chain made of them (double = swipe, swipe2; triple adds the
 *  pound; charge2 = two runs; leapPound = a leap whose landing throws the pound's wave; spill = fetch a drum, throw) */
export type BossMove = "double" | "triple" | "slam" | "charge" | "charge2" | "leap" | "leapPound" | "toss" | "spill";
export type BossPhase = 1 | 2 | 3;
type ByPhase = readonly [number, number, number];

export const BOSS = {
  id: "plantation-foreman",
  name: "Foreman Knucklebark",
  title: "Plantation Payroll",
  /** inside Duckov's boss band (60-2,000, median 350, BOSS_FINDINGS 1.1). What a shot is worth depends on his plates
   *  and on whether he is open, so this number is tuned with them (see `plates`, `openBonus`): a skilled fixture
   *  spends about 220 rounds on him (the old 800 HP fight cost 274) */
  hp: 900,
  /** Duckov bosses react in 0.2-0.3 s (BOSS_FINDINGS 1.1, POLISH 14) */
  reaction: 0.3,
  sight: 22,
  /** a multiplier on a sound's radius, like Duckov's hearingAbility (bosses 0.75-3) */
  hearing: 1.5,
  escortHp: 75,
  /** his yard, u from home (world/map/grove.ts BOSS_ENCOUNTER.radius): the office, the drums and his crates belong to
   *  it. Before he has seen you a noise from outside it doesn't draw him out; after, he follows you anywhere */
  yard: 30,
  /** the hunt (Moo, 2026-11-28). He chases while he sees or hears you. Out of sight he walks to where he last had
   *  you; within `reach` u of it, or after `lose` s if he can't get there, he searches round it: `search` s in his
   *  yard, shrinking to `searchFar` s by `farFrom` u from home (he gives up sooner the further he has strayed),
   *  wandering `wander` u round the spot and picking a new place to look every `look` s. Then he gives up and walks
   *  home. What you took off him stays off: he does not heal. Within `sense` u he knows where you are with no line
   *  of sight (a skilled fixture stood 2.6 u from him behind one of his own crates while he searched, gave up and
   *  went home); his attacks still wait for sight of you. Away from his yard his patience is one budget (`lose` plus
   *  the search time for how far he has strayed): every second out there spends it, a whole second while he has no
   *  sight of you and `seenRate` of one while he has, and nothing but his yard refills it. When it is gone he says
   *  so and walks home, whether or not he can see you. Shoot him on the way and he turns on you for `provoke` s
   *  more. (Sight-only patience was not enough: a player ducking in and out of cover 26 to 31 u past his yard held
   *  him for 6.7 and then 10.5 minutes. Moo, 2026-11-29: "foreman still chase u for ever... which we dont want") */
  hunt: {
    reach: 2,
    lose: 7,
    search: 14,
    searchFar: 5,
    farFrom: 110,
    wander: 4,
    look: 2.5,
    sense: 4,
    seenRate: 0.5,
    provoke: 8,
  },
  /** armour on Duckov's rule 2/(A - pen + 2) (BALANCE_RANGES): 4.7 on his front 140 degrees (0.3 at pen 0), 2.4 on
   *  his back plates and flanks (0.45), 1.6 on his skull (0.55). The briefcase takes a flat 30% off anywhere.
   *  Outside a window every shot is worth well under half of one inside it (openBonus): the windows are the fight.
   *  In phase 3 the plates are off: no armour anywhere */
  plates: { front: 4.7, back: 2.4, head: 1.6, briefcase: 0.3, arc: (70 * Math.PI) / 180 },
  /** chase speed per phase, u/s: the bandit's 4.4 x 1.15, then x1.12 with the plates off (Duckov boss move
   *  1.15-1.5x); the hero walks 4.6 and sprints 6.6 */
  speed: [5.06, 5.06, 5.67] as ByPhase,
  /** HP fractions where phase 2 and 3 start, and his last words */
  phaseAt: [0.7, 0.45] as const,
  lastWordsAt: 0.1,
  /** his blows are blunt: armour counts half (Warden's Kevlar 4 acts as 2) */
  blunt: 0.5,
  /** open: stunned, staggered, or recovering from a big move (the pound, the leap's landing, the last swing of a
   *  chain, a missed charge's skid). His plates hang loose (no plate factor) and every hit counts openBonus x. The
   *  windows are where the fight is won; shots into his plates while he walks at you are the worst use of a round */
  openBonus: 1.5,
  /** stunned (a charge into something solid, a stagger) his plates hang loose and that is all: every hit lands in
   *  full, with no bonus on top. A stun is the longest window he gives; at openBonus one bait was worth 29% of his
   *  HP */
  stunBonus: 1,
  /** the most one stun can cost him, as a share of his max HP: past it his plates clank back and he is up (one bait
   *  was worth 24 to 29% of him; the old fight's 27% was what made it "one bait decides it") */
  stunCap: 0.16,
  /** his recoveries per phase: with his plates off he gets back up faster (phase 3 is a race, not a rest) */
  recoverScale: [1, 1, 0.8] as ByPhase,
  /** the stagger meter: damage fills it (plated hits 30%, the briefcase 2x); full = a stagger, which cancels the move
   *  he was winding up. It drains after a quiet spell, and he can't be staggered again for staggerLock s. 130 (was
   *  220, which never filled in 16 measured fights) */
  poise: 130,
  poiseDrain: 12,
  poiseDelay: 2.5,
  staggerTime: 2.0,
  staggerLock: 6,
  /** a charge that ends in something solid (was 2.8: one bait was worth a quarter of his HP) */
  chargeStun: 2.0,
  /** the phase change: the radio call (phase 2) or the roar that bursts his plates off (phase 3); no attacks during
   *  it. His HP holds at each phase mark until the change plays */
  roarTime: 4,
  /** the first sighting: a stomp-and-bark intro before the first attack */
  introTime: 3.5,
  /** wind-ups (s) are reaction + a step at least (BOSS_FINDINGS 2.1) */
  swipe: { windup: [0.6, 0.55, 0.5] as ByPhase, reach: 3.0, arc: 2.1, damage: 28, recover: 0.9, start: 2.7 },
  /** the second swing: a forehand back across with a full step in (he travels `step` u during its wind-up), so
   *  backing off the first swing walks into this one */
  swipe2: { windup: 0.45, step: 1.6, reach: 3.2, arc: 2.1, damage: 28, recover: 0.9 },
  /** the pound: `radius` u round his fists, then a wall of dust rolls outward from there to wave.reach at
   *  wave.speed. The wall rises in place for wave.delay s first: a player who dashed out of the ring (or out from
   *  under a leap-pound) has the dash back by the time it reaches them. At 0.25 s dodging the first hit guaranteed
   *  the second. Thrown by a leap's landing (phase 3) it rises for wave.landDelay s: he came down on top of you, and
   *  the dash that got you out from under him has to be back. In phase 3 he throws one at most every wave.gap s: a
   *  leap-pound inside that is a plain leap, and he picks another move over a pound (with every move a wave, the
   *  wave was 12 of the campaign bot's 21 phase-3 deaths, 8 of them with rounds still loaded). It starts from as
   *  far as `start` u: the wave is for a player circling at mid range */
  slam: {
    windup: [1.0, 0.9, 0.75] as ByPhase,
    radius: 4.2,
    damage: 46,
    recover: 1.5,
    start: 8,
    wave: { delay: 0.5, landDelay: 0.8, gap: 5, speed: 10, reach: 10, damage: 26, width: 0.9 },
  },
  /** the charge runs to where you stood at the lock plus `past` u (at most `length`): a stun takes something solid
   *  right behind you (real bait). Running the full length every time, a miss ended in yard clutter and stunned him
   *  for free (10 of 11 charges at a kiting player, FOREMAN_V2.md) */
  charge: {
    aim: [0.7, 0.6, 0.5] as ByPhase,
    lock: 0.45,
    speed: 13,
    length: 15,
    past: 4,
    /** bait: he only stuns himself on something solid within this many u of where you actually stood when the lane
     *  locked (not of the led point he aims at). Anything else in his way he sees coming and skids to a stop in front
     *  of: a circling player got 4 stuns from 9 charges off clutter they were never near (FOREMAN_V2.md section 9) */
    bait: 3,
    /** until the lock the lane points at where you'll be when he gets there if you keep your heading (at most
     *  `leadMax` s ahead): a steady circle is run over, a change of direction after the glint is a clean dodge */
    leadMax: 1,
    halfWidth: 0.9,
    damage: 44,
    recover: 1.1,
    min: 5,
    max: 16,
  },
  /** the leap: he tracks you through the crouch, then lands `flight` s later where you were when he left the ground
   *  plus `lead` s of the way you were going (a player who keeps their heading is under him; turn and you're clear) */
  leap: {
    windup: [0.75, 0.65, 0.55] as ByPhase,
    flight: 0.9,
    lead: 0.55,
    radius: 3.6,
    damage: 44,
    recover: 1.3,
    min: 6,
    max: 15,
    height: 3.2,
  },
  /** the crate: from phase 2 it lands `lead` s ahead of the way you're going (at most leadMax u) */
  toss: { windup: 0.75, flight: 1.05, radius: 2.1, damage: 28, recover: 0.7, min: 5, max: 18, lead: 1.2, leadMax: 5 },
  /** Spill: he walks to a standing drum within `reach` u (at fetchPace x his speed, giving up after fetchMax s),
   *  lifts it and throws it; where it lands a molasses puddle stays for the fight */
  drum: {
    reach: 14,
    grab: 2.4,
    fetchPace: 1.15,
    fetchMax: 5,
    windup: 0.9,
    flight: 1.1,
    radius: 2.4,
    damage: 24,
    recover: 0.8,
    min: 4,
    max: 18,
  },
  comboGap: 0.1,
  /** the breath between one move's recovery and the next move's wind-up */
  breath: 0.2,
  /** you hide out of sight (but on screen) this long: in his yard a crate comes over the cover first (phases 1 and
   *  2), and then he comes over it himself with a leap, from as close as `flushMin` u. Crates alone left him wedged
   *  behind a prop for two minutes, lobbing 34 of them at a player 4.6 u away */
  flushAfter: 4,
  flushMin: 3,
  /** the radio call: two Basic-tier Hired Guns walk in after `delay` s; each fires in a `window` s slot of every
   *  `cycle` s, at `damage` x the Hired Guns preset; they follow his hunt and leave when the contract runs out, his
   *  plates come off (phase 3), he falls or you're down */
  hired: { delay: 4, contract: 35, hp: 70, gun: "pocket_change", window: 1.2, cycle: 3, damage: 0.6 },
  /** the learnable patterns: worked through in order and looped. A step that doesn't fit where you stand (out of its
   *  range, no clear lane, no drum, away from his yard) is passed over for the next that does */
  plans: {
    1: ["double", "charge", "slam", "leap"],
    2: ["toss", "leap", "double", "spill", "charge", "slam"],
    3: ["leapPound", "triple", "charge2"],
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

/** the tells on his body (no ground marks): Fable's clips carry each wind-up's read (ai/bossanim.ts), so the only
 *  code push left is the lean on the old charge run loop. Around them: how often dust kicks up, how long before the
 *  hit the glint pops, and each wind-up's sound */
export const BOSS_TELLS = {
  /** scale y, scale xz, lean in rad (positive leans in) while he runs */
  run: { sy: -0.12, sxz: 0.05, lean: 0.22 },
  poseBlend: 18,
  dustEvery: { charge: 0.11, slam: 0.14, leap: 0.16 },
  glintBefore: 0.22,
  sfx: {
    swipe: ["grunt", 0.9],
    swipe2: ["grunt", 0.7],
    slam: ["windup", 1],
    charge: ["roar", 0.6],
    leap: ["windup", 0.8],
    toss: ["whirr", 1],
    drum: ["whirr", 0.8],
  },
} as const;

/** his barks (STORY_BIBLE: "a bellow that gets quieter the more trouble he is in"): phase 1 shouts in capitals,
 *  phase 2 talks, phase 3 mutters in lowercase (ai/bossfight.ts voice). Four words or so, two lines at most (Moo,
 *  2026-11-20: "way too verbose... like the fight with foreman") */
export const BOSS_BARKS = {
  intro: ["WHO SIGNED YOU IN?!", "OFF MY YARD!"],
  hunt: ["NO CLOCKING OUT!"],
  lost: ["Where'd you go?"],
  giveUp: ["Back to work."],
  swipe: ["DOCKED!"],
  slam: ["AUDIT!"],
  charge: ["YOU'RE FIRED!"],
  toss: ["SIGN FOR THIS!"],
  leap: ["INSPECTION!"],
  spill: ["MIND THE STEP!"],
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
 *  short hint in phase 1 if your shots keep glancing, the KO banner. The rest is the bar's status line and his body */
export const BOSS_HINTS = {
  plates: "Plates glance. Wait for an opening.",
  koTitle: "Foreman bonked!",
  koSub: "Search him.",
} as const;
