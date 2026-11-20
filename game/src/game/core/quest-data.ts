// Every job's words and shape (data only; core/quests.ts holds the rules, story/guidance.ts turns a task's state into
// the one line the player reads). Split from quests.ts by CODE_STANDARDS rule 3: data apart from logic.
//
// The text contract (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, measurable rules; tools/textcheck.mjs enforces it):
//  - task text: the action, verb first, at most 8 words, no control explanations. The key goes in `key` (a keycap
//    beside the line), the count is drawn from progress. Duckov's task model keeps the counter and its qualifier as
//    separate fields too (D/Duckov.Quests.Tasks/QuestTask_KillCount.cs:174).
//  - a fetch task names the item as a noun phrase (`noun`); the tracker says "Extract with {noun}" while it rides in
//    your pack and "Give {giver} {deliver}" once it's home (the audit's G5: a stash condition is not an action).
//  - `where` is the place or the kind of container, `at` an authored map area (story/quest-areas.ts) for the tracked
//    task's pin. Generic materials get a source category, never a fake exact pin (the audit's quest UI spec, 4).
//  - offer, progress and done are the giver's lines: the story goes with the quest (Moo). Each line is a dialogue
//    beat of at most 20 words; story/typewriter.ts pages anything longer at sentence ends, it never cuts.
export type NpcId = "sal" | "fence" | "radio" | "keeper" | "barney";
export type KoKind = "wild" | "bandit" | "brute" | "boss" | "any";
type TaskText = {
  /** the action, verb first, at most 8 words */
  text: string;
  /** the key or mouse action, shown as a keycap beside the line */
  key?: string;
  /** an authored map area for the pin while this task is current (story/quest-areas.ts) */
  at?: string;
};
export type TaskDef =
  | (TaskText & { t: "fetch"; item: string; n: number; noun: string; where?: string })
  | (TaskText & { t: "extract"; dest?: string; n: number })
  | (TaskText & { t: "visit"; area: string })
  | (TaskText & { t: "ko"; kind: KoKind; n: number; where?: string })
  | (TaskText & { t: "note"; note: string; where?: string })
  | (TaskText & { t: "build"; facility: string })
  /** a tutorial action, detected where it happens (story/tutorial.ts): walk, sprint, dash, deploy, open, take, reload,
   *  map, sell. Duckov's tasks for its guide's intro chain are the same kind of "do the thing once" checks */
  | (TaskText & { t: "act"; act: string; n: number });
/** unlock keys: dest:<destination id>, stock:<item id> (Sal's shop), fac:<facility id>, secret:<id>, npc:<id> (someone
 *  moves into the vault: research/look/vault/PROGRESSION.md). flag:salMovedIn sets the old save flag (Sal's shop opens
 *  and his neon sign lights) */
export type RewardDef =
  { t: "money"; n: number } | { t: "item"; item: string; n: number } | { t: "unlock"; key: string; text: string };
export type QuestDef = {
  id: string;
  giver: NpcId;
  title: string;
  /** one line for the job log, under the tasks */
  brief: string;
  /** the giver's pitch, the line while you're on it, and the thanks */
  offer: string[];
  progress: string;
  done: string[];
  /** finished quests this one needs (all of them) */
  requires: string[];
  /** where you hand it in: at home (the stash), to a raid NPC (from your pack), or "auto": it pays itself the moment its
   *  tasks are done, wherever you are (Duckov's Reward.AutoClaim; Uncle Barney's tutorial steps) */
  turnIn: "home" | "raid" | "auto";
  /** what you hand over, for the turn-in line ("Give Sal the radio parts"); a job with no items reports instead */
  deliver?: string;
  /** a tutorial step (Uncle Barney's intro chain): accepted and paid automatically, in order */
  tutorial?: boolean;
  /** the critical path (STORY_BIBLE.md section 7, starred): always offered, never held back by the side-job cap */
  main?: boolean;
  /** offered only once Barney's tutorial is finished or skipped (his own jobs after it) */
  afterTutorial?: boolean;
  /** lines for when every task but the last is done (a quest with a scripted last step: Follow the Crate) */
  almost?: string[];
  tasks: TaskDef[];
  rewards: RewardDef[];
  /** Dial's radio tip when you start a raid with this job tracked (a toast: at most 14 words) */
  hint?: string;
};

/** Barney's lines when a tutorial raid step finds you back in the vault (the audit's G1: bonked or quit mid-lesson) */
export const TUTORIAL_RECOVERY = [
  "Bonked? Happens to the best of us. Mostly to me.",
  "The pod's still free. Ride back up and finish the lesson.",
];

// ---------------------------------------------------------------- the first-hour chain (about 8 jobs)
// Sal teaches the loop (loot, extract, sell, build) and opens the plantation road; the Radio Operator opens the cove
// and the ammo press; Sal points at the boss; the Grove Keeper points at a secret.
export const QUESTS: QuestDef[] = [
  // ---- Uncle Barney's intro chain: the tutorial (Duckov's Jeff, research/duckov-re/TUTORIAL_FINDINGS.md). One concept
  // per step, each finished by doing it; each step pays itself and hands you the next. Sal's work opens after the last.
  {
    id: "barney_legs",
    giver: "barney",
    title: "Stretch Your Legs",
    turnIn: "auto",
    tutorial: true,
    requires: [],
    brief: "Walk about the vault, run a little, dash once.",
    offer: [
      "Well. A suit. Haven't seen one of those down here since mine.",
      "Name's Barney. Accountant, retired. Exile, not retired.",
      "Legs first. Walk about, run a bit, hop. Old bones like to watch.",
    ],
    progress: "WASD walks. Shift runs. Space hops. That's the whole manual.",
    done: ["Good. You move like a man with creditors."],
    tasks: [
      { t: "act", act: "walk", n: 1, text: "Walk around the vault", key: "W A S D" },
      { t: "act", act: "sprint", n: 1, text: "Run while you walk", key: "Shift" },
      { t: "act", act: "dash", n: 1, text: "Dash once", key: "Space" },
    ],
    rewards: [],
  },
  {
    id: "barney_pod",
    giver: "barney",
    title: "Mind the Gap",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_legs"],
    brief: "Ride the Banana Express up to Exile Beach.",
    offer: [
      "That brass tube is the Banana Express. It fires you up to the island.",
      "Walk in, press E, pick Exile Beach. It's free. The beach always is.",
    ],
    progress: "The tube. E. Exile Beach. Launch. Keep your arms in.",
    done: ["Up you go. Mind your head on the pipe."],
    tasks: [{ t: "act", act: "deploy", n: 1, text: "Ride the pod to Exile Beach", key: "E" }],
    rewards: [],
  },
  {
    id: "barney_crate",
    giver: "barney",
    title: "Crates First",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_pod"],
    brief: "Open a crate, let the search run, and take something.",
    offer: ["I left a crate by the hatch. Old habit."],
    progress: "Crates first, questions later.",
    done: ["See? Free money. Well. Free coconut."],
    tasks: [
      { t: "act", act: "open", n: 1, text: "Open Barney's crate", key: "E" },
      { t: "act", act: "take", n: 1, text: "Take something from it", key: "Double-click" },
    ],
    rewards: [],
  },
  {
    id: "barney_note",
    giver: "barney",
    title: "Read the Fine Print",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_crate"],
    brief: "Read the note Barney left in the crate.",
    offer: ["There's a note in there. Read it. I wrote it on my good paper."],
    progress: "Tab opens your pack. Click the note.",
    done: ["Fine print. Always read the fine print. That's how they got me."],
    tasks: [{ t: "note", note: "note_barney_welcome", text: "Read Barney's welcome note", key: "Tab" }],
    rewards: [],
  },
  {
    id: "barney_fight",
    giver: "barney",
    title: "Self-Defence",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_note"],
    brief: "Reload once, then knock out a wild monkey: shoot it, or bonk it with the briefcase.",
    offer: ["There's a wild one nosing about. Unarmed. Mostly."],
    progress: "Right mouse aims, left mouse shoots, R reloads. Or the briefcase, V. Very persuasive, briefcases.",
    done: ["Out cold. He'll wake up with a headache and a grudge. Search his pockets."],
    tasks: [
      { t: "act", act: "reload", n: 1, text: "Reload the Kingpin", key: "R" },
      { t: "ko", kind: "any", n: 1, text: "Knock out the wild monkey", key: "Click or V" },
    ],
    rewards: [{ t: "money", n: 10 }],
  },
  {
    id: "barney_home",
    giver: "barney",
    title: "The Way Home",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_fight"],
    brief: "Open the map, find the hatch, and stand in its ring to get home.",
    offer: [
      "Now the important part. Getting home with it.",
      // the bonk rules, one fact a page (DUCKOV_PLAYER_PAIN.md #5; the audit's rewrite 1: no loss rule removed)
      "Bonked? Your suit, Kingpin and two cheek-pouch slots come home.",
      "Fetch the satchel where you fell. It holds everything else.",
      "Get bonked again before collecting it, and that old satchel's gone.",
    ],
    progress: "M for the map. The hatch ring is home. Stand in it and count to five.",
    done: ["Home and dry. Most people's first trip ends in a stretcher."],
    tasks: [
      { t: "act", act: "map", n: 1, text: "Open the map", key: "M" },
      { t: "extract", n: 1, text: "Stand in the hatch ring" },
    ],
    rewards: [{ t: "money", n: 15 }],
  },
  // the first arrival (research/look/vault/PROGRESSION.md): the Fence moves in when you come home from your first raid
  {
    id: "barney_window",
    giver: "barney",
    title: "Open a Window",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_home"],
    brief: "Say hello to the Fence at his new window.",
    offer: [
      "Hear that? Somebody's dragging a counter down my stairs.",
      "That'll be the Fence. He buys anything through a window. Go and say hello.",
      "Don't shake his hand, it's damp.",
    ],
    progress: "His window, by my corner. Walk up, press E.",
    done: ["He's moved in. Don't make eye contact, he'll charge you for it."],
    tasks: [{ t: "act", act: "fence", n: 1, text: "Say hello at the Fence's window", key: "E" }],
    rewards: [],
  },
  {
    id: "barney_sell",
    giver: "barney",
    title: "Cash Is King",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_window"],
    brief: "Sell your haul at the Fence's window.",
    offer: ["Now sell him something. Anything. He's not fussy."],
    progress: "Walk up to the window, press E, sell.",
    done: ["Bananas. In the bank. Well. In a sock.", "Here: two planks off my old shelf. You'll want a workbench."],
    tasks: [{ t: "act", act: "sell", n: 1, text: "Sell spare loot at the Fence", key: "E" }],
    rewards: [
      { t: "money", n: 30 },
      { t: "item", item: "plank", n: 2 },
    ],
  },
  // the first build (PROGRESSION.md section 3): the workbench, Duckov's basic workshop (2 of one material)
  {
    id: "barney_bench",
    giver: "barney",
    title: "Make It Yours",
    turnIn: "auto",
    tutorial: true,
    requires: ["barney_sell"],
    brief: "Build a workbench: B or the blueprint desk, pick it, aim at the floor, click.",
    offer: [
      "This place is a vault, not a home. Yet.",
      "Build a workbench. B, or the blueprint desk. Fifteen bananas and my two planks.",
      "Put it where you like. That's the whole point of owning things.",
    ],
    progress: "B. The workbench card. Aim at the floor. Click. R turns it.",
    done: [
      "That's the whole lesson. The rest is just bigger numbers.",
      "That's Sal on the stairs. He'll have work. Count your fingers after you shake his hand.",
      "Here: my old ledger. Island tips. It's in your Notes.",
    ],
    tasks: [{ t: "build", facility: "bench", text: "Build a workbench", key: "B" }],
    rewards: [
      { t: "money", n: 10 },
      { t: "unlock", key: "codex:barney", text: "Barney's ledger of island tips (Notes)" },
    ],
  },
  {
    id: "sal_roadmap",
    main: true,
    giver: "sal",
    title: "Scout the Plantation Road",
    turnIn: "home",
    requires: [],
    brief: "Find the foreman's road map in the beach checkpoint's guard hut and bring it home to Sal.",
    offer: [
      "New fish! Sal. Smuggler, fixer, notary. Mostly smuggler.",
      "The pod needs maps. Search the foreman's guard hut, up the beach road. Coat pocket, if I know guards.",
      "Grab the map. Grab anything else. Get home down the hatch. Bring it to me.",
    ],
    progress: "Guard hut, coat on the wall, map in the coat. Guards are predictable. That's why they're guards.",
    done: [
      "Old Plantation Road, right there on the board. The fare's twenty.",
      "Tell the foreman Sal says hi. Actually, don't.",
    ],
    deliver: "the road map",
    tasks: [
      {
        t: "fetch",
        item: "road_map",
        n: 1,
        text: "Search the checkpoint guard's coat",
        noun: "the road map",
        where: "the guard hut, up the beach road",
        at: "hut-jacket",
      },
    ],
    rewards: [
      { t: "unlock", key: "dest:plantation", text: "Old Plantation Road on the Banana Express" },
      { t: "money", n: 20 },
    ],
    hint: "Road map's in the guard's coat. The hut's just up the road.",
  },
  {
    id: "sal_office",
    main: true,
    giver: "sal",
    title: "Office Space",
    turnIn: "home",
    requires: ["sal_roadmap"],
    brief: "Take the pod to the Old Plantation Road and come home, then build Supply Shelves: 8 more stash slots.",
    offer: [
      "Rule one: the island pays whoever gets home. Rule two: further out pays more.",
      "Take the pod inland, come back alive. Sell what you bring at the Fence.",
      "Then build yourself some shelves. Bigger hauls need somewhere to live.",
      "I don't store other people's loot. Liability.",
    ],
    progress: "Pod, plantation road, hatch, shelves. In that order. Write it on your hand.",
    done: ["Shelves! You're practically a warehouse. I'm moved. Emotionally."],
    tasks: [
      { t: "extract", dest: "plantation", n: 1, text: "Come home from the Old Plantation Road" },
      { t: "build", facility: "shelf", text: "Build Supply Shelves", key: "B" },
    ],
    rewards: [{ t: "money", n: 25 }],
    hint: "Further out, better crates. Further to run, too. Run anyway.",
  },
  {
    id: "sal_supplies",
    main: true,
    giver: "sal",
    title: "Office Supplies",
    turnIn: "home",
    requires: ["sal_office"],
    brief: "Bring Sal 3 Vine Rope and 1 Old Gear: an aerial and a tuning knob for his cousin's radio.",
    offer: [
      "My cousin's moving down. Runs a radio. Needs an aerial and a tuning knob.",
      "Three vine ropes, one old gear. Don't ask what for. Fine: a radio.",
      "Don't tell him I'm looking after him.",
    ],
    progress: "Rope and a gear. Crates, toolboxes, bandit pockets. Be creative.",
    done: [
      "Shop's open too! Ammo, bandages, smoothies. Cash only.",
      "And that's my cousin on the stairs. Dial. Be nice, he hears everything.",
    ],
    deliver: "the radio parts",
    tasks: [
      {
        t: "fetch",
        item: "vine_rope",
        n: 3,
        text: "Collect three Vine Ropes",
        noun: "the vine ropes",
        where: "sacks and crates",
      },
      { t: "fetch", item: "old_gear", n: 1, text: "Find an Old Gear", noun: "the old gear", where: "toolboxes" },
    ],
    rewards: [
      { t: "money", n: 40 },
      { t: "unlock", key: "flag:salMovedIn", text: "Sal's shop opens" },
      { t: "unlock", key: "npc:radio", text: "Dial moves in with his radio desk" },
      { t: "unlock", key: "fac:bottler", text: "Smoothie Bottling Line blueprint" },
    ],
    hint: "Vine rope turns up in sacks and crates. Old gears live in toolboxes.",
  },
  {
    id: "radio_static",
    main: true,
    giver: "radio",
    title: "Static on the Line",
    turnIn: "home",
    requires: ["sal_supplies"],
    brief: "Visit the Old Plantation and read the foreman's real ledger in the plantation office.",
    offer: [
      "...copy. Name's Dial. I hear everything on this island.",
      "The foreman keeps two ledgers. Find the honest one.",
      "Kidding. There's no honest one. Read it anyway.",
    ],
    progress:
      "The office is in the farmhouse. The safe is in the office. The ledger is in the safe. " +
      "Then the guards are in your face.",
    done: ["Two sets of books. Respect.", "I told Sal to stock first-aid kits. He listened. Weird."],
    tasks: [
      { t: "visit", area: "plantation", text: "Set foot on the Old Plantation", at: "ring:plantation" },
      {
        t: "note",
        note: "note_foreman_ledger",
        text: "Read the foreman's ledger",
        where: "the farmhouse office safe",
        at: "office-safe",
      },
    ],
    rewards: [
      { t: "money", n: 30 },
      { t: "unlock", key: "stock:firstaid", text: "Sal stocks first-aid kits" },
      { t: "unlock", key: "recipe:firstaid", text: "First-aid kit recipe at the kiosk" },
    ],
    hint: "Ledger's in the farmhouse office safe. Two hired guns sit on it.",
  },
  {
    id: "radio_gang",
    giver: "radio",
    title: "Gang Frequencies",
    turnIn: "home",
    requires: ["radio_static"],
    brief: "Bonk three Peel Gang bandits. Quiet airwaves are happy airwaves.",
    offer: ["The Peel Gang yaps all day on channel four.", "Bonk three of them. I need to hear myself think."],
    progress: "Bandits wear bandanas and sacks. They like the camp west of the palms.",
    done: ["Channel four's gone quiet.", "They dropped an ammo press blueprint in the panic. Print your own rounds."],
    tasks: [
      {
        t: "ko",
        kind: "bandit",
        n: 3,
        text: "Bonk Peel Gang bandits",
        where: "their camp, west of the palms",
        at: "ring:camp",
      },
    ],
    rewards: [
      { t: "money", n: 35 },
      { t: "unlock", key: "fac:press", text: "Coin-Op Ammo Press blueprint" },
      { t: "unlock", key: "stock:peel_sprayer", text: "Sal sells the Peel Sprayer" },
    ],
    hint: "Peel Gang camps west of the palms. They travel in threes. So do bruises.",
  },
  {
    id: "radio_flare",
    giver: "radio",
    title: "Signal Fire",
    turnIn: "home",
    requires: ["radio_static"],
    brief: "Read the Rum Runners' IOU at the cove, then bring 2 Springs and 1 Scrap Tin for a flare.",
    offer: [
      "The Rum Runners' ship sits off Smuggler's Cove. They watch for a green flare.",
      "Green means a friend, not a target.",
      "Bring springs for the trigger and a tin for the casing.",
      "And find their IOU. I want to know who owes pirates money.",
    ],
    progress: "The IOU's at the smugglers' picnic on the cove sand. Springs and tins are junk. Junk is everywhere.",
    done: [
      "One cove signal flare. Keep it in your stash and the pod can drop you at the cove.",
      "Don't light it indoors.",
    ],
    deliver: "the flare parts",
    tasks: [
      {
        t: "note",
        note: "note_pirate_iou",
        text: "Read the Rum Runners' IOU",
        where: "the smugglers' picnic at Smuggler's Cove",
        at: "cove-picnic",
      },
      { t: "fetch", item: "spring", n: 2, text: "Collect two Springs", noun: "the springs", where: "junk heaps" },
      { t: "fetch", item: "scrap_tin", n: 1, text: "Find a Scrap Tin", noun: "the scrap tin", where: "junk heaps" },
    ],
    rewards: [
      { t: "item", item: "cove_flare", n: 1 },
      { t: "money", n: 15 },
      { t: "unlock", key: "stock:att_sight_holo", text: "Sal sells holo sights" },
      { t: "unlock", key: "fac:scrappress", text: "Scrap Press blueprint" },
    ],
    hint: "The IOU's at the smugglers' picnic, far west. Tin hides in junk.",
  },
  {
    id: "sal_payroll",
    main: true,
    giver: "sal",
    title: "The Foreman's Payroll",
    turnIn: "home",
    requires: ["sal_roadmap"],
    brief: "Bonk Foreman Knucklebark in his loading yard and come home.",
    offer: [
      "Foreman Knucklebark runs the loading yard and pays his gorillas in bananas.",
      "Our bananas. Island bananas. Bonk him and the payroll's ours.",
    ],
    progress: "The yard's north of the palms on the road to the plantation. He's big. Aim for the head. It's also big.",
    done: [
      "You bonked Knucklebark? I'm adding 'business partner' to your title. In pencil.",
      "I've got hard hats in stock now. Sturdy ones. Mostly.",
    ],
    tasks: [
      {
        t: "ko",
        kind: "boss",
        n: 1,
        text: "Bonk Foreman Knucklebark",
        where: "the loading yard",
        at: "ring:plantation-boss",
      },
    ],
    rewards: [
      { t: "money", n: 120 },
      { t: "unlock", key: "stock:hardhat", text: "Sal stocks hard hats" },
      { t: "unlock", key: "stock:att_muzzle_comp", text: "Sal sells compensators" },
      { t: "unlock", key: "fac:trophy", text: "Trophy Wall blueprint: something to hang" },
    ],
    hint: "Knucklebark's yard is north of the palms. Two monkeys on his payroll. Bring bullets.",
  },
  {
    id: "keeper_lanterns",
    giver: "keeper",
    title: "Seed Lanterns",
    turnIn: "raid",
    requires: [],
    brief: "Bring the Grove Keeper two Honey Pots in your pack, at their camp in the mangrove. They know a secret.",
    offer: [
      "You are loud, suit-wearer. The lanterns are dim.",
      "Bring two pots of honey. The lanterns drink sap, and honey is close enough.",
      "Then I will show you where the old roots keep their seeds.",
    ],
    progress: "Two pots of honey. Bees keep it in baskets and sacks, like everyone on this island.",
    done: [
      "The lanterns glow again.",
      "Under the great mangrove at the end of the Rootwalk, the roots hold a cellar.",
      "Take what the island gives. Leave some.",
    ],
    deliver: "the honey",
    tasks: [
      {
        t: "fetch",
        item: "honey_pot",
        n: 2,
        text: "Bring two Honey Pots to the Keeper",
        noun: "the honey",
        where: "baskets and sacks; in your pack",
        at: "keeper",
      },
    ],
    rewards: [
      { t: "unlock", key: "secret:root-cellar", text: "The Keepers' root cellar" },
      { t: "item", item: "keeper_carving", n: 1 },
    ],
    hint: "A Keeper trades by the mangrove jetty. Friendly. Keep it that way.",
  },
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
