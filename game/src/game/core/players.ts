// The players in this session (co-op prep, research/coop/COOP_FEASIBILITY.md section 6 A and B). Each hero's own
// state lives on its Player: where it is, its health and stamina, its guns, pack and gear, what it is doing, its own
// counters. The world (enemies, crates, pickups, bullets) stays on G and is shared. The demo has one player, the local
// one, so G.players has one entry and everything behaves as before.
//
// Who may ask for whom:
// - The simulation acts on a player it is given: updatePlayer(hero, dt), hurtPlayer(hero, hit), giveItem(hero, item).
//   It never reaches for "the" hero.
// - The enemies pick a target with the target queries below (targetFor), not localPlayer().
// - Only what this machine shows or reads from its own devices binds to localPlayer(): the camera, the HUD and menus,
//   the audio listener, the keyboard, mouse and pad, the bot that stands in for the local player.
// eslint.config.mjs keeps it that way: no new G.players[0], and localPlayer() is off limits in ai/ and combat/.
import { G, LOCAL_PROFILE, createPlayer, type Player, type PlayerId, type ProfileId, type TargetRef } from "./state";
import type { Intent } from "./input";

/** the player this machine shows and controls: for the camera, the HUD and menus, the audio and the input devices.
 *  The simulation is handed its player instead (see the header) */
export function localPlayer(): Player {
  return G.players[localIndex];
}
let localIndex = 0;
export function playerById(id: PlayerId): Player | undefined {
  return G.players.find((p) => p.id === id);
}
/** every player an enemy may pick: each one in the session. Liveness and the rest stay the AI's own checks, so with
 *  one player the AI decides exactly as it did against the one hero */
export function targetablePlayers(): readonly Player[] {
  return G.players;
}
/** the player an enemy at `from` goes after: the nearest living targetable one (ties: the earlier in G.players). When
 *  none is alive, the nearest of them all, so with one player the AI sees exactly the hero it always did */
export function targetFor(from: { x: number; z: number }): Player {
  const list = targetablePlayers();
  let best = list[0],
    bestD = Infinity,
    bestAlive = false;
  for (const p of list) {
    const d = (p.pp.x - from.x) ** 2 + (p.pp.z - from.z) ** 2;
    if ((p.alive && !bestAlive) || (p.alive === bestAlive && d < bestD)) {
      best = p;
      bestD = d;
      bestAlive = p.alive;
    }
  }
  return best;
}
export const playerRef = (p: Player): TargetRef => ({ kind: "player", id: p.id });
export const sameTarget = (a: TargetRef, b: TargetRef) => a.kind === b.kind && a.id === b.id;

/** the solo session: one local player on the browser's one profile (G starts with it; this resets to it) */
export function startSoloSession() {
  G.players.length = 0;
  G.players.push(createPlayer(1 as PlayerId, LOCAL_PROFILE, true));
  localIndex = 0;
}

/** co-op (core/net): a player another machine controls joins this session (its body, never this machine's devices) */
export function addRemotePlayer(id: PlayerId, profileId: ProfileId): Player {
  const p = createPlayer(id, profileId, false);
  G.players.push(p);
  return p;
}
/** co-op: a player left the session (the local player stays) */
export function removePlayer(p: Player) {
  const i = G.players.indexOf(p);
  if (i < 0 || p.local) return;
  G.players.splice(i, 1);
  localIndex = G.players.findIndex((q) => q.local);
}

/** where a player's commands come from: this machine's keyboard and pad, the test bot, later the network. The
 *  simulation reads player.intent, never the devices */
export type CommandSource = (dt: number) => Intent;
const sources = new Map<PlayerId, CommandSource>();
export function setCommandSource(p: Player, source: CommandSource) {
  sources.set(p.id, source);
}
/** the player's current source (a co-op guest wraps it for the raid and puts it back after, core/net/guest.ts) */
export const commandSource = (p: Player): CommandSource | undefined => sources.get(p.id);
/** once per sim step (main.ts): every player with a source gets this step's command */
export function readCommands(dt: number) {
  for (const p of G.players) {
    const source = sources.get(p.id);
    if (source) p.intent = source(dt);
  }
}
