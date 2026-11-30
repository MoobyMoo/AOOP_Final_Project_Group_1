// The session's mode and what one player's moment may do to everyone's clock (co-op prep, COOP_FEASIBILITY.md section
// 6 C). Solo keeps what it always did: the settings plate pauses the world, and an impact hold (hit-stop: a hurt, a
// briefcase KO, the Sleeper's stun) freezes the sim for a beat. In co-op neither may stop the shared simulation for
// everyone: the pause becomes a local menu, and a hold becomes a local camera and pose effect (built with co-op).
import { G, type Player } from "./state";

const session = { mode: "solo" as "solo" | "coop" };
/** may this machine's pause menu stop the world? */
export const canPauseWorld = () => session.mode === "solo";
/** an impact hold of `seconds`: solo freezes the sim (G.hitStop, main.ts), co-op leaves the shared clock alone */
export function holdWorld(seconds: number) {
  if (session.mode === "solo") G.hitStop = seconds;
}
export function setSessionMode(mode: "solo" | "coop") {
  session.mode = mode;
}

/** what a co-op raid plugs into the raid loop (core/net/host.ts or guest.ts sets it for the raid; solo leaves it null
 *  and core/raid.ts runs exactly as it always did) */
export type RaidNet = {
  /** this machine shows the host's world instead of running the AI (the guest) */
  guest: boolean;
  /** the seed, spawn set, spawn point and open exits the host chose (the guest's raid start), else null */
  entry(): {
    seed: number;
    spawnSet: number;
    at: { x: number; z: number; facing: number } | null;
    exits: string[] | null;
  } | null;
  /** the raid is built on this machine */
  started(): void;
  /** a player this machine does not control: the host steps a guest's body, the guest moves the host's */
  stepRemote(hero: Player, dt: number): void;
  /** the guest's enemies and animals for this step, from the host's snapshots */
  world(dt: number): void;
  /** after every sim step: send, receive, reconcile */
  afterStep(dt: number): void;
  /** the local player has left the raid with this result; true = keep the raid running (a host whose guest is still
   *  playing hosts on until they leave, core/net/host.ts) */
  holdEnd(result: unknown): boolean;
  /** whom the camera follows (a host who is out of the raid watches the guest), else the local player */
  viewTarget(): Player | null;
};
export const raidHooks = { net: null as RaidNet | null };
