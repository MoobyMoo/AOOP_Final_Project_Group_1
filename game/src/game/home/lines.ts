// The factory lines' data (Progression v0.2; research/look/vault/PROGRESSION.md section 3): one batch's inputs and
// outputs, and each tier's bananas, raid materials and title. Data only: home/factory.ts runs them, core/needs.ts reads
// a running line's next batch as a reservation.
import type { Caliber } from "../combat/calibers";
import { TITLE } from "../core/networth";
import type { Mats } from "./catalog";
import type { FacilityId } from "./vault-layout";

export type LineId = Extract<FacilityId, "ripen" | "bottler" | "scrappress" | "coupon">;
export type LineDef = {
  id: LineId;
  verb: string;
  /** one batch: these leave the stash ... */
  inputs: Record<string, number>;
  /** ... and these arrive on the tray (items, cash, rounds) */
  out: Record<string, number>;
  cash?: number;
  rounds?: { caliber: Caliber; n: number };
  /** tiers 2 and 3: bananas, raid materials and the title each needs. Paid at once: no timer */
  upgrade: readonly [number, number];
  upgradeMats: readonly [Mats, Mats];
  upgradeTitle: readonly [number, number];
};
/** the lines. Margins are slim on purpose (npm run sim "Factory" holds the value-add cap): base values in, a bit
 *  more out */
export const LINES: readonly LineDef[] = [
  {
    id: "ripen",
    verb: "ripens",
    inputs: { banana: 2 },
    out: { premium_bunch: 1 },
    upgrade: [150, 300],
    upgradeMats: [
      { plank: 2, honey_pot: 1 },
      { honey_pot: 2, old_gear: 1 },
    ],
    upgradeTitle: [TITLE.associate, TITLE.manager],
  },
  {
    id: "bottler",
    verb: "bottles",
    inputs: { banana: 2, coconut: 1 },
    out: { smoothie: 2 },
    upgrade: [180, 360],
    upgradeMats: [
      { empty_bottle: 2, spring: 1 },
      { empty_bottle: 2, old_gear: 1 },
    ],
    upgradeTitle: [TITLE.associate, TITLE.manager],
  },
  {
    id: "scrappress",
    verb: "presses",
    inputs: { old_gear: 1, spring: 1, scrap_tin: 1 },
    out: { machine_parts: 1 },
    rounds: { caliber: "ammo_rifle", n: 10 },
    upgrade: [260, 520],
    upgradeMats: [
      { old_gear: 2, scrap_tin: 2 },
      { machine_parts: 2, old_gear: 2 },
    ],
    upgradeTitle: [TITLE.manager, TITLE.seniorManager],
  },
  {
    id: "coupon",
    verb: "prints",
    inputs: { paper: 3, ink: 1 },
    out: {},
    cash: 22,
    upgrade: [400, 800],
    upgradeMats: [
      { paper: 3, ink: 1 },
      { paper: 4, ink: 2 },
    ],
    upgradeTitle: [TITLE.seniorManager, TITLE.director],
  },
];
/** batches per completed raid by tier; MAX_BATCHES caps it whatever the staffing; the tray holds TRAY_RAIDS raids'
 *  worth */
export const TIER_RATE = [1, 2, 3] as const;
export const MAX_BATCHES = 4;
export const TRAY_RAIDS = 4;
