// Foreman Knucklebark, the Plantation boss: the pure fight brain (no three.js, no world). ai/bossfight.ts shows it
// (his tells, the charge, the crates, the molasses, the Hired Guns); ai/enemies.ts runs it; ai/bossdata.ts holds the
// numbers. Design and sources: research/duckov-re/BOSS_FINDINGS.md.
//
// The fight in one breath: every attack has a wind-up with its own pose, sound, bark, dust and lock glint, long enough
// to react to, and a counter (step out of where it lands, dash through it on the i-frames, or break line of sight).
// Big attacks leave him open; a charge that ends in something solid stuns him. He fights to a learnable pattern per
// phase. Phase 2 (60%) he radios two cheap Hired Guns and throws crates that stay where they land; phase 3 (25%) he
// smashes the molasses drums and his combos chain. There is no leash: once he has seen you he hunts you across the
// map until one of you is down or you extract (ai/bosshunt.ts). He's slower than your sprint.
export { BOSS } from "./bossdata";
export type { BossAttack, BossMove, BossPhase, BossPoint } from "./bossdata";
export * from "./bossrules";
export { stepBoss } from "./bossbrain";
