// The player handle (npm run test:players): two players in memory never share state, the AI's target query picks the
// nearer one and falls back to the other, commands go to the player whose source made them, and the solo session is
// one local player (COOP_FEASIBILITY.md section 6, "Checkable acceptance gates").
import { G, LOCAL_PROFILE, createPlayer, type PlayerId, type ProfileId } from "./state";
import {
  localPlayer,
  playerById,
  readCommands,
  sameTarget,
  setCommandSource,
  startSoloSession,
  targetFor,
} from "./players";
import type { Intent } from "./input";

let passed = 0;
function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  passed++;
}
startSoloSession();
check(G.players.length === 1 && G.players.includes(localPlayer()), "the solo session is one player, the local one");
check(localPlayer().profileId === LOCAL_PROFILE && localPlayer().local, "on the browser's one profile");

const a = localPlayer();
const b = createPlayer(2 as PlayerId, "friend" as ProfileId, false);
G.players.push(b);
check(playerById(2 as PlayerId) === b && playerById(1 as PlayerId) === a, "players are found by id");

// isolation: hurting, reloading, healing and equipping A leave B alone
a.hp -= 30;
a.reloadT = 0.4;
a.useItem = { id: "bandage", t: 0, time: 2 };
a.pack.push("banana");
a.pp.set(5, 0, 5);
a.loaded[0] = 3;
check(
  b.hp === 100 && b.reloadT === -1 && b.useItem === null && b.pack.length === 0,
  "A's hurt, reload and heal stay A's",
);
check(b.pp.x === 0 && b.loaded[0] === 0 && a.pp !== b.pp && a.loaded !== b.loaded, "and so do A's place and rounds");

// the gun in hand, its handling and reload, the swim, the bonk-out, the footsteps, the dash, the fades and the search
// are each player's own (code-health D: they were module singletons, so a second player would have shared them)
a.hand.stats.range = 99;
a.hand.def.mag = 30;
a.handling.scatter = 42;
a.handling.kickT = 0;
a.reloadLoop.elapsed = 1;
a.swim.state = "swim";
a.bonkT = 1;
a.stepT = 3;
a.dryLatch = true;
a.dashFx.t = 0.2;
a.interact.fading = true;
a.gunViewId = "kingpin45";
a.botHealingReserve = 50;
check(
  b.hand.stats.range !== 99 && b.hand.def.mag !== 30 && b.handling.scatter !== 42 && b.handling.kickT === 1e9,
  "A's gun in hand and its handling stay A's",
);
check(b.reloadLoop.elapsed === 0 && b.swim.state === "dry" && b.bonkT === 0, "and so do A's reload, swim and bonk-out");
check(
  b.stepT === 0 && !b.dryLatch && b.dashFx.t === -1 && !b.interact.fading && b.gunViewId === "",
  "and A's footsteps, dry trigger, dash, fade and gun model",
);
check(b.searching === null && b.selectedPickup === null && b.botHealingReserve === 0, "and what A searches or picks");
check(
  a.hand !== b.hand && a.hand.stats !== b.hand.stats && a.handling !== b.handling && a.swim !== b.swim,
  "the players share no state object",
);

// the AI's target query: the nearer player; with A far, B
a.pp.set(0, 0, 0);
b.pp.set(40, 0, 0);
check(targetFor({ x: 30, z: 0 }) === b && targetFor({ x: 2, z: 0 }) === a, "an enemy targets the nearer player");
check(targetFor({ x: 20, z: 0 }) === a, "a tie goes to the earlier player");
// co-op: a bonked or extracted player is no target while another is still playing (net/host.ts keeps hosting)
a.alive = false;
check(targetFor({ x: 2, z: 0 }) === b, "the living player is the target, however near the other");
b.alive = false;
check(targetFor({ x: 2, z: 0 }) === a, "with nobody alive, the nearest (one player: the hero, as solo always did)");
a.alive = b.alive = true;
check(sameTarget({ kind: "player", id: a.id }, { kind: "player", id: a.id }), "target refs compare by kind and id");
check(!sameTarget({ kind: "player", id: a.id }, { kind: "enemy", id: a.id }), "a player and an enemy never match");

// commands: each player's source fills its own intent
const idle = (fire: boolean) => ({ fire, move: { x: 0, z: 0 } }) as unknown as Intent;
setCommandSource(a, () => idle(true));
setCommandSource(b, () => idle(false));
readCommands(1 / 60);
check(a.intent.fire && !b.intent.fire, "each player's command comes from its own source");

startSoloSession();
check(G.players.length === 1, "back to solo");
console.log(`players: ${passed} checks passed`);
