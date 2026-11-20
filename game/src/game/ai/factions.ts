import { type GunDef } from "../combat/guns";
import { CALIBERS } from "../combat/calibers";
import { splitStack } from "../loot/stacks";
import { instanceId, itemType, stackCount, withCount } from "../loot/instances";
import type { Faction, Gear } from "../contracts";
import { equipDef, gearStats, wear } from "../loot/equipment";
import { armorMult } from "../combat/weapons";

export function protectFactionHit(gear: Gear, rawDamage: number, head: boolean) {
  const stats = gearStats(gear),
    armor = head ? stats.headArmor : stats.bodyArmor;
  if (armor > 0)
    for (const slot of head ? (["head", "face"] as const) : (["body"] as const)) {
      const inst = gear[slot],
        def = equipDef(inst);
      if (inst && def && (head ? (def.headArmor ?? 0) : (def.bodyArmor ?? 0)) > 0) gear[slot] = wear(inst, rawDamage);
    }
  return Math.max(1, Math.round(rawDamage * armorMult(armor)));
}

export function factionGear(faction: Faction, member: number, gear: Gear): Gear {
  if (faction === "hired") return { ...gear, head: "guard_helmet", body: "guard_plate" };
  if (faction === "pirate")
    return {
      ...gear,
      head: member % 2 ? "pirate_bandana" : "tricorn",
      face: "eyepatch",
      body: "pirate_coat",
      ears: null,
    };
  return gear;
}
export type AIPreset = {
  hp: number;
  damage: number;
  scatter: number;
  reaction: number;
  shotDelay: number;
  sight: number;
  angle: number;
  hearing: number;
  memory: number;
  burst: number;
  pause: number;
  speed: number;
  reloadScale: number;
};
export const AI_PRESETS: Record<Faction, AIPreset> = {
  wild: {
    hp: 48,
    damage: 0.8,
    scatter: 0.65,
    reaction: 0.475,
    shotDelay: 0.35,
    sight: 15,
    angle: 100,
    hearing: 1,
    memory: 5,
    burst: 3,
    pause: 1.4,
    speed: 2.8,
    reloadScale: 1.35,
  },
  hired: {
    hp: 150,
    damage: 1.275,
    scatter: 0.35,
    reaction: 0.2,
    shotDelay: 0.2,
    sight: 18,
    angle: 100,
    hearing: 1.1,
    memory: 8,
    burst: 3,
    pause: 0.9,
    speed: 3.2,
    reloadScale: 1,
  },
  pirate: {
    hp: 80,
    damage: 1,
    scatter: 0.6,
    reaction: 0.475,
    shotDelay: 0.35,
    sight: 15,
    angle: 120,
    hearing: 1,
    memory: 5,
    burst: 1,
    pause: 1.2,
    speed: 3,
    reloadScale: 1,
  },
};
export const WILD_GUNS = ["pocket_change", "kingpin45", "peel_sprayer"] as const;
export function armedChance(group: string) {
  if (["checkpoint", "coast"].includes(group)) return 0.08;
  if (group === "plantation") return 0.42;
  return 0.18;
}
export function rollRaidVisitors(rng: () => number) {
  const pirateAt = rng() < 0.55 ? 110 + rng() * 100 : null;
  return { pirateAt, pirates: 3 + Math.floor(rng() * 2), alien: rng() < 0.08 };
}
export const factionHostile = (left: Faction, right: Faction) => (left === "pirate") !== (right === "pirate");
export function shotYaws(gun: GunDef, preset: AIPreset, yaw: number, running: boolean, rng: () => number) {
  const scatter = (gun.h.rest * preset.scatter * (running ? 4 : 1) * Math.PI) / 180;
  return Array.from({ length: gun.pellets }, () => yaw + (rng() - 0.5) * scatter);
}
export function enemyRounds(carry: readonly string[], gun: GunDef) {
  return carry
    .filter((inst) => itemType(inst) === gun.caliber)
    .reduce((sum, inst) => sum + stackCount(inst, CALIBERS[gun.caliber].stack), 0);
}
export function spendEnemyRound(carry: string[], gun: GunDef): string | null {
  const index = carry.findIndex((inst) => itemType(inst) === gun.caliber);
  if (index < 0) return null;
  const inst = carry[index],
    count = stackCount(inst, CALIBERS[gun.caliber].stack);
  if (!instanceId(inst)) {
    if (count > 1) {
      carry[index] = withCount(inst, count - 1);
      return null;
    }
    carry.splice(index, 1);
    return inst;
  }
  const [spent, rest] = splitStack(inst, 1);
  if (rest) carry[index] = rest;
  else carry.splice(index, 1);
  return spent;
}
