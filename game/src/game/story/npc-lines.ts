// What the raid's NPCs say (code-health D, split from story/npcs.ts): their greetings, barks, idle chatter and
// answers. Data only.
import type { SaveV1 } from "../contracts";
import { qs, unlocked, type NpcId } from "../core/quests";

// ---------------------------------------------------------------- what they say (short, punchy, LORE.md voice)
type Line = { when: (s: SaveV1) => boolean; text: string };
const done = (s: SaveV1, id: string) => qs(s).done.includes(id);
/** greetings by milestone, latest first: the dialogue panel's first line when there's no job to talk about */
export const GREET: Record<NpcId, Line[]> = {
  sal: [
    {
      when: (s) => done(s, "sal_payroll"),
      text: "Partner! Knucklebark's still looking for his payroll. Under every rock. Wrong rocks.",
    },
    { when: (s) => s.salMovedIn, text: "Ammo, bandages, smoothies. Prices are fair. Fair to me." },
    { when: (s) => s.stats.extracts > 0, text: "You came back! Most don't. Bad for business." },
    { when: () => true, text: "Psst. New fish. Over here. I don't bite. I invoice." },
  ],
  fence: [
    { when: (s) => s.money >= 400, text: "That's a lot of bananas. Have you considered a smaller, quieter number?" },
    { when: (s) => s.stats.extracts > 0, text: "I don't ask where it came from. I ask how much." },
    { when: () => true, text: "I used to run a bank. Now I run a window. It's the same job with fewer lawyers." },
  ],
  radio: [
    { when: (s) => done(s, "sal_payroll"), text: "Every gang on the island just said your name. Mostly nicely." },
    { when: (s) => done(s, "radio_flare"), text: "Rum Runners on channel nine. They like green. They like you less." },
    { when: () => true, text: "...copy that, the bandits lost another boomerang. Oh. Hey." },
  ],
  barney: [
    {
      when: (s) => done(s, "dial_crate"),
      text: "Ask me when you're a Senior Manager. I've waited twenty years. I can wait for a promotion.",
    },
    {
      when: (s) => qs(s).tutorial === "done" || qs(s).tutorial === "skipped",
      text: "Still alive? Good. Sal pays better than I do. Then again, I pay in wisdom.",
    },
    { when: () => true, text: "Take your time. I've got nothing but." },
  ],
  keeper: [
    {
      when: (s) => done(s, "keeper_fruit"),
      text: "The leaf marks are a tally, suit-wearer. Everything taken from the grove since before the walls. You are on it now. Small. So far.",
    },
    {
      when: (s) => done(s, "keeper_lanterns"),
      text: "The lanterns remember you, suit-wearer. That is rare for a suit.",
    },
    { when: () => true, text: "Walk soft. The island was here before the walls." },
  ],
};
/** idle barks in the vault, keyed to milestones (said once each, when you walk near) */
export const BARKS: Record<NpcId, (Line & { id: string })[]> = {
  sal: [
    { id: "sal-new", when: (s) => s.stats.extracts === 0, text: "Psst! You! The suit! Over here." },
    {
      id: "sal-back",
      when: (s) => s.stats.extracts > 0 && !qs(s).done.includes("sal_roadmap"),
      text: "Alive AND carrying? Talk to me.",
    },
    { id: "sal-bonk", when: (s) => s.stats.bonkOuts > 0, text: "Bonked? Happens. Usually to other people." },
    { id: "sal-boss", when: (s) => done(s, "sal_payroll"), text: "I'm framing a banana from that payroll." },
    { id: "sal-tuesday", when: (s) => s.salMovedIn, text: "Fresh stock Tuesday. Don't ask where from. From Tuesday." },
    {
      id: "sal-hedge",
      when: (s) => qs(s).notes.includes("note_sal_receipt"),
      text: "You read the receipt. Good. Reading's a skill. So's hedging.",
    },
  ],
  fence: [
    {
      id: "fence-wall",
      when: (s) => !s.base.items.some((i) => i.def === "fence"),
      text: "Build me a window. I can't fence through a wall.",
    },
    { id: "fence-goods", when: (s) => s.reserved.length > 0, text: "I smell merchandise. Unrelated: I smell nothing." },
    { id: "fence-rich", when: (s) => s.money >= 400, text: "Have you considered a tax-free vault? Asking for me." },
    { id: "fence-hat", when: (s) => s.stats.extracts >= 1, text: "That hat. Have we... no. Next, please." },
    { id: "fence-three", when: () => false, text: "Three. Don't say three. Say 'a few'." }, // said after a sale that ends in 3 (story/vault.ts afterSale)
  ],
  radio: [
    { id: "radio-hi", when: () => true, text: "Testing, testing. Is this thing on? Is that a banana?" },
    {
      id: "radio-cove",
      when: (s) => unlocked(s, "dest:plantation"),
      text: "Chatter says the foreman wants his map back. Ha.",
    },
    {
      id: "radio-flare",
      when: (s) => done(s, "radio_flare"),
      text: "Pirates on nine, bandits on four, my mum on two.",
    },
    {
      id: "radio-fist",
      when: (s) => unlocked(s, "dest:plantation"),
      text: "The Sleeper rolled over. Three gangs filed for bankruptcy to be safe.",
    },
    {
      id: "radio-tech",
      when: (s) => s.stats.extracts > 0,
      text: "Breaking! BananaGPT raises another round. Nobody knows what it does. Valuation: yes.",
    },
  ],
  keeper: [],
  barney: [
    {
      id: "barney-armchair",
      when: (s) => qs(s).tutorial === "done",
      text: "Back in my chair. The view's the same. So's the debt.",
    },
    {
      id: "barney-rich",
      when: (s) => s.money >= 500,
      text: "Five hundred bananas. I had that once. Then I had a lawyer.",
    },
    {
      id: "barney-boss",
      when: (s) => done(s, "sal_payroll"),
      text: "Bonked the foreman? I used to do his books. Badly. On purpose.",
    },
    {
      id: "barney-case",
      when: (s) => qs(s).tutorial !== "on" && s.stats.extracts >= 2,
      text: "Good clasp on that briefcase. They stopped making those. I'd know.",
    },
    {
      id: "barney-ledger",
      when: (s) => qs(s).notes.includes("note_foreman_ledger"),
      text: "'The Warden's cut.' Mm. Shocking handwriting, that foreman.",
    },
    {
      id: "barney-count",
      when: (s) => s.money >= 200,
      text: "Two hundred. Somebody ought to be writing this down. Somebody is.",
    },
  ],
};
export const CHATTER: (string | string[])[] = [
  [
    "The Warden says nobody's paid her a banana in twenty years.",
    "The foreman says he pays weekly.",
    "One of them's lying. Or there's a third thing.",
  ],
  [
    "Funniest switchboard call: a banker ordering one garden statue.",
    "Three in the morning. Paid in bullion. Rich people.",
  ],
  "Mainland news. Thrift & Trust posts record profits. Thrift & Trust also asks customers to stop asking to see the vault.",
  "BananaCoin is up forty percent. It's a coin backed by a banana. Nobody's checked on the banana.",
  "BananaGPT answers slower at lunchtime. Engineers call it a known issue. They're also at lunch.",
  "The Tuesday boat's in. Don't ask me who's on it. Ask Sal. He always knows. Funny, that.",
  "They say the Sleeper's holding something in his fist. Nobody's got close enough to read it.",
  "My mum radioed. Says I sound thin. It's a radio, Mum.",
  "Bigfoot filed his taxes again. On time. The Bureau thinks it's a prank. Every year.",
  "Mainland news: BananaGPT raised another round. Nobody knows what it does. Investors say that's the point.",
  // the alien twist's one demo plant (LORE.md "Elonkey Muskey, the alien twist"): a parody name, no photo, voice, real
  // company or politics
  "Elonkey Muskey's rocket has landed in the sea again. He calls it 'a water-based Moon'.",
  "The Peel Gang thinks the foreman's ledger is a cookbook. It sort of is.",
  "Hired Guns charge by the day. The gangs pay by the banana. Somebody's losing that maths.",
  "A lookout keeps seeing green lights over the north jungle. He also keeps drinking.",
  "The Warden ordered forty robots. Thirty-nine are missing. One's in a barn.",
  "Grove Keepers trade by the mangrove water. Be polite. They were here first.",
  ["Rum Runners' ship, anchored off the cove.", "Waiting on the tide, the rum, or a green flare.", "Mostly the rum."],
];
/** the Businessman's own lines as choice buttons in the dialogue panel (the story bible: his voice in the demo). Each
 *  is said once: "you" is his line, "reply" theirs */
export const RESPONSES: { id: string; npc: NpcId; when: (s: SaveV1) => boolean; you: string; reply: string[] }[] = [
  {
    id: "barney-whose",
    npc: "barney",
    when: (s) => done(s, "dial_crate"),
    you: "Whose is it?",
    reply: ["Ask me when you're a Senior Manager."],
  },
  {
    id: "sal-twelve",
    npc: "sal",
    when: (s) => qs(s).seen.includes("line:sal-counts"),
    you: "I remember twelve. Good ones, too.",
    reply: ["That's the spirit. Twelve's a career."],
  },
  {
    id: "fence-monetise",
    npc: "fence",
    when: (s) => s.stats.extracts >= 1,
    you: "It's not a hole. It's a ground-floor opportunity.",
    reply: ["Please don't sell me the vault. I've seen the vault."],
  },
];
