import type { CrateTier, EnemyStyle, RaidLootCtx } from "../contracts";
import type { CrateSocket } from "../world/layout";
import { EQUIP, enemyGear } from "./equipment";
import { rollContainer, type ContainerType } from "./containers";
import { CALIBERS } from "../combat/calibers";
import { tierQuality } from "./tiers";

export type LootContext = RaidLootCtx & {
  fixed?: CrateSocket["fixed"] | "radio" | "radio_shack";
  ownsExtendedMag?: boolean;
  carried?: string[];
  enemySeed?: number;
  containerType?: ContainerType;
};
import { ITEMS, isUseful, itemDef } from "./items";
const EQUIPMENT_CHANCE: Record<CrateTier, number> = { wood: 0.02, green: 0.1, gold: 0.28 };

export const PRICES = {
  upgrades: { mag: [160], pack: [260], heart: [340] },
  ammo8: 24,
  smoothie: 36,
  bandage: 12,
};

type CrateTable = { empty: number; extra: number; items: Record<string, number> };
export const CRATE_TABLES: Record<CrateTier, CrateTable> = {
  wood: {
    empty: 0.12,
    extra: 0.25,
    items: {
      banana: 0.2,
      coconut: 0.17,
      vine_rope: 0.14,
      plank: 0.11,
      spring: 0.08,
      old_gear: 0.05,
      honey_pot: 0.03,
      smoothie: 0.02,
      bandage: 0.05,
      ammo45: 0.15,
    },
  },
  green: {
    empty: 0.04,
    extra: 0.55,
    items: {
      banana: 0.04,
      coconut: 0.07,
      vine_rope: 0.1,
      spring: 0.08,
      old_gear: 0.14,
      honey_pot: 0.15,
      sunset_mango: 0.12,
      brass_compass: 0.07,
      smoothie: 0.04,
      bandage: 0.04,
      firstaid: 0.01,
      ammo45: 0.12,
      golden_banana: 0.02,
    },
  },
  gold: {
    empty: 0,
    extra: 1,
    items: {
      old_gear: 0.05,
      honey_pot: 0.08,
      sunset_mango: 0.22,
      brass_compass: 0.29,
      golden_banana: 0.2,
      banana_idol: 0.04,
      smoothie: 0.04,
      firstaid: 0.03,
      ammo45: 0.05,
    },
  },
};
const SLEEPER_POOL = { sunset_mango: 0.1, brass_compass: 0.17, golden_banana: 0.42, banana_idol: 0.28, smoothie: 0.03 };

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function draw(pool: Record<string, number>, ctx: RaidLootCtx, rng: () => number): string {
  const entries = Object.entries(pool).sort(([left], [right]) => left.localeCompare(right));
  const weight = (id: string, probability: number) => probability * (ctx.orderNeeds.includes(id) ? 1.2 : 1);
  let remaining = rng() * entries.reduce((sum, [id, probability]) => sum + weight(id, probability), 0);
  for (const [id, probability] of entries) {
    remaining -= weight(id, probability);
    if (remaining < 0) return id;
  }
  return entries[entries.length - 1][0];
}

function randomContents(
  tier: CrateTier,
  ctx: RaidLootCtx,
  rng: () => number,
  epic = false,
  equipment = true,
): string[] {
  const table = CRATE_TABLES[tier];
  if (rng() < table.empty && ctx.emptyStreak === 0) return [];
  const pool = epic ? SLEEPER_POOL : table.items;
  const found = [draw(pool, ctx, rng)];
  if (rng() < table.extra) found.push(draw(pool, ctx, rng));
  if (equipment && rng() < EQUIPMENT_CHANCE[tier]) {
    // by tier quality (loot/tiers.ts): wood crates hold up to q2, green up to q3, gold anything; better tiers rarer
    const cap = tier === "wood" ? 2 : tier === "green" ? 3 : 6;
    const equipment = Object.fromEntries(
      Object.values(EQUIP)
        .filter((def) => !def.bound && tierQuality(def.rarity) <= cap)
        .map((def) => [def.id, [6, 6, 4.5, 3, 1, 0.2, 0.1][tierQuality(def.rarity)]]),
    );
    const id = draw(equipment, ctx, rng);
    found[0] = EQUIP[id].dur ? `${id}#${65 + Math.floor(rng() * 36)}` : id;
  }
  return found;
}

function record(found: string[], ctx: LootContext): string[] {
  return found.map((id) => {
    if (id === "ammo45") {
      ctx.ammoFound += ITEMS.ammo45.stack!;
    }
    if (isUseful(id, ctx)) ctx.usefulFound++;
    return id;
  });
}

export function rollCrate(tier: CrateTier, ctx: LootContext, rng: () => number): string[] {
  if (ctx.containerType && !ctx.fixed) return rollContainer(ctx.containerType, rng, ctx);
  const special = ctx.fixed === "key" || ctx.fixed === "vault" || ctx.fixed === "sleeper";
  const found = randomContents(special ? "gold" : tier, ctx, rng, ctx.fixed === "sleeper");
  if (ctx.fixed === "key") found.unshift("vine_key");
  if (ctx.fixed === "vault") found.unshift(rng() < 0.5 ? "warden_vest" : "warden_helmet");
  if (ctx.fixed === "radio" || ctx.fixed === "radio_shack") found.unshift("radio_headset");
  if (ctx.fixed === "vault" && !ctx.ownsExtendedMag) {
    found.unshift("att_mag_ext");
    ctx.ownsExtendedMag = true;
  }
  if (ctx.usefulFound === 0 && !found.some((id) => isUseful(id, ctx))) found.push("smoothie");
  // every third crate makes sure a stack of .45 has turned up
  const owed = Math.floor((ctx.cratesOpened + 1) / 3) * CALIBERS.ammo45.stack;
  if (ctx.ammoFound < owed && !found.includes("ammo45")) found.push("ammo45");
  const result = record(found, ctx);
  ctx.cratesOpened++;
  ctx.emptyStreak = result.length ? 0 : ctx.emptyStreak + 1;
  return result;
}

export function rollEnemyDrop(kind: EnemyStyle["kind"], ctx: LootContext, rng: () => number): string[] {
  let found: string[];
  switch (kind) {
    case "wild":
      found = rng() < 0.35 ? ["banana"] : [];
      if (rng() < 0.3) found.push("ammo45");
      break;
    case "bandit":
      found = ctx.carried
        ? ctx.carried.filter((id) => itemDef(id).kind === "sell")
        : [draw({ banana: 0.25, coconut: 0.2, vine_rope: 0.3, old_gear: 0.25 }, ctx, rng)];
      if (rng() < 0.35) found.push("ammo45");
      break;
    case "brute":
      found = randomContents("green", ctx, rng, false, false);
      break;
    case "sleeper":
      found = ["banana_idol", ...randomContents("gold", ctx, rng, false, false)];
      break;
  }
  found.push(...Object.values(enemyGear(ctx.enemySeed ?? 0, kind)).filter((inst): inst is string => inst !== null));
  return record(found, ctx);
}
