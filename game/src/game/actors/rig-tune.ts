// The rig's look tuning (?tune "rig"), shared by the monkey rig and its parts. Split from actors/rig.ts
// (code-health D).
import { tuneObject } from "../core/tune";

/** look tuning the game may change: headUp = how far monkeys lift their chin toward the top-down camera (rad);
 *  aimRate = how fast the gun arm turns toward faceYaw (rad/s, 360 deg/s like Duckov's right-hand sync) */
export const RIG_TUNE = {
  headUp: 0.24,
  aimRate: Math.PI * 2,
  headSteady: 14,
  kickBack: 0.1,
  kickPitch: 0.3,
  kickOut: 0.035,
  kickRecover: 9,
  kickChest: 0.05,
  kickRock: 0.09,
}; // headSteady: head low-pass rate /s (0 = off)
tuneObject(
  "rig",
  RIG_TUNE,
  {
    headUp: { min: 0, max: 0.8, step: 0.01, label: "chin up (rad)" },
    aimRate: { min: 0.5, max: 30, step: 0.1, label: "aim turn rate (rad/s)" },
    headSteady: { min: 0, max: 60, step: 0.5, label: "head steady low-pass /s (0 = off)" },
    kickBack: { min: 0, max: 0.4, step: 0.005, label: "gun kick back (u)" },
    kickPitch: { min: 0, max: 1.2, step: 0.01, label: "gun kick pitch (rad)" },
    kickOut: { min: 0.005, max: 0.2, step: 0.005, label: "kick out time (s)" },
    kickRecover: { min: 1, max: 40, step: 0.5, label: "kick recover rate /s" },
    kickChest: { min: 0, max: 0.3, step: 0.005, label: "kick into chest (rad)" },
    kickRock: { min: 0, max: 0.3, step: 0.005, label: "kick rocks the shooter back (rad, a rifle)" },
  },
  { note: "procedural rig (actors/rig.ts)" },
);

/** how hard each class of gun rocks its shooter back, against a rifle (RigState.kick; a look, not a stat: the cursor
 *  kick and the scatter are the gun's own numbers in combat/guns.ts). A shotgun and a sniper shove; a pistol and an
 *  SMG tap. KICK_PLAIN is for a shooter whose gun class the pose is not told. */
export const KICK_BY_CLASS: Record<string, number> = {
  pistol: 0.4,
  smg: 0.6,
  rifle: 1,
  lmg: 1.1,
  shotgun: 1.8,
  sniper: 2,
};
export const KICK_PLAIN = 0.6;
