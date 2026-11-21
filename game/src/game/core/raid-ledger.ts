// Incremental raid-checkpoint provenance & ammo ledger (split from core/settlement.ts for Step 3 perf pass).
// Caches the cumulative origin + introduced unit-key and source sets per RaidCheckpoint so repeated checkpoints
// during a raid reconcile in one pass (or O(1) when inventory is unchanged) with byte-identical save output.
import type { RaidCheckpoint, SaveV1 } from "../contracts";
import { CALIBER_IDS, isCaliber, noRounds, type Rounds } from "../combat/calibers";
import { itemType } from "../loot/instances";
import { itemDef } from "../loot/items";
import { fromUnits, unitIds, unitKeysOf, unitSource } from "../loot/stacks";
import { isSettlementKey } from "./participation";

export const validRounds = (r: unknown): r is Rounds =>
  !!r &&
  typeof r === "object" &&
  CALIBER_IDS.every(
    (c) => (r as Rounds)[c] === undefined || (Number.isSafeInteger((r as Rounds)[c]) && (r as Rounds)[c] >= 0),
  );

/** rounds inside ammo item stacks, per caliber (each ammo item type is its caliber) */
export function itemRounds(items: readonly string[]): Rounds {
  const out = noRounds();
  for (let i = 0; i < items.length; i++) {
    const inst = items[i],
      def = itemDef(inst),
      type = itemType(inst);
    if (def.kind === "ammo" && isCaliber(type)) out[type] += def.stack ?? 8;
  }
  return out;
}

export const addRounds = (...list: Rounds[]): Rounds => {
  const out = noRounds();
  for (const r of list) for (const c of CALIBER_IDS) out[c] += r[c] ?? 0;
  return out;
};

export const subRounds = (a: Rounds, b: Rounds): Rounds => {
  const out = noRounds();
  for (const c of CALIBER_IDS) out[c] = (a[c] ?? 0) - (b[c] ?? 0);
  return out;
};

/** an old save's single .45 count as a per-caliber ledger */
export const asRounds = (v: unknown): Rounds =>
  typeof v === "number" ? { ...noRounds(), ammo45: v } : validRounds(v) ? { ...noRounds(), ...v } : noRounds();

type RaidLedgerCache = {
  originRef: string[];
  originLen: number;
  introRef: string[];
  introLen: number;
  ids: Set<string>;
  sources: Set<string>;
  itemRounds: Rounds;
};

const ledgerCache = new WeakMap<RaidCheckpoint, RaidLedgerCache>();

function addItemsToLedger(items: readonly string[], ids: Set<string>, sources: Set<string>) {
  for (let i = 0; i < items.length; i++) {
    const inst = items[i],
      keys = unitKeysOf(inst),
      units = unitIds(inst);
    for (let j = 0; j < keys.length; j++) {
      ids.add(keys[j]);
      sources.add(unitSource(units[j]));
    }
  }
}

function getLedger(active: RaidCheckpoint): RaidLedgerCache | null {
  const cached = ledgerCache.get(active);
  if (
    cached &&
    cached.originRef === active.origin &&
    cached.originLen === active.origin.length &&
    cached.introRef === active.introduced &&
    cached.introLen === active.introduced.length
  ) {
    return cached;
  }
  return null;
}

export function seedRaidLedger(active: RaidCheckpoint, ownedRounds: Rounds) {
  const ids = new Set<string>(),
    sources = new Set<string>();
  addItemsToLedger(active.origin, ids, sources);
  addItemsToLedger(active.introduced, ids, sources);
  ledgerCache.set(active, {
    originRef: active.origin,
    originLen: active.origin.length,
    introRef: active.introduced,
    introLen: active.introduced.length,
    ids,
    sources,
    itemRounds: ownedRounds,
  });
}

export function carryRaidLedger(from: RaidCheckpoint | undefined, to: RaidCheckpoint | undefined) {
  if (!from || !to) return;
  const cached = getLedger(from);
  if (!cached) return;
  ledgerCache.set(to, {
    ...cached,
    originRef: to.origin,
    originLen: to.origin.length,
    introRef: to.introduced,
    introLen: to.introduced.length,
  });
}

function collectIntroduced(
  items: readonly string[],
  prevIds: Set<string>,
  prevSources: Set<string>,
  introduced: string[],
) {
  for (let i = 0; i < items.length; i++) {
    const inst = items[i],
      keys = unitKeysOf(inst),
      units = unitIds(inst);
    let newUnits: string[] | null = null;
    for (let j = 0; j < keys.length; j++) {
      if (!prevIds.has(keys[j])) {
        if (prevSources.has(unitSource(units[j]))) throw new Error(`Stack quantity appeared without a source: ${inst}`);
        (newUnits ??= []).push(units[j]);
      }
    }
    if (newUnits) introduced.push(newUnits.length === units.length ? inst : fromUnits(inst, newUnits));
  }
}

/** Reconcile items and ammo for a raid checkpoint using the cached previous-id/source sets. */
export function reconcileRaidCheckpoint(
  prev: RaidCheckpoint,
  next: RaidCheckpoint,
  owned: readonly string[],
  consumed: readonly string[],
  prevOwned: () => readonly string[],
) {
  let prevCache = getLedger(prev);
  if (!prevCache) {
    const ids = new Set<string>(),
      sources = new Set<string>();
    addItemsToLedger(prev.origin, ids, sources);
    addItemsToLedger(prev.introduced, ids, sources);
    prevCache = {
      originRef: prev.origin,
      originLen: prev.origin.length,
      introRef: prev.introduced,
      introLen: prev.introduced.length,
      ids,
      sources,
      itemRounds: prev.rounds ? noRounds() : itemRounds(prevOwned()),
    };
  }
  const presentIds = new Set<string>(),
    introduced: string[] = [];
  let matched = 0;
  // check missing items before reporting newly introduced source conflicts (preserves original error precedence)
  for (let pass = 0; pass < 2; pass++) {
    const list = pass === 0 ? owned : consumed;
    for (let i = 0; i < list.length; i++) {
      const keys = unitKeysOf(list[i]);
      for (let j = 0; j < keys.length; j++) {
        const key = keys[j];
        if (!presentIds.has(key)) {
          presentIds.add(key);
          if (prevCache.ids.has(key)) matched++;
        }
      }
    }
  }
  if (matched < prevCache.ids.size) {
    for (const identity of prevCache.ids) {
      if (!presentIds.has(identity)) throw new Error(`Item disappeared during raid: ${identity}`);
    }
  }
  // collect newly introduced stacks only when total distinct present keys exceed previous count
  if (presentIds.size > prevCache.ids.size) {
    collectIntroduced(owned, prevCache.ids, prevCache.sources, introduced);
    collectIntroduced(consumed, prevCache.ids, prevCache.sources, introduced);
  }
  next.introduced = [...prev.introduced, ...introduced];
  const ownedRounds = itemRounds(owned);
  const rounds = addRounds(next.ammo, ownedRounds);
  const prevRounds = asRounds(prev.rounds ?? addRounds(asRounds(prev.ammo), itemRounds(prevOwned())));
  const spent = subRounds(addRounds(prevRounds, itemRounds(introduced)), rounds);
  for (const c of CALIBER_IDS) if (spent[c] < 0) throw new Error(`Ammunition appeared without a source: ${c}`);
  next.rounds = rounds;
  next.spentRounds = addRounds(asRounds(prev.spentRounds), spent);
  let nextIds = prevCache.ids,
    nextSources = prevCache.sources;
  if (introduced.length) {
    nextIds = new Set(prevCache.ids);
    nextSources = new Set(prevCache.sources);
    addItemsToLedger(introduced, nextIds, nextSources);
  }
  ledgerCache.set(next, {
    originRef: next.origin,
    originLen: next.origin.length,
    introRef: next.introduced,
    introLen: next.introduced.length,
    ids: nextIds,
    sources: nextSources,
    itemRounds: ownedRounds,
  });
}

/** Fast path for a raid checkpoint whose inventory items are identical to `save`'s last committed checkpoint
 *  (only position, elapsed time or held ammo changed). Returns null if the cache is cold so caller falls back. */
export function stepUnchangedRaidCheckpoint(
  save: SaveV1,
  x: number,
  z: number,
  elapsed: number,
  ammo: Rounds,
): SaveV1 | null {
  const active = save.activeRaid;
  if (!active || !active.rounds) return null;
  const cached = getLedger(active);
  if (!cached) return null;
  if (
    !active.id ||
    (active.participation !== undefined && !isSettlementKey(active.participation)) ||
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    !Number.isFinite(elapsed) ||
    elapsed < 0 ||
    !validRounds(ammo)
  ) {
    throw new Error("Invalid raid checkpoint");
  }
  const rounds = addRounds(ammo, cached.itemRounds);
  const spent = subRounds(asRounds(active.rounds), rounds);
  for (const c of CALIBER_IDS) if (spent[c] < 0) throw new Error(`Ammunition appeared without a source: ${c}`);
  const nextActive: RaidCheckpoint = {
    ...active,
    x,
    z,
    elapsed,
    ammo: { ...ammo },
    rounds,
    spentRounds: addRounds(asRounds(active.spentRounds), spent),
  };
  ledgerCache.set(nextActive, cached);
  return { ...save, activeRaid: nextActive };
}
