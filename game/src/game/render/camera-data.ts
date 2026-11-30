// The game camera: the one home of its numbers (ARCHITECTURE.md). The stage's rest view (render/stage.ts), the raid's
// follow camera (core/raid-render.ts, ?tune "camera") and the review pages' gameplay views read them from here.
// Duckov's serialized arm is pitch 55, yaw -30, FOV 23.5, distance 40-45 (research/duckov-re/CODE_FINDINGS.md 8.1),
// and ours matched it until Moo's playtest of 2026-11-28: "the view of the game is more top down". Our beaches and
// palm crowns read flatter from above than Duckov's pines and walls, so the pitch is 10 degrees lower: walls, trunks
// and crates show their sides (research/look/seethrough/v2/FRAMING.md has the sheets and what the lower pitch costs).
export const GAME_CAMERA = {
  /** degrees below the horizon */
  pitch: 45,
  yaw: -30,
  /** arm length (u) */
  dist: 40,
  fov: 24,
  fovPortrait: 34,
} as const;
