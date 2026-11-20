// Equipment UI pieces shared by the raid pack screen (Tab) and the bunker locker (G1-23). Gear is loot in five
// Duckov-style slots; the rules and numbers live in loot/equipment.ts, the actions in loot/equipment-actions.ts.
// Read-only helpers here: what a piece does, its condition and the armor / carry totals. The screens that show
// them are ui/lootview.ts (Tab, looting, the locker) and the item tag copy in ui/itemcopy.ts.
import type { Gear, WearSlot } from "../contracts";
import { G } from "../core/state";
import { PLAYER } from "../combat/weapons";
import { SLOTS, equipDef, gearStats, parseInst, repairCost } from "../loot/equipment";
import { localPlayer } from "../core/players";

export const SLOT_NAME: Record<WearSlot, string> = {
  head: "Head",
  face: "Face",
  body: "Body",
  back: "Back",
  ears: "Ears",
};
const pct = (k: number) => `${Math.round(k * 100)}%`;

/** what a piece does, as label and value rows for the item card (UI v6: no sentences, the label says what it is) */
export function gearRows(inst: string): [string, string][] {
  const d = equipDef(inst);
  if (!d) return [];
  const p = d.perk ?? {},
    out: [string, string][] = [],
    broken = d.dur !== undefined && (parseInst(inst)?.dur ?? 100) <= 0;
  const off = broken ? " (broken)" : "";
  if (d.headArmor) out.push(["Head armor", `${d.headArmor}${off}`]);
  if (d.bodyArmor) out.push(["Body armor", `${d.bodyArmor}${off}`]);
  if (d.packSlots) out.push(["Pack slots", `+${d.packSlots}`]);
  if (d.maxWeight) out.push(["Carry", `+${d.maxWeight} kg`]);
  if (p.crit) out.push(["Crit chance", `+${pct(p.crit)}`]);
  if (p.critDmg) out.push(["Crit damage", `+${pct(p.critDmg)}`]);
  if (p.aim) out.push(["Aim assist", `+${p.aim}°`]);
  if (p.notice) out.push(["Spotted", p.notice < 1 ? `${pct(1 - p.notice)} later` : `${pct(p.notice - 1)} sooner`]);
  if (p.search) out.push(["Search", `${pct(1 - p.search)} faster`]);
  if (p.heal) out.push(["Heals", `+${pct(p.heal - 1)}`]);
  if (p.hearing) out.push(["Hear steps", `${p.hearing} m`]);
  if (p.speed) out.push(["Speed", p.speed < 1 ? `−${pct(1 - p.speed)}` : `+${pct(p.speed - 1)}`]);
  return out;
}
/** durability 0..1, or null when the piece has none */
export function condition(inst: string | null | undefined): number | null {
  const d = equipDef(inst ?? undefined);
  if (!d || d.dur === undefined || !inst) return null;
  return (parseInst(inst)?.dur ?? 100) / 100;
}
/** armor and carry totals for the summary row */
function gearSummary(gear: Gear) {
  const s = gearStats(gear),
    limit = PLAYER.maxWeight + 4 * G.save.upgrades.pack + s.maxWeight;
  return { head: s.headArmor, body: s.bodyArmor, limit, hearing: s.hearing };
}
export const carryLimit = () => {
  const me = localPlayer();
  return gearSummary(me.gear).limit;
};
/** what a full repair of worn + locker gear would cost */
export function repairBill(gear: Gear, locker: string[]) {
  return [...SLOTS.map((s) => gear[s]), ...locker].reduce((a, inst) => a + (inst ? repairCost(inst) : 0), 0);
}
