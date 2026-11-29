// Packing for the next raid, where you can see it (lead, 2026-11-28: "the ammo must already sit in your pack where you
// can see it and take it out, never added silently"). When the Banana Express's confirm step opens (or at an instant
// launch: the pacing bot), up to DEPLOY_AMMO_STACKS full stacks of each slotted gun's caliber and three heals move from
// the stash into the home pack, while it has room. The confirm plate lists what went in; Tab opens the storage screen
// to take any of it out again. Nothing more is added at launch, so what you see is what goes out.
import type { SaveV1 } from "../contracts";
import { CALIBERS, DEPLOY_AMMO_STACKS, type Caliber } from "../combat/calibers";
import { MED_HEALS } from "../combat/weapons";
import { gunOf } from "../combat/guns";
import { itemDef } from "../loot/items";
import { packCapacity } from "../loot/equipment";
import { countItems, insertStack, takeUnits } from "../loot/stacks";

/** heals the pack is topped up to (the old deploy rule: "heals bought at home come along, up to 3") */
const PACKED_HEALS = 3;

/** move up to n units of a type from the stash into the home pack while it has room; returns how many went in */
function bring(save: SaveV1, type: string, n: number, slots: number): number {
  const pack = (save.pack ??= []);
  let moved = 0;
  while (moved < n && countItems(save.reserved, type) > 0) {
    const k = Math.min(n - moved, countItems(save.reserved, type));
    const pieces = takeUnits(save.reserved, type, k);
    let stuck = false;
    for (const piece of pieces) {
      const rest = insertStack(pack, piece, slots);
      if (rest) {
        insertStack(save.reserved, rest); // no room: it stays in the stash
        stuck = true;
      }
    }
    moved += k;
    if (stuck) break;
  }
  return moved;
}
/** top up the home pack for the next raid; returns a line per kind that went in ("2 stacks of .45 (80)") */
export function prepackForRaid(save: SaveV1): string[] {
  const slots = packCapacity(save.gear, save.upgrades.pack),
    pack = (save.pack ??= []),
    lines: string[] = [];
  const cals = new Set(save.guns.map((gs) => gunOf(gs?.inst)?.caliber).filter((c): c is Caliber => !!c));
  for (const cal of cals) {
    const before = countItems(pack, cal),
      want = DEPLOY_AMMO_STACKS * CALIBERS[cal].maxStack;
    if (before < want) bring(save, cal, want - before, slots);
    const added = countItems(pack, cal) - before;
    if (added > 0) lines.push(`${added} ${CALIBERS[cal].short} rounds`);
  }
  const heals = () => MED_HEALS.reduce((n, h) => n + countItems(pack, h), 0);
  for (const h of MED_HEALS) {
    const before = countItems(pack, h);
    if (heals() < PACKED_HEALS) bring(save, h, PACKED_HEALS - heals(), slots);
    const added = countItems(pack, h) - before;
    if (added > 0) lines.push(`${added} ${itemDef(h).name}`);
  }
  return lines;
}
