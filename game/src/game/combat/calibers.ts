// The ammo calibers: every fact about a round type lives here, and guns, loot stacks, saves, the vault and the
// tools read it (research/code-health/AUDIT.md section 6, "one rule, one place"). Data only, no imports. The
// short label under an item cell is with every other item's, in loot/shortnames.ts (textcheck budgets it there).
// Duckov: a bullet tag plus a matching Caliber string, and a reload draws only the selected matching type
// (POLISH_FINDINGS 12). One ammo type per caliber here.
// Stacks (SYSTEMS_PORT L03 and STACKING_PORT.md) are compact port limits, not literal Duckov capacities: `stack` is
// the rounds in one found stack (it keeps the pre-stacking round economy), `maxStack` what one slot holds.

export type Caliber = "ammo45" | "ammo_rifle" | "ammo_shell" | "ammo_sniper" | "ammo_plasma";
export type CaliberDef = {
  /** the item name */
  name: string;
  /** the caliber column on a gun's card, and the "+8 .45 rounds" pickup text */
  short: string;
  icon: string;
  /** rounds in one found stack */
  stack: number;
  /** rounds one inventory slot holds */
  maxStack: number;
};

export const CALIBERS: Record<Caliber, CaliberDef> = {
  ammo45: { name: ".45 Rounds", short: ".45", icon: "🔸", stack: 8, maxStack: 40 },
  ammo_rifle: { name: "Rifle Rounds", short: "RIFLE", icon: "🔶", stack: 15, maxStack: 40 },
  ammo_shell: { name: "Shotgun Shells", short: "SHELL", icon: "🟥", stack: 6, maxStack: 20 },
  ammo_sniper: { name: "Sniper Rounds", short: "SNIPER", icon: "🔷", stack: 5, maxStack: 20 },
  ammo_plasma: { name: "Plasma Cells", short: "PLASMA", icon: "🔋", stack: 6, maxStack: 20 },
};
export const CALIBER_IDS = Object.keys(CALIBERS) as Caliber[];
export const isCaliber = (id: string): id is Caliber => Object.hasOwn(CALIBERS, id);
export type Rounds = Record<Caliber, number>;
export const noRounds = (): Rounds => Object.fromEntries(CALIBER_IDS.map((id) => [id, 0])) as Rounds;

/** rounds come along from the stash when you deploy: up to this many full stacks of each gun's caliber, while the
 *  home pack holds fewer (core/raid.ts; as heals do), so a player who never packs isn't sent out dry. Ours: Duckov has
 *  you pack them yourself */
export const DEPLOY_AMMO_STACKS = 2;
/** the vault's ammo machine sells .45 in bundles of this many rounds, at LOOT_PRICES.ammo8 (loot/tables.ts) */
export const AMMO_BUNDLE = { caliber: "ammo45", rounds: 8 } as const satisfies { caliber: Caliber; rounds: number };
