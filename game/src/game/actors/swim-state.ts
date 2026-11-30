// A swimmer's own state (actors/swim.ts works on it): dry, wading or swimming, the depth, how far out, drowning
// and its timers. Each Player holds one (core/state.ts createPlayer; code-health D, co-op prep).

export type WaterState = "dry" | "wade" | "swim";
/** one swimmer's water state, kept per swimmer */
export type SwimState = {
  state: WaterState;
  depth: number;
  /** u past the waterline (< 0 on land) */
  out: number;
  drowning: boolean;
  drownT: number;
  /** the rip hint was shown this raid */
  hinted: boolean;
  /** drowned: the raid ends as "Swept out to sea" */
  lost: boolean;
  gaspT: number;
  glubT: number;
  wakeT: number;
};
export function createSwimState(): SwimState {
  return {
    state: "dry",
    depth: 0,
    out: 0,
    drowning: false,
    drownT: 0,
    hinted: false,
    lost: false,
    gaspT: 0,
    glubT: 0,
    wakeT: 0,
  };
}
