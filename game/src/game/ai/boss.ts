// Foreman Knucklebark, the Plantation boss: the pure fight brain (no three.js, no world). ai/bossfight.ts shows it
// (his tells, the charge, the crates, the molasses, the Hired Guns); ai/enemies.ts runs it; ai/bossdata.ts holds the
// numbers. Design and sources: research/duckov-re/BOSS_FINDINGS.md.
//
// The fight in one breath (research/look/boss/FOREMAN_V2.md): six moves, each asking for a different answer. The
// Backhand Double punishes backing off, the Audit Pound throws a wall of dust you dash through or take cover from, the
// Payroll Charge is sidestepped or baited into something solid, the leap lands where you were heading, the crate lands
// ahead of you and stays as cover, and for a Spill he turns his back to fetch a drum whose puddle stays. Every one has
// a wind-up long enough to react to, on his body and in sound, never on the ground. Big moves leave him open: plates
// loose, hits count extra. That is where the fight is won; shots into his plates while he walks at you barely count.
// Phase 2 he radios two Hired Guns and uses the yard; phase 3 his plates burst off and he chains. He hunts you while
// he has you, searches where he lost you, then gives up and walks home, keeping the damage you did (ai/bosshunt.ts).
export { BOSS } from "./bossdata";
export type { BossAttack } from "./bossdata";
export * from "./bossrules";
export { stepBoss } from "./bossbrain";
