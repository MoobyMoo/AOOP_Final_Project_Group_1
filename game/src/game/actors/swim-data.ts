// The sea's numbers (2026-11-16, Moo: "get into the ocean and start drowning if we go too far"). Logic lives in
// actors/swim.ts; these are registered with the live tuning panel there (core/tune.ts, group "swim").
//
// Sources:
//  - drain, sprintDrain: Duckov's stamina (research/duckov-re/CODE_FINDINGS.md section 6 and SYSTEMS_PORT.md C04):
//    sprint drains 7/s, and "running with the head underwater doubles the drain". The calm paddle drains half a
//    sprint, the sprint-paddle a whole one, so the paddle's sprint is the doubling. From a full 100: 28 s and 14 s.
//  - drown: ours. About 11 s from full HP to a bonk once the bar is empty. The shelf is at most about 12 u away (the
//    hard stop less the shelf), about 5 s of paddling with the current behind you, so turning back when the edge goes
//    blue always gets you out.
//  - wadeMul 0.7: the lead's brief (wading is "about 0.7x"). swimMul and sprintSwimMul: ours, a paddle slower than a
//    walk and a sprint-paddle a little slower than a walk.
//  - rip0, rip1, ripMax, ripSpeed: ours. The current starts past the shelf's drop plus a few strokes, beats even a
//    sprint-paddle (0.78 x 4.6 u/s = 3.6 u/s) by rip1, and nothing is ever past ripMax.
//  - shipRip, shipKeep: ours. The Rum Runners' anchored ship (ai/raid-events.ts RUM_SHIP_ANCHOR): the current runs
//    off its keel line, and nobody is ever within shipKeep of it.

/** Equal starting stamina/health now give about 75% of the former deep-water duration. */
export const WATER_DURATION_SCALE = .75;
export const SWIM = {
  /** water deeper than this slows you: ankle-deep is still beach */
  wade: 0.14,
  /** a swimmer keeps swimming until the water is this much shallower than the swim line, so bobbing on the line can't
   *  flip swim and wade every step and replay the dive and its splash (Moo, 2026-11-28). Entering is unchanged */
  swimHold: 0.12,
  /** speed multipliers: wading, paddling, sprint-paddling (of the walk speed) */
  wadeMul: 0.7,
  swimMul: 0.5,
  sprintSwimMul: 0.78,
  /** stamina per second paddling and sprint-paddling */
  drain: 3.5 / WATER_DURATION_SCALE,
  sprintDrain: 7 / WATER_DURATION_SCALE,
  /** HP per second while drowning */
  drown: 9 / WATER_DURATION_SCALE,
  /** the rip current: starts rip0 u past the waterline, at full strength by rip1, a hard stop at ripMax */
  rip0: 9,
  rip1: 14.5,
  ripMax: 16.5,
  /** the current's full speed (u/s) */
  ripSpeed: 4.2,
  /** the current off the anchored ship pushes from this far from its keel line */
  shipRip: 9,
  /** how high a swimmer floats: the feet this far under the surface */
  float: 0.95,
};

/** tuning-panel ranges for SWIM (core/tune.ts) */
export const SWIM_RANGES = {
  wade: { min: 0, max: 0.6, step: 0.01, label: "wading starts at depth (u)" },
  swimHold: { min: 0, max: 0.4, step: 0.01, label: "keep swimming below the swim line by (u)" },
  wadeMul: { min: 0.3, max: 1, step: 0.01, label: "wading speed (x walk)" },
  swimMul: { min: 0.2, max: 1, step: 0.01, label: "paddle speed (x walk)" },
  sprintSwimMul: { min: 0.2, max: 1.2, step: 0.01, label: "sprint-paddle speed (x walk)" },
  drain: { min: 0, max: 20, step: 0.1, label: "paddle stamina drain /s" },
  sprintDrain: { min: 0, max: 30, step: 0.1, label: "sprint-paddle drain /s" },
  drown: { min: 1, max: 40, step: 0.5, label: "drowning HP /s" },
  rip0: { min: 4, max: 20, step: 0.5, label: "rip current starts (u offshore)" },
  rip1: { min: 6, max: 24, step: 0.5, label: "rip current full (u offshore)" },
  ripMax: { min: 8, max: 30, step: 0.5, label: "hard stop (u offshore)" },
  ripSpeed: { min: 0, max: 10, step: 0.1, label: "rip current speed (u/s)" },
  shipRip: { min: 4, max: 16, step: 0.5, label: "current off the ship from (u)" },
  float: { min: 0.3, max: 1.4, step: 0.05, label: "float depth (u)" },
};

/** what the swimmer is told (one place for the copy) */
export const SWIM_TEXT = {
  rip: "The current's pulling you out, head back!",
  breath: "You're out of breath! Get back to the shallows",
  noHeal: "Can't patch up while swimming",
  sweptTitle: "Swept out to sea",
  sweptSub: "The crew fished you out",
};
