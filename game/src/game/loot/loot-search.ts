// Searching and taking loot in a raid (code-health D, split from loot/raidloot.ts): the nearest container, the search
// with its reveal times, what goes into the pack (and what it swaps out when full), dropping and picking up.
import { gunOf } from "../combat/guns";
import { syncReserve } from "./rounds";
import * as THREE from "three";
import { shoreOf } from "../actors/swim";
import { G, V, flat, type Crate, type Pickup } from "../core/state";
import { rollCrate, type LootContext } from "./tables";
import { itemDef, isUseful } from "./items";
import { bodyName, bodySearch } from "./bodies";
import { CONTAINERS, rollContainer, stackLoot, type ContainerType } from "./containers";
import { createSearch, advanceSearch, take, type SearchSession } from "./search";
import { lootPriority, planBonus } from "./bot-priority";
import { equipDef, gearStats, isEquip } from "./equipment";
import { collectEquipment, equipFromPack } from "./equipment-actions";
import { groundHeight } from "../world/terrain-height";
import { CRATE_LID_OPEN } from "../world/kit_build";
import { sfx } from "../core/audio";
import { floatText } from "../../fx";
import { hud, lootScreen } from "../ui/hudport";
import { AMMO_BUNDLE, CALIBERS, DEPLOY_AMMO_STACKS, isCaliber, type Caliber } from "../combat/calibers";
import { equipFound, freeGunSlot } from "../combat/arsenal";
import { TIERS, tierAtLeast } from "./tiers";
import { makeNoise } from "../combat/noise";
import { releaseModel, throwVelocity, PICK_REACH } from "./ground";
import type { LootTarget } from "../ui/loot-state";
import { own, itemType } from "./instances";
import { insertStack, canInsert, splitStack, quantity, countItems } from "./stacks";
import { storyExtras } from "../story/raid-items";
import type { Player } from "../core/state";
import { makePickup, marks, placeItem } from "./crates";
import { setContainerMarkerState } from "./container-marker";
import { sortPack, worth } from "./pack-cells";

/** tier colours (loot/tiers.ts): the float text, item icons' rims, ground beams */
const RAR_COLOR: Record<string, string> = Object.fromEntries(Object.values(TIERS).map((t) => [t.key, t.color]));
/** a generic crate's opening delay by tier (the old whole-crate search times, now just the lid) */
const OPEN: Record<string, number> = { wood: 0.5, green: 0.9, gold: 1.4 };
// the pack's order and Sort live with its cells (loot/pack-cells.ts); re-exported for the old callers
export { sortPack, worth };
/** a pickup no longer reshuffles the pack (Duckov keeps positions until an explicit Sort, INVENTORY_WEAPONS_PARITY B
 *  fix 12). The test bot still presses Sort after each pickup, as the pack used to sort itself, so its gates stay
 *  comparable */
const botSorts = (hero: Player) => {
  if (G.bot) sortPack(hero);
};
// ---------------------------------------------------------------- search sessions (one per lootable, kept all raid)
/** the lootable's search, created on first open: a container rolls its pool once, a crate its tier table, a body is
 *  frozen at the knockout (loot/bodies.ts) */
export function sessionOf(hero: Player, c: Crate): SearchSession | null {
  if (c.session !== undefined && c.session !== null) return c.session;
  const factor = gearStats(hero.gear).search;
  if (c.kind === "body") c.session = c.enemy ? bodySearch(c.enemy) : null;
  else {
    const ctx = hero.lootCtx as LootContext;
    let items: string[];
    if (c.fixed === "satchel" || c.fixed === "starter") items = [...(c.items ?? [])];
    else if (c.kind === "container" && c.type) items = rollContainer(c.type, G.rng, ctx);
    else {
      ctx.fixed = c.fixed as LootContext["fixed"];
      ctx.ownsExtendedMag = [...G.save.guns.map((g) => g?.atts.mag), ...G.save.locker, ...hero.pack].some(
        (inst) => inst && itemType(inst) === "att_mag_ext",
      );
      ctx.containerType = c.type;
      items = rollCrate(c.tier, ctx, G.rng);
      ctx.fixed = undefined;
      ctx.containerType = undefined;
    }
    items = stackLoot(items.map(own));
    // a lore note or a job item hidden in this one (story/raid.ts)
    if (c.kind === "container" && c.socket) items.push(...storyExtras(c.socket));
    c.items = items;
    c.session = createSearch(items, {
      openSeconds: c.kind === "container" && c.type ? CONTAINERS[c.type].openSeconds : OPEN[c.tier],
      searchFactor: factor,
    });
  }
  return c.session ?? null;
}
/** everything revealed and taken (or nothing in it) */
const emptied = (c: Crate) => !!c.session && c.session.slots.every((s) => s.taken);
const searchSwaps = new Set<string>();
/** the nearest thing to search within reach (bodies a little closer: you crouch over them) */
export function nearestCrate(hero: Player, r = 1.9) {
  let best: Crate | null = null,
    bd = r;
  for (const c of G.crates) {
    if (c.opened) continue;
    const d = flat(c, hero.pp) - (c.kind === "body" ? 0.3 : 0);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}
/** what the looting screen calls a container (the lead's names, by type) */
const CONTAINER_NAME: Record<ContainerType, string> = {
  weapon: "Weapon crate",
  food: "Food box",
  ammo: "Ammo tin",
  parts: "Material crate",
  medical: "Medical box",
  lunchbox: "Lunchbox",
  toolbox: "Toolbox",
  medcabinet: "Medicine cabinet",
  safe: "Safe",
  trash: "Junk heap",
  sack: "Supply sack",
  jacket: "Hanging jacket",
};
/** the screen's view of a lootable: the live items list and its session (they stay in step: the screen splices both) */
function lootTargetOf(hero: Player, c: Crate, s: SearchSession): LootTarget {
  if (c.kind === "body") c.items = s.slots.filter((q) => !q.taken).map((q) => q.item);
  c.items ??= s.slots.filter((q) => !q.taken).map((q) => q.item);
  const name =
    c.fixed === "story"
      ? (c.label ?? "Cache")
      : c.kind === "body"
        ? bodyName(c.enemy)
        : c.kind === "container" && c.type
          ? CONTAINER_NAME[c.type]
          : c.fixed === "satchel"
            ? "Your satchel"
            : c.fixed === "supply"
              ? "Supply gondola"
              : c.fixed === "key"
                ? "Gang strongbox"
                : `${c.tier[0].toUpperCase()}${c.tier.slice(1)} crate`;
  const sub = c.kind === "body" ? (c.enemy?.fauna ? "Out cold" : "Knocked out") : c.note;
  return {
    name,
    sub,
    kind: c.kind === "body" ? "body" : "container",
    items: c.items,
    search: s,
    near: () => hero.alive && hero.rollT < 0 && flat(c, hero.pp) < 2.2,
    onClose: () => {
      if (hero.searching === c) hero.searching = null;
      if (emptied(c)) c.opened = true;
    },
  };
}
/** start (or resume) searching a lootable: opens the looting screen on it (the bot: the world runs the search). Returns
 *  its session. @public tools/bot-loot-cycle.test.mjs imports it in the page */
export function beginSearch(hero: Player, c: Crate) {
  const s = sessionOf(hero, c);
  if (!c.started) {
    if (c.kind === "body")
      for (const slot of s?.slots ?? []) {
        if (isUseful(slot.item, hero.lootCtx)) hero.lootCtx.usefulFound++;
        const definition = itemDef(slot.item);
        if (definition.kind === "ammo") hero.lootCtx.ammoFound += definition.stack ?? 1;
      }
    c.started = true;
    hero.log.crates++;
    if (hero.log.firstCrate < 0) hero.log.firstCrate = G.raidT;
    if (c.kind !== "body") {
      sfx("crate");
      squashOpen(c);
      makeNoise(hero, V(c.x, c.z), { wood: 3, green: 6, gold: 10 }[c.tier], "loot");
    }
    if (c.fixed === "satchel") hud.toast("Your satchel. Take what fits; the rest stays here.");
  }
  if (!s || !s.slots.length) {
    c.opened = true;
    floatText(c.kind === "body" ? "pockets empty" : "empty... 🕸️", V(c.x, c.z, 1.6), "#8a7d6a", 22);
    return s;
  }
  hero.searching = c;
  searchSwaps.clear();
  if (!G.bot) lootScreen.open(lootTargetOf(hero, c, s));
  else sfx("crateTick");
  return s;
}
export function endSearch(hero: Player) {
  if (hero.searching && lootScreen.isOpen() && lootScreen.target()) lootScreen.close();
  hero.searching = null;
  hud.search(null, 0);
}
/** one player's looting this step: what E does near them, and their search */
export function updateLoot(hero: Player, dt: number) {
  // what E does here: the selected pickup if it is the nearer thing, else the nearest lootable
  hero.selectedPickup = null;
  let sd = PICK_REACH;
  for (const p of G.pickups) {
    if (!p.landed || p.t < 0.25) continue;
    const d = flat(p.p, hero.pp);
    if (d < sd) {
      sd = d;
      hero.selectedPickup = p;
    }
  }
  const near = nearestCrate(hero);
  const pickFirst = !!hero.selectedPickup && (!near || sd < flat(near, hero.pp) - 0.35 || !!hero.searching);
  if (hero.alive && !hero.zipping) {
    if (pickFirst && hero.selectedPickup) {
      const d = itemDef(hero.selectedPickup.item);
      if (!hero.searching)
        hud.prompt(
          `E · Pick up ${d.name}${hero.selectedPickup.n && d.kind === "ammo" ? ` (${hero.selectedPickup.n})` : ""}`,
        );
      if (hero.intent.interact && collect(hero, hero.selectedPickup)) {
        const i = G.pickups.indexOf(hero.selectedPickup);
        if (i >= 0) G.pickups.splice(i, 1);
        releaseModel(hero.selectedPickup.obj, hero.selectedPickup.key ?? "");
        hero.selectedPickup = null;
      }
    } else if (near && !hero.searching) {
      hud.prompt(`E · ${near.kind === "body" ? "Search" : near.started ? "Search" : "Open"} ${near.label ?? "crate"}`);
      if (hero.intent.interact) beginSearch(hero, near);
    }
  }
  // the search itself. Items live in the container (Duckov's InteractableLootbox + LootView; Moo: "we see the item menu
  // with them in there"): nothing ever spills out. The looting screen runs the search and the taking (ui/lootview.ts).
  // The bot can't use a screen, so for it the world runs the same session and does what "Take searched" does: each
  // revealed item goes straight into the pack, a better find swaps with the cheapest loose item (which goes back into
  // the container), and what doesn't fit stays inside.
  if (hero.searching && !G.bot) {
    if (!lootScreen.isOpen()) hero.searching = null;
    else if (emptied(hero.searching)) hero.searching.opened = true;
  } else if (hero.searching) {
    const c = hero.searching,
      s = c.session;
    if (flat(c, hero.pp) > 2.2 || hero.rollT >= 0 || !hero.alive || !s) endSearch(hero);
    else {
      const shown = advanceSearch(s, dt);
      c.search = s.duration > 0 ? s.elapsed / s.duration : 1;
      hud.search(c, c.search);
      if (shown.length) sfx("crateTick");
      for (let i = 0; i < s.slots.length; i++) {
        const slot = s.slots[i];
        if (!slot.revealed || slot.taken) continue;
        const item = slot.item,
          d = itemDef(item);
        if (!fits(hero, item)) {
          // a full pack: swap the cheapest loose item into the container if this one is worth more
          if (equipDef(item)?.bound || hero.pack.length < hero.packSlots) continue;
          const cheapest = cheapestLoot(hero);
          if (!(priority(hero, cheapest) < priority(hero, item))) continue;
          // A plan bonus can disappear after an oversized stack enters the pack. Skip a swap
          // already made with the same inventory so displaced loot cannot trade places forever.
          const swap = JSON.stringify([item, hero.pack]);
          if (searchSwaps.has(swap)) continue;
          searchSwaps.add(swap);
          hero.pack.splice(hero.pack.indexOf(cheapest), 1);
          s.slots.push({ item: cheapest, revealAt: 0, revealed: true, taken: false });
          c.items?.push(cheapest);
          hero.log.swaps++;
        }
        take(s, i);
        const k = c.items?.indexOf(item) ?? -1;
        if (k >= 0) c.items!.splice(k, 1);
        const result = transferItem(hero, item);
        if (result.rest) {
          slot.item = result.rest;
          slot.taken = false;
          c.items?.push(result.rest);
        }
        if (!result.moved) continue;
        if (tierAtLeast(d.rarity, "rare")) sfx("rare"); // Executive (q4) and up: loot/tiers.ts
      }
      // searched out, or fully revealed with only what it can't carry left: done with this one
      if (emptied(c) || (s.elapsed >= s.duration && s.slots.every((q) => q.taken || !fits(hero, q.item)))) {
        c.opened = true;
        endSearch(hero);
      }
    }
  }
  for (const k of marks) {
    const empty = emptied(k.c);
    const searched = !!k.c.session && k.c.session.slots.every(slot => slot.revealed || slot.taken);
    setContainerMarkerState(k.m, empty ? "empty" : searched ? "searched" : "unsearched");
    const d = flat(k.c, hero.pp),
      on = (k.m.userData.containerMarker || !k.c.opened) && d < (empty ? 6 : 9) && d > 0.6;
    k.m.visible = on;
    if (on) {
      k.m.position.y = k.y + Math.sin(G.time * 2.6 + k.c.id) * 0.06;
      k.m.rotation.y += dt * 1.2;
    }
  }
}
/** the lid swings open on its hinge (with a small overshoot) and the box gives a squash pop */
function squashOpen(c: Crate) {
  const o = c.obj,
    lid = o.userData.lid as THREE.Object3D | undefined;
  let k = 0;
  const f = () => {
    k += 0.045;
    const e = 1 - Math.pow(1 - Math.min(1, k), 3),
      pop = Math.sin(Math.min(1, k * 1.6) * Math.PI);
    if (lid) lid.rotation.x = CRATE_LID_OPEN * (e + Math.sin(e * Math.PI) * 0.12);
    o.scale.set(1 + pop * 0.08, 1 - pop * 0.1, 1 + pop * 0.08);
    if (k < 1) requestAnimationFrame(f);
    else {
      o.scale.set(1, 1, 1);
      if (lid) lid.rotation.x = CRATE_LID_OPEN;
    }
  };
  f();
}
/** drop an item with Duckov's toss: aim = world yaw it flies along (+-22.5 deg), 1.5-3 u/s out and 2.5 up, no spin */
export function dropItem(hero: Player, item: string, from: THREE.Vector3, aim: number, n?: number) {
  // in the water (actors/swim.ts) it washes up on the nearest land instead: no loot ever sits in the sea
  if (G.scene === "raid" && hero.swim.state !== "dry") {
    const q = shoreOf(from.x, from.z);
    return placeItem(item, q.x, q.z, n);
  }
  const y = Math.max(from.y, groundHeight(from.x, from.z) + 0.3);
  const p = makePickup(item, from.x, y, from.z, n);
  p.v = throwVelocity(aim, G.rng);
  return p;
}
function priority(hero: Player, item: string) {
  const ammo = gunAmmoBonus(hero, item);
  if (!G.bot) return worth(item) + ammo;
  const base = hero.botHealingReserve > 0 ? lootPriority(item, hero.pack, hero.botHealingReserve) : worth(item);
  return base + planBonus(item, hero.pack, hero.botPlanNeeds) + ammo;
}
/** Rounds for a slotted gun outrank sale loot while dropping a stack would leave the gun short. */
function gunAmmoBonus(hero: Player, item: string) {
  const cal = itemType(item);
  if (!isCaliber(cal) || !G.save.guns.some((g) => gunOf(g?.inst)?.caliber === cal)) return 0;
  const held = countItems(hero.pack, cal) - (hero.pack.includes(item) ? quantity(item) : 0);
  const deployReserve = DEPLOY_AMMO_STACKS * CALIBERS[cal].maxStack;
  const botReserve = G.bot && cal === AMMO_BUNDLE.caliber ? hero.botAmmoReserve : 0;
  return held < Math.max(deployReserve, botReserve) ? 1000 : 0;
}
const cheapestLoot = (hero: Player) =>
  hero.pack.reduce((cheapest, item) => (priority(hero, item) < priority(hero, cheapest) ? item : cheapest));
export function fits(hero: Player, item: string) {
  const d = itemDef(item);
  if (equipDef(item)?.bound) return false;
  if (d.kind === "gun" && freeGunSlot() >= 0) return true; // Duckov TryPlug: an empty gun slot first, then the pack
  return canInsert(hero.pack, splitStack(own(item), 1)[0], hero.packSlots);
}
/** put an item into the pack / the gun / the ammo pouch. Returns false if it did not fit (the caller keeps it) */
export function giveItem(hero: Player, item: string, n?: number): boolean {
  if (G.scene === "raid" && !hero.alive) return false;
  item = own(item);
  const d = itemDef(item);
  if (equipDef(item)?.bound) return false;
  // rounds are pack stacks (loot/rounds.ts): they need a cell, or room on a stack of their caliber
  if (d.kind === "ammo") {
    if (!canInsert(hero.pack, item, hero.packSlots)) return false;
    const cal = itemType(item);
    insertStack(hero.pack, item, hero.packSlots);
    syncReserve(hero);
    sfx("pick");
    hud.pack();
    hud.ammo();
    const k = n ?? quantity(item);
    floatText(`+${k} ${CALIBERS[cal as Caliber]?.short ?? ""} rounds`, hero.pp.clone().setY(2.4), "#ffcf6a", 20);
    return true;
  }
  // a gun goes into the first empty gun slot, empty of rounds; with both full it packs like loot (never swaps the one
  // in hand)
  if (d.kind === "gun" && equipFound(hero, item) >= 0) {
    sfx("pick");
    hud.ammo();
    floatText(`${d.name}`, hero.pp.clone().setY(2.4), RAR_COLOR[d.rarity], 22);
    hud.toast(
      `` +
        `${d.name}` +
        ` in gun ` +
        `${G.save.guns.findIndex((g) => g?.inst === item) + 1}` +
        `: press ` +
        `${G.save.guns.findIndex((g) => g?.inst === item) + 1}` +
        ` to draw it`,
    );
    return true;
  }
  // gun attachments pack like loot; Duckov never fits a part on pickup (Tab, then drag it onto the Kingpin)
  if (!canInsert(hero.pack, item, hero.packSlots)) return false;
  if (isEquip(item)) {
    const result = collectEquipment(hero, item);
    if (result !== "full") {
      botSorts(hero);
      sfx("pick");
      hud.pack();
      return true;
    }
  }
  insertStack(hero.pack, item, hero.packSlots);
  botSorts(hero);
  sfx("pick");
  hud.pack();
  floatText(`${d.icon} ${d.name}`, hero.pp.clone().setY(2.4), RAR_COLOR[d.rarity], 20);
  if (d.kind === "attachment") hud.toast(`${d.name}: press Tab and drag it onto a gun to fit it`);
  if (d.kind === "gun") hud.toast(`${d.name} packed: both gun slots are full. Tab to swap it in`);
  if (itemType(item) === "vine_key") hud.toast("The Vine Key! Get it home and it opens the vault door next raid.");
  return true;
}
/** E on a ground item. Returns true if it was taken */
function collect(hero: Player, p: Pickup): boolean {
  const result = transferItem(hero, p.item, p.n);
  if (result.moved) {
    if (!result.rest) return true;
    p.item = result.rest;
    p.n = quantity(result.rest);
    return false;
  }
  if (equipDef(p.item)?.bound) return false;
  if (hero.pack.length >= hero.packSlots) {
    // a full pack: swap for the cheapest loose item, which is tossed out where you stand
    const cheapest = cheapestLoot(hero);
    if (priority(hero, cheapest) < priority(hero, p.item)) {
      hero.pack.splice(hero.pack.indexOf(cheapest), 1);
      dropItem(hero, cheapest, hero.pp.clone().setY(hero.pp.y + 1), hero.aimYaw);
      hero.pack.push(p.item);
      const equipment = equipDef(p.item);
      if (equipment && !hero.gear[equipment.slot]) equipFromPack(hero, hero.pack.length - 1);
      botSorts(hero);
      hero.log.swaps++;
      sfx("pick");
      hud.pack();
      return true;
    }
    hud.toast(`Pack full: your ${itemDef(cheapest).name} is worth more`);
  }
  return false;
}
export function transferItem(
  hero: Player,
  item: string,
  count?: number,
): { moved: string | null; rest: string | null } {
  if (giveItem(hero, item, count)) return { moved: item, rest: null };
  if ((G.scene === "raid" && !hero.alive) || equipDef(item)?.bound || quantity(item) <= 1)
    return { moved: null, rest: item };
  const preview = [...hero.pack],
    rest = insertStack(preview, item, hero.packSlots);
  const movedCount = quantity(item) - (rest ? quantity(rest) : 0);
  if (!movedCount) return { moved: null, rest: item };
  const [moved] = splitStack(item, movedCount);
  if (!giveItem(hero, moved)) return { moved: null, rest: item };
  return { moved, rest };
}
