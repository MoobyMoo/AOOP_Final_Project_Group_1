/* eslint-disable max-lines -- flat settlement property test suite */
import { migrate, commitSave, load } from "../core/save";
import { beginRaid, checkpointRaid, settleRaid, validateOwnership, ownedItems, payQuest } from "../core/settlement";
import { instanceId, own, itemType, withCount } from "./instances";
import { fmtInst, parseInst, wear } from "./equipment";
import { mulberry32 } from "./tables";
import { ITEMS, itemDef } from "./items";
import { EXIT_DEFS, exitCondition, advanceExit, exitCosts } from "../world/extraction";
import { G } from "../core/state";
import { bindLootApi, lootHook } from "./lootables";
import { createSearch, advanceSearch, take } from "./search";
import { ATT_SLOTS, attachmentDef } from "./attachments";
import { gunOf } from "../combat/guns";
import { CALIBER_IDS, noRounds, type Rounds } from "../combat/calibers";
import { craft, stashCapacity, stashUsed } from "../home/facilities";
import { deploy, cancelDeploy, settleDeploy, destOf } from "../core/deployment";
import { qs, accept, grantArrivals, questStatus, skipTutorial } from "../core/quests";
import { consumeInstance } from "../core/raid-journal";
import { mergeStacks, insertStack, splitStack, quantity, countItems, takeUnits, unitKeys, stackLimit } from "./stacks";
import { localPlayer } from "../core/players";

let checks = 0;
function assert(ok: unknown, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(message);
}
const ids = (items: string[]) => unitKeys(items).sort().join(",");
/** the raid's hero, idle (no reload, swing, dash, heal or gear change under way), carrying this pack */
function readyHero(pack: string[]) {
  G.scene = "raid";
  Object.assign(localPlayer(), {
    alive: true,
    reloadT: -1,
    meleeT: -1,
    rollT: -1,
    useItem: null,
    equipping: null,
    pack,
  });
}
const nonAmmo = (items: string[]) => items.filter((inst) => itemDef(inst).kind !== "ammo");
const data = new Map<string, string>();
const storage = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => {
    data.set(key, value);
  },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
const { drawRounds, roundsIn, returnRounds, syncReserve } = await import("./rounds");
const { fit, unfit } = await import("../combat/gunstats");
const { takeGun, swapSlots, switchTo, equipFound, heldRounds, drawing, drawTime } = await import("../combat/arsenal");
const { startReload, updateReload, cancelReload } = await import("../combat/reload");
const g = () => localPlayer(); // read through a call so TS does not narrow to the literals just assigned
const total = (r: Rounds) => CALIBER_IDS.reduce((a, c) => a + r[c], 0);

const singles = Array.from({ length: 12 }, () => own("banana"));
const conditioned = [own("banana#0.5"), own("banana#0.5")];
assert(mergeStacks(conditioned).length === 2, "conditioned items never merge, even at matching condition");
{
  const previousSave = G.save;
  const home = load();
  const original = withCount(own("bandage"), 3);
  G.save = beginRaid(home, "partial-journal", [original], home.gear);
  const [first, remainder] = splitStack(original, 1);
  G.save.activeRaid!.pack = [remainder!];
  consumeInstance(first);
  consumeInstance(first);
  assert(countItems(G.save.activeRaid!.consumed) === 1, "journal retries never duplicate a consumed unit");
  const [second, last] = splitStack(remainder!, 1);
  G.save.activeRaid!.pack = [last!];
  consumeInstance(second);
  assert(countItems(G.save.activeRaid!.consumed) === 2, "journal accepts distinct partial units from one source");
  let overlapRejected = false;
  try {
    consumeInstance(original);
  } catch {
    overlapRejected = true;
  }
  assert(overlapRejected, "journal rejects consumption that partly overlaps an earlier consumption");
  assert(
    unitKeys([original]).sort().join() ===
      unitKeys([...G.save.activeRaid!.pack, ...G.save.activeRaid!.consumed])
        .sort()
        .join(),
    "partial journal consumption conserves every original unit",
  );
  G.save = previousSave;
}
for (const definition of Object.values(ITEMS)) {
  assert(
    stackLimit(definition.id) === definition.maxStack,
    `${definition.id}: inventory limit matches item definition`,
  );
  assert(
    Number.isSafeInteger(definition.maxStack) && definition.maxStack >= 1,
    `${definition.id}: explicit bounded stack capacity`,
  );
  if (["gun", "wear", "attachment", "key", "lockbox"].includes(definition.kind))
    assert(definition.maxStack === 1, `${definition.id}: protected category never stacks`);
}
const stacked = mergeStacks(singles);
const otherPlayer = mergeStacks([own("banana"), own("banana")]);
const otherPlayerUnits = unitKeys(otherPlayer).join();
insertStack(stacked, own("coconut"));
assert(unitKeys(otherPlayer).join() === otherPlayerUnits, "merging one player's inventory leaves another untouched");
stacked.pop();
assert(stacked.length === 3 && countItems(stacked, "banana") === 12, "merge respects five-unit capacity");
assert(unitKeys(singles).sort().join() === unitKeys(stacked).sort().join(), "merge conserves unit provenance");
const [piece, remainder] = splitStack(stacked[0], 2);
assert(quantity(piece) === 2 && quantity(remainder!) === 3, "split conserves counts");
assert(
  unitKeys([piece, remainder!]).sort().join() === unitKeys([stacked[0]]).sort().join(),
  "split conserves provenance",
);
const fullStack = [remainder!];
const overflow = insertStack(fullStack, stacked[1], 1);
assert(
  quantity(fullStack[0]) === 5 && overflow !== null && quantity(overflow) === 3,
  "overflow remains at source when no slot fits",
);
const consumedUnits = takeUnits(fullStack, "banana", 2);
assert(
  countItems(fullStack, "banana") === 3 && countItems(consumedUnits, "banana") === 2,
  "consume only requested units",
);
assert(
  itemDef(stacked[0]).value === itemDef("banana").value * 5 &&
    itemDef(stacked[0]).weight === itemDef("banana").weight! * 5,
  "value and weight scale with count",
);
{
  const save = commitSave(migrate(null)),
    source = own("banana~3");
  let raid = beginRaid(save, "stack-ledger", [source], save.gear);
  const [used, rest] = splitStack(source, 1);
  raid = checkpointRaid(raid, {
    pack: [rest!],
    gear: raid.gear,
    world: [],
    consumed: [used],
    ammo: raid.ammo,
    x: 0,
    z: 0,
    elapsed: 1,
  });
  const result = settleRaid(raid, "hatch", 2),
    record = result.settlements!.at(-1)!;
  assert(
    countItems(record.kept, "banana") === 2 && countItems(record.consumed, "banana") === 1 && record.value === 18,
    "stacked haul settles its remaining units and exact value",
  );
  let rejected = false;
  try {
    checkpointRaid(raid, { ...raid.activeRaid!, pack: [withCount(rest!, 3)] });
  } catch {
    rejected = true;
  }
  assert(rejected, "changing a stack count cannot fabricate provenance");
  const freshRaid = beginRaid(save, "legacy-count-ledger", [source], save.gear);
  rejected = false;
  try {
    checkpointRaid(freshRaid, { ...freshRaid.activeRaid!, pack: [withCount(source, 4)] });
  } catch {
    rejected = true;
  }
  assert(rejected, "legacy UUID quantity increments cannot introduce extra units from a known source");
}

const helmet = own("hardhat#38");
const ammo = own("ammo45"),
  half = withCount(ammo, 4);
assert(
  instanceId(ammo) === instanceId(half) && itemDef(half).stack === 4 && itemDef(half).weight === 0.08,
  "partial stack quantity, weight and identity agree",
);
assert(parseInst(helmet)?.dur === 38 && instanceId(wear(helmet, 5)) === instanceId(helmet), "wear preserves identity");
assert(
  instanceId(fmtInst(helmet)) === instanceId(helmet) && parseInst(fmtInst(helmet))?.dur === 100,
  "repair preserves identity",
);
assert(
  itemDef(helmet).value === 22 && itemDef(own("banana")).weight === itemDef("banana").weight,
  "all views agree on condition and weight",
);
const legacy = migrate({ reserved: ["banana", "banana"], locker: ["hardhat#38", "hardhat#38"] });
commitSave(legacy);
const upgraded = load();
assert(
  new Set(ownedItems(upgraded).map(instanceId)).size === ownedItems(upgraded).length,
  "migration distinguishes identical legacy instances",
);
assert(
  upgraded.locker.filter((inst) => itemType(inst) === "hardhat").length === 2,
  "legacy locker migration preserves identical physical gear",
);
assert(
  ownedItems(upgraded).some((inst) => itemType(inst) === "kingpin"),
  "the bound Kingpin has a persistent instance identity",
);
assert(ids(ownedItems(upgraded)) === ids(ownedItems(load())), "reload preserves migrated identities");
const unworn = structuredClone(upgraded),
  restored = { ...unworn.gear };
unworn.gear.body = null;
const restoredRaid = beginRaid(unworn, "restored-bound-kit", [], restored);
assert(
  settleRaid(restoredRaid, "hatch", 2).gear.body === restored.body,
  "deploy snapshot includes bound instances restored from their locker position",
);

// THE PROPERTY TEST: 150 seeded raids x 100 random operations over the pack, the ground, worn gear, both gun slots
// (pick up, slot, unslot, swap, draw), attachments on either gun, ammo stacks of every caliber, reloads and shots.
// Every step checkpoints through the journal (it throws on an item vanishing or a round appearing without a source,
// per caliber); every raid settles by extraction, quit or bonk and must conserve identities and rounds.
const GUN_LOOT = [
  "peel_sprayer",
  "contraband_carbine",
  "coconut_cracker",
  "long_ledger",
  "hostile_takeover",
  "pocket_change",
  "zapper",
];
const PARTS = [
  "att_mag_ext",
  "att_mag_quick",
  "att_laser",
  "att_sight_2x",
  "att_grip_steady",
  "att_stock_crate",
  "att_muzzle_supp",
];
const STACKS = ["ammo45", "ammo_rifle", "ammo_shell", "ammo_sniper", "ammo_plasma"];
for (let seed = 1; seed <= 150; seed++) {
  const random = mulberry32(seed),
    initial = load();
  initial.activeRaid = undefined;
  initial.settlements = [];
  // rounds are pack stacks (loot/rounds.ts): the raid brings them in the pack, none as a count
  initial.ammo = noRounds();
  if (seed % 4 === 0)
    initial.guns[1] = {
      inst: own("bootleg_rifle"),
      atts: { sight: null, muzzle: null, mag: null, laser: null, grip: null, stock: own("att_stock_padded") },
    };
  const before = ownedItems(initial),
    startRounds = [own("ammo45~24"), own("ammo_rifle~30"), own("ammo_shell~6")],
    pack: string[] = [...startRounds],
    ground: string[] = [],
    consumed: string[] = [];
  const gear = { ...initial.gear };
  let current = beginRaid(initial, `property-${seed}`, pack, gear);
  const minted: string[] = [...startRounds],
    pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  G.save = current;
  readyHero(pack); // the reload draws from it and unloading returns to it (loot/rounds.ts)
  localPlayer().packSlots = 8;
  localPlayer().loaded = [0, 0];
  localPlayer().slot = current.guns[0] ? 0 : 1;
  // every round the player has: loaded, in the pack, on the ground; moving things never changes it
  const allRounds = () => total(heldRounds(localPlayer())) + total(roundsIn([...pack, ...ground]));
  for (let step = 0; step < 100; step++) {
    G.save = current; // the journal hands back a fresh save each checkpoint; the arsenal reads through G.save
    G.save.activeRaid!.consumed = consumed; // a reload records its rounds as consumed, on this list
    const choice = Math.floor(random() * 18),
      held = allRounds();
    if (choice === 0 && pack.length < 8) {
      const inst = own(pick(["hardhat#38", "banana", "bandage", ...PARTS, ...GUN_LOOT, ...STACKS]));
      minted.push(inst);
      pack.push(inst);
    }
    if (choice === 1 && pack.length) ground.push(pack.splice(Math.floor(random() * pack.length), 1)[0]);
    if (choice === 2 && ground.length && pack.length < 8) pack.push(ground.pop()!);
    if (choice === 3) {
      const index = pack.findIndex((inst) => itemType(inst) === "bandage");
      if (index >= 0) consumed.push(...takeUnits(pack, "bandage", 1));
    }
    if (choice === 4) {
      const index = pack.findIndex((inst) => itemType(inst) === "hardhat");
      if (index >= 0) {
        const old = gear.head;
        gear.head = pack.splice(index, 1)[0];
        if (old) {
          if (itemType(old) === "bowler") current.locker.push(old);
          else pack.push(old);
        }
      }
    }
    if (choice === 5) {
      const index = pack.findIndex((inst) => !!attachmentDef(inst));
      const k = pick([0, 1] as const);
      if (index >= 0 && gunOf(G.save.guns[k]?.inst)?.slots.includes(attachmentDef(pack[index])!.slot)) {
        const result = fit(localPlayer(), pack.splice(index, 1)[0], k);
        if (result.ok && result.old) pack.push(result.old);
      }
    }
    if (choice === 6 && pack.length < 8) {
      const k = pick([0, 1] as const);
      const inst = unfit(localPlayer(), pick([...ATT_SLOTS]), k);
      if (inst) pack.push(inst);
    }
    if (choice === 7) {
      const index = pack.findIndex((inst) => !!gunOf(inst));
      if (index >= 0) {
        const inst = pack[index];
        if (equipFound(localPlayer(), inst) >= 0) pack.splice(index, 1);
      }
    } // pickup / slot from the pack
    if (choice === 8) {
      const k = pick([0, 1] as const),
        gs = G.save.guns[k];
      if (gs) {
        const n = Object.values(gs.atts).filter(Boolean).length;
        if (pack.length + 1 + n <= 8) {
          const out = takeGun(localPlayer(), k)!;
          pack.push(out.inst, ...out.atts);
        }
      }
    }
    if (choice === 9) swapSlots(localPlayer());
    if (choice === 10) switchTo(localPlayer(), localPlayer().slot === 0 ? 1 : 0);
    if (choice === 11 && g().hand.stats.armed) {
      if (startReload(localPlayer(), g().hand.def)) {
        if (random() < 0.3) {
          updateReload(localPlayer(), localPlayer().reloadTime * 0.5);
          cancelReload(localPlayer());
        } else for (let t = 0; t < 40 && localPlayer().reloadT >= 0; t++) updateReload(localPlayer(), 0.25);
      }
    }
    // shots fired: these rounds are spent
    if (choice === 12 && g().hand.stats.armed && localPlayer().mag > 0)
      localPlayer().mag -= 1 + Math.floor(random() * Math.min(localPlayer().mag, 3));
    // unload the gun in hand: exactly its rounds come back to the pack (or the ground when it is full)
    if (choice === 13) {
      const def = gunOf(G.save.guns[localPlayer().slot]?.inst);
      if (def && localPlayer().mag > 0) {
        returnRounds(localPlayer(), def.caliber, localPlayer().mag, (inst) => ground.push(inst));
        localPlayer().mag = 0;
      }
    }
    if (choice === 14) {
      const merged = mergeStacks(pack);
      pack.splice(0, pack.length, ...merged);
    }
    if (choice === 15 && pack.length < 8) {
      const index = pack.findIndex((inst) => quantity(inst) > 1);
      if (index >= 0) {
        const [piece, rest] = splitStack(pack[index], Math.floor(quantity(pack[index]) / 2));
        pack[index] = rest!;
        pack.push(piece);
      }
    }
    if (choice === 16 && ground.length) {
      const rest = insertStack(pack, ground.pop()!, 8);
      if (rest) ground.push(rest);
    }
    if (choice === 17 && pack.length < 8) {
      const inst = own("banana~5");
      minted.push(inst);
      const rest = insertStack(pack, inst, 8);
      if (rest) ground.push(rest);
    }
    if (choice !== 12 && choice !== 0 && choice !== 17)
      assert(
        allRounds() === held,
        `seed ${seed} step ${step}: moving guns, parts, reloading and unloading never changes the rounds held`,
      );
    for (const k of [0, 1] as const) {
      const def = gunOf(G.save.guns[k]?.inst);
      if (def)
        for (const [slot, a] of Object.entries(G.save.guns[k]!.atts))
          if (a) assert(def.slots.includes(slot as never), `seed ${seed}: a part only sits in a slot its gun has`);
    }
    current = checkpointRaid(current, {
      pack,
      gear,
      guns: G.save.guns,
      world: ground,
      consumed,
      x: 4,
      z: 5,
      ammo: heldRounds(localPlayer()),
      elapsed: step,
    });
    validateOwnership(current);
  }
  const reason = seed % 3 === 0 ? "quit" : seed % 3 === 1 ? "bonked" : "hatch";
  const result = settleRaid(current, reason, 2);
  const record = result.settlements!.at(-1)!;
  for (const c of CALIBER_IDS)
    assert(
      record.rounds.before[c] === record.rounds.after[c] + record.rounds.spent[c] + record.rounds.abandoned[c],
      `round ledger seed ${seed} ${c}`,
    );
  const slotted = current.activeRaid!.guns ?? current.guns;
  const fittedParts = slotted.flatMap((gs) =>
    gs ? Object.values(gs.atts).filter((inst): inst is string => !!inst) : [],
  );
  const slottedGuns = slotted.flatMap((gs) => (gs ? [gs.inst] : []));
  if (reason === "hatch")
    assert(
      fittedParts.every((inst) => result.guns.some((gs) => gs && Object.values(gs.atts).includes(inst))) &&
        slottedGuns.every((inst) => result.guns.some((gs) => gs?.inst === inst)),
      `extraction keeps guns in their slots with their parts, seed ${seed}`,
    );
  else {
    // Duckov's "die, lose everything" (2026-11-29): every gun, the Kingpin too, and every part go to the body
    assert(
      [...fittedParts, ...slottedGuns].every((inst) => result.satchel?.items.includes(inst)),
      `bonk: every gun and part go to the satchel, seed ${seed}`,
    );
    assert(
      result.guns.every((gs) => !gs),
      `bonk: both gun slots are empty afterwards, seed ${seed}`,
    );
  }
  assert(
    ids([...ownedItems(result), ...record.consumed, ...record.abandoned]) === ids([...before, ...minted]),
    `conservation seed ${seed}`,
  );
  assert(JSON.stringify(settleRaid(result, reason, 2)) === JSON.stringify(result), `idempotent seed ${seed}`);
  commitSave(result);
  // a reload keeps every item; the guns' rounds (a count until home) come back as stash stacks (loot/rounds-home.ts)
  const reloaded = load();
  assert(ids(nonAmmo(ownedItems(reloaded))) === ids(nonAmmo(ownedItems(result))), `settled reload seed ${seed}`);
  for (const c of CALIBER_IDS)
    assert(
      reloaded.ammo[c] + countItems(ownedItems(reloaded), c) === result.ammo[c] + countItems(ownedItems(result), c),
      `settled reload keeps every round, seed ${seed} ${c}`,
    );
}
{
  // calibers, switching and the draw (POLISH_FINDINGS 17)
  const home = commitSave(migrate(null));
  home.ammo = noRounds();
  home.guns[1] = {
    inst: own("contraband_carbine"),
    atts: { sight: null, muzzle: null, mag: null, laser: null, grip: null, stock: null },
  };
  // the rounds ride in the pack as stacks (loot/rounds.ts)
  const rounds = [own("ammo45~5"), own("ammo_rifle~40"), own("ammo_shell~7")];
  G.save = beginRaid(home, "calibers", rounds, home.gear);
  readyHero([...rounds]);
  localPlayer().packSlots = 10;
  syncReserve(localPlayer());
  localPlayer().loaded = [0, 0];
  localPlayer().slot = 0;
  g().hand.stats.armed = true;
  assert(localPlayer().ammo === 5, "the Kingpin's reserve is the .45 count");
  assert(
    switchTo(localPlayer(), 1) && g().slot === 1 && drawing(localPlayer()) && g().ammo === 40,
    "drawing the carbine shows the rifle reserve, and the draw is on",
  );
  localPlayer().drawT = drawTime(localPlayer());
  assert(!drawing(localPlayer()), "after its draw time the gun is live");
  assert(startReload(localPlayer(), g().hand.def), "the carbine reloads");
  for (let t = 0; t < 20 && localPlayer().reloadT >= 0; t++) updateReload(localPlayer(), 0.25);
  assert(
    localPlayer().loaded[1] === 30 && localPlayer().reserve.ammo_rifle === 10 && localPlayer().reserve.ammo45 === 5,
    "reload draws only rifle rounds (caliber matching)",
  );
  localPlayer().loaded[1] = 2;
  assert(startReload(localPlayer(), g().hand.def), "a top-up starts");
  updateReload(localPlayer(), 1);
  assert(
    switchTo(localPlayer(), 0) &&
      localPlayer().reloadT < 0 &&
      localPlayer().loaded[1] === 2 &&
      localPlayer().reserve.ammo_rifle === 10,
    "switching cancels a full-mag reload: nothing went in, nothing lost",
  );
  assert(
    localPlayer().loaded[0] === 0 && localPlayer().mag === 0 && startReload(localPlayer(), g().hand.def),
    "each gun keeps its own magazine; the Kingpin reloads from .45",
  );
  for (let t = 0; t < 20 && localPlayer().reloadT >= 0; t++) updateReload(localPlayer(), 0.25);
  assert(
    g().loaded[0] === 5 && g().reserve.ammo45 === 0 && g().reserve.ammo_rifle === 10,
    "five .45 rounds were all the .45 there was",
  );
  localPlayer().meleeT = 0;
  assert(!switchTo(localPlayer(), 1), "a swing blocks the switch (Duckov CanEditInventory)");
  localPlayer().meleeT = -1;
  const pump = own("coconut_cracker");
  takeGun(localPlayer(), 1);
  assert(equipFound(localPlayer(), pump) === 1, "a found gun takes the first empty slot");
  assert(equipFound(localPlayer(), own("pipe_dream")) === -1, "both full: the pickup goes to the pack");
  switchTo(localPlayer(), 1);
  localPlayer().drawT = 1;
  assert(startReload(localPlayer(), g().hand.def), "the pump loads shell by shell");
  updateReload(localPlayer(), 0.85);
  const shells = localPlayer().loaded[1];
  assert(
    switchTo(localPlayer(), 0) &&
      localPlayer().loaded[1] === shells &&
      shells === 2 &&
      localPlayer().reserve.ammo_shell === 5,
    "a switch keeps the shells already inserted (single-round mode)",
  );
}
{
  // death with two guns: the carbine and every part go to the satchel; the Kingpin stays, bare
  const home = commitSave(migrate(null));
  const carbine = own("contraband_carbine"),
    grip = own("att_grip_steady"),
    sight = own("att_sight_holo");
  home.guns[0]!.atts.sight = sight;
  home.guns[1] = { inst: carbine, atts: { sight: null, muzzle: null, mag: null, laser: null, grip, stock: null } };
  const dead = settleRaid(beginRaid(home, "two-gun-death", [], home.gear), "bonked", 2);
  const kingpin = home.guns[0]!.inst;
  assert(
    [carbine, grip, sight, kingpin].every((i) => dead.satchel?.items.includes(i)) &&
      dead.guns[0] === null &&
      dead.guns[1] === null,
    "bonk-out: both guns, the Kingpin too, and all attachments to the satchel (Duckov: die, lose everything)",
  );
  assert(!dead.boundWeapons || !("kingpin" in dead.boundWeapons), "the Kingpin is no longer a bound weapon");
  // an old save's bound Kingpin on the rack (in no slot) becomes an ordinary owned gun in the locker
  const oldRack = migrate({
    boundWeapons: { kingpin: "kingpin@oldrack", briefcase: "briefcase@oldcase" },
    guns: [null, { inst: "peel_sprayer", atts: {} }],
  });
  assert(
    oldRack.locker.includes("kingpin@oldrack") && !("kingpin" in (oldRack.boundWeapons ?? {})),
    "migration: a racked bound Kingpin lands in the locker, unbound",
  );
  const oldSlot = commitSave(
    migrate({
      boundWeapons: { kingpin: "kingpin@oldslot", briefcase: "briefcase@c2" },
      guns: [{ inst: "kingpin@oldslot", atts: {} }, null],
    }),
  );
  assert(
    oldSlot.guns[0]?.inst === "kingpin@oldslot" && !oldSlot.locker.includes("kingpin@oldslot"),
    "migration: a slotted bound Kingpin stays in its slot, the same instance, once",
  );
  const kept = settleRaid(beginRaid(home, "two-gun-extract", [], home.gear), "hatch", 2);
  assert(
    kept.guns[1]?.inst === carbine && kept.guns[1]!.atts.grip === grip && kept.guns[0]!.atts.sight === sight,
    "extraction keeps both guns, slotted, with their parts",
  );
}
const full = beginRaid(
  load(),
  "full",
  Array.from({ length: 8 }, () => own("banana")),
  load().gear,
);
const attachmentSave = commitSave(migrate(null));
attachmentSave.ammo = noRounds();
attachmentSave.guns[0]!.atts.mag = own("att_mag_ext");
const spillRounds = own("ammo45~19");
G.save = beginRaid(attachmentSave, "magazine-spill", [spillRounds], attachmentSave.gear);
G.scene = "raid";
localPlayer().alive = true;
localPlayer().reloadT = -1;
localPlayer().slot = 0;
localPlayer().pack = [spillRounds];
localPlayer().loaded = [0, 0];
localPlayer().mag = drawRounds(localPlayer(), "ammo45", 12); // 12 in the extended magazine, 7 left in the pack
const magazine = unfit(localPlayer(), "mag", 0);
assert(
  localPlayer().mag === 8 && localPlayer().ammo === 11 && magazine === attachmentSave.guns[0]!.atts.mag,
  "smaller magazine returns four loaded rounds without changing the attachment id",
);
G.save.guns[0]!.atts.mag = magazine;
const attachmentDeath = settleRaid(
  checkpointRaid(G.save, {
    pack: [...localPlayer().pack],
    guns: G.save.guns,
    gear: G.save.gear,
    world: [],
    consumed: [...G.save.activeRaid!.consumed],
    x: 1,
    z: 2,
    ammo: { ...noRounds(), ammo45: localPlayer().loaded[0] },
    elapsed: 1,
  }),
  "bonked",
  2,
);
assert(
  attachmentDeath.satchel?.items.includes(magazine!) && !attachmentDeath.guns[0]?.atts.mag,
  "bonk detaches magazine into recoverable satchel even with an empty pack",
);
const attachmentRetry = beginRaid(attachmentDeath, "attachment-recovery", [], attachmentDeath.gear);
const attachmentRecovered = settleRaid(
  checkpointRaid(
    { ...attachmentRetry, satchel: null },
    {
      // the whole satchel comes back: the magazine, and the Kingpin a bonk-out now loses too
      pack: [...(attachmentRetry.satchel?.items ?? [])],
      guns: attachmentRetry.guns,
      gear: attachmentRetry.gear,
      world: [],
      consumed: [],
      x: 1,
      z: 2,
      ammo: attachmentRetry.activeRaid!.ammo,
      elapsed: 1,
    },
  ),
  "hatch",
  2,
);
assert(
  attachmentRecovered.locker.filter((inst) => inst === magazine).length === 1 && !attachmentRecovered.satchel,
  "attachment recovery retains the exact instance once in the locker",
);
const { sellEquip } = await import("./equipment-actions");
G.scene = "bunker";
G.save = structuredClone(attachmentRecovered);
const saleBefore = ownedItems(G.save),
  saleMoney = G.save.money,
  soldIndex = G.save.locker.indexOf(magazine!);
assert(
  sellEquip(soldIndex) === itemDef(magazine!).value &&
    G.save.money === saleMoney + itemDef(magazine!).value &&
    // (the save it commits stashes the guns' rounds as stacks, loot/rounds-home.ts: compare everything but rounds)
    ids(nonAmmo(ownedItems(G.save))) === ids(nonAmmo(saleBefore.filter((inst) => inst !== magazine))),
  "explicit sale removes exactly one attachment identity and credits its value",
);
const reloadGun = beginRaid(attachmentSave, "fitted-reload", [], attachmentSave.gear);
commitSave(reloadGun);
const reloadedGun = load();
assert(
  !reloadedGun.guns[0]?.atts.mag && reloadedGun.satchel?.items.includes(attachmentSave.guns[0]!.atts.mag!),
  "reload detaches the same fitted attachment into a single satchel",
);
const settled = settleRaid(full, "hatch", 2);
assert(ids(ownedItems(settled)) === ids(ownedItems(full)), "full home storage keeps extraction overflow owned");
const recovery = beginRaid(settled, "reload", [own("banana"), own("banana"), own("coconut")], settled.gear);
commitSave(recovery);
const recovered = load();
const settledGuns = settled.guns.flatMap((gs) => (gs ? [gs.inst] : []));
assert(
  // the two bananas sat in the pouch cells; the coconut and every slotted gun (the Kingpin too) lie in the satchel
  !recovered.activeRaid &&
    recovered.satchel?.items.filter((i) => itemType(i) === "coconut").length === 1 &&
    settledGuns.every((g) => recovered.satchel!.items.includes(g)) &&
    recovered.satchel.items.length === 1 + settledGuns.length,
  "forced reload bonks latest checkpoint and preserves corpse",
);
assert(JSON.stringify(load()) === JSON.stringify(recovered), "reloading recovered settlement cannot repeat it");
const corpse = recovered.satchel!;
const retry = beginRaid(recovered, "corpse-recovery", [], recovered.gear);
const reclaimed = checkpointRaid(
  { ...retry, satchel: null },
  {
    pack: [...corpse.items],
    gear: retry.activeRaid!.gear,
    world: [],
    consumed: [],
    x: corpse.x,
    z: corpse.z,
    ammo: retry.ammo,
    elapsed: 1,
  },
);
const safe = settleRaid(reclaimed, "hatch", 2);
assert(
  corpse.items.every((inst) => ownedItems(safe).includes(inst)) && !safe.satchel,
  "recovered corpse transfers exactly once to owned storage",
);
const secondDeath = settleRaid(beginRaid(recovered, "second-death", [], recovered.gear), "bonked", 2);
assert(
  corpse.items.every((inst) => secondDeath.settlements!.at(-1)!.abandoned.includes(inst)),
  "second death explicitly records expiration of the previous corpse",
);
let missingRejected = false;
try {
  checkpointRaid(retry, {
    pack: [],
    world: [],
    consumed: [],
    x: 0,
    z: 0,
    ammo: noRounds(),
    elapsed: 1,
    gear: { ...retry.activeRaid!.gear, head: null },
  });
} catch {
  missingRejected = true;
}
assert(missingRejected, "a transfer that silently deletes an owned instance is rejected");
G.save = safe;
G.scene = "raid";
localPlayer().alive = true;
localPlayer().pack = [];
const session = createSearch(["banana", "banana"]);
advanceSearch(session, 10);
const target = { session, items: session.slots.map((slot) => slot.item), opened: false } as (typeof G.crates)[number];
let capacity = 0;
bindLootApi({
  session: () => session,
  begin: () => session,
  end: () => {},
  current: () => target,
  nearest: () => target,
  fits: () => localPlayer().pack.length < capacity,
  give: (inst) => {
    if (localPlayer().pack.length >= capacity) return false;
    localPlayer().pack.push(inst);
    return true;
  },
  transfer: (inst) => {
    if (localPlayer().pack.length >= capacity) return { moved: null, rest: inst };
    localPlayer().pack.push(inst);
    return { moved: inst, rest: null };
  },
  take,
  nearby: () => [],
});
assert(lootHook.take(target, 0) === null && !session.slots[0].taken, "full capacity never removes source item");
capacity = 8;
const transfer = lootHook.take(target, 0);
assert(
  transfer === localPlayer().pack[0] && !target.items!.includes(transfer!),
  "loot hook moves the exact instance out of its source",
);
localPlayer().alive = false;
assert(
  lootHook.take(target, 1) === null && !session.slots[1].taken,
  "an open loot target cannot transfer after settlement freezes input",
);
localPlayer().alive = true;
const stable = storage.getItem("bv_g1");
const invalid = structuredClone(recovered);
invalid.locker.push(invalid.gear.head!);
let rejected = false;
try {
  commitSave(invalid);
} catch {
  rejected = true;
}
assert(rejected && storage.getItem("bv_g1") === stable, "duplicate validation leaves saved bytes untouched");
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    ...storage,
    setItem() {
      throw new Error("QuotaExceededError");
    },
  },
});
rejected = false;
try {
  commitSave(recovered);
} catch {
  rejected = true;
}
assert(rejected && storage.getItem("bv_g1") === stable, "failed atomic write keeps prior commit");
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
assert(exitCondition(EXIT_DEFS.hatch, [], 0).open, "hatch is always available");
assert(
  !exitCondition(EXIT_DEFS.boat, [], 0).open && exitCondition(EXIT_DEFS.boat, [own("oar")], 0).open,
  "boat requires owned oar",
);
const toll = own("oar");
assert(
  exitCosts({ ...EXIT_DEFS.boat, requirements: [{ kind: "item", item: "oar", consume: true }] }, [toll])[0] === toll &&
    exitCosts(EXIT_DEFS.boat, [toll]).length === 0,
  "exit cost policy distinguishes consumed tolls from reusable requirements",
);
assert(
  !exitCondition({ ...EXIT_DEFS.hatch, requirements: [{ kind: "boss", flag: "boss-down" }] }, [], 10).open &&
    exitCondition({ ...EXIT_DEFS.hatch, requirements: [{ kind: "boss", flag: "boss-down" }] }, [], 10, ["boss-down"])
      .open,
  "boss requirement reads the explicit flag",
);
assert(
  !exitCondition({ ...EXIT_DEFS.hatch, requirements: [{ kind: "timed", from: 10, until: 20 }] }, [], 9).open &&
    exitCondition({ ...EXIT_DEFS.hatch, requirements: [{ kind: "timed", from: 10, until: 20 }] }, [], 10).open,
  "time window uses inclusive endpoints",
);
assert(
  advanceExit({ ...EXIT_DEFS.hatch, interruptOnDamage: true }, 2, 1, {
    inside: true,
    alive: true,
    open: true,
    damaged: true,
  }) === 0,
  "exit-specific damage interruption is honored",
);
assert(
  advanceExit(EXIT_DEFS.hatch, 2, 1, { inside: true, alive: true, open: true, damaged: true }) === 3,
  "damage and movement within ring do not interrupt",
);
assert(
  advanceExit(EXIT_DEFS.hatch, 2, 1, { inside: false, alive: true, open: true }) === 0,
  "leaving resets countdown",
);
assert(advanceExit(EXIT_DEFS.hatch, 2, 1, { inside: true, alive: false, open: true }) === 0, "death cancels countdown");
{
  const home = commitSave(migrate(null));
  home.reserved = Array.from({ length: stashCapacity(home) - 1 }, () => own("banana~5"));
  const brought = [own("oar"), own("att_laser"), own("hardhat#38")];
  const arrived = settleRaid(beginRaid(home, "overflow", brought, home.gear), "hatch", 2);
  const buffer = (arrived as typeof arrived & { delivery?: string[] }).delivery ?? [];
  assert(
    stashUsed(arrived) === stashCapacity(arrived) && ids(buffer) === ids(brought.slice(1)),
    "extraction fills shared capacity then buffers every excess instance",
  );
  commitSave(arrived);
  assert(ids(ownedItems(load())) === ids(ownedItems(arrived)), "delivery survives reload with stable identities");
  const sale = structuredClone(arrived),
    removed = sale.reserved.shift()!;
  sale.money += itemDef(removed).value;
  const claimed = commitSave(sale);
  assert(
    claimed.locker.includes(brought[1]) && stashUsed(claimed) === stashCapacity(claimed),
    "freeing a slot claims the first delivery without overflow",
  );
  assert(
    ids(ownedItems(claimed)) === ids(ownedItems(arrived).filter((inst) => inst !== removed)),
    "delivery claim and sale balance the identity ledger",
  );
  assert(JSON.stringify(commitSave(claimed)) === JSON.stringify(claimed), "delivery claim is idempotent");
  claimed.base.items.push({ uid: 999, def: "stash", x: -15, z: -8, r: 0 });
  const expanded = commitSave(claimed);
  assert(
    expanded.locker.includes(brought[2]) && !(expanded as typeof expanded & { delivery?: string[] }).delivery?.length,
    "safe-deposit wall capacity releases remaining delivery",
  );
}
{
  const home = commitSave(migrate(null));
  home.money = 100;
  home.raids = 10;
  home.reserved = [own("vine_rope"), own("spring"), own("banana"), own("banana")];
  home.base.items.push(
    { uid: 1, def: "med", x: 5, z: 2, r: 0 },
    { uid: 2, def: "generator", x: -15, z: 2, r: 0 },
    { uid: 3, def: "press", x: 12, z: 2, r: 0 },
  );
  const original = [...home.reserved],
    money = home.money,
    rounds = home.ammo.ammo45;
  assert(
    craft(home, "bandage") && craft(home, "smoothie") && craft(home, "rounds8"),
    "crafting resolves identified inputs",
  );
  assert(
    home.money === money && home.ammo.ammo45 === rounds + 8 && home.reserved.every((inst) => !!instanceId(inst)),
    "craft outputs own identities and conserve currency and explicit ammunition output",
  );
  assert(
    !home.reserved.some((inst) => original.includes(inst)) && countItems(home.reserved) === 3,
    "crafting consumes each input identity once and mints exact outputs",
  );
  const unchanged = JSON.stringify(home);
  assert(!craft(home, "rounds8") && JSON.stringify(home) === unchanged, "missing crafting inputs change nothing");
  home.stats.extracts = 1;
  qs(home).unlocks.push("dest:plantation"); // the road map job's unlock (core/quests.ts)
  const fare = destOf("plantation");
  assert(!!fare, "test destination exists");
  settleDeploy();
  const identity = ids(ownedItems(home));
  let writes = 0;
  const write = () => {
    writes++;
  };
  assert(deploy(fare.id, home, write).ok && home.money === money - fare.cost, "deploy pays the stated fare once");
  assert(!deploy(fare.id, home, write).ok && writes === 1, "double deploy cannot charge twice");
  cancelDeploy(home, write);
  cancelDeploy(home, write);
  assert(
    home.money === money && Number(writes) === 2 && ids(ownedItems(home)) === identity,
    "failed load refunds once without changing owned item ids",
  );
}
{
  const home = commitSave(migrate(null));
  home.money = 100;
  home.stats.extracts = 1;
  qs(home).unlocks.push("dest:plantation");
  const outbound = structuredClone(home);
  const request = deploy("plantation", outbound, (next) => {
    Object.assign(next, { deployReceipt: { id: "interrupted-load", paid: 20 } });
    commitSave(next);
  });
  assert(request.ok, "paid destination starts with durable fare receipt");
  settleDeploy();
  const refunded = load();
  assert(
    refunded.money === home.money && load().money === home.money,
    "reload before loadout snapshot refunds paid fare once",
  );
  const paid = structuredClone(home);
  deploy("plantation", paid, (next) => {
    next.deployReceipt = { id: "successful-load", paid: 20 };
    commitSave(next);
  });
  commitSave(beginRaid(paid, "paid-raid", [], paid.gear));
  settleDeploy();
  const bonked = load();
  assert(
    bonked.money === home.money - 20 && !bonked.deployReceipt && !bonked.activeRaid,
    "reload after entering raid settles kit without refunding completed travel",
  );
  const homeKingpin = home.guns.find((gs) => gs && itemType(gs.inst) === "kingpin")?.inst;
  assert(
    !!homeKingpin &&
      !!bonked.satchel?.items.includes(homeKingpin) &&
      !bonked.guns.some((gs) => gs?.inst === homeKingpin),
    "a reload mid-raid is a bonk-out: the Kingpin goes to the satchel with the rest, same identity",
  );
  const stable = storage.getItem("bv_g1"),
    candidate = structuredClone(home);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      ...storage,
      setItem() {
        throw new Error("quota");
      },
    },
  });
  let rejected = false;
  try {
    deploy("plantation", candidate, (next) => {
      commitSave(next);
    });
  } catch {
    rejected = true;
  }
  assert(
    rejected && storage.getItem("bv_g1") === stable && home.money === 100,
    "failed fare write leaves durable currency and caller snapshot untouched",
  );
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  assert(
    deploy("plantation", structuredClone(home), () => {}).ok,
    "failed fare write does not leave deployment stuck pending",
  );
  settleDeploy();
}
{
  // job payouts (G1.5 row 40): pay exactly once through the ledger, at home and to a raid NPC
  const home = commitSave(migrate(null));
  home.money = 10;
  // Sal moves in when Barney's chain ends or is skipped (research/look/vault/PROGRESSION.md); not before
  assert(questStatus(home, "sal_roadmap") === "locked", "Sal's first job waits until he has moved in");
  skipTutorial(home);
  assert(
    qs(home).active.length === 0 && questStatus(home, "sal_roadmap") === "available",
    "Sal's first job (the road map) is on offer once he's in",
  );
  assert(
    questStatus(home, "sal_office") === "locked" && !accept(home, "sal_office"),
    "a job with unfinished prerequisites can't be taken",
  );
  assert(
    accept(home, "sal_roadmap") && !accept(home, "sal_roadmap") && questStatus(home, "sal_roadmap") === "active",
    "accepting is once; the job is active",
  );
  assert(payQuest(home, "sal_roadmap") === null, "an unfinished job pays nothing");
  const map = own("road_map"),
    spare = own("banana");
  home.reserved.push(map, spare);
  assert(questStatus(home, "sal_roadmap") === "ready", "the road map in the stash makes the job ready");
  const before = ids(ownedItems(home)),
    paid = payQuest(home, "sal_roadmap");
  assert(
    !!paid && paid.record.consumed.length === 1 && instanceId(paid.record.consumed[0]) === instanceId(map),
    "the turn-in consumes the exact road map instance",
  );
  const after = paid!.save;
  assert(
    after.money === 30 &&
      qs(after).unlocks.includes("dest:plantation") &&
      qs(after).done.includes("sal_roadmap") &&
      !qs(after).active.includes("sal_roadmap"),
    "money and the plantation unlock pay once",
  );
  assert(
    !after.reserved.some((inst) => instanceId(inst) === instanceId(map)) &&
      after.reserved.some((inst) => instanceId(inst) === instanceId(spare)),
    "only the job's item leaves the stash",
  );
  assert(
    ids([...ownedItems(after), ...paid!.record.consumed]) === before,
    "the ledger balances: before = after + consumed",
  );
  assert(
    qs(after).ledger.length === 1 && qs(after).ledger[0].quest === "sal_roadmap",
    "one ledger record per paid job",
  );
  assert(
    payQuest(after, "sal_roadmap") === null && home.money === 10,
    "a second turn-in pays nothing; the input save is untouched",
  );
  const reloaded = load();
  void reloaded;
  commitSave(after);
  const back = load();
  assert(
    qs(back).ledger.length === 1 && back.money === 30 && payQuest(back, "sal_roadmap") === null,
    "a reload keeps the record and still refuses a second payout",
  );
  // an item reward arrives with an owned identity through delivery (stash full: it waits safely, nothing is lost)
  const flare = structuredClone(back);
  qs(flare).done.push("sal_office", "sal_supplies", "radio_static");
  assert(!accept(flare, "radio_flare"), "Dial's jobs wait until he has moved in");
  grantArrivals(flare); // Sal's radio-parts job is done: Dial moves in (core/arrivals.ts)
  assert(accept(flare, "radio_flare"), "the flare job is on offer once Dial has moved in");
  qs(flare).notes.push("note_pirate_iou");
  flare.reserved.push(own("spring"), own("spring"), own("scrap_tin"));
  flare.reserved.push(...Array.from({ length: stashCapacity(flare) - stashUsed(flare) }, () => own("coconut")));
  const fp = payQuest(flare, "radio_flare");
  assert(
    !!fp && fp.record.granted.length === 1 && itemType(fp.record.granted[0]) === "cove_flare",
    "the flare reward is a newly owned instance",
  );
  assert(
    [...fp!.save.reserved, ...(fp!.save.delivery ?? [])].some(
      (inst) => instanceId(inst) === instanceId(fp!.record.granted[0]),
    ),
    "the reward is owned (stash or delivery)",
  );
  validateOwnership(fp!.save);
  // a raid NPC's job (the Grove Keeper): from the live pack, into activeRaid.consumed; the reward joins the pack
  const base = commitSave(migrate(null)),
    raid = beginRaid(base, "keeper-raid", [], base.gear);
  accept(raid, "keeper_lanterns");
  const pots = [own("honey_pot"), own("honey_pot")],
    pack = [...pots, own("banana")];
  assert(
    questStatus(raid, "keeper_lanterns", pack) === "ready" && payQuest(raid, "keeper_lanterns") === null,
    "a raid job is only paid with the live pack",
  );
  const kp = payQuest(raid, "keeper_lanterns", { pack, slots: 8 });
  assert(
    !!kp &&
      kp.pack!.length === 2 &&
      kp.pack!.some((inst) => itemType(inst) === "keeper_carving") &&
      !kp.pack!.some((inst) => itemType(inst) === "honey_pot"),
    "the honey leaves the pack, the carving joins it",
  );
  assert(
    kp!.save.activeRaid!.consumed.filter((inst) => pots.includes(inst)).length === 2 &&
      qs(kp!.save).unlocks.includes("secret:root-cellar"),
    "the consumed honey is in the raid ledger; the secret unlocks",
  );
  const cp = checkpointRaid(kp!.save, {
    pack: kp!.pack!,
    gear: kp!.save.activeRaid!.gear,
    guns: kp!.save.guns,
    world: [],
    consumed: kp!.save.activeRaid!.consumed,
    x: 0,
    z: 0,
    ammo: kp!.save.ammo,
    elapsed: 5,
  });
  const settled = settleRaid(cp, "hatch", 2);
  assert(
    settled.reserved.some((inst) => itemType(inst) === "keeper_carving") && settled.trophies.includes("keeper_carving"),
    "the raid settlement brings the carving home (and onto the trophy wall)",
  );
  assert(payQuest(settled, "keeper_lanterns", { pack: [], slots: 8 }) === null, "a paid raid job can't be paid again");
}
{
  // Uncle Barney's steps pay themselves once (turnIn "auto"), at home or into the live pack in a raid
  const { startTutorial, advanceTutorial, tutorialStep, questEvent: qev } = await import("../core/quests");
  const home = commitSave(migrate(null));
  startTutorial(home);
  for (const act of ["walk", "sprint", "dash"]) qev(home, { t: "act", act });
  assert(questStatus(home, "barney_legs") === "ready", "walking, running and a dash make step 1 ready");
  const p1 = payQuest(home, "barney_legs");
  assert(
    !!p1 && p1.record.money === 0 && qs(p1.save).done.includes("barney_legs"),
    "step 1 pays itself at home (no money)",
  );
  assert(payQuest(p1!.save, "barney_legs") === null, "and only once");
  const s2 = p1!.save;
  advanceTutorial(s2);
  assert(tutorialStep(s2)?.id === "barney_pod", "step 2 follows");
  // a raid step with money: Self-Defence pays into the raid (the wallet), the ledger keeps the raid id
  const raidSave = beginRaid(s2, "tut-raid", [], s2.gear);
  qs(raidSave).done.push("barney_pod", "barney_crate", "barney_note");
  qs(raidSave).active = ["barney_fight"];
  qev(raidSave, { t: "act", act: "reload" });
  qev(raidSave, { t: "ko", kind: "wild", boss: false });
  const m0 = raidSave.money,
    p5 = payQuest(raidSave, "barney_fight", { pack: [], slots: 8 });
  assert(
    !!p5 && p5.save.money === m0 + 10 && p5.record.raid === "tut-raid",
    "Self-Defence pays 🍌 10 in the raid, recorded against it",
  );
  assert(payQuest(p5!.save, "barney_fight", { pack: [], slots: 8 }) === null, "a paid step can't pay twice");
  validateOwnership(p5!.save);
}
{
  // the story bible's demo jobs pay once through the ledger (Bottle Post, the Hedge, Follow the Crate)
  const { questEvent: qev } = await import("../core/quests");
  const home = commitSave(migrate(null));
  skipTutorial(home); // Sal moves in as the tutorial ends
  assert(accept(home, "barney_bottles"), "Bottle Post is on offer after the tutorial");
  home.reserved.push(own("empty_bottle"), own("empty_bottle"), own("empty_bottle"), own("vine_rope"));
  const m0 = home.money,
    b = payQuest(home, "barney_bottles");
  assert(
    !!b &&
      b.save.money === m0 + 20 &&
      b.record.consumed.length === 4 &&
      qs(b.save).unlocks.includes("bottles:washing") &&
      qs(b.save).unlocks.includes("prop:bottlerack"),
    "Bottle Post takes 3 bottles and a rope, pays 20, starts the bottles and the rack",
  );
  assert(payQuest(b!.save, "barney_bottles") === null, "and pays once");
  // Sal's chain in its real order: with two offers at a time per giver (DUCKOV_PLAYER_PAIN theme 2), the Hedge sits
  // beside Hostile Takeover once his first three jobs and the payroll are done
  const h = b!.save;
  qs(h).done.push("sal_roadmap", "sal_office", "sal_supplies", "sal_payroll");
  assert(accept(h, "sal_hedge"), "the Hedge is on offer after the payroll");
  qev(h, { t: "note", note: "note_sal_receipt" });
  qev(h, { t: "act", act: "wagerwin" });
  const hp = payQuest(h, "sal_hedge");
  assert(
    !!hp && hp.record.money === 16 && qs(hp.save).unlocks.includes("wager:partner"),
    "the Hedge pays 16 and opens Partner's Line",
  );
  assert(payQuest(hp!.save, "sal_hedge") === null, "once");
  const c = hp!.save;
  qs(c).done.push("radio_static");
  grantArrivals(c); // Sal's radio-parts job is done: Dial has moved in (he used to need a desk built)
  assert(accept(c, "dial_crate"), "Follow the Crate is on offer");
  const crate = own("warden_crate");
  c.reserved.push(crate);
  qev(c, { t: "note", note: "note_crate_label" });
  assert(payQuest(c, "dial_crate") === null, "not before the panel behind the armchair opens");
  const cap = stashCapacity(c);
  qev(c, { t: "act", act: "panel" });
  const cp = payQuest(c, "dial_crate");
  assert(
    !!cp && cp.record.money === 80 && instanceId(cp.record.consumed[0]) === instanceId(crate),
    "the panel finishes it: 80 bananas, the crate goes into the filing",
  );
  assert(
    stashCapacity(cp!.save) === cap + 6 &&
      qs(cp!.save).unlocks.includes("codex:tip9") &&
      qs(cp!.save).unlocks.includes("codex:trust"),
    "Barney's shelf (+6 stash), the Trust page and the ninth tip",
  );
  assert(payQuest(cp!.save, "dial_crate") === null, "and it pays once");
  validateOwnership(cp!.save);
}
console.log(
  `Settlement self-test: PASS (${checks} checks; 150 seeds × 100 operations, migration, reload, capacity, delivery, crafting, fares, atomic failure, extraction, job payouts)`,
);
await import("./economy.test"); // Progression v0.2: factory, wagers, Double or Nothing, lockboxes (all conserved)
