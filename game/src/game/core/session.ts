// The session's mode and what one player's moment may do to everyone's clock (co-op prep, COOP_FEASIBILITY.md section
// 6 C). Solo keeps what it always did: the settings plate pauses the world, and an impact hold (hit-stop: a hurt, a
// briefcase KO, the Sleeper's stun) freezes the sim for a beat. In co-op neither may stop the shared simulation for
// everyone: the pause becomes a local menu, and a hold becomes a local camera and pose effect (built with co-op).
import { G } from "./state";

const session = { mode: "solo" as "solo" | "coop" };
/** may this machine's pause menu stop the world? */
export const canPauseWorld = () => session.mode === "solo";
/** an impact hold of `seconds`: solo freezes the sim (G.hitStop, main.ts), co-op leaves the shared clock alone */
export function holdWorld(seconds: number) {
  if (session.mode === "solo") G.hitStop = seconds;
}
