// Pure leaf type definitions for save sub-structures (wallet/economy, quests, and per-participant settlement keys).
// Kept import-free so contracts.ts, core/wallet.ts, core/quests.ts, and core/participation.ts share them with zero
// circular imports.

/** per-participant settlement identity (COOP_FEASIBILITY.md §6E): distinguishes a participant's stay in a session
 *  (reconnect reuses participationId; a later re-entry gets a new one) */
export type SettlementKey = {
  sessionId: string;
  profileId: string;
  participationId: string;
};

export type EconKind =
  | "sale"
  | "gearSale"
  | "bonus"
  | "quest"
  | "achievement"
  | "challenge"
  | "accessory"
  | "pet"
  | "supply"
  | "factory" // income: counts toward net worth
  | "refund"
  | "fare"
  | "build"
  | "upgrade"
  | "repair"
  | "shop"
  | "trade"
  | "lineUpgrade"
  | "lockboxFee"
  | "wagerStake"
  | "wagerPay"
  | "gambleStake"
  | "gamblePay" // wins count their profit only
  | "run"
  | "collect"
  | "lockbox"; // item movements (n = 0)

/** one ledger line. n = signed bananas into the wallet; earned = what it added to net worth; in/out = instances that
 *  left / arrived (owned identities) */
export type EconEntry = {
  seq: number;
  k: EconKind;
  n: number;
  earned: number;
  at: number;
  raid?: string;
  in?: string[];
  out?: string[];
  note?: string;
};

/** a production line's saved state, keyed by the facility id (one of each line): tier 1..3, staffing multiplier
 *  (recruits later; 1 = unstaffed), the output tray (owned instances, cash and rounds waiting to be collected), and the
 *  raids it already ran for (a raid runs a line once) */
export type LineState = {
  tier: number;
  staff: number;
  tray: string[];
  cash: number;
  rounds: number;
  runs: string[];
  paused?: boolean;
};

/** Sal's wager: placed at his desk (nothing paid yet), riding once the pod launches (stake paid, bound to the raid) */
type Wager = { id: string; stake: number; state: "placed" | "riding"; raid?: string };
type WagerResult = { id: string; stake: number; won: boolean; paid: number; raid: string };

export type GambleResult = {
  raid: string;
  game: "coin" | "wheel";
  pick: string;
  landed: string;
  stake: number;
  won: boolean;
  payout: number;
  sold: number;
};

export type EconSave = {
  v: 1;
  lifetime: number; // bananas earned, ever (net worth)
  reviewed: number; // the highest title whose Performance Review has played
  seq: number; // next ledger sequence number
  ledger: EconEntry[]; // the most recent LEDGER_KEEP entries
  totals: Partial<Record<EconKind, number>>; // every entry ever, summed per kind (signed bananas)
  market: { serial: number; movers: Record<string, number> }; // loot/market.ts
  lines: Record<string, LineState>; // home/factory.ts
  wager: Wager | null;
  lastWager: WagerResult | null; // core/gamble.ts
  rolled: string[]; // settlement ids already rolled at Double or Nothing (once per raid)
  lastGamble: GambleResult | null;
  opened: number; // lockboxes opened
  betNet: number;
  betHigh: number; // betting's running net and its high-water mark (what betting added to net worth)
};

/** one paid job (the ledger, like Sol's raid settlements): what left, what arrived, and when */
export type QuestPayout = {
  quest: string;
  at: "home" | "raid";
  raid?: string;
  participation?: SettlementKey;
  consumed: string[];
  granted: string[];
  money: number;
  unlocks: string[];
};

export type QuestSave = {
  v: 1;
  /** the arrival intro has played */
  intro: boolean;
  active: string[];
  done: string[];
  tracked: string | null;
  tracking?: "auto" | "manual";
  /** task counters: "<quest>/<task index>" -> count (Duckov saves per-task status) */
  progress: Record<string, number>;
  /** notes read (ever) */
  notes: string[];
  /** unlocks paid by jobs (and granted by migration): dest:, stock:, fac:, secret:, flag: */
  unlocks: string[];
  /** one-shot dialogue and bark flags */
  seen: string[];
  /** settlement ids already credited to extract tasks (the last 40) */
  counted: string[];
  ledger: QuestPayout[];
  /** Uncle Barney's intro chain (the tutorial): "new" = not started (it starts when a new player arrives), "on" =
   *  running, "done" = finished, "skipped" = skipped in the settings or by a save that already had progress */
  tutorial: "new" | "on" | "done" | "skipped";
};
