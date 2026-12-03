// A player's pack by cell (loot/cells.ts): which cell each item sits in, the cheek pouch (the first pouchSlots cells,
// kept on a bonk-out), and the explicit Sort. In a raid the pack is the player's own list (Player.pack); in the vault
// it is the home pack you organise and take out next raid (SaveV1.pack). Either way Player.cells holds the positions.
import { G, type Player } from "../core/state";
import { reconcile, sortInto } from "./cells";
import { itemDef } from "./items";
import { mergeStacks, unitKeys } from "./stacks";
import { isLargeCargo } from "./large-cargo";

/** the pack these cells lay out: the raid pack, or the home pack in the vault */
export function packList(hero: Player): string[] {
  return G.scene === "bunker" ? (G.save.pack ??= []) : hero.pack;
}
const sigs = new WeakMap<Player, string>();
/** the pack's cells, brought up to date with what it holds now (cheap when nothing changed) */
export function packCells(hero: Player): (string | null)[] {
  const list = packList(hero),
    sig = `${hero.packSlots}|${list.join(",")}`;
  if (sigs.get(hero) !== sig) {
    hero.cells = reconcile(hero.cells, list, hero.packSlots);
    sigs.set(hero, sig);
  }
  return hero.cells;
}
/** the item in pack cell i, or null */
export const packAt = (hero: Player, i: number) => packCells(hero)[i] ?? null;
/** what sits in the cheek pouch cells (the lock icons on the first cells): what a bonk-out keeps */
function pouchItems(hero: Player): string[] {
  return packCells(hero)
    .slice(0, hero.pouchSlots)
    .filter((inst): inst is string => !!inst && !isLargeCargo(inst));
}
/** the pack's list in the order a bonk-out settles it: the pouch cells' items first (core/settlement.ts keeps the
 *  first n), then the rest */
export function pouchFirst(hero: Player): { pack: string[]; kept: number } {
  const pouch = pouchItems(hero),
    rest = packList(hero).filter((inst) => !pouch.includes(inst));
  return { pack: [...pouch, ...rest], kept: pouch.length };
}
/** what a pickup ranks by: keys first, then value */
export const worth = (id: string) => {
  const d = itemDef(id);
  return d.kind === "key" ? 999 : d.value;
};
/** Sort (an explicit press, or the test bot after a pickup): merge stacks and order by worth into the unlocked cells,
 *  the locked cells keep theirs (Duckov Inventory.Sort, I/Inventory.cs:201-270) */
export function sortPack(hero: Player) {
  const cells = packCells(hero),
    list = packList(hero),
    held = new Set([...hero.locked].map((i) => cells[i]).filter((inst): inst is string => !!inst));
  const using = hero.useItem ? new Set(unitKeys([hero.useItem.id])) : null;
  const sorted = mergeStacks(list.filter((inst) => !held.has(inst))).sort((a, b) => worth(b) - worth(a));
  hero.cells = sortInto(cells, sorted, hero.packSlots, hero.locked);
  const next = hero.cells.filter((inst): inst is string => !!inst);
  if (G.scene === "bunker") G.save.pack = next;
  else hero.pack = next;
  if (hero.useItem && using)
    hero.useItem.id = next.find((inst) => unitKeys([inst]).some((unit) => using.has(unit))) ?? hero.useItem.id;
}
