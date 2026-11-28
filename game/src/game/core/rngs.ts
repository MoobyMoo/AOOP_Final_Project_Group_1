// The two kinds of randomness (co-op prep, COOP_FEASIBILITY.md section 6 D). Name the kind at every draw:
// - simRandom (core/state.ts, beside G.rng): what changes the game (aim scatter, crits, loot, spawns, the AI). It is
//   the raid's seeded stream, G.rng (core/raid.ts seeds it per raid), so the same seed gives the same raid, and later
//   the host owns it.
// - cosmeticRandom (here): what only changes the look and sound (particles, sound picks, idle sways). It never touches
//   the seeded stream, so adding or removing a cosmetic effect can't shift a raid.
// eslint.config.mjs refuses a bare Math.random() in src/game; core/rngs.test.ts proves cosmetic draws leave the
// seeded stream alone.
// A draw made once at raid start that must not move the later simRandom draws gets its own salted sub-stream of the raid
// seed instead (mulberry32(seed ^ salt)): the spawn point (core/deployment.ts pickEntry) and the raid's open exits
// (world/exit-pick.ts). Same seed, same answer, on the co-op host and guest alike.
// One old exception, kept so solo raids replay exactly: the damage numbers' tilt (combat/feedback.ts) and the
// ambient animals' wander (ai/fauna.ts) draw simRandom although they only change the look. Moving them to
// cosmeticRandom would change every raid's later draws, so that waits for a deliberate, separately approved re-seed.
// This module imports nothing, so anything may use it without an import cycle.

/** a draw that only changes the look or the sound: never the seeded stream */
export const cosmeticRandom = (): number => Math.random();
