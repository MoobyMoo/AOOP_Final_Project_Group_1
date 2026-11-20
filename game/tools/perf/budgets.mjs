// The perf gate's setups and budgets (research/perf/PERF_PLAN.md sections 2 and 8). Data only: tools/perfgate.mjs
// judges. Scene budgets: p95 rAF frame time and p95 JS (sim + prep + submit) in ms, p95 draw calls (main and shadow
// pass), triangles, and hitches (frames over twice the median, the median floored at one 60 Hz frame) per minute.
// Journey budgets: the worst frame of the extraction (visible: no curtain), shader programs compiled after the raid's
// warm-up, the slowest save write, and the first fight's hitches per minute.
//
// Medium holds the 60 fps target. Low at 4x CPU throttle is the stress floor: 4x on this i9-10900K is far below
// Duckov's minimum CPU and a Steam Deck's, and runs 25-30 fps (median 33-40 ms in the yard and the boss fight, measured
// 2026-11-16 at load average 11); the budget catches regressions from there. Low at 2x (a Deck-class CPU estimate)
// measured 60-95 fps median and is reported, not gated. Up to three programs may still compile after the warm-up,
// each a known one-time cost on first sight, listed as PERF_PLAN.md follow-up 9: the see-through variant of a brute's
// and of a fauna's material (render/cutout.ts patches them the first time they engage the hero) and the extraction
// effect. Any other first-time compile fails the gate. Tighten to 0 when follow-up 9 lands.
export const GATES = [
  {
    label: "low-4x",
    tier: "low",
    w: 1280,
    h: 720,
    throttle: 4,
    budget: { p95: 80, jsP95: 65, calls: 300, tris: 900_000, hitchesPerMin: 120 },
    journey: { extractionWorst: 1000, programsAfterWarmup: 3, saveMaxMs: 16, fightHitchesPerMin: 120 },
  },
  {
    label: "medium",
    tier: "medium",
    w: 1920,
    h: 1080,
    throttle: 1,
    budget: { p95: 16.7, jsP95: 12, calls: 450, tris: 1_400_000, hitchesPerMin: 30 },
    journey: { extractionWorst: 100, programsAfterWarmup: 3, saveMaxMs: 4, fightHitchesPerMin: 30 },
  },
];

/** frame times and hitches count only when the machine was quiet: a 1-minute load average per CPU thread over this
 *  (other sessions' browsers) makes a timing miss inconclusive (exit 2), never a pass. Draw calls, triangles, shader
 *  compiles, save writes, page errors and frozen statics are judged at any load */
export const QUIET_LOAD_PER_CPU = 0.5;
