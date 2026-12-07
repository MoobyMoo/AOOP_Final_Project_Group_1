// What items exist: every item's name, icon, quality, value, weight and stack (ITEMS, built from the base rows, the
// guns, the story items and the lockboxes), itemDef() for an instance, and what counts as a useful find. Loot odds
// and rolls are loot/tables.ts. Split from loot/tables.ts (code-health C), which also ends the tables/containers
// import cycle.
import type { ItemDef, RaidLootCtx } from "../contracts";
import { EQUIP, parseInst, saleValue } from "./equipment";
import { ATTACHMENT_ITEMS } from "./attachments";
import { GUNS, type GunClass } from "../combat/guns";
import { CALIBERS } from "../combat/calibers";
import { STORY_ITEMS } from "./storyitems";
import { PET_FOOD_ITEMS } from "./pet-food-data";
import { LOCKBOX_ITEMS } from "./lockbox-items";
import { ITEM_STACK_LIMITS } from "./stack-data";
import { itemType, stackCount } from "./instances";

const GUN_ICON: Record<GunClass, string> = {
  pistol: "🔫",
  smg: "🔫",
  rifle: "🔫",
  shotgun: "🔫",
  sniper: "🔭",
  lmg: "🔫",
};
/** guns as items (combat/guns.ts): kind "gun", tier, value, kg. "kingpin" is the bound Kingpin's instance type */
const GUN_ITEMS: Record<string, ItemDef> = Object.fromEntries([
  ...Object.values(GUNS).map((g) => [
    g.id,
    {
      id: g.id,
      name: g.name,
      icon: GUN_ICON[g.cls],
      rarity: g.tier,
      value: g.value,
      maxStack: 1,
      kind: "gun" as const,
      weight: g.weight,
    },
  ]),
  [
    "kingpin",
    {
      id: "kingpin",
      name: GUNS.kingpin45.name,
      icon: "🔫",
      rarity: GUNS.kingpin45.tier,
      value: 0,
      maxStack: 1,
      kind: "gun" as const,
      weight: GUNS.kingpin45.weight,
    },
  ],
]);
const BASE_ITEMS: Record<string, Omit<ItemDef, "maxStack">> = {
  ...PET_FOOD_ITEMS,
  banana: { id: "banana", name: "Banana Bunch", icon: "🍌", rarity: "common", value: 9, kind: "sell", weight: 1.2 },
  coconut: { id: "coconut", name: "Coconut", icon: "🥥", rarity: "common", value: 12, kind: "sell", weight: 1.5 },
  vine_rope: { id: "vine_rope", name: "Vine Rope", icon: "🪢", rarity: "common", value: 16, kind: "sell", weight: 0.8 },
  golden_banana: {
    id: "golden_banana",
    name: "Golden Banana",
    icon: "🌟",
    rarity: "epic",
    value: 96,
    kind: "sell",
    weight: 0.6,
  },
  honey_pot: {
    id: "honey_pot",
    name: "Honey Pot",
    icon: "🍯",
    rarity: "uncommon",
    value: 27,
    kind: "sell",
    weight: 1.4,
  },
  old_gear: { id: "old_gear", name: "Old Gear", icon: "⚙️", rarity: "uncommon", value: 23, kind: "sell", weight: 1.8 },
  sunset_mango: {
    id: "sunset_mango",
    name: "Sunset Mango",
    icon: "🥭",
    rarity: "rare",
    value: 39,
    kind: "sell",
    weight: 0.6,
  },
  brass_compass: {
    id: "brass_compass",
    name: "Brass Compass",
    icon: "🧭",
    rarity: "rare",
    value: 53,
    kind: "sell",
    weight: 0.4,
  },
  banana_idol: {
    id: "banana_idol",
    name: "Banana Idol",
    icon: "🗿",
    rarity: "epic",
    value: 145,
    kind: "sell",
    weight: 3.0,
  },
  smoothie: {
    id: "smoothie",
    name: "Banana Smoothie",
    icon: "🧃",
    rarity: "uncommon",
    value: 18,
    kind: "heal",
    weight: 0.5,
  },
  bandage: {
    id: "bandage",
    name: "Banana-Leaf Bandage",
    icon: "🩹",
    rarity: "common",
    value: 6,
    kind: "heal",
    weight: 0.2,
  },
  firstaid: {
    id: "firstaid",
    name: "Jungle First-Aid Kit",
    icon: "🧰",
    rarity: "rare",
    value: 30,
    kind: "heal",
    weight: 0.9,
  },
  boomerang: {
    id: "boomerang",
    name: "Banana Boomerang",
    icon: "🪃",
    rarity: "uncommon",
    value: 20,
    kind: "sell",
    weight: 0.7,
  },
  // ammunition, one type per caliber (combat/guns.ts CALIBERS; Duckov matches caliber strings on reload)
  ...Object.fromEntries(
    Object.entries(CALIBERS).map(([id, c]) => [
      id,
      {
        id,
        name: c.name,
        icon: c.icon,
        rarity: "common" as const,
        value: 0,
        kind: "ammo" as const,
        weight: 0,
        stack: c.stack,
      },
    ]),
  ),
  vine_key: { id: "vine_key", name: "Vine Key", icon: "🗝️", rarity: "rare", value: 0, kind: "key", weight: 0.1 },
  radio_key: {
    id: "radio_key",
    name: "Radio Shack Key",
    icon: "🗝️",
    rarity: "rare",
    value: 0,
    kind: "key",
    weight: 0.1,
  },
  spring: { id: "spring", name: "Spring", icon: "🌀", rarity: "common", value: 11, kind: "part", weight: 0.5 },
  factory_parts: {
    id: "factory_parts",
    name: "Prototype Factory Parts",
    icon: "⚙️",
    rarity: "rare",
    value: 85,
    kind: "part",
    weight: 0.8,
  },
  cutlass: {
    id: "cutlass",
    name: "Rum Runner Cutlass",
    icon: "⚔️",
    rarity: "uncommon",
    value: 38,
    kind: "sell",
    weight: 1.1,
  },
  plantation_seal: {
    id: "plantation_seal",
    name: "Plantation Workshop Seal",
    icon: "🔩",
    rarity: "rare",
    value: 0,
    kind: "key",
    weight: 0.2,
  },
  // G1.5 population pass: animal drops and the small containers' junk and cash
  meat: { id: "meat", name: "Boar Meat", icon: "🍖", rarity: "common", value: 14, kind: "sell", weight: 1.0 },
  hide: { id: "hide", name: "Animal Hide", icon: "🟫", rarity: "uncommon", value: 22, kind: "part", weight: 1.2 },
  scrap_tin: { id: "scrap_tin", name: "Scrap Tin", icon: "🥫", rarity: "common", value: 4, kind: "part", weight: 0.3 },
  banana_notes: {
    id: "banana_notes",
    name: "Banana Notes",
    icon: "💵",
    rarity: "uncommon",
    value: 25,
    kind: "sell",
    weight: 0.1,
  },
  plank: { id: "plank", name: "Plank", icon: "🪵", rarity: "common", value: 8, kind: "part", weight: 2.0 },
  // Progression v0.2 (the vault is a factory): the coupon press's inputs turn up in office and camp containers; the
  // ripening room and the scrap press make the other two (home/factory.ts). Values feed npm run sim's factory gate.
  paper: { id: "paper", name: "Office Paper", icon: "📄", rarity: "common", value: 3, kind: "part", weight: 0.2 },
  ink: { id: "ink", name: "Ink Cartridge", icon: "🖋️", rarity: "fine", value: 8, kind: "part", weight: 0.3 },
  premium_bunch: {
    id: "premium_bunch",
    name: "Premium Bunch",
    icon: "🍌",
    rarity: "fine",
    value: 26,
    kind: "sell",
    weight: 1.0,
  },
  machine_parts: {
    id: "machine_parts",
    name: "Machined Parts",
    icon: "🔧",
    rarity: "uncommon",
    value: 40,
    kind: "part",
    weight: 0.8,
  },
  // sealed lockboxes (loot/lockbox.ts): raid-only finds, never sold; the Fence opens them for a fee
  ...LOCKBOX_ITEMS,
  ...STORY_ITEMS, // lore notes, quest items, the Keeper carving (loot/storyitems.ts)
  ...ATTACHMENT_ITEMS, // gun attachments (loot/attachments.ts; att_mag_ext is the old extended_mag)
  ...GUN_ITEMS,
  oar: { id: "oar", name: "Cove boat oar", icon: "🪵", rarity: "common", value: 8, kind: "part", weight: 1.5 },
  ...Object.fromEntries(
    Object.values(EQUIP).map((def) => [
      def.id,
      {
        id: def.id,
        name: def.name,
        icon: { head: "🎩", face: "🕶️", body: "🦺", back: "🎒", ears: "🎧" }[def.slot],
        rarity: def.rarity,
        value: def.value,
        weight: def.weight,
        kind: "wear" as const,
      },
    ]),
  ),
};
export const ITEMS: Record<string, ItemDef> = Object.fromEntries(
  Object.entries(BASE_ITEMS).map(([id, definition]) => [
    id,
    { ...definition, maxStack: CALIBERS[id as keyof typeof CALIBERS]?.maxStack ?? ITEM_STACK_LIMITS[id] ?? 1 },
  ]),
);
export function itemDef(inst: string): ItemDef {
  const parsed = parseInst(inst);
  if (parsed) return { ...ITEMS[parsed.id], id: inst, value: saleValue(inst) };
  const definition = ITEMS[itemType(inst)];
  if (!Object.hasOwn(ITEMS, itemType(inst)))
    return { id: inst, name: inst, icon: "❔", rarity: "common", value: 0, kind: "sell", weight: 0, maxStack: 1 };
  const count = stackCount(inst, definition.kind === "ammo" ? (definition.stack ?? 8) : 1);
  return {
    ...definition,
    value: definition.value * count,
    weight: (definition.kind === "ammo" ? 0.02 : (definition.weight ?? 0)) * count,
    ...(definition.kind === "ammo" ? { stack: count } : {}),
  };
}
/** loot-table ids -> short icon / GLB asset names shared by ui/itemicon.ts and loot/ground.ts */
export const ITEM_ASSET_ALIAS: Record<string, string> = {
  banana: "bunch",
  vine_rope: "rope",
  golden_banana: "golden",
  honey_pot: "honey",
  old_gear: "gear",
  sunset_mango: "mango",
  brass_compass: "compass",
  banana_idol: "idol",
  vine_key: "key",
  ammo45: "ammo",
  factory_parts: "machine_parts",
  note_bottle_80: "bottle_note",
  note_bottle_81: "bottle_note",
  note_bottle_82: "bottle_note",
  note_alien_voucher: "voucher",
};
/** a sell item counts as a useful find from this value up (a Sunset Mango's worth) */
const USEFUL_SELL_VALUE = 39;
export function isUseful(id: string, ctx: Pick<RaidLootCtx, "orderNeeds">): boolean {
  const item = itemDef(id);
  const worth = item?.kind === "sell" && item.value >= USEFUL_SELL_VALUE;
  return Boolean(item && (item.kind !== "sell" || worth || ctx.orderNeeds.includes(itemType(id))));
}
