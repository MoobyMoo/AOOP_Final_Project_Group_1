import type { EnemyStyle, Gear } from "../contracts";
import { createSearch, type SearchSession } from "./search";
import { isUseful } from "./tables";
import { own } from "./instances";
import { insertStack, quantity, stackLimit } from "./stacks";
import { gunOf } from "../combat/guns";
import { CALIBERS } from "../combat/calibers";

export type LootEnemy = { kind: EnemyStyle["kind"]; down: boolean; gear?: Gear; carry: string[]; stolen: string[] };
const bodies = new WeakMap<LootEnemy, SearchSession>();
const seeded = new WeakSet<LootEnemy>();
export function seedEnemyInventory(
  enemy: LootEnemy,
  rng: () => number,
  options: { weapon?: string; ammo?: { item: string; stacks: number }; pockets?: readonly string[] } = {},
) {
  if (seeded.has(enemy)) return;
  seeded.add(enemy);
  const weapon = options.weapon ?? (enemy.kind === "wild" ? "boomerang" : undefined);
  if (weapon) enemy.carry.push(weapon);
  const gun = gunOf(weapon);
  if (options.ammo)
    for (let index = 0; index < Math.min(2, Math.max(0, Math.floor(options.ammo.stacks))); index++)
      enemy.carry.push(gun ? gun.caliber : options.ammo.item);
  else if (gun) enemy.carry.push(`${gun.caliber}~${gun.mag + CALIBERS[gun.caliber].stack}`);
  if (options.pockets) enemy.carry.push(...options.pockets);
  else if (rng() < 0.65) {
    const pool = ["banana", "coconut", "vine_rope", "old_gear"];
    enemy.carry.push(pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]);
  }
  if (enemy.kind === "sleeper") enemy.carry.push("banana_idol");
  if (
    !options.pockets &&
    ![...Object.values(enemy.gear ?? {}), ...enemy.carry, ...enemy.stolen].some(
      (item) => item && isUseful(item, { orderNeeds: [] }),
    )
  )
    enemy.carry.push("bandage");
  enemy.carry = enemy.carry.flatMap((inst) => {
    const owned = own(inst);
    if (quantity(owned) <= stackLimit(owned)) return [owned];
    const stacks: string[] = [];
    insertStack(stacks, owned);
    return stacks;
  });
  enemy.stolen = enemy.stolen.map(own);
  if (enemy.gear)
    for (const slot of Object.keys(enemy.gear) as (keyof Gear)[])
      if (enemy.gear[slot]) enemy.gear[slot] = own(enemy.gear[slot]!);
}
export function bodySearch(enemy: LootEnemy): SearchSession | null {
  if (!enemy.down) return null;
  let session = bodies.get(enemy);
  if (!session) {
    const gear = enemy.gear ? Object.values(enemy.gear).filter((inst): inst is string => inst !== null) : [];
    // own() is idempotent: a spawner that forgot still settles
    session = createSearch([...gear, ...enemy.carry, ...enemy.stolen].map(own));
    bodies.set(enemy, session);
    enemy.carry.length = 0;
    enemy.stolen.length = 0;
    if (enemy.gear) for (const slot of Object.keys(enemy.gear) as (keyof Gear)[]) enemy.gear[slot] = null;
  }
  return session;
}
export function bodyContents(enemy: LootEnemy): readonly string[] {
  return (
    bodySearch(enemy)
      ?.slots.filter((slot) => !slot.taken)
      .map((slot) => slot.item) ?? []
  );
}

/** what a knocked-out body is called on the looting screen: by who it was, not by the rig it wears. Armed enemies wear
 *  the bandit rig whatever their faction (ai/enemies.ts spawnFaction), so the faction decides first: an armed wild
 *  monkey was searched as a "Peel Gang bandit" (G1.5 council packet) */
export type BodyOf = { kind: string; tag?: string; fauna?: string; armed?: { faction: string } | null };
const FACTION_BODY: Record<string, string> = { wild: "Armed wild monkey", hired: "Hired Gun", pirate: "Rum Runner" };
const KIND_BODY: Record<string, string> = {
  wild: "Wild monkey",
  bandit: "Peel Gang bandit",
  brute: "Plantation brute",
  sleeper: "The Sleeper",
};
const FAUNA_BODY: Record<string, string> = { boar: "Boar", croc: "Crocodile" };
export function bodyName(enemy: BodyOf | null | undefined): string {
  if (!enemy) return "Knocked-out monkey";
  if (enemy.tag === "plantation-foreman") return "Foreman Knucklebark";
  if (enemy.fauna) return FAUNA_BODY[enemy.fauna] ?? "Animal";
  if (enemy.armed) return FACTION_BODY[enemy.armed.faction] ?? KIND_BODY[enemy.kind] ?? "Knocked-out monkey";
  return KIND_BODY[enemy.kind] ?? "Knocked-out monkey";
}
