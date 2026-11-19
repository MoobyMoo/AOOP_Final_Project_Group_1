import type { EquipDef, Gear, WearSlot } from "../contracts";

/** Duckov sources and demo adaptations: research/duckov-re/GEAR_PORT.md [D1–D4]. */
export const PACK_CAPACITY = { baseSlots: 10, slotsPerUpgrade: 2 } as const;

export const EQUIP: Record<string, EquipDef> = {
  suit: {
    id: "suit", slot: "body", name: "Businessman's Suit", rarity: "common", value: 0, weight: 0, bodyArmor: 0,
    bound: true,
  },
  bowler: {
    id: "bowler", slot: "head", name: "Bowler Hat", rarity: "common", value: 0, weight: 0, headArmor: 0,
    bound: true,
  },
  shades: {
    id: "shades", slot: "face", name: "Shades", rarity: "common", value: 0, weight: 0, headArmor: 0.2, dur: 100,
    perk: {"crit":0.03}, bound: true,
  },
  satchel: {
    id: "satchel", slot: "back", name: "Satchel", rarity: "common", value: 0, weight: 0, packSlots: 0,
    bound: true,
  },
  cap: {
    id: "cap", slot: "head", name: "Cap", rarity: "common", value: 15, weight: 0.2,
  },
  beanie: {
    id: "beanie", slot: "head", name: "Beanie", rarity: "common", value: 12, weight: 0.2,
  },
  fedora: {
    id: "fedora", slot: "head", name: "Fedora", rarity: "fine", value: 40, weight: 0.3, headArmor: 0.5, dur: 100,
    perk: {"notice":0.92},
  },
  tophat: {
    id: "tophat", slot: "head", name: "Top Hat", rarity: "fine", value: 120, weight: 0.4, headArmor: 0.5,
    dur: 100,
  },
  pot_helmet: {
    id: "pot_helmet", slot: "head", name: "Cooking Pot", rarity: "uncommon", value: 25, weight: 0.9,
    headArmor: 1, dur: 100,
  },
  hardhat: {
    id: "hardhat", slot: "head", name: "Hard Hat", rarity: "uncommon", value: 60, weight: 0.6, headArmor: 1.5,
    dur: 100,
  },
  pith: {
    id: "pith", slot: "head", name: "Pith Helmet", rarity: "uncommon", value: 80, weight: 0.5, headArmor: 1.5,
    dur: 100,
  },
  coconut_helmet: {
    id: "coconut_helmet", slot: "head", name: "Coconut Helmet", rarity: "rare", value: 90, weight: 0.8,
    headArmor: 2, dur: 100,
  },
  guard_helmet: {
    id: "guard_helmet", slot: "head", name: "Foreman's Guard Helmet", rarity: "uncommon", value: 70, weight: 0.9,
    headArmor: 1.5, dur: 100,
  },
  guard_plate: {
    id: "guard_plate", slot: "body", name: "Foreman's Guard Plate", rarity: "uncommon", value: 120, weight: 3.2,
    bodyArmor: 2, dur: 100, perk: {"speed":0.97},
  },
  warden_helmet: {
    id: "warden_helmet", slot: "head", name: "Warden's Riot Helmet", rarity: "rare", value: 260, weight: 1.66,
    headArmor: 4, dur: 100, perk: {"speed":0.97},
  },
  crown: {
    id: "crown", slot: "head", name: "Crown", rarity: "epic", value: 400, weight: 0.8, headArmor: 1, dur: 100,
  },
  aviators: {
    id: "aviators", slot: "face", name: "Aviators", rarity: "fine", value: 70, weight: 0.2, perk: {"aim":2},
  },
  monocle: {
    id: "monocle", slot: "face", name: "Monocle", rarity: "uncommon", value: 90, weight: 0.1,
    perk: {"search":0.75},
  },
  eyepatch: {
    id: "eyepatch", slot: "face", name: "Eyepatch", rarity: "fine", value: 45, weight: 0.1,
    perk: {"critDmg":0.15},
  },
  goggles: {
    id: "goggles", slot: "face", name: "Ski Goggles", rarity: "common", value: 40, weight: 0.3, headArmor: 0.3,
    dur: 100,
  },
  heartglasses: {
    id: "heartglasses", slot: "face", name: "Heart Glasses", rarity: "uncommon", value: 110, weight: 0.2,
    perk: {"heal":1.2},
  },
  banditmask: {
    id: "banditmask", slot: "face", name: "Bandit Mask", rarity: "fine", value: 50, weight: 0.2, headArmor: 0.2,
    dur: 100, perk: {"notice":0.8},
  },
  snorkel: {
    id: "snorkel", slot: "face", name: "Snorkel Mask", rarity: "common", value: 35, weight: 0.4, headArmor: 0.5,
    dur: 100,
  },
  leaf_vest: {
    id: "leaf_vest", slot: "body", name: "Banana-Leaf Vest", rarity: "fine", value: 50, weight: 1.5,
    bodyArmor: 1, dur: 100, packSlots: 1,
  },
  life_jacket: {
    id: "life_jacket", slot: "body", name: "Ferry Life Jacket", rarity: "fine", value: 80, weight: 1.8,
    bodyArmor: 1, dur: 100, packSlots: 2,
  },
  peel_jacket: {
    id: "peel_jacket", slot: "body", name: "Peel Gang Padded Jacket", rarity: "uncommon", value: 110,
    weight: 2.2, bodyArmor: 1.5, dur: 100, packSlots: 1,
  },
  bamboo_plate: {
    id: "bamboo_plate", slot: "body", name: "Bamboo Plate Vest", rarity: "uncommon", value: 140, weight: 3,
    bodyArmor: 2, dur: 100,
  },
  coconut_cuirass: {
    id: "coconut_cuirass", slot: "body", name: "Coconut Cuirass", rarity: "rare", value: 240, weight: 5,
    bodyArmor: 3, dur: 100, perk: {"speed":0.95},
  },
  warden_vest: {
    id: "warden_vest", slot: "body", name: "Warden's Kevlar", rarity: "epic", value: 520, weight: 5.88,
    bodyArmor: 5, dur: 100,
  },
  sack: {
    id: "sack", slot: "back", name: "Loot Sack", rarity: "common", value: 20, weight: 0.45, packSlots: 5,
    maxWeight: 5,
  },
  bigpack: {
    id: "bigpack", slot: "back", name: "Big Backpack", rarity: "fine", value: 90, weight: 1.08, packSlots: 10,
    maxWeight: 10,
  },
  cratepack: {
    id: "cratepack", slot: "back", name: "Banana Crate Pack", rarity: "rare", value: 200, weight: 2.21,
    packSlots: 17, maxWeight: 22, perk: {"speed":0.97},
  },
  walkman: {
    id: "walkman", slot: "ears", name: "Walkman Headphones", rarity: "uncommon", value: 150, weight: 0.3,
    perk: {"hearing":18},
  },
  radio_headset: {
    id: "radio_headset", slot: "ears", name: "Radio Headset", rarity: "rare", value: 380, weight: 0.4,
    perk: {"hearing":28},
  },
  tricorn: {
    id: "tricorn", slot: "head", name: "Rum Runner's Tricorn", rarity: "fine", value: 110, weight: 0.4,
    headArmor: 0.5, dur: 100,
  },
  pirate_bandana: {
    id: "pirate_bandana", slot: "head", name: "Rum Runner's Bandana", rarity: "common", value: 18, weight: 0.1,
  },
  pirate_coat: {
    id: "pirate_coat", slot: "body", name: "Rum Runner's Coat", rarity: "uncommon", value: 150, weight: 3,
    bodyArmor: 2, dur: 100, packSlots: 1,
  },
};
export const SLOTS: readonly WearSlot[] = ["head", "face", "body", "back", "ears"];
export const BOUND_KIT: Gear = { head: "bowler", face: "shades", body: "suit", back: "satchel", ears: null };
export const EQUIP_TIME = 1;
export const EQUIP_MOVE = 0.55;
export const ENEMY_CRIT = { chance: 0.12, damage: 1.5 };
