// The jobs that earn more of the game: a gun blueprint, the Keepers' fruit, the story bible's demo quests (rows of
// core/quest-data.ts QUESTS, in its order; the text contract is in its header). Split from
// quest-data.ts (code-health D).
import type { QuestDef } from "./quest-types";

export const LATER_JOBS: QuestDef[] = [
  // ---- more of the game earned through jobs (G1.5 row 51): a gun blueprint off the boss bounty, the Keepers' fruit
  {
    id: "sal_takeover",
    giver: "sal",
    title: "Hostile Takeover",
    turnIn: "home",
    requires: ["sal_payroll"],
    brief: "Bonk Knucklebark again and bring Sal 2 Machined Parts. He knows a gunsmith.",
    offer: [
      "Knucklebark's back on his feet and back on his payroll. Rude.",
      "Bonk him again and bring me two machined parts. My gunsmith owes me.",
      "The gun's called Hostile Takeover. Of course it is.",
    ],
    progress: "The foreman, then the parts. The scrap press makes them, or the plantation barn hides them.",
    done: [
      "Blueprint's mine, which means it's yours, for a fee. Friends and family rate.",
      "It's heavy. It's loud. It's very on-brand.",
    ],
    deliver: "the machined parts",
    tasks: [
      {
        t: "ko",
        kind: "boss",
        n: 1,
        text: "Bonk Foreman Knucklebark again",
        where: "the loading yard",
        at: "ring:plantation-boss",
      },
      {
        t: "fetch",
        item: "machine_parts",
        n: 2,
        text: "Collect two Machined Parts",
        noun: "the machined parts",
        where: "the scrap press, or the plantation barn",
      },
    ],
    rewards: [
      { t: "money", n: 60 },
      { t: "unlock", key: "stock:hostile_takeover", text: "Hostile Takeover blueprint: Sal has one made for you" },
    ],
    hint: "Knucklebark's back in the loading yard. Machined parts come off the scrap press.",
  },
  {
    id: "keeper_fruit",
    giver: "keeper",
    title: "Slow Fruit",
    turnIn: "raid",
    requires: ["keeper_lanterns"],
    brief: "Bring the Grove Keeper 4 Banana Bunches and a Coconut in your pack. They'll teach you to ripen fruit.",
    offer: [
      "You pick bananas green and sell them angry.",
      "Bring four bunches and a coconut. I will show you how the old roots ripen fruit slowly.",
    ],
    progress: "Four bunches, one coconut. The palms are generous. The bandits less so.",
    done: [
      "Dark, warm, patient. Build a room like that and the fruit does the work.",
      "I will keep honey by the water for you now.",
    ],
    deliver: "the fruit",
    tasks: [
      {
        t: "fetch",
        item: "banana",
        n: 4,
        text: "Bring four Banana Bunches to the Keeper",
        noun: "the bananas",
        where: "palms and baskets; in your pack",
        at: "keeper",
      },
      {
        t: "fetch",
        item: "coconut",
        n: 1,
        text: "Bring a Coconut to the Keeper",
        noun: "the coconut",
        where: "in your pack",
        at: "keeper",
      },
    ],
    rewards: [
      { t: "unlock", key: "fac:ripen", text: "Banana Ripening Room blueprint" },
      { t: "unlock", key: "keeper:honey", text: "The Keeper trades honey" },
    ],
  },
  // ---- the story bible's demo quests (research/story/STORY_BIBLE.md section 8): text as written
  {
    id: "barney_bottles",
    giver: "barney",
    title: "Bottle Post",
    turnIn: "home",
    requires: [],
    afterTutorial: true,
    brief: "Bring Barney 3 Empty Bottles and 1 Vine Rope.",
    offer: [
      "I write a letter every quarter. I've nowhere to post it.",
      "Bring me three bottles and a bit of rope. The sea's slow, but it doesn't open your mail.",
    ],
    progress: "Rinsed, mind. I'm an exile, not an animal.",
    done: ["Lovely. I've a backlog.", "If one washes up, read it or don't. It's only arithmetic."],
    deliver: "the bottles and rope",
    tasks: [
      {
        t: "fetch",
        item: "empty_bottle",
        n: 3,
        text: "Collect three Empty Bottles",
        noun: "the bottles",
        where: "food baskets and junk heaps",
      },
      {
        t: "fetch",
        item: "vine_rope",
        n: 1,
        text: "Find a Vine Rope",
        noun: "the vine rope",
        where: "sacks and crates",
      },
    ],
    rewards: [
      { t: "money", n: 20 },
      { t: "unlock", key: "prop:bottlerack", text: "Barney's bottle rack" },
      { t: "unlock", key: "bottles:washing", text: "Barney's bottles start washing up" },
    ],
  },
  {
    id: "sal_hedge",
    giver: "sal",
    title: "A Hedge Is Not a Betrayal",
    turnIn: "home",
    requires: ["sal_payroll"],
    brief: "Read the receipt from Knucklebark's pockets, then win one of Sal's raid wagers.",
    offer: [
      "You found the receipt. I can explain. I won't, but I can.",
      "I sold him the warning. I sold you the map. Somebody was getting robbed, and I was paid both ways.",
      "That's not betrayal. That's a hedge. Bet on yourself once, with me, and we're square.",
    ],
    progress: "I'm rooting for you. I've also got four bananas on the foreman. Habit.",
    done: [
      "Fifteen back, and one for interest. I'm not a monster. I'm a notary.",
      "Partner's Line is open. Three to one. Don't tell the others. There aren't any others.",
    ],
    tasks: [
      {
        t: "note",
        note: "note_sal_receipt",
        text: "Read the Receipt for a Warning",
        where: "Knucklebark's pockets, with the payroll",
        at: "ring:plantation-boss",
      },
      { t: "act", act: "wagerwin", n: 1, text: "Win one of Sal's raid wagers" },
    ],
    rewards: [
      { t: "money", n: 16 },
      { t: "unlock", key: "wager:partner", text: "Partner's Line: a new wager at 3 to 1" },
      { t: "item", item: "printing_plate", n: 1 },
    ],
  },
  // the Fence's first job (STORY_BIBLE.md section 7, Act 1 #15; PROGRESSION.md: each arrival brings one or two jobs)
  {
    id: "fence_quiet",
    giver: "fence",
    title: "A Smaller, Quieter Number",
    turnIn: "home",
    requires: [],
    afterTutorial: true,
    brief: "Bring the Fence a couple of sheets of Office Paper for his price board.",
    offer: [
      "You'll want to know when to sell. And when to sell quietly.",
      "Bring me a couple of sheets of office paper. Two. Not the number after it.",
      "I'll chalk up the prices on a board. You build the board. Quietly.",
    ],
    progress: "Paper. Offices keep it. Bandits wipe things with it. Bring the clean ones.",
    done: [
      "There. Today's prices, in chalk. Put the board anywhere.",
      "Have you considered a smaller, quieter number?",
    ],
    deliver: "the office paper",
    tasks: [
      {
        t: "fetch",
        item: "paper",
        n: 2,
        text: "Collect two sheets of Office Paper",
        noun: "the paper",
        where: "desks, filing and junk heaps",
      },
    ],
    rewards: [
      { t: "money", n: 25 },
      { t: "unlock", key: "fac:market", text: "Market Board blueprint" },
    ],
  },
  {
    id: "dial_crate",
    main: true,
    giver: "radio",
    title: "Follow the Crate",
    turnIn: "auto",
    requires: ["radio_static", "sal_payroll"],
    brief:
      "Bring home the Warden's crate from the loading yard and read its label. Then see where it thinks it's going.",
    offer: [
      "That ledger. 'The Warden's cut, one crate a week.' I've been on her channel all morning.",
      "She's never had a crate. Not one. Twenty years.",
      "There's one on the loading dock now. Bring it home. I want to see where it thinks it's going.",
    ],
    progress: "It's heavy? It's twenty years of somebody's lunch money. Lift with your knees.",
    almost: [
      "Steam's lifting the stencil. There's pencil underneath. It says... huh.",
      "It says here. Your vault. Behind the armchair.",
    ],
    done: [
      "Ah. You found the filing.",
      "A crooked accountant never retires. He just stops sending invoices.",
      "It isn't mine. It isn't the Warden's. I've never spent a banana of it.",
      "Count it if you like. I do. Sundays.",
    ],
    deliver: "the Warden's crate",
    tasks: [
      {
        t: "fetch",
        item: "warden_crate",
        n: 1,
        text: "Collect the Warden's crate",
        noun: "the Warden's crate",
        where: "the loading yard, once the foreman is down",
        at: "ring:plantation-boss",
      },
      { t: "note", note: "note_crate_label", text: "Read the crate's label", key: "Tab" },
      { t: "act", act: "panel", n: 1, text: "Open the panel behind Barney's armchair" },
    ],
    rewards: [
      { t: "money", n: 80 },
      { t: "unlock", key: "stash:trust", text: "Barney clears a shelf: more stash space" },
      { t: "unlock", key: "codex:trust", text: "The Trust (Notes)" },
      { t: "unlock", key: "codex:tip9", text: "Barney's ninth tip" },
    ],
    hint: "The Warden's crate turns up once Knucklebark's down. Lift with your knees.",
  },
];
