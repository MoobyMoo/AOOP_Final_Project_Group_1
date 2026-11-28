// Rounds at home (loot/rounds.ts has the rule): no ledger is open between raids, so a loose count of rounds (an old
// save's ammunition pouch, the vault's ammo machine, Sal's .45, a gun's rounds coming home) becomes stash stacks here.
// core/save.ts runs it on every commit and load, which is also the old saves' migration: every round is kept.
import type { SaveV1 } from "../contracts";
import { CALIBERS, CALIBER_IDS, type Caliber } from "../combat/calibers";
import { stashCapacity, stashUsed } from "../home/facilities";
import { own } from "./instances";
import { countItems, insertStack } from "./stacks";

/** a loose count of rounds becomes stacks in the stash, then delivery when the stash is full (home only: the old
 *  ammunition pouch, the vault's ammo machine and Sal's .45, a gun's rounds coming home) */
export function stashRounds(save: SaveV1) {
  if (save.activeRaid) return;
  for (const cal of CALIBER_IDS) {
    let n = save.ammo[cal] ?? 0;
    if (n <= 0) continue;
    save.ammo[cal] = 0;
    while (n > 0) {
      const k = Math.min(n, CALIBERS[cal].maxStack);
      n -= k;
      const inst = own(`${cal}~${k}`),
        free = Math.max(0, stashCapacity(save) - stashUsed(save)),
        rest = insertStack(save.reserved, inst, save.reserved.length + free);
      if (rest) insertStack((save.delivery ??= []), rest);
    }
  }
}
/** rounds of a caliber you own at home (stash, delivery and the home pack): the shop's and the ammo machine's count */
export const roundsAtHome = (save: SaveV1, cal: Caliber) =>
  countItems([...save.reserved, ...(save.delivery ?? []), ...(save.pack ?? [])], cal) + (save.ammo[cal] ?? 0);
