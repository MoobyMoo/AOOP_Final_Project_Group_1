import type { Gear, GunSlots, RaidCheckpoint, SaveV1, Settlement, SettlementKey } from "../contracts";
import { BOUND_KIT, SLOTS, equipDef } from "../loot/equipment";
import { instanceId, own, itemType } from "../loot/instances";
import { itemDef } from "../loot/items";
import { tierAtLeast } from "../loot/tiers";
import { ATT_SLOTS, attachmentDef, isAttachment } from "../loot/attachments";
import { gunOf } from "../combat/guns";
import { CALIBER_IDS, noRounds } from "../combat/calibers";
import { EXIT_DEFS, exitCondition, exitRecovery, type ExitKind } from "../world/extraction";
import { stashCapacity, stashUsed } from "../home/facilities";
import { accept, homeItems, qs, questEvent, questOf, questStatus, type QuestPayout } from "./quests";
import { credit } from "./wallet";
import { protectedPouchItems } from "../loot/large-cargo";
import { hasFinalProof } from "./final-evacuation";
import { syncMainStory } from "./main-story";
import { judgeWager, rideWager } from "./gamble";
import { runLines, trayItems } from "../home/factory";
import { refreshMarket } from "../loot/market";
import { mergeStacks, insertStack, unitKeys, unitIds, takeUnits } from "../loot/stacks";
import { activeParticipation, isSettlementKey, sameParticipation, settlementKeyOf } from "./participation";
import {
  addRounds,
  asRounds,
  carryRaidLedger,
  itemRounds,
  reconcileRaidCheckpoint,
  seedRaidLedger,
  subRounds,
  validRounds,
} from "./raid-ledger";
export { asRounds };

/** ammo = every round held per caliber (loose reserve + loaded in both guns); rounds / spentRounds = the per-caliber
 *  ledger (Duckov caliber matching: a .45 found never becomes a rifle round) */
/** the items held in gun slots: each gun and every fitted attachment (the Kingpin is an ordinary gun since
 *  2026-11-29: Duckov's "die, lose everything", DESIGN "Getting bonked out") */
function slotItems(guns: GunSlots | undefined): string[] {
  return (guns ?? [null, null]).flatMap((gs) =>
    gs ? [gs.inst, ...Object.values(gs.atts).filter((a): a is string => !!a)] : [],
  );
}
export function ownedItems(save: SaveV1): string[] {
  return [
    ...(save.supplyPending ?? []).flatMap((operation) => operation.items),
    ...Object.values(save.boundWeapons ?? {}),
    ...save.locker,
    ...save.reserved,
    ...(save.delivery ?? []),
    ...(save.satchel?.items ?? []),
    ...trayItems(save),
    ...slotItems(save.activeRaid?.guns ?? save.guns),
    ...(save.activeRaid
      ? [
          ...save.activeRaid.pack,
          ...Object.values(save.activeRaid.gear).filter((inst): inst is string => !!inst),
          ...save.activeRaid.world,
        ]
      : [...(save.pack ?? []), ...Object.values(save.gear).filter((inst): inst is string => !!inst)]),
  ];
}
export function identifySave(save: SaveV1): SaveV1 {
  const next = structuredClone(save);
  // the briefcase is the one bound weapon left. An older save's bound Kingpin becomes an ordinary owned Kingpin: in
  // its gun slot if it sits there, else (on the rack) in the locker, so nothing is lost (2026-11-29 death rule)
  const oldKingpin = (save.boundWeapons as { kingpin?: string } | undefined)?.kingpin;
  next.boundWeapons = { briefcase: own(next.boundWeapons?.briefcase ?? "briefcase") };
  for (const slot of SLOTS) if (next.gear[slot]) next.gear[slot] = own(next.gear[slot]!);
  for (const gs of next.guns)
    if (gs) {
      gs.inst = oldKingpin && itemType(gs.inst) === "kingpin" && !instanceId(gs.inst) ? oldKingpin : own(gs.inst);
      for (const slot of ATT_SLOTS) if (gs.atts[slot]) gs.atts[slot] = own(gs.atts[slot]!);
    }
  const slotted = [...next.guns, ...(next.activeRaid?.guns ?? [])].some((gs) => gs?.inst === oldKingpin);
  if (oldKingpin && !slotted && !ownedItems(next).includes(oldKingpin)) next.locker.push(oldKingpin);
  next.locker = next.locker.map(own);
  if (next.pack) next.pack = next.pack.map(own); // never merged: the player's own stacks and splits stay as they are
  // the stash keeps the stacks you split by hand (the storage screen, ui/loot-move.ts); a loaded save merges them once
  // (core/save.ts load)
  next.reserved = next.reserved.map(own);
  if (next.delivery) next.delivery = mergeStacks(next.delivery.map(own));
  if (next.satchel) next.satchel.items = mergeStacks(next.satchel.items.map(own));
  for (const line of Object.values(next.econ?.lines ?? {})) line.tray = mergeStacks(line.tray.map(own));
  carryRaidLedger(save.activeRaid, next.activeRaid);
  return next;
}
/** what goes to the locker (gear, attachments and guns) rather than the reserved shelf */
export const isLockerItem = (inst: string) => !!(equipDef(inst) || isAttachment(inst) || gunOf(inst));
export function claimDelivery(save: SaveV1) {
  for (let index = 0; index < (save.delivery?.length ?? 0); index++) {
    const inst = save.delivery![index],
      list = isLockerItem(inst) ? save.locker : save.reserved;
    const rest = insertStack(list, inst, list.length + Math.max(0, stashCapacity(save) - stashUsed(save)));
    if (rest === null) save.delivery!.splice(index--, 1);
    else save.delivery![index] = rest;
  }
}
export function validateOwnership(save: SaveV1, precomputedOwned?: readonly string[]) {
  const seen = new Set<string>();
  const fixed = new Set(Object.values(save.boundWeapons ?? {}));
  for (const [slot, inst] of Object.entries(save.boundWeapons ?? {}))
    if (itemType(inst) !== slot) throw new Error(`Invalid bound weapon: ${slot}`);
  const owned = precomputedOwned ?? ownedItems(save);
  for (let i = 0; i < owned.length; i++) {
    const inst = owned[i];
    if (!instanceId(inst) || (itemDef(inst).icon === "❔" && !fixed.has(inst)))
      throw new Error(`Invalid item ownership: ${inst}`);
    const units = unitIds(inst);
    for (let j = 0; j < units.length; j++) {
      const identity = units[j];
      if (seen.has(identity)) throw new Error(`Invalid item ownership: ${inst}`);
      seen.add(identity);
    }
  }
  for (const [slot, inst] of Object.entries(save.activeRaid?.gear ?? save.gear))
    if (inst && equipDef(inst)?.slot !== slot) throw new Error(`Invalid equipment slot: ${slot}`);
  for (const gs of save.activeRaid?.guns ?? save.guns) {
    if (!gs) continue;
    const def = gunOf(gs.inst);
    if (!def) throw new Error(`Invalid gun in slot: ${gs.inst}`);
    for (const [slot, inst] of Object.entries(gs.atts))
      if (inst && (attachmentDef(inst)?.slot !== slot || !def.slots.includes(slot as never)))
        throw new Error(`Invalid attachment slot: ${slot}`);
  }
  if (!Number.isSafeInteger(save.money) || save.money < 0 || !validRounds(save.ammo))
    throw new Error("Invalid economy state");
  if (
    save.deployReceipt &&
    (!save.deployReceipt.id || !Number.isSafeInteger(save.deployReceipt.paid) || save.deployReceipt.paid < 0)
  )
    throw new Error("Invalid deploy receipt");
  const active = save.activeRaid;
  if (
    active &&
    (!active.id ||
      (active.participation !== undefined && !isSettlementKey(active.participation)) ||
      ![active.x, active.z, active.elapsed].every(Number.isFinite) ||
      active.elapsed < 0 ||
      !validRounds(active.ammo))
  )
    throw new Error("Invalid raid checkpoint");
  if (active)
    for (let i = 0; i < active.consumed.length; i++) {
      const inst = active.consumed[i],
        units = unitIds(inst);
      for (let j = 0; j < units.length; j++) {
        const identity = units[j];
        if (seen.has(identity)) throw new Error(`Consumed item still owned or consumed twice: ${inst}`);
        seen.add(identity);
      }
    }
}
export function beginRaid(
  save: SaveV1,
  id: string,
  pack: string[],
  gear: Gear,
  participation?: Partial<SettlementKey>,
): SaveV1 {
  if (save.activeRaid) throw new Error("A raid already owns the loadout");
  const key = settlementKeyOf(id, participation?.profileId, participation);
  if (save.settlements?.some((record) => sameParticipation(record.participation, key, record.id, id))) return save;
  const next = identifySave(save);
  delete next.deployReceipt;
  next.activeRaid = {
    id,
    participation: key,
    pack: [...pack],
    gear: { ...gear },
    guns: structuredClone(next.guns),
    world: [],
    consumed: [],
    x: 0,
    z: 0,
    ammo: { ...save.ammo },
    elapsed: 0,
    origin: [],
    introduced: [],
  };
  const owned = ownedItems(next),
    ownedRounds = itemRounds(owned);
  next.activeRaid.origin = owned;
  next.activeRaid.rounds = addRounds(save.ammo, ownedRounds);
  next.activeRaid.spentRounds = noRounds();
  rideWager(next, id); // Sal's wager: the stake leaves the wallet as the pod launches (core/gamble.ts)
  validateOwnership(next, owned);
  seedRaidLedger(next.activeRaid, ownedRounds);
  return next;
}
export function checkpointRaid(
  save: SaveV1,
  checkpoint: Omit<RaidCheckpoint, "id" | "origin" | "introduced" | "rounds" | "spentRounds">,
): SaveV1 {
  if (!save.activeRaid) return save;
  const next = structuredClone(save);
  next.activeRaid = { ...save.activeRaid, ...structuredClone(checkpoint) };
  const owned = ownedItems(next);
  reconcileRaidCheckpoint(save.activeRaid, next.activeRaid, owned, checkpoint.consumed, () => ownedItems(save));
  validateOwnership(next, owned);
  return next;
}
export function settleRaid(save: SaveV1, reason: string, pouchSlots: number, bonusRate = 0): SaveV1 {
  const active = save.activeRaid;
  if (!active) return save;
  const key = activeParticipation(active);
  if (save.settlements?.some((record) => sameParticipation(record.participation, key, record.id, active.id)))
    return save;
  validateOwnership(save);
  const next = structuredClone(save),
    bonked = ["bonked", "quit", "reload"].includes(reason);
  const definition = EXIT_DEFS[reason as ExitKind];
  if (reason === "evacuation" && (!save.quests?.done.includes("escape_ready") || !hasFinalProof(active.feats)))
    throw new Error("Final evacuation objectives are incomplete");
  if (!bonked && (!definition || !exitCondition(definition, active.pack, active.elapsed, save.fixtures).open))
    throw new Error("Extraction conditions are not met");
  const recovery = bonked ? { costs: [], kept: active.pack } : exitRecovery(definition, active.pack);
  const costs = recovery.costs;
  const pouch = protectedPouchItems(active.pack, pouchSlots);
  const kept = bonked ? pouch : recovery.kept;
  const lost = bonked ? active.pack.filter(inst => !pouch.includes(inst)) : [];
  const abandoned = [...active.world];
  next.gear = { ...active.gear };
  next.guns = structuredClone(active.guns ?? save.guns);
  if (bonked) {
    // Duckov's "die, lose everything" (Moo, 2026-11-29; DESIGN "Getting bonked out"): both guns, the Kingpin too, and
    // every attachment go to the body where you fell; the starter case at the next raid's start arms you again
    for (const k of [0, 1] as const) {
      const gs = next.guns[k];
      if (!gs) continue;
      lost.push(gs.inst, ...Object.values(gs.atts).filter((inst): inst is string => !!inst));
      next.guns[k] = null;
    }
    abandoned.push(...(next.satchel?.items ?? []));
    for (const slot of SLOTS) {
      const inst = next.gear[slot];
      if (inst && !equipDef(inst)?.bound) {
        lost.push(inst);
        next.gear[slot] = null;
      }
      if (!next.gear[slot] && BOUND_KIT[slot]) {
        const index = next.locker.findIndex((owned) => itemType(owned) === BOUND_KIT[slot]);
        if (index >= 0) next.gear[slot] = next.locker.splice(index, 1)[0];
      }
    }
    next.satchel = lost.length ? { items: [...lost], x: active.x, z: active.z } : null;
  }
  claimDelivery(next);
  for (const inst of kept) {
    const list = isLockerItem(inst) ? next.locker : next.reserved;
    const rest = insertStack(list, inst, list.length + Math.max(0, stashCapacity(next) - stashUsed(next)));
    if (rest) insertStack((next.delivery ??= []), rest);
    const def = itemDef(inst),
      type = itemType(inst);
    if (def.kind === "key" && !next.keys.includes(type)) next.keys.push(type);
    if (tierAtLeast(def.rarity, "epic") && !next.trophies.includes(type)) next.trophies.push(type);
  }
  const value = kept.reduce((total, inst) => total + itemDef(inst).value, 0),
    bonus = bonked ? 0 : Math.round(value * bonusRate);
  next.ammo = asRounds(active.ammo);
  next.raids++;
  if (bonus) credit(next, "bonus", bonus, { raid: active.id });
  if (bonked) next.stats.bonkOuts++;
  else next.stats.extracts++;
  next.stats.best = Math.max(next.stats.best, value + bonus);
  delete next.activeRaid;
  const remainingRounds = addRounds(next.ammo, itemRounds(ownedItems(next))),
    abandonedRounds = itemRounds(abandoned),
    spentRounds = asRounds(active.spentRounds);
  const before = [...active.origin, ...active.introduced],
    initialRounds = addRounds(save.ammo, itemRounds(before));
  const balance = subRounds(initialRounds, addRounds(remainingRounds, abandonedRounds, spentRounds));
  for (const c of CALIBER_IDS)
    if (balance[c] !== 0) throw new Error(`Settlement ammunition ledger does not balance: ${c}`);
  const record: Settlement = {
    id: active.id,
    participation: { ...key },
    reason,
    kept,
    lost,
    abandoned,
    consumed: [...active.consumed, ...costs],
    before,
    after: ownedItems(next),
    elapsed: active.elapsed,
    value,
    bonus,
    rounds: { before: initialRounds, after: remainingRounds, spent: spentRounds, abandoned: abandonedRounds },
  };
  if (active.feats?.includes("final:deployment")) record.finalMission = {
    outcome: reason === "evacuation" ? "escaped" : bonked || active.feats.includes("final:failed") ? "failed" : "aborted",
    stages: ["final:activated", "final:loaded", "final:defended", "final:completed"].filter(feat => active.feats!.includes(feat)).length,
    lastStep: active.feats.includes("final:defended") ? "board" : active.feats.includes("final:loaded") ? "defend"
      : active.feats.includes("final:picked-up") ? "deliver" : active.feats.includes("final:activated") ? "pickup" : "activate",
    cause: reason === "evacuation" ? undefined : active.feats.includes("final:timeout") ? "timeout" : bonked || active.feats.includes("final:defeated") ? "defeated" : "interrupted",
  };
  const source = unitKeys(record.before).sort().join();
  const destination = unitKeys([...record.after, ...record.consumed, ...record.abandoned])
    .sort()
    .join();
  if (source !== destination) throw new Error("Settlement item ledger does not balance");
  next.settlements = [...(next.settlements ?? []), record];
  if (reason === "evacuation" && !qs(next).done.includes("final_escape")) {
    accept(next, "final_escape");
    questEvent(next, { t: "extract", dest: "final-evacuation", via: "evacuation", raid: record.id });
    const paid = payQuest(next, "final_escape");
    if (!paid) throw new Error("Final completion could not be recorded");
    paid.record.raid = record.id; paid.record.participation = record.participation;
    Object.assign(next, paid.save);
  }
  validateOwnership(next);
  // the economy between raids (Progression v0.2): Sal judges a wager riding on this raid, every built factory line runs
  // once for it (its own ledger entries), and the black market moves for the next one
  judgeWager(next, record, active.feats ?? []);
  runLines(next, record.id);
  refreshMarket(next);
  validateOwnership(next);
  return next;
}

// ---------------------------------------------------------------- job payouts (G1.5 row 40; SYSTEMS_PORT E03)
/** Pay a finished job exactly once, through the same item ledger as a raid (Duckov Reward.Claim: claimable and not yet
 *  claimed; ours pays every reward in one atomic step). Works on a copy and returns it with the ledger record, or null
 *  if the job isn't ready or was already paid; nothing changes unless all of it can.
 *   - at home: fetched items leave the stash (reserved / locker / delivery) by instance; reward items get an owned
 *     identity and arrive through delivery (claimDelivery: into the stash while there's room);
 *   - in a raid (a raid NPC, raid.pack = the live pack): fetched items leave the pack into activeRaid.consumed, reward
 *     items join the pack (or the ground beside you when it's full: raid.drop), and the next checkpoint records them as
 *     introduced. The returned pack is the new live pack.
 *  The ledger balances: before - consumed + granted = after, by instance id. */
export function payQuest(
  save: SaveV1,
  id: string,
  raid?: { pack: readonly string[]; slots: number },
): { save: SaveV1; record: QuestPayout; pack?: string[]; drop: string[] } | null {
  const def = questOf(id);
  if (!def || (def.turnIn !== "auto" && def.turnIn !== (raid ? "raid" : "home")) || !!raid !== !!save.activeRaid)
    return null; // "auto" (Barney's steps) pays where you are
  const items = raid ? raid.pack : homeItems(save);
  if (questStatus(save, id, items) !== "ready" || save.quests?.ledger.some((r) => r.quest === id)) return null;
  const next = structuredClone(save),
    q = qs(next);
  const before = raid ? [...raid.pack] : ownedItems(next);
  const pack = raid ? [...raid.pack] : undefined;
  const consumed: string[] = [],
    granted: string[] = [],
    drop: string[] = [],
    unlocks: string[] = [];
  const takeOne = (type: string) => {
    if (pack) {
      const i = pack.findIndex((inst) => itemType(inst) === type);
      return i >= 0 ? takeUnits(pack, type, 1)[0] : null;
    }
    for (const list of [next.reserved, next.locker, next.delivery ?? [], next.pack ?? []]) {
      const i = list.findIndex((inst) => itemType(inst) === type && !equipDef(inst)?.bound);
      if (i >= 0) return takeUnits(list, type, 1)[0];
    }
    return null;
  };
  for (const t of def.tasks)
    if (t.t === "fetch")
      for (let k = 0; k < t.n; k++) {
        const inst = takeOne(t.item);
        if (!inst) return null;
        consumed.push(inst);
      }
  let money = 0;
  for (const r of def.rewards) {
    if (r.t === "money") {
      credit(next, "quest", r.n, { note: id, ...(next.activeRaid ? { raid: next.activeRaid.id } : {}) });
      money += r.n;
    } else if (r.t === "unlock") {
      if (!q.unlocks.includes(r.key)) q.unlocks.push(r.key);
      unlocks.push(r.key);
      if (r.key === "flag:salMovedIn") next.salMovedIn = true;
    } else
      for (let k = 0; k < r.n; k++) {
        const inst = own(r.item);
        granted.push(inst);
        if (pack) {
          const rest = insertStack(pack, inst, raid!.slots);
          if (rest) drop.push(rest);
        } else insertStack((next.delivery ??= []), inst);
      }
  }
  q.active = q.active.filter((a) => a !== id);
  q.done.push(id);
  if (q.tracked === id) {q.tracked = null;q.tracking="auto";}
  for (let i = 0; i < def.tasks.length; i++) delete q.progress[`${id}/${i}`];
  const record: QuestPayout = {
    quest: id,
    at: raid ? "raid" : "home",
    ...(next.activeRaid ? { raid: next.activeRaid.id, participation: activeParticipation(next.activeRaid) } : {}),
    consumed,
    granted,
    money,
    unlocks,
  };
  q.ledger.push(record);
  syncMainStory(next);
  if (!q.tracked) q.tracked = q.active.find((id) => questOf(id)?.main) ?? q.active[0] ?? null;
  if (pack && next.activeRaid) {
    next.activeRaid.pack = [...pack];
    next.activeRaid.consumed = [...next.activeRaid.consumed, ...consumed];
    next.activeRaid.world = [...next.activeRaid.world, ...drop];
  } else claimDelivery(next);
  const after = pack ? [...pack, ...drop] : ownedItems(next);
  const balance = (list: string[]) => unitKeys(list).sort().join();
  if (balance([...before, ...granted]) !== balance([...after, ...consumed]))
    throw new Error("Job payout ledger does not balance");
  validateOwnership(next);
  return { save: next, record, pack, drop };
}
