// The test tools' view of the game state (window.__G and window.__g.G, set by main.ts). Before the co-op prep the
// hero's fields sat on G itself, and about 56 tools read and set them there (__G.pp, __G.hp, __G.pack...). This
// view keeps those tools working: a hero field reads and writes the local player, everything else is G. Game code
// never uses it (eslint.config.mjs); it reads its player from core/players.ts.
import { G, createPlayer, type Player } from "../core/state";
import { localPlayer } from "../core/players";
import { cycleGun, equipFound, heldRounds, placeGun, swapSlots, switchTo, takeGun } from "../combat/arsenal";
import { critMultiplier } from "../combat/combat";
import { damage, groundImpact } from "../combat/bullets";
import { fit, fitted, refreshGun, unfit } from "../combat/gunstats";
import { currentScatter, maxScatter, recoverScatter, restScatter } from "../combat/handling";

const HERO_FIELDS = new Set(Object.keys(Object.getOwnPropertyDescriptors(createPlayer(0 as never, "" as never, true))));

export function legacyG(): typeof G {
  return new Proxy(G, {
    get(target, key, receiver) {
      if (typeof key === "string" && HERO_FIELDS.has(key) && !(key in target)) return Reflect.get(localPlayer(), key);
      return Reflect.get(target, key, receiver);
    },
    set(target, key, value, receiver) {
      if (typeof key === "string" && HERO_FIELDS.has(key) && !(key in target))
        return Reflect.set(localPlayer(), key, value);
      return Reflect.set(target, key, value, receiver);
    },
    has(target, key) {
      return (typeof key === "string" && HERO_FIELDS.has(key)) || Reflect.has(target, key);
    },
  });
}

/** a game function that acts on a player, called by a tool the old way (for the local player) */
const forMe =
  <A extends unknown[], R>(f: (hero: Player, ...args: A) => R) =>
  (...args: A) =>
    f(localPlayer(), ...args);
/** the tools' handles (window.__arsenal, __combat, __gunStats) keep their old calls: each function that now takes a
 *  player is added here bound to the local player. main.ts calls this once at boot */
export function installToolHandles() {
  const handles = globalThis as unknown as Record<"__arsenal" | "__combat" | "__gunStats", Record<string, unknown>>;
  Object.assign(handles.__arsenal, {
    switchTo: forMe(switchTo),
    cycleGun: forMe(cycleGun),
    equipFound: forMe(equipFound),
    takeGun: forMe(takeGun),
    placeGun: forMe(placeGun),
    swapSlots: forMe(swapSlots),
    heldRounds: forMe(heldRounds),
    state: () => {
      const me = localPlayer();
      return {
        slot: me.slot,
        loaded: [...me.loaded],
        reserve: { ...me.reserve },
        guns: G.save?.guns?.map((g) => g && { inst: g.inst, atts: { ...g.atts } }),
        drawT: me.drawT,
      };
    },
  });
  Object.assign(handles.__combat, {
    groundImpact: forMe(groundImpact),
    damage: forMe(damage),
    critMultiplier: forMe(critMultiplier),
  });
  Object.assign(handles.__gunStats, {
    fitted: forMe(fitted),
    fit: forMe(fit),
    unfit: forMe(unfit),
    refreshGun: forMe(refreshGun),
    arm: () => localPlayer().hand.arm,
  });
  // the gun in hand is each player's now (combat/gun-in-hand.ts): the tools read the local player's
  Object.defineProperty(handles.__gunStats, "GUN", { get: () => localPlayer().hand.stats, configurable: true });
  // window.__gun: the local player's handling (combat/handling.ts): HS, H and GUN, and the scatter readouts
  const gun = {
    currentScatter: forMe(currentScatter),
    restScatter: forMe(restScatter),
    maxScatter: forMe(maxScatter),
    recoverScatter: forMe(recoverScatter),
  };
  Object.defineProperties(gun, {
    HS: { get: () => localPlayer().handling, enumerable: true },
    H: { get: () => localPlayer().hand.h, enumerable: true },
    GUN: { get: () => localPlayer().hand.stats, enumerable: true },
  });
  (globalThis as unknown as { __gun: object }).__gun = gun;
}
