// Dev and test hooks for the UI (loaded only with ?dev): open a real container or body in the loot screen without
// walking to one, so captures and tools/uitest.mjs can drive the screen with real mouse and keys.
import { G } from "../core/state";
import { openKeeper } from "../story/keeper";
import { storyRun } from "../story/raid-state";
import { createSearch } from "../loot/search";
import { rollContainer, CONTAINERS, type ContainerType } from "../loot/containers";
import { gearStats } from "../loot/equipment";
import { openLoot, closeLoot, lootDebug, type LootTarget } from "./lootview";
import { own, itemType, withCount } from "../loot/instances";
/** settlement (G1.5 Wave 1): every item is an owned instance "type…@id"; tests seed through own() and compare by
 *  itemType() */
export { own, itemType };
import { consumeInstance, externalHolders } from "../core/raid-journal";
/** the test containers opened here hold real items: the settlement journal must see them (they are not in G.crates) */
const devTargets: LootTarget[] = [];
externalHolders.push(() => devTargets.flatMap((t) => t.items));
/** empty the pack the sanctioned way: each item is consumed in the raid ledger, not silently deleted */
export function clearPack() {
  const me = localPlayer();
  for (const inst of me.pack) consumeInstance(inst);
  me.pack.length = 0;
}

/** a typed container rolled from its real pool, searched at the real per-item timings */
export function crate(type: ContainerType = "medical", extra: string[] = []) {
  const me = localPlayer();
  const items = [...rollContainer(type, G.rng), ...extra].map(own);
  const t: LootTarget = {
    name: CONTAINERS[type].label,
    items,
    search: createSearch(items, { openSeconds: CONTAINERS[type].openSeconds, searchFactor: gearStats(me.gear).search }),
    kind: "container",
  };
  devTargets.push(t);
  openLoot(t);
  return t;
}
/** a knocked-out bandit: worn gear plus carried loot, searched like a crate (row 18) */
export function body(items = ["peel_jacket#64", "guard_helmet", "ammo45", "banana", "brass_compass"]) {
  const me = localPlayer();
  items = items.map(own);
  const t: LootTarget = {
    name: "Peel Gang bandit",
    sub: "Knocked out",
    items: [...items],
    search: createSearch(items, { searchFactor: gearStats(me.gear).search }),
    kind: "body",
  };
  devTargets.push(t);
  openLoot(t);
  return t;
}
export { openLoot, closeLoot, lootDebug };
export { triggerPirates, revealAlien, visitors } from "../ai/raid-events";
export { spawnFaction, spawnOne } from "../ai/enemy-spawn";
export { spawnBeast } from "../ai/fauna";
export { gunModelSource } from "../combat/gunmodels";
export { hud } from "./hud";
import { enterBunker } from "../home/bunker";
import { payoutSlip } from "./payout";
/** the bunker without a raid (captures) */
export function home() {
  G.save.lookDone = true;
  enterBunker(
    () => {},
    () => {},
  );
}
/** the arrival panel with a sample payout slip */
export function slip(bonked = false) {
  G.save.lookDone = true;
  enterBunker(
    () => {},
    () => {},
    payoutSlip({
      raid: 4,
      how: bonked ? "bonked" : "hatch",
      raidT: 221,
      kills: 3,
      crates: 5,
      kept: bonked
        ? ["banana"]
        : ["golden_banana", "brass_compass", "honey_pot", "coconut", "coconut", "leaf_vest#72", "vine_key"],
      lost: bonked ? 4 : 0,
      value: bonked ? 9 : 260,
      bonus: 0,
    }),
  );
}
import { placeItem } from "../loot/crates";
/** lay items on the ground in a row in front of the player (captures of ground models) */
export function lay(items: string[], spacing = 1.1) {
  const me = localPlayer();
  const fx = Math.sin(me.aimYaw),
    fz = Math.cos(me.aimYaw),
    sx = fz,
    sz = -fx;
  items.map(own).forEach((id, i) => {
    const o = (i - (items.length - 1) / 2) * spacing;
    placeItem(id, me.pp.x + fx * 2.5 + sx * o, me.pp.z + fz * 2.5 + sz * o);
  });
}

// ---- arsenal (tools/gunfeel.mjs, captures): every hand-out goes through the real pickup path (raidloot giveItem), so
// the settlement journal sees an item that arrived and was used, never rounds from nothing
import { giveItem } from "../loot/loot-search";
import { takeGun } from "../combat/arsenal";
import { spawnDummy } from "../ai/enemy-spawn";
import { localPlayer } from "../core/players";
/** put a fresh gun in gun 2 (the gun already there goes to the pack with its parts, so nothing vanishes) */
export function gun2(id: string) {
  const me = localPlayer();
  const out = takeGun(me, 1);
  if (out) me.pack.push(out.inst, ...out.atts);
  return giveItem(me, own(id));
}
/** n rounds of a caliber, picked up as one stack */
export function rounds(cal: string, n: number) {
  const me = localPlayer();
  return giveItem(me, withCount(own(cal), n), n);
}
/** a still target with this much HP at x, z */
export function dummy(x: number, z: number, hp = 48, still: boolean | "knock" = false) {
  const e = spawnDummy(x, z, hp);
  if (still) {
    e.still = still;
    e.wakeAt = 0;
  }
  return e.id;
}
/** any item, picked up the real way */
export function give(id: string) {
  const me = localPlayer();
  return giveItem(me, own(id));
}
// ---- the held gun against the body that holds it (tools/gunclip.mjs)
export { holdClip } from "../dev/holdclip";
export { holdShot } from "../dev/holdshot";
export { CARRY, LONG_HOLD, PISTOL_HOLD } from "../actors/rig-hold";
// ---- floating labels (tools/hudcheck.mjs): a floater and a damage number at the same point must not overlap
export { floatText } from "../../fx";
export { damageNumber } from "../combat/feedback";
// ---- item cell labels (tools/screens6.mjs): every item's short label fits a cell band and a quick-slot band
export { ITEMS } from "../loot/items";
export { shortName } from "../loot/shortnames";
export { HEALS } from "../combat/weapons";
/** the Keeper's dialogue without the walk: the hero is set down at her deck (her panel closes past 3.4 u) and it
 *  opens (tools/esctest.mjs, tools/talkpose.mjs). False on a map without her */
export function keeper() {
  const k = storyRun.keeper;
  if (!k) return false;
  localPlayer().pp.set(k.x + 2, localPlayer().pp.y, k.z);
  openKeeper();
  return true;
}
// ---- the pad's reach (tools/padtest.mjs, UI v6 phase 3: "nothing is reachable only by mouse"): from the first
// control, every one the d-pad can step to, the ones it never reaches, and anything clickable it can't focus at all
import { focusables } from "./menunav";
import { nearestInDirection, type Dir } from "./spatialnav";
const DIRS: Dir[] = ["up", "down", "left", "right"];
const label = (e: Element) => (e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 32) || e.tagName;
export function padReach(sel: string) {
  const root = document.querySelector<HTMLElement>(sel);
  if (!root) return null;
  const all = focusables(root),
    seen = new Set<HTMLElement>(all.slice(0, 1)),
    queue = all.slice(0, 1);
  while (queue.length) {
    const el = queue.shift()!;
    for (const d of DIRS) {
      const n = nearestInDirection(el, d, all);
      if (n && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  const mouseOnly = [...root.querySelectorAll<HTMLElement>("*")].filter(
    (e) =>
      (e.onclick || getComputedStyle(e).cursor === "pointer") &&
      e.getBoundingClientRect().width > 0 &&
      !all.includes(e) &&
      !e.closest("button, summary, [data-pages]"), // a dialogue's lines: A reads on, Y skips (ui/menunav.ts)
  );
  return { total: all.length, missed: all.filter((e) => !seen.has(e)).map(label), mouseOnly: mouseOnly.map(label) };
}

// ---- the inventory suite (tools/invtest.mjs)
import { vault } from "../home/vault-port";
/** use up the first stack of a type the way the game does (one unit at a time into the raid ledger) */
export function useUp(type: string) {
  const me = localPlayer(),
    i = me.pack.findIndex((inst) => itemType(inst) === type);
  if (i >= 0) consumeInstance(me.pack.splice(i, 1)[0]);
}
/** the vault's launch pad, straight to the beach (as the pacing bot does) */
export function deploy() {
  vault.act("deploy");
}
import { hurtPlayer } from "../actors/player-hit";
/** a real bonk-out (captures of the death rule): one blow far past your health from a step away */
export function bonk() {
  const me = localPlayer();
  me.iframes = 0;
  return hurtPlayer(me, me.pp.clone().setX(me.pp.x + 1), "dev", 99999);
}
