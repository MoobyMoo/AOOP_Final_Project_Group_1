// Jobs (G1.5 row 40; SYSTEMS_PORT E03, E01 stock unlocks, R01 destination prerequisites). Data and rules only, no
// three.js and no DOM: story/ draws the NPCs, dialogue and quest log; core/settlement.ts payQuest() pays a finished job
// through the item ledger; core/save.ts persists QuestSave.
//
// Duckov mechanism, ported (Quest / Task / Reward / QuestManager, research/duckov-re):
//  - a quest is available when every prerequisite quest is finished and its extra conditions hold (MeetsPrerequisit);
//  - it completes when every task is finished (AreTasksFinished); task status is saved per task;
//  - task types: submit items (counted when you hand them in, consumed then), kill counts (only while the quest is
//    active, optionally in a given scene), reach a location, evacuate, build, use an item (ours: read a note);
//  - each reward has its own claimed state and pays once (Reward.Claim: claimable && !claimed); rewards include
//    money, items and shop-stock unlocks; a finished task queues a notice.
// Ours: rewards pay together at the turn-in, in one atomic transaction with a ledger record (payQuest). Event credit
// is de-duplicated per raid (extracts by settlement id; knockouts by enemy id inside the raid that saw them).
import type { SaveV1 } from "../contracts";
import { countItems } from "../loot/stacks";
import { itemType } from "../loot/instances";
import { ARRIVALS, MOVERS, type ArrivalRule, type Mover } from "./arrivals";

export type NpcId = "sal" | "fence" | "radio" | "keeper" | "barney";
export type KoKind = "wild" | "bandit" | "brute" | "boss" | "any";
export type TaskDef =
  | { t: "fetch"; item: string; n: number; text: string; where?: string }
  | { t: "extract"; dest?: string; n: number; text: string }
  | { t: "visit"; area: string; text: string }
  | { t: "ko"; kind: KoKind; n: number; text: string }
  | { t: "note"; note: string; text: string; where?: string }
  | { t: "build"; facility: string; text: string }
  /** a tutorial action, detected where it happens (story/tutorial.ts): walk, sprint, dash, deploy, open, take, reload,
   *  map, sell. Duckov's tasks for its guide's intro chain are the same kind of "do the thing once" checks */
  | { t: "act"; act: string; n: number; text: string };
/** unlock keys: dest:<destination id>, stock:<item id> (Sal's shop), fac:<facility id>, secret:<id>, npc:<id> (someone
 *  moves into the vault: research/look/vault/PROGRESSION.md). flag:salMovedIn sets the old save flag (Sal's shop opens
 *  and his neon sign lights) */
export type RewardDef = { t: "money"; n: number } | { t: "item"; item: string; n: number } | { t: "unlock"; key: string; text: string };
export type QuestDef = {
  id: string; giver: NpcId; title: string;
  /** one line for the quest log and the tracker */
  brief: string;
  /** the giver's pitch (1-3 short lines), the line while you're on it, and the thanks */
  offer: string[]; progress: string; done: string[];
  /** finished quests this one needs (all of them) */
  requires: string[];
  /** where you hand it in: at home (the stash), to a raid NPC (from your pack), or "auto": it pays itself the moment its
   *  tasks are done, wherever you are (Duckov's Reward.AutoClaim; Uncle Barney's tutorial steps) */
  turnIn: "home" | "raid" | "auto";
  /** a tutorial step (Uncle Barney's intro chain): accepted and paid automatically, in order */
  tutorial?: boolean;
  /** the critical path (STORY_BIBLE.md section 7, starred): always offered, never held back by the side-job cap */
  main?: boolean;
  /** offered only once Barney's tutorial is finished or skipped (his own jobs after it) */
  afterTutorial?: boolean;
  /** lines for when every task but the last is done (a quest with a scripted last step: Follow the Crate) */
  almost?: string[];
  tasks: TaskDef[]; rewards: RewardDef[];
  /** the Radio Operator's hint when you start a raid with this job tracked */
  hint?: string;
};

// ---------------------------------------------------------------- the first-hour chain (about 8 jobs)
// Sal teaches the loop (loot, extract, sell, build) and opens the plantation road; the Radio Operator opens the cove
// and the ammo press; Sal points at the boss; the Grove Keeper points at a secret.
export const QUESTS: QuestDef[] = [
  // ---- Uncle Barney's intro chain: the tutorial (Duckov's Jeff, research/duckov-re/TUTORIAL_FINDINGS.md). One concept
  // per step, each finished by doing it; each step pays itself and hands you the next. Sal's work opens after the last.
  { id: "barney_legs", giver: "barney", title: "Stretch Your Legs", turnIn: "auto", tutorial: true, requires: [],
    brief: "Walk about the vault, run a little, dash once.",
    offer: ["Well. A suit. Haven't seen one of those down here since mine.", "Name's Barney. Accountant, retired. Exile, not retired.", "Legs first. Walk about, run a bit, hop. Old bones like to watch."],
    progress: "WASD walks. Shift runs. Space hops. That's the whole manual.",
    done: ["Good. You move like a man with creditors."],
    tasks: [{ t: "act", act: "walk", n: 1, text: "Walk around the vault (W A S D)" }, { t: "act", act: "sprint", n: 1, text: "Run (hold Shift while walking)" }, { t: "act", act: "dash", n: 1, text: "Dash (Space)" }],
    rewards: [], hint: "WASD to walk, Shift to run, Space to dash." },
  { id: "barney_pod", giver: "barney", title: "Mind the Gap", turnIn: "auto", tutorial: true, requires: ["barney_legs"],
    brief: "Ride the Banana Express up to Exile Beach.",
    offer: ["That brass tube is the Banana Express. It fires you up to the island.", "Walk in, press E, pick Exile Beach. It's free. The beach always is."],
    progress: "The tube. E. Exile Beach. Launch. Keep your arms in.",
    done: ["Up you go. Mind your head on the pipe."],
    tasks: [{ t: "act", act: "deploy", n: 1, text: "Launch to Exile Beach from the Banana Express" }],
    rewards: [], hint: "Walk to the pod and press E. Pick Exile Beach, then Launch." },
  { id: "barney_crate", giver: "barney", title: "Crates First", turnIn: "auto",
    tutorial: true, requires: ["barney_pod"],
    brief: "Open a crate, let the search run, and take something.",
    offer: ["I left a crate by the hatch. Old habit."],
    progress: "Crates first, questions later.",
    done: ["See? Free money. Well. Free coconut."],
    tasks: [{ t: "act", act: "open", n: 1, text: "Open a crate (walk up, press E)" }, { t: "act", act: "take", n: 1, text: "Take something from it (double-click or drag)" }],
    rewards: [], hint: "Walk up to the crate and press E. Things show up as the search runs: double-click one to take it." },
  { id: "barney_note", giver: "barney", title: "Read the Fine Print", turnIn: "auto",
    tutorial: true, requires: ["barney_crate"],
    brief: "Read the note Barney left in the crate.",
    offer: ["There's a note in there. Read it. I wrote it on my good paper."],
    progress: "Tab opens your pack. Click the note.",
    done: ["Fine print. Always read the fine print. That's how they got me."],
    tasks: [{ t: "note", note: "note_barney_welcome", text: "Read Barney's welcome note (Tab, then click it)" }],
    rewards: [], hint: "Take the note, press Tab, and click it to read it." },
  { id: "barney_fight", giver: "barney", title: "Self-Defence", turnIn: "auto",
    tutorial: true, requires: ["barney_note"],
    brief: "Reload once, then knock out a wild monkey: shoot it, or bonk it with the briefcase.",
    offer: ["There's a wild one nosing about. Unarmed. Mostly."],
    progress: "Right mouse aims, left mouse shoots, R reloads. Or the briefcase, V. Very persuasive, briefcases.",
    done: ["Out cold. He'll wake up with a headache and a grudge. Search his pockets."],
    tasks: [{ t: "act", act: "reload", n: 1, text: "Reload (R)" }, { t: "ko", kind: "any", n: 1, text: "Knock out a monkey (shoot, or swing the briefcase with V)" }],
    rewards: [{ t: "money", n: 10 }], hint: "Right-click to aim, click to shoot, R to reload. Or swing the briefcase with V." },
  { id: "barney_home", giver: "barney", title: "The Way Home", turnIn: "auto",
    tutorial: true, requires: ["barney_fight"],
    brief: "Open the map, find the hatch, and stand in its ring to get home.",
    offer: ["Now the important part. Getting home with it.",
      // the bonk rules in one plain line (DUCKOV_PLAYER_PAIN.md #5)
      "If you get bonked: your cheek pouch (two slots), the Kingpin and your suit come home. Everything else waits " +
        "in a satchel where you fell. Get bonked again before you fetch it and that satchel's gone."],
    progress: "M for the map. The hatch ring is home. Stand in it and count to five.",
    done: ["Home and dry. Most people's first trip ends in a stretcher."],
    tasks: [{ t: "act", act: "map", n: 1, text: "Open the map (M)" }, { t: "extract", n: 1, text: "Get home: stand in the hatch ring" }],
    rewards: [{ t: "money", n: 15 }], hint: "Press M for the map. Walk back to the hatch and stand in the ring until it fills." },
  // the first arrival (research/look/vault/PROGRESSION.md): the Fence moves in when you come home from your first raid
  { id: "barney_window", giver: "barney", title: "Open a Window", turnIn: "auto",
    tutorial: true, requires: ["barney_home"],
    brief: "Say hello to the Fence at his new window.",
    offer: [
      "Hear that? Somebody's dragging a counter down my stairs.",
      "That'll be the Fence. He buys anything through a window. Go and say hello. Don't shake his hand, it's damp.",
    ],
    progress: "His window, by my corner. Walk up, press E.",
    done: ["He's moved in. Don't make eye contact, he'll charge you for it."],
    tasks: [{ t: "act", act: "fence", n: 1, text: "Talk to the Fence at his window (walk up, press E)" }],
    rewards: [], hint: "Walk up to the Fence's window and press E." },
  { id: "barney_sell", giver: "barney", title: "Cash Is King", turnIn: "auto",
    tutorial: true, requires: ["barney_window"],
    brief: "Sell your haul at the Fence's window.",
    offer: ["Now sell him something. Anything. He's not fussy."],
    progress: "Walk up to the window, press E, sell.",
    done: ["Bananas. In the bank. Well. In a sock.", "Here: two planks off my old shelf. You'll want a workbench."],
    tasks: [{ t: "act", act: "sell", n: 1, text: "Sell at the Fence's window" }],
    rewards: [{ t: "money", n: 30 }, { t: "item", item: "plank", n: 2 }],
      hint: "Walk up to the Fence's window and press E. Sell your haul." },
  // the first build (PROGRESSION.md section 3): the workbench, Duckov's basic workshop (2 of one material)
  { id: "barney_bench", giver: "barney", title: "Make It Yours", turnIn: "auto",
    tutorial: true, requires: ["barney_sell"],
    brief: "Build a workbench: B or the blueprint desk, pick it, aim at the floor, click.",
    offer: [
      "This place is a vault, not a home. Yet.",
      "Press B, or use the blueprint desk. Pick the workbench. Fifteen bananas and my two planks.",
      "Put it where you like. That's the whole point of owning things.",
    ],
    progress: "B. The workbench card. Aim at the floor. Click. R turns it.",
    done: [
      "That's the whole lesson. The rest is just bigger numbers.",
      "That's Sal on the stairs. He'll have work. Count your fingers after you shake his hand.",
      "Here: my old ledger. Island tips. It's in your Notes.",
    ],
    tasks: [{ t: "build", facility: "bench", text: "Build the Back-Office Workbench (B, or the blueprint desk)" }],
    rewards: [
      { t: "money", n: 10 },
      { t: "unlock", key: "codex:barney", text: "Barney's ledger of island tips (Notes)" },
    ],
      hint: "Press B or use the blueprint desk. Pick the workbench, aim at the floor, click." },
  { id: "sal_roadmap", main: true, giver: "sal", title: "Scout the Plantation Road", turnIn: "home", requires: [],
    brief: "Find the foreman's road map in the beach checkpoint's guard hut and bring it home to Sal.",
    offer: ["New fish! Name's Sal. Smuggler, fixer, notary. Mostly smuggler.", "The pod only flies where we've got a map. The foreman's guards keep one in their hut up the beach road.", "Coat pocket, if I know guards. Grab it, grab anything else, and get home down the hatch."],
    progress: "Guard hut, coat on the wall, map in the coat. Guards are predictable. That's why they're guards.",
    done: ["Old Plantation Road, right there on the board. The fare's twenty.", "Tell the foreman Sal says hi. Actually, don't."],
    tasks: [{ t: "fetch", item: "road_map", n: 1, text: "The foreman's road map in your stash", where: "the guard's coat in the checkpoint hut, north of the hatch" }],
    rewards: [{ t: "unlock", key: "dest:plantation", text: "Old Plantation Road on the Banana Express" }, { t: "money", n: 20 }],
    hint: "Road map's in the checkpoint guard's coat. The hut's just up the road from the hatch." },
  { id: "sal_office", main: true, giver: "sal", title: "Office Space", turnIn: "home", requires: ["sal_roadmap"],
    brief: "Take the pod to the Old Plantation Road and come home, then build some Supply Shelves.",
    offer: [
      "Rule one: the island pays whoever gets home. Rule two: further out pays more.",
      "Take the pod inland, come back alive. Sell what you bring at the Fence.",
      "Then build yourself some shelves. Bigger hauls need somewhere to live. I don't store other people's loot. " +
        "Liability.",
    ],
    progress: "Pod, plantation road, hatch, shelves. In that order. Write it on your hand.",
    done: ["Shelves! You're practically a warehouse. I'm moved. Emotionally."],
    tasks: [
      { t: "extract", dest: "plantation", n: 1, text: "Come home from the Old Plantation Road" },
      { t: "build", facility: "shelf", text: "Build Supply Shelves (B): 8 more stash slots" },
    ],
    rewards: [{ t: "money", n: 25 }],
    hint: "Further from the hatch means better crates. It also means further to run. Run anyway." },
  { id: "sal_supplies", main: true, giver: "sal", title: "Office Supplies", turnIn: "home", requires: ["sal_office"],
    brief: "Bring Sal 3 Vine Rope and 1 Old Gear: an aerial and a tuning knob for his cousin's radio.",
    offer: [
      "My cousin's moving down. Runs a radio. Needs an aerial and a tuning knob.",
      "Three vine ropes, one old gear. Don't ask what for. Fine: a radio. Don't tell him I'm looking after him.",
    ],
    progress: "Rope and a gear. Crates, toolboxes, bandit pockets. Be creative.",
    done: [
      "Shop's open too! Ammo, bandages, smoothies. Cash only.",
      "And that's my cousin on the stairs. Dial. Be nice, he hears everything.",
    ],
    tasks: [
      { t: "fetch", item: "vine_rope", n: 3, text: "Vine Rope in your stash" },
      { t: "fetch", item: "old_gear", n: 1, text: "Old Gear in your stash" },
    ],
    rewards: [
      { t: "money", n: 40 },
      { t: "unlock", key: "flag:salMovedIn", text: "Sal's shop opens" },
      { t: "unlock", key: "npc:radio", text: "Dial moves in with his radio desk" },
      { t: "unlock", key: "fac:bottler", text: "Smoothie Bottling Line blueprint" },
    ],
    hint: "Vine rope turns up in sacks and crates. Old gears live in toolboxes." },
  { id: "radio_static", main: true, giver: "radio", title: "Static on the Line", turnIn: "home",
    requires: ["sal_supplies"],
    brief: "Visit the Old Plantation and read the foreman's real ledger in the plantation office.",
    offer: ["...copy. Name's Dial. I hear everything on this island.", "The foreman keeps two ledgers. Find the honest one.", "Kidding. There's no honest one. Read it anyway."],
    progress: "The office is in the farmhouse. The safe is in the office. The ledger is in the safe. Then the guards are in your face.",
    done: ["Two sets of books. Respect.", "I told Sal to stock first-aid kits. He listened. Weird."],
    tasks: [
      { t: "visit", area: "plantation", text: "Set foot on the Old Plantation" },
      { t: "note", note: "note_foreman_ledger", text: "Read the foreman's ledger", where: "the plantation office safe, in the farmhouse" },
    ],
    rewards: [{ t: "money", n: 30 }, { t: "unlock", key: "stock:firstaid", text: "Sal stocks first-aid kits" }, { t: "unlock", key: "recipe:firstaid", text: "First-aid kit recipe at the kiosk" }],
    hint: "Foreman's ledger is in the office safe, in the farmhouse. Two hired guns sit on it." },
  { id: "radio_gang", giver: "radio", title: "Gang Frequencies", turnIn: "home", requires: ["radio_static"],
    brief: "Bonk three Peel Gang bandits. Quiet airwaves are happy airwaves.",
    offer: ["The Peel Gang yaps all day on channel four.", "Bonk three of them. I need to hear myself think."],
    progress: "Bandits wear bandanas and sacks. They like the camp west of the palms.",
    done: ["Channel four's gone quiet.", "They dropped an ammo press blueprint in the panic. Print your own rounds."],
    tasks: [{ t: "ko", kind: "bandit", n: 3, text: "Bonk Peel Gang bandits" }],
    rewards: [{ t: "money", n: 35 }, { t: "unlock", key: "fac:press", text: "Coin-Op Ammo Press blueprint" }, { t: "unlock", key: "stock:peel_sprayer", text: "Sal sells the Peel Sprayer" }],
    hint: "Peel Gang's camp is west of the palms. They travel in threes. So do the bruises." },
  { id: "radio_flare", giver: "radio", title: "Signal Fire", turnIn: "home", requires: ["radio_static"],
    brief: "Read the Rum Runners' IOU at the cove, then bring 2 Springs and 1 Scrap Tin for a flare.",
    offer: ["The Rum Runners' ship sits off Smuggler's Cove. They watch for a green flare. Green means a friend, not a target.", "Bring springs for the trigger and a tin for the casing. And find their IOU. I want to know who owes pirates money."],
    progress: "The IOU's at the smugglers' picnic on the cove sand. Springs and tins are junk. Junk is everywhere.",
    done: ["One cove signal flare. Keep it in your stash and the pod can drop you at the cove.", "Don't light it indoors."],
    tasks: [
      { t: "note", note: "note_pirate_iou", text: "Read the Rum Runner IOU", where: "the smugglers' picnic at Smuggler's Cove" },
      { t: "fetch", item: "spring", n: 2, text: "Springs in your stash" },
      { t: "fetch", item: "scrap_tin", n: 1, text: "Scrap Tin in your stash" },
    ],
    rewards: [
      { t: "item", item: "cove_flare", n: 1 },
      { t: "money", n: 15 },
      { t: "unlock", key: "stock:att_sight_holo", text: "Sal sells holo sights" },
      { t: "unlock", key: "fac:scrappress", text: "Scrap Press blueprint" },
    ],
    hint: "The IOU is at the smugglers' picnic, far west along the beach. Scrap tin hides in junk heaps." },
  { id: "sal_payroll", main: true, giver: "sal", title: "The Foreman's Payroll", turnIn: "home",
    requires: ["sal_roadmap"],
    brief: "Bonk Foreman Knucklebark in his loading yard and come home.",
    offer: ["Foreman Knucklebark runs the loading yard and pays his gorillas in bananas.", "Our bananas. Island bananas. Bonk him and the payroll's ours."],
    progress: "The yard's north of the palms on the road to the plantation. He's big. Aim for the head. It's also big.",
    done: ["You bonked Knucklebark? I'm adding 'business partner' to your title. In pencil.", "I've got hard hats in stock now. Sturdy ones. Mostly."],
    tasks: [{ t: "ko", kind: "boss", n: 1, text: "Bonk Foreman Knucklebark" }],
    rewards: [
      { t: "money", n: 120 },
      { t: "unlock", key: "stock:hardhat", text: "Sal stocks hard hats" },
      { t: "unlock", key: "stock:att_muzzle_comp", text: "Sal sells compensators" },
      { t: "unlock", key: "fac:trophy", text: "Trophy Wall blueprint: something to hang" },
    ],
    hint: "Knucklebark's in the loading yard north of the palms, with two monkeys on the payroll. Bring bullets." },
  { id: "keeper_lanterns", giver: "keeper", title: "Seed Lanterns", turnIn: "raid", requires: [],
    brief: "Bring the Grove Keeper two Honey Pots in the mangrove. They know a secret.",
    offer: ["You are loud, suit-wearer. The lanterns are dim.", "Bring two pots of honey. The lanterns drink sap, and honey is close enough.", "Then I will show you where the old roots keep their seeds."],
    progress: "Two pots of honey. Bees keep it in baskets and sacks, like everyone on this island.",
    done: ["The lanterns glow again.",
      "Under the great mangrove at the end of the Rootwalk, the roots hold a cellar. " +
      "Take what the island gives. Leave some."],
    tasks: [{ t: "fetch", item: "honey_pot", n: 2, text: "Honey Pots in your pack (hand them over at the camp)" }],
    rewards: [{ t: "unlock", key: "secret:root-cellar", text: "The Keepers' root cellar" }, { t: "item", item: "keeper_carving", n: 1 }],
    hint: "There's a Keeper trader camped by the jetty in the mangrove. Friendly. Don't make them unfriendly." },
  // ---- more of the game earned through jobs (G1.5 row 51): a gun blueprint off the boss bounty, the Keepers' fruit
  { id: "sal_takeover", giver: "sal", title: "Hostile Takeover", turnIn: "home", requires: ["sal_payroll"],
    brief: "Bonk Knucklebark again and bring Sal 2 Machined Parts. He knows a gunsmith.",
    offer: ["Knucklebark's back on his feet and back on his payroll. Rude.", "Bonk him again and bring me two machined parts. My gunsmith owes me.", "The gun's called Hostile Takeover. Of course it is."],
    progress: "The foreman, then the parts. The scrap press makes them, or the plantation barn hides them.",
    done: ["Blueprint's mine, which means it's yours, for a fee. Friends and family rate.", "It's heavy. It's loud. It's very on-brand."],
    tasks: [{ t: "ko", kind: "boss", n: 1, text: "Bonk Foreman Knucklebark again" }, { t: "fetch", item: "machine_parts", n: 2, text: "Machined Parts in your stash" }],
    rewards: [{ t: "money", n: 60 }, { t: "unlock", key: "stock:hostile_takeover", text: "Hostile Takeover blueprint: Sal has one made for you" }],
    hint: "Knucklebark's back in the loading yard. Machined parts come off the scrap press." },
  { id: "keeper_fruit", giver: "keeper", title: "Slow Fruit", turnIn: "raid", requires: ["keeper_lanterns"],
    brief: "Bring the Grove Keeper 4 Banana Bunches and a Coconut. They'll teach you to ripen fruit.",
    offer: ["You pick bananas green and sell them angry.", "Bring four bunches and a coconut. I will show you how the old roots ripen fruit slowly."],
    progress: "Four bunches, one coconut. The palms are generous. The bandits less so.",
    done: ["Dark, warm, patient. Build a room like that and the fruit does the work.", "I will keep honey by the water for you now."],
    tasks: [{ t: "fetch", item: "banana", n: 4, text: "Banana Bunches in your pack (hand them over at the camp)" }, { t: "fetch", item: "coconut", n: 1, text: "A Coconut in your pack" }],
    rewards: [{ t: "unlock", key: "fac:ripen", text: "Banana Ripening Room blueprint" }, { t: "unlock", key: "keeper:honey", text: "The Keeper trades honey" }] },
  // ---- the story bible's demo quests (research/story/STORY_BIBLE.md section 8): text as written
  { id: "barney_bottles", giver: "barney", title: "Bottle Post", turnIn: "home", requires: [], afterTutorial: true,
    brief: "Bring Barney 3 Empty Bottles and 1 Vine Rope.",
    offer: ["I write a letter every quarter. I've nowhere to post it.", "Bring me three bottles and a bit of rope. The sea's slow, but it doesn't open your mail."],
    progress: "Rinsed, mind. I'm an exile, not an animal.",
    done: ["Lovely. I've a backlog.", "If one washes up, read it or don't. It's only arithmetic."],
    tasks: [{ t: "fetch", item: "empty_bottle", n: 3, text: "Empty Bottles in your stash", where: "food baskets and junk heaps" }, { t: "fetch", item: "vine_rope", n: 1, text: "Vine Rope in your stash" }],
    rewards: [{ t: "money", n: 20 }, { t: "unlock", key: "prop:bottlerack", text: "Barney's bottle rack" }, { t: "unlock", key: "bottles:washing", text: "Barney's bottles start washing up" }] },
  { id: "sal_hedge", giver: "sal", title: "A Hedge Is Not a Betrayal", turnIn: "home", requires: ["sal_payroll"],
    brief: "Read the receipt from Knucklebark's pockets, then win one of Sal's raid wagers.",
    offer: ["You found the receipt. I can explain. I won't, but I can.", "I sold him the warning. I sold you the map. Somebody was getting robbed, and I was paid both ways.", "That's not betrayal. That's a hedge. Bet on yourself once, with me, and we're square."],
    progress: "I'm rooting for you. I've also got four bananas on the foreman. Habit.",
    done: ["Fifteen back, and one for interest. I'm not a monster. I'm a notary.", "Partner's Line is open. Three to one. Don't tell the others. There aren't any others."],
    tasks: [{ t: "note", note: "note_sal_receipt", text: "Read the Receipt for a Warning", where: "Knucklebark's pockets, with the payroll" }, { t: "act", act: "wagerwin", n: 1, text: "Win one of Sal's raid wagers" }],
    rewards: [
      { t: "money", n: 16 },
      { t: "unlock", key: "wager:partner", text: "Partner's Line: a new wager at 3 to 1" },
      { t: "item", item: "printing_plate", n: 1 },
    ] },
  // the Fence's first job (STORY_BIBLE.md section 7, Act 1 #15; PROGRESSION.md: each arrival brings one or two jobs)
  { id: "fence_quiet", giver: "fence", title: "A Smaller, Quieter Number", turnIn: "home",
    requires: [], afterTutorial: true,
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
    tasks: [
      { t: "fetch", item: "paper", n: 2, text: "Office Paper in your stash", where: "desks, filing and junk heaps" },
    ],
    rewards: [{ t: "money", n: 25 }, { t: "unlock", key: "fac:market", text: "Market Board blueprint" }] },
  { id: "dial_crate", main: true, giver: "radio", title: "Follow the Crate", turnIn: "auto",
    requires: ["radio_static", "sal_payroll"],
    brief: "Bring home the Warden's crate from the loading yard and read its label. Then see where it thinks it's going.",
    offer: ["That ledger. 'The Warden's cut, one crate a week.' I've been on her channel all morning.", "She's never had a crate. Not one. Twenty years.", "There's one on the loading dock now. Bring it home. I want to see where it thinks it's going."],
    progress: "It's heavy? It's twenty years of somebody's lunch money. Lift with your knees.",
    almost: ["Steam's lifting the stencil. There's pencil underneath. It says... huh.", "It says here. Your vault. Behind the armchair."],
    done: ["Ah. You found the filing.", "A crooked accountant never retires. He just stops sending invoices.", "It isn't mine. It isn't the Warden's. I've never spent a banana of it. Count it if you like. I do. Sundays."],
    tasks: [{ t: "fetch", item: "warden_crate", n: 1, text: "The Warden's crate in your stash", where: "the loading yard, once the foreman is down" }, { t: "note", note: "note_crate_label", text: "Read the crate's label (click it in your pack)" }, { t: "act", act: "panel", n: 1, text: "Open the panel behind Barney's armchair" }],
    rewards: [{ t: "money", n: 80 }, { t: "unlock", key: "stash:trust", text: "Barney clears a shelf: more stash space" }, { t: "unlock", key: "codex:trust", text: "The Trust (Notes)" }, { t: "unlock", key: "codex:tip9", text: "Barney's ninth tip" }],
    hint: "The Warden's crate shows up in the loading yard once Knucklebark's down. It's heavy. Lift with your knees." },
];
export const questOf = (id: string) => QUESTS.find((q) => q.id === id);

// ---------------------------------------------------------------- saved state
/** one paid job (the ledger, like Sol's raid settlements): what left, what arrived, and when */
export type QuestPayout = { quest: string; at: "home" | "raid"; raid?: string; consumed: string[]; granted: string[]; money: number; unlocks: string[] };
export type QuestSave = {
  v: 1;
  /** the arrival intro has played */
  intro: boolean;
  active: string[]; done: string[]; tracked: string | null;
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
  /** Uncle Barney's intro chain (the tutorial): "new" = not started (it starts when a new player arrives), "on" = running,
   *  "done" = finished, "skipped" = skipped in the settings or by a save that already had progress */
  tutorial: "new" | "on" | "done" | "skipped";
};
export const freshQuests = (): QuestSave => ({ v: 1, intro: false, active: [], done: [], tracked: null, progress: {}, notes: [], unlocks: [], seen: [], counted: [], ledger: [], tutorial: "new" });
/** the quest state on a save (a save written before quests gets an empty one) */
export function qs(save: SaveV1): QuestSave { return (save.quests ??= freshQuests()); }

const strs = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 80))] : [];
const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
/** validate a saved QuestSave, or build one for a save from before jobs (the migration). legacy = the raw save. An old
 *  save keeps what it already had: Sal moved in (his first three jobs count as done) and, after a return, the plantation
 *  road that one extraction used to open (with the road map job done). The intro never plays for a save that has already been played. */
export function sanitizeQuests(value: unknown, legacy: { salMovedIn: boolean; extracts: number; raids: number; lookDone: boolean }): QuestSave {
  const raw = obj(value), out = freshQuests();
  if (!Object.keys(raw).length) { // migration from a save with no jobs
    out.intro = legacy.lookDone || legacy.raids > 0;
    if (out.intro) out.tutorial = "skipped"; // a played save skips Barney's tutorial
    if (legacy.extracts > 0) { out.done.push("sal_roadmap"); out.unlocks.push("dest:plantation"); }
    if (legacy.salMovedIn) {
      out.done.push(...(legacy.extracts > 0 ? [] : ["sal_roadmap"]), "sal_office", "sal_supplies");
      out.unlocks.push("flag:salMovedIn", "npc:radio");
    }
    return out;
  }
  const known = (id: string) => !!questOf(id);
  out.intro = raw.intro === true;
  // saves from before the tutorial existed skip it; otherwise keep its state
  out.tutorial = typeof raw.tutorial === "string" && ["new", "on", "done", "skipped"].includes(raw.tutorial) ? raw.tutorial as QuestSave["tutorial"] : "skipped";
  out.done = strs(raw.done).filter(known);
  out.active = strs(raw.active).filter((id) => known(id) && !out.done.includes(id));
  out.tracked = typeof raw.tracked === "string" && out.active.includes(raw.tracked) ? raw.tracked : out.active[0] ?? null;
  for (const [k, n] of Object.entries(obj(raw.progress))) {
    const [q, i] = k.split("/"), def = questOf(q), task = def?.tasks[Number(i)];
    if (task && typeof n === "number" && Number.isSafeInteger(n) && n > 0) out.progress[k] = Math.min(n, need(task));
  }
  out.notes = strs(raw.notes); out.unlocks = strs(raw.unlocks); out.seen = strs(raw.seen).slice(-200); out.counted = strs(raw.counted).slice(-40);
  out.ledger = Array.isArray(raw.ledger) ? raw.ledger.filter((r) => typeof obj(r).quest === "string" && known(obj(r).quest as string)).map((r) => structuredClone(r) as QuestPayout) : [];
  // a paid job is done even if the done list was damaged (the ledger is the authority: it can never pay twice)
  for (const r of out.ledger) if (!out.done.includes(r.quest)) { out.done.push(r.quest); out.active = out.active.filter((id) => id !== r.quest); }
  // a job finished before it paid a newer unlock (G1.5 row 51 added blueprints and stock to old jobs): grant the unlock
  // now. Unlocks only: money and items were paid when the job was (the ledger keeps what was paid)
  for (const id of out.done) for (const r of questOf(id)!.rewards) if (r.t === "unlock" && !out.unlocks.includes(r.key)) out.unlocks.push(r.key);
  return out;
}

// ---------------------------------------------------------------- rules
export type QuestStatus = "locked" | "available" | "active" | "ready" | "done";
const need = (t: TaskDef) => ("n" in t ? t.n : 1);
export const taskKey = (quest: string, i: number) => `${quest}/${i}`;
/** what you own at home that a fetch task can count (the stash, the locker and anything waiting in delivery) */
export const homeItems = (save: SaveV1) => [...save.reserved, ...save.locker, ...(save.delivery ?? [])];
export const unlocked = (save: SaveV1, key: string) => qs(save).unlocks.includes(key) || (key === "flag:salMovedIn" && save.salMovedIn);
export function isBuilt(save: SaveV1, facility: string) { return save.base.items.some((i) => i.def === facility); }

// ---------------------------------------------------------------- who has moved in (PROGRESSION.md)
export type { Mover } from "./arrivals";
export const arrived = (save: SaveV1, id: NpcId) =>
  id === "barney" || id === "keeper" || qs(save).unlocks.includes(`npc:${id}`);
/** is an arrival rule met on this save (core/arrivals.ts) */
function ruleMet(save: SaveV1, rule: ArrivalRule) {
  const s = qs(save);
  if (rule.t === "extracts") return save.stats.extracts >= rule.n;
  if (rule.t === "tutorialOver") return s.tutorial === "done" || s.tutorial === "skipped";
  return s.done.includes(rule.id);
}
/** grant every arrival whose rule is met (saved in unlocks); returns the new ones */
export function grantArrivals(save: SaveV1): Mover[] {
  const s = qs(save), out: Mover[] = [];
  for (const a of ARRIVALS) {
    const key = `npc:${a.id}`;
    if (s.unlocks.includes(key) || !ruleMet(save, a.rule)) continue;
    s.unlocks.push(key);
    out.push(a.id);
  }
  return out;
}
/** the next arrival scene still to play (each plays once: quests.seen "arrive:<id>") */
export function arrivalPending(save: SaveV1): Mover | null {
  const seen = qs(save).seen;
  return MOVERS.find((id) => arrived(save, id) && !seen.includes(`arrive:${id}`)) ?? null;
}
export function markArrived(save: SaveV1, id: Mover) {
  const s = qs(save);
  if (!s.seen.includes(`arrive:${id}`)) s.seen.push(`arrive:${id}`);
}
/** the Radio Operator is in once he's moved in (Sal's "Office Supplies" brings him) */
export const radioIn = (save: SaveV1) => arrived(save, "radio");

/** one task's progress. items = what a fetch task counts (default: what you own at home) */
export function taskProgress(save: SaveV1, q: QuestDef, i: number, items: readonly string[] = homeItems(save)): { have: number; need: number; ok: boolean } {
  const t = q.tasks[i], n = need(t), s = qs(save);
  let have = 0;
  if (s.done.includes(q.id)) have = n;
  else if (t.t === "fetch") have = countItems(items, t.item);
  else if (t.t === "build") have = isBuilt(save, t.facility) ? 1 : 0;
  else if (t.t === "note")
    have = s.notes.includes(t.note) ? 1 : 0; // a note read before the job still counts: notes are found once
  else have = s.progress[taskKey(q.id, i)] ?? 0;
  have = Math.min(have, n);
  return { have, need: n, ok: have >= n };
}
export function giverPresent(save: SaveV1, giver: NpcId) { return arrived(save, giver); }
/** Duckov MeetsPrerequisit: every required quest finished (and the giver is around to offer it) */
export function meetsPrereqs(save: SaveV1, q: QuestDef) {
  const s = qs(save);
  if (q.giver === "sal" && s.tutorial === "on") return false; // Barney hands you to Sal when he's done with you
  if (q.tutorial && s.tutorial !== "on") return false;      // his steps only run while the tutorial does
  if (q.afterTutorial && s.tutorial === "on") return false;                 // Barney's own jobs wait until his lessons are over
  return q.requires.every((r) => s.done.includes(r)) && giverPresent(save, q.giver);
}
export function questStatus(save: SaveV1, id: string, items?: readonly string[]): QuestStatus {
  const q = questOf(id), s = qs(save);
  if (!q) return "locked";
  if (s.done.includes(id)) return "done";
  if (s.active.includes(id)) return q.tasks.every((_, i) => taskProgress(save, q, i, items).ok) ? "ready" : "active";
  return meetsPrereqs(save, q) ? "available" : "locked";
}
/** at most this many side jobs on offer from one giver at a time (DUCKOV_YOUTUBE_PAIN.md: early quest overload, 10 of
 *  20 videos; the story bible's two parallel threads per giver). The critical path is never held back */
export const OFFERS_PER_GIVER = 2;
/** the giver's jobs in the order to show them: ready first, then active, then the ones on offer (the critical path,
 *  and two side jobs at most) */
export function jobsOf(save: SaveV1, giver: NpcId, items?: readonly string[]) {
  let offers = 0;
  const shown = (j: { q: QuestDef; st: QuestStatus }) => {
    if (j.st === "locked") return false;
    if (j.st !== "available" || j.q.main) return true;
    return offers++ < OFFERS_PER_GIVER;
  };
  return QUESTS.filter((q) => q.giver === giver).map((q) => ({ q, st: questStatus(save, q.id, items) })).filter(shown);
}
/** take a job (Duckov: the quest giver's accept). Tracks it if nothing else is tracked. */
export function accept(save: SaveV1, id: string): boolean {
  const s = qs(save), q = questOf(id);
  if (questStatus(save, id) !== "available") return false;
  if (q && !q.tutorial && !jobsOf(save, q.giver).some((j) => j.q.id === id)) return false; // not on offer yet
  s.active.push(id); s.tracked = id;
  return true;
}
export function track(save: SaveV1, id: string | null) { const s = qs(save); if (id === null || s.active.includes(id)) s.tracked = id; }
export const trackedQuest = (save: SaveV1) => { const s = qs(save), id = s.tracked && s.active.includes(s.tracked) ? s.tracked : s.active[0]; return id ? questOf(id) ?? null : null; };
/** the item types active fetch tasks still want (loot weighting, quest item spawns) */
export function wantedItems(save: SaveV1, items?: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of qs(save).active) { const q = questOf(id)!; q.tasks.forEach((t, i) => { if (t.t === "fetch" && !taskProgress(save, q, i, items).ok) out.add(t.item); }); }
  return [...out];
}
/** does any active job still need this note read */
export const wantsNote = (save: SaveV1, note: string) => qs(save).active.some((id) => questOf(id)!.tasks.some((t, i) => t.t === "note" && t.note === note && !taskProgress(save, questOf(id)!, i).ok));

// ---------------------------------------------------------------- events (raid and home)
export type QuestEvent =
  | { t: "ko"; kind: string; boss: boolean }
  | { t: "visit"; area: string }
  | { t: "note"; note: string }
  | { t: "extract"; dest: string; raid: string }
  | { t: "act"; act: string };
/** a task that moved: what to tell the player (U01 notice) */
export type QuestNotice = { quest: string; title: string; text: string; have: number; need: number; ready: boolean };
/** credit an event to every active job that wants it (Duckov: tasks listen only while their quest is active). Returns
 *  the notices for the tasks that moved. Notes are remembered as read even with no job asking. */
export function questEvent(save: SaveV1, ev: QuestEvent): QuestNotice[] {
  const s = qs(save), out: QuestNotice[] = [];
  if (ev.t === "note" && !s.notes.includes(ev.note)) s.notes.push(ev.note);
  if (ev.t === "extract") { if (s.counted.includes(ev.raid)) return out; s.counted = [...s.counted, ev.raid].slice(-40); }
  for (const id of s.active) {
    const q = questOf(id)!;
    q.tasks.forEach((t, i) => {
      const k = taskKey(id, i), before = taskProgress(save, q, i);
      if (before.ok) return;
      const hit = (ev.t === "ko" && t.t === "ko" && (t.kind === "any" || (t.kind === "boss" ? ev.boss : !ev.boss && t.kind === ev.kind)))
        || (ev.t === "act" && t.t === "act" && t.act === ev.act)
        || (ev.t === "visit" && t.t === "visit" && t.area === ev.area)
        || (ev.t === "note" && t.t === "note" && t.note === ev.note)
        || (ev.t === "extract" && t.t === "extract" && (!t.dest || t.dest === ev.dest));
      if (!hit) return;
      s.progress[k] = Math.min(need(t), (s.progress[k] ?? 0) + 1);
      const now = taskProgress(save, q, i);
      out.push({ quest: id, title: q.title, text: t.text, have: now.have, need: now.need, ready: questStatus(save, id) === "ready" });
    });
  }
  return out;
}
const REWARD_NAMES: Record<string, string> = {
  cove_flare: "Cove Signal Flare", keeper_carving: "Keeper Seed Carving", plank: "Planks",
  printing_plate: "Printing Plate (for the Coupon Press)",
};
/** the job's rewards in plain words (dialogue, quest log) */
export function rewardText(r: RewardDef): string {
  if (r.t === "money") return `🍌 ${r.n}`;
  if (r.t === "item") return `${r.n > 1 ? `${r.n} × ` : ""}${REWARD_NAMES[r.item] ?? r.item}`;
  return r.text;
}

// ---------------------------------------------------------------- Uncle Barney's tutorial (story/tutorial.ts runs it)
export const TUTORIAL = QUESTS.filter((q) => q.tutorial);
/** the step running now (null when the tutorial isn't) */
export function tutorialStep(save: SaveV1): QuestDef | null {
  const s = qs(save); if (s.tutorial !== "on") return null;
  return TUTORIAL.find((q) => s.active.includes(q.id)) ?? null;
}
/** start it (a new player arriving): the first step is taken and tracked */
export function startTutorial(save: SaveV1) {
  const s = qs(save); if (s.tutorial !== "new") return false;
  s.tutorial = "on"; accept(save, TUTORIAL[0].id); return true;
}
/** the next step after a paid one (Duckov: the guide's next quest becomes available; ours is taken for you). When the
 *  last is done the tutorial is done and Sal's first job is tracked as the next thing to do */
export function advanceTutorial(save: SaveV1) {
  const s = qs(save); if (s.tutorial !== "on") return null;
  const next = TUTORIAL.find((q) => !s.done.includes(q.id));
  if (!next) {
    s.tutorial = "done";
    s.tracked = s.active[0] ?? null;
    grantArrivals(save); // Barney's chain is over: Sal moves in (core/arrivals.ts)
    return null;
  }
  if (!s.active.includes(next.id)) accept(save, next.id);
  return next;
}
/** skip it (the settings menu): the steps not yet done are dropped unpaid; Barney's ledger is yours anyway */
export function skipTutorial(save: SaveV1) {
  const s = qs(save); if (s.tutorial !== "on" && s.tutorial !== "new") return false;
  s.active = s.active.filter((id) => !questOf(id)?.tutorial); s.tutorial = "skipped";
  if (!s.unlocks.includes("codex:barney")) s.unlocks.push("codex:barney");
  if (s.tracked && !s.active.includes(s.tracked)) s.tracked = s.active[0] ?? null;
  grantArrivals(save); // skipped is over too: Sal moves in
  return true;
}
/** the tutorial's first raid runs safer (story/tutorial.ts thins the monkeys near the spawn; G.tutorialRaid is the flag
 *  the AI can read to keep them unarmed) */
/** the steps that happen in the vault, not in a raid */
const VAULT_STEPS = ["barney_legs", "barney_window", "barney_sell", "barney_bench"];
export const tutorialRaid = (save: SaveV1) =>
  qs(save).tutorial === "on" && !!tutorialStep(save) && !VAULT_STEPS.includes(tutorialStep(save)!.id);
