// Rounds are items (Moo, 2026-11-28: "how come ammo doesnt take slots"; the lead's call: Duckov's model,
// INVENTORY_WEAPONS_PARITY B and research/duckov-re/STACKING_PORT.md). A round is a unit of an ammo stack: it takes a
// pack cell and weight, it is lost with the pack, and a reload draws it from the pack. Only rounds inside a gun are
// numbers (Player.loaded), as Duckov keeps a gun's bullets inside it.
// The settlement ledger needs nothing new (core/raid-ledger.ts derives rounds spent from what is held): a reload
// records the units it takes as consumed and adds as many to the gun; unloading pulls that many units of the caliber
// back out of the consumed list into a stack (the units of one caliber are interchangeable); firing only lowers the
// gun's count. So during a raid no round is ever minted: consumed ammo units of a caliber = loaded + spent.
// At home no ledger is open (loot/rounds-home.ts): any loose count (the old ammunition pouch, the vault's ammo
// machine, a gun's rounds coming home) becomes stash stacks, so old saves migrate with every round kept.
import { G, type Player } from "../core/state";
import { CALIBER_IDS, isCaliber, noRounds, type Caliber, type Rounds } from "../combat/calibers";
import { consumeInstance } from "../core/consume";
import { itemType, own } from "./instances";
import { extractUnits, insertStack, quantity, takeUnits, unitIds } from "./stacks";
import { packList } from "./pack-cells";

/** where rounds go that the pack has no room for (loot/raidloot.ts initRaidLoot: dropped at your feet) */
export const roundsHooks = { spill: null as null | ((hero: Player, inst: string) => void) };
/** an ammo stack's caliber and rounds, cached per instance string so the per-step count allocates nothing */
const facts = new Map<string, { cal: Caliber | null; n: number }>();
function factsOf(inst: string) {
  let f = facts.get(inst);
  if (!f) {
    const type = itemType(inst);
    f = isCaliber(type) ? { cal: type, n: quantity(inst) } : { cal: null, n: 0 };
    if (facts.size > 4096) facts.clear();
    facts.set(inst, f);
  }
  return f;
}
/** rounds of each caliber in a list of items */
export function roundsIn(items: readonly string[], out: Rounds = noRounds()): Rounds {
  for (const c of CALIBER_IDS) out[c] = 0;
  for (let i = 0; i < items.length; i++) {
    const f = factsOf(items[i]);
    if (f.cal) out[f.cal] += f.n;
  }
  return out;
}
/** keep the hero's pack round count (Player.reserve, what the HUD, the trigger and the bot read) in step with its pack;
 *  once a sim step and after every draw and return */
export function syncReserve(hero: Player) {
  roundsIn(packList(hero), hero.reserve);
}

/** the gun's reload takes up to n rounds of a caliber from the pack: those units are consumed into the gun. Returns
 *  how many it took */
export function drawRounds(hero: Player, cal: Caliber, n: number): number {
  const pack = packList(hero),
    have = roundsIn(pack)[cal],
    k = Math.min(n, have);
  if (k <= 0) return 0;
  for (const piece of takeUnits(pack, cal, k)) consumeInstance(piece);
  syncReserve(hero);
  return k;
}
/** n rounds leave a gun (unloaded, or the gun left its slot): the same number of that caliber's consumed units come
 *  back as a stack, into the pack, or into `spill` when it has no room (the ground or a container). Outside a raid
 *  the rounds go home as a count, which commitSave stashes. Returns how many came back */
export function returnRounds(hero: Player, cal: Caliber, n: number, spill?: (inst: string) => void): number {
  if (n <= 0) return 0;
  const active = G.save.activeRaid;
  if (!active) {
    G.save.ammo[cal] += n;
    return n;
  }
  const keys = new Set<string>();
  for (const inst of active.consumed) {
    if (itemType(inst) !== cal) continue;
    for (const u of unitIds(inst)) {
      if (keys.size >= n) break;
      keys.add(`${cal}:${u}`);
    }
    if (keys.size >= n) break;
  }
  const back = extractUnits(active.consumed, keys);
  const pack = packList(hero);
  for (const piece of back) {
    const rest = insertStack(pack, piece, hero.packSlots);
    if (!rest) continue;
    if (spill) spill(rest);
    else if (roundsHooks.spill) roundsHooks.spill(hero, rest);
    else pack.push(rest);
  }
  syncReserve(hero);
  return keys.size;
}

/** the tools' hero.ammo = n (combatfeel, bosskit): more rounds arrive as a found stack (the ledger counts it as
 *  introduced), fewer are used up (the ledger counts them as spent) */
export function setPackRounds(hero: Player, cal: Caliber, n: number) {
  const have = roundsIn(packList(hero))[cal];
  if (n > have) packList(hero).push(own(`${cal}~${n - have}`));
  else if (n < have) drawRounds(hero, cal, have - n);
  syncReserve(hero);
}
