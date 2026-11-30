// Who moves into the vault, when, and what they say as their station lands (research/look/vault/PROGRESSION.md
// section 2). Data only: core/quests.ts grantArrivals reads the rules, story/vault.ts plays the scene. Arrivals are
// per save (quests.unlocks "npc:<id>", quests.seen "arrive:<id>"), never global.

/** the people who move in, in arrival order (Barney was always there; the Keeper lives in the mangrove) */
export const MOVERS = ["fence", "sal", "radio"] as const;
export type Mover = (typeof MOVERS)[number];

/** what makes an arrival due: a first extraction, the end of Barney's chain, or a handed-in job */
export type ArrivalRule = { t: "extracts"; n: number } | { t: "tutorialOver" } | { t: "quest"; id: string };

export type ArrivalDef = {
  id: Mover;
  rule: ArrivalRule;
  /** why, in story terms (the design doc's table) */
  why: string;
  /** their line as the station lands, in their voice (STORY_BIBLE.md section 5) */
  line: string;
};

export const ARRIVALS: readonly ArrivalDef[] = [
  {
    id: "fence",
    rule: { t: "extracts", n: 1 },
    why: "You came home with loot; someone down the hatch is selling, so he wants a window and no questions",
    line: "Don't mind me. I'm not here. The window's open.",
  },
  {
    id: "sal",
    rule: { t: "tutorialOver" },
    why: "Barney hands you to Sal; Sal brings his own desk down the stairs",
    line: "Sal Figg. Fixer, notary. Desk's mine, I brought it. Don't ask how.",
  },
  {
    id: "radio",
    rule: { t: "quest", id: "sal_supplies" },
    why: 'Sal\'s "Office Supplies" is the radio-parts job: an aerial and a tuning knob for his cousin',
    line: "...copy. Moving in. Pirates on nine, bandits on four, my mum on two.",
  },
];
export const arrivalOf = (id: Mover) => ARRIVALS.find((a) => a.id === id)!;
