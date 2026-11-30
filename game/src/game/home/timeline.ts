// The demo's golden path through the vault (research/look/vault/PROGRESSION.md section 4; DUCKOV_PLAYER_PAIN.md #8:
// the empty vault pays off in 45-60 minutes through quest costs and arrivals, never travel padding or timers). Data
// only: home/progression.test.ts walks it and checks every build, level and arrival is gated by something earlier on
// the path (no soft-locks), that every arrival happens, and that the end lands inside the window.
//
// grants: "quest:<id>" a job handed in (its rewards follow from core/quests.ts), "build:<facility>",
// "level:<facility>", "npc:<id>" someone moves in, "extract" a raid you came home from.

export type Beat = {
  /** raids finished by this beat (0 = before the first) */
  raid: number;
  /** minutes into the demo: raids of 3-6 min plus vault time (the bot matrix's 3-6 min human estimate) */
  minute: number;
  grants: readonly string[];
  note: string;
};

/** the demo slice's window for the authored arc (G1_5_BRIEF row 57, #8) */
export const DEMO_MINUTES = { min: 45, max: 60 } as const;

export const TIMELINE: readonly Beat[] = [
  {
    raid: 0,
    minute: 0,
    note: "Minute one: Barney, the pod, the lockers, the blueprint desk",
    grants: ["quest:barney_legs", "quest:barney_pod"],
  },
  {
    raid: 1,
    minute: 6,
    note: "The tutorial raid; the Fence moves in on the way home",
    grants: [
      "quest:barney_crate",
      "quest:barney_note",
      "quest:barney_fight",
      "extract",
      "quest:barney_home",
      "npc:fence",
    ],
  },
  {
    raid: 1,
    minute: 9,
    note: "Sell, Barney's planks, the first build, Sal moves in",
    grants: ["quest:barney_window", "quest:barney_sell", "build:bench", "quest:barney_bench", "npc:sal"],
  },
  {
    raid: 2,
    minute: 15,
    note: "The road map; the plantation road opens; shelves and the mirror",
    grants: ["extract", "quest:sal_roadmap", "build:shelf", "build:mirror"],
  },
  {
    raid: 3,
    minute: 21,
    note: "Home from the plantation: Office Space",
    grants: ["extract", "quest:sal_office", "quest:barney_bottles"],
  },
  {
    raid: 4,
    minute: 27,
    note: "Office Supplies: Sal's shop opens and Dial moves in",
    grants: ["extract", "quest:sal_supplies", "npc:radio", "quest:fence_quiet", "build:market"],
  },
  {
    raid: 5,
    minute: 33,
    note: "Static on the Line: the kiosk and the generator",
    grants: ["extract", "quest:radio_static", "build:med", "build:generator", "level:shelf"],
  },
  {
    raid: 6,
    minute: 40,
    note: "The foreman's payroll: the trophy wall",
    grants: ["extract", "quest:sal_payroll", "build:trophy", "level:bench"],
  },
  {
    raid: 7,
    minute: 46,
    note: "Gang Frequencies and Signal Fire: the press, the scrap press blueprint, a wall",
    grants: ["extract", "quest:radio_gang", "quest:radio_flare", "build:press", "build:stash"],
  },
  {
    raid: 8,
    minute: 52,
    note: "Follow the Crate: the panel opens, Barney's shelf, the investor headline",
    grants: ["extract", "quest:dial_crate"],
  },
];
/** the beat that ends the authored arc (Dial's investor headline plays after it) */
export const DEMO_END_QUEST = "dial_crate";
