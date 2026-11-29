// Optional side jobs with conditions (Moo, 2026-11-28: "using what weapon on what enemies sometimes... doing some stuff
// others"): Duckov's kill tasks name a weapon, a headshot rule, an enemy type and a scene (research/duckov-re/
// FINDINGS.md 4.5: of 124 kill tasks, 51 name a weapon, 20 need headshots, 110 an enemy type, 91 a scene). Rows of
// core/quest-data.ts QUESTS, after the story's; the text contract is in its header, the qualifiers in quest-types.ts.
// Weapons are ones every player can get: the briefcase (never lost), the Kingpin (the starter case at the hatch has one
// every raid), and the Peel Sprayer is in Sal's shop once Gang Frequencies is done. Ways out are the two the demo opens
// (the hatch, the cove boat; the oar lies by the hatch every raid, core/raid.ts). Rewards sit with the other side jobs
// (🍌 15-60).
import type { QuestDef } from "./quest-types";

export const SIDE_JOBS: QuestDef[] = [
  {
    id: "sal_briefcase",
    giver: "sal",
    title: "Briefcase Diplomacy",
    turnIn: "home",
    requires: ["radio_gang"],
    brief: "Bonk three Peel Gang bandits with your briefcase. Sal wants the gang to respect paperwork.",
    offer: [
      "The Peel Gang thinks guns make the rules. Cute.",
      "Bonk three of them with that briefcase. Up close. Itemised.",
      "Nothing says terms and conditions like a leather corner.",
    ],
    progress: "Briefcase, bandit, repeat. I'll count. I always count.",
    done: [
      "The gang calls you 'the Auditor' now. I told them it's a compliment.",
      "It isn't. Forty bananas, receipt attached.",
    ],
    tasks: [
      {
        t: "ko",
        kind: "bandit",
        weapon: "briefcase",
        n: 3,
        text: "Bonk Peel Gang bandits",
        where: "their camp, west of the palms",
        at: "ring:camp",
      },
    ],
    rewards: [{ t: "money", n: 40 }],
    hint: "Sal wants briefcase work. Get close, swing first, apologise never.",
  },
  {
    id: "sal_undercut",
    giver: "sal",
    title: "Undercut",
    turnIn: "home",
    requires: ["radio_static"],
    brief: "Bonk two Hired Guns with a pistol. Sal says they're undercutting his protection rates.",
    offer: [
      "Hired Guns. Helmets, plates, monthly billing. They're undercutting my protection rates.",
      "Bonk two with a pistol. Your Kingpin's fine. Small gun, big savings.",
      "I'll invoice them for the inconvenience. They'll pay. They always pay.",
    ],
    progress: "Two stand at the farmhouse office every day. They bill by the hour, so be quick.",
    done: [
      "Two fewer competitors. The market corrects itself, with help.",
      "Finder's fee, itemised: fifty-five bananas. No receipt. Kidding. Here's the receipt.",
    ],
    tasks: [
      {
        t: "ko",
        kind: "hired",
        weapon: "pistol",
        n: 2,
        text: "Bonk Hired Guns",
        where: "the farmhouse office",
        at: "office-safe",
      },
    ],
    rewards: [{ t: "money", n: 55 }],
    hint: "Hired Guns guard the farmhouse office. Helmets on. Pistol out.",
  },
  {
    id: "radio_clean",
    giver: "radio",
    title: "Clean Signal",
    turnIn: "home",
    requires: ["radio_static"],
    brief: "Bonk two armed monkeys at the Old Plantation, each with a headshot. Dial wants his channels back.",
    offer: [
      "Bandits on four, pirates on nine, and the plantation's gunners on every channel at once.",
      "They sit on their radio buttons. Static all day.",
      "Two headshots on the ones with guns. Short and clean.",
    ],
    progress: "Headshots on the armed ones. The farmhouse office has two. They wear helmets. Aim anyway.",
    done: [
      "Listen. Nothing. That's the sound of a Tuesday off.",
      "Here. A first-aid kit. Mum sent it. I don't get hurt. I sit.",
    ],
    tasks: [
      {
        t: "ko",
        kind: "gunner",
        headshot: "required",
        area: "plantation",
        n: 2,
        text: "Bonk armed monkeys",
        where: "the farmhouse office and the fields",
        at: "ring:plantation",
      },
    ],
    rewards: [
      { t: "money", n: 45 },
      { t: "item", item: "firstaid", n: 1 },
    ],
    hint: "Plantation gunners. Aim for the head, then pull. Twice.",
  },
  {
    id: "radio_return",
    giver: "radio",
    title: "Return to Sender",
    turnIn: "home",
    requires: ["radio_gang"],
    brief: "Bonk three Peel Gang bandits in their camp with an SMG. Sal sells their own Peel Sprayer.",
    offer: [
      "Sal's selling Peel Sprayers now. The gang's own spares. I may have mentioned where they kept them.",
      "Take one to their camp. Bonk three with it.",
      "Breaking news: local gang meets own product. More at eleven.",
    ],
    progress: "Any SMG will do. The camp's west of the palms. They'll know the sound.",
    done: ["Channel four just said a word I can't repeat on air.", "Valuation: worth it. Here's your cut."],
    tasks: [
      {
        t: "ko",
        kind: "bandit",
        weapon: "smg",
        area: "camp",
        n: 3,
        text: "Bonk Peel Gang bandits",
        where: "their camp, west of the palms",
        at: "ring:camp",
      },
    ],
    rewards: [{ t: "money", n: 45 }],
    hint: "Peel Gang camp, west of the palms. Bring a sprayer. Theirs.",
  },
  {
    id: "keeper_snapper",
    giver: "keeper",
    title: "The Old Snapper",
    turnIn: "raid",
    requires: ["keeper_lanterns"],
    brief: "Put the mangrove croc to sleep without a blow to the head, then bring the Keeper a Honey Pot.",
    offer: [
      "The old croc has taken the jetty steps. It snaps at my lantern-bearers.",
      "Put it to sleep. Not the head. It is forty-one years old. I keep the count.",
      "Then bring a pot of honey. It wakes hungry, and sulks.",
    ],
    progress: "Body, not head. Then the honey, in your pack. The croc keeps to the water by the boardwalk.",
    done: [
      "It sleeps. It will wake and sulk in the far reeds. Recorded.",
      "Two mangoes. One for each step it gave back.",
    ],
    deliver: "the honey",
    tasks: [
      {
        t: "ko",
        kind: "croc",
        headshot: "forbidden",
        area: "mangrove",
        n: 1,
        text: "Bonk the mangrove croc",
        where: "the water by the boardwalk",
        at: "ring:mangrove",
      },
      {
        t: "fetch",
        item: "honey_pot",
        n: 1,
        text: "Bring a Honey Pot to the Keeper",
        noun: "the honey",
        where: "baskets and sacks; in your pack",
        at: "keeper",
      },
    ],
    rewards: [{ t: "item", item: "sunset_mango", n: 2 }],
  },
  {
    id: "fence_backdoor",
    giver: "fence",
    title: "The Back Door",
    turnIn: "home",
    requires: ["fence_quiet"],
    brief: "Row home once in the cove boat. The oar lies by the hatch; the boat waits at Smuggler's Cove.",
    offer: [
      "The hatch is a front door. People watch front doors. I watch them watching.",
      "There's a rowboat at Smuggler's Cove, and an oar by your hatch.",
      "Row home once. Quietly. Then you have a back door.",
    ],
    progress: "Oar by the hatch. Boat at the cove. Row. Please don't wave at anyone.",
    done: [
      "A back door. Every honest business has one. I mean every business.",
      "Here. A small, quiet number. Count it later. Somewhere else.",
    ],
    tasks: [{ t: "extract", via: "boat", n: 1, text: "Take the cove boat home", at: "exit:boat" }],
    rewards: [{ t: "money", n: 30 }],
    hint: "There's an oar by the hatch. The boat's at Smuggler's Cove.",
  },
];
