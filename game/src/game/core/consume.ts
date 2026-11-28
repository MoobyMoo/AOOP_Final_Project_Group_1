// One thing a raid used up for good (a heal eaten, an exit's cost, rounds loaded into a gun): its units go on the
// raid's consumed list, so the settlement ledger knows where they went (core/settlement.ts). Its own module so the
// ammo code (loot/rounds.ts) can record a reload without importing the whole raid journal.
import { G } from "./state";
import { unitKeys } from "../loot/stacks";

export function consumeInstance(inst: string) {
  const active = G.save.activeRaid;
  if (active) {
    const consumed = new Set(unitKeys(active.consumed)),
      units = unitKeys([inst]);
    if (units.every((unit) => consumed.has(unit))) return;
    if (units.some((unit) => consumed.has(unit))) throw new Error("Partially consumed stack recorded twice");
    active.consumed.push(inst);
  }
}
