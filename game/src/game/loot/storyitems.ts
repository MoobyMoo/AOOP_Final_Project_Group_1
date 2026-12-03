// Story items (LORE.md "Story in the demo", G1.5 row 40): the readable lore notes (item kind "note"), the quest items
// the jobs ask for, and the Grove Keeper's carving. Data only, no imports from loot/tables.ts (tables spreads these
// into ITEMS), so there is no import cycle. Where each one turns up is world data: world/map/grove.ts STORY_SOCKETS.
//
// Notes are ordinary owned items ("type@uuid", Sol's ledger): you find one in a container or on the ground, click it
// in the loot or Tab screen to read it (that counts for quests, core/quests.ts), and the Fence buys the paper for a
// banana. Quest items are kind "key": they sort to the top of the pack (the cheek pouch keeps them through a bonk-out),
// the Fence never sells them, and the job that wants them takes them at turn-in.
import type { ItemDef } from "../contracts";

/** reveals = a secret cache id: reading the note marks it on your map and it turns up from the next raid on
 *  (story/raid.ts; G1.5 row 51 "secret caches revealed by reading certain notes") */
export type NoteDef = { id: string; title: string; where: string; text: string; reveals?: string };
/** each note is under 60 words, in LORE.md's voice: satire, short punchy lines, the island's crooked economy */
export const NOTES: NoteDef[] = [
  {
    id: "note_radio_service", title: "Tower Radio Service Log", where: "the watchtower sack",
    text: "Emergency transmitter test: carrier 7, bandwidth 3, polarity AMBER. Set all three at the vault console. A reply from the rescue channel should give the smugglers' anchorage coordinates. Keep this sheet dry. Nobody has ordered a replacement since the ferry sank.",
  },
  {
    id: "note_guard_log",
    title: "Checkpoint Guard Log",
    where: "the checkpoint guard's lunchbox",
    text: "Day 41. Nothing to report. Day 42. A bandit stole my lunch. Day 43. The bandit brought my lunch back and ate it in front of me. Day 44. The foreman says guard his road map with my life. It's in my coat. My coat is on the wall. I'm at lunch.",
  },
  {
    id: "note_foreman_ledger",
    title: "The Foreman's Ledger (the real one)",
    where: "the plantation office safe",
    text: 'Bananas harvested: 4,000. Bananas reported: 400. Difference: "rot." Paid: two Hired Guns to sit on this safe and look tough. The Warden\'s cut: one crate a week. My cut: the rest. Note to self: burn this ledger. Note to self: buy matches.',
  },
  {
    id: "note_foreman_tally",
    title: "The Foreman's Ledger (the official one)",
    where: "Foreman Knucklebark's pockets",
    text:
      "Bananas harvested: 400. Bananas reported: 400. Everything in order. Signed, the Foreman. " +
      "(Over the page, in pencil: BONKS: |. Over the next page: Banana bread. Four brown bananas, one egg, " +
      "a lot of butter. Do not tell the crew.)",
  },
  {
    id: "note_pirate_iou",
    title: "Rum Runner IOU",
    where: "the smugglers' picnic at the cove",
    reveals: "saltbeard",
    text: "I.O.U. one chest of the good bananas, payable when the green flare goes up over the cove. Signed, Captain Saltbeard of the Rum Runners. Witnessed by: a parrot. Interest: also the parrot.",
  },
  {
    id: "note_alien_report",
    title: "Lookout's Strange Report",
    where: "under the camp watchtower",
    text: "To the boss. At midnight a green light came down over the north jungle. It hummed. The trees went quiet. I did not drink anything. I drank a little. Requesting a transfer, or binoculars that see less.",
  },
  {
    id: "note_grove_board",
    title: "Carved Keeper Board",
    where: "by the Grove Keeper's camp in the mangrove",
    text: "Carved deep, between rows of leaf marks: THE ISLAND WAS HERE BEFORE THE WALLS. WALK SOFT IN THE MANGROVE. TAKE FRUIT, NOT ROOTS. THE LANTERN-KEEPER TRADES BY THE WATER. WHOEVER HARMS A KEEPER TRADES WITH NO ONE.",
  },
  {
    id: "note_merc_invoice",
    title: "Hired Guns Invoice #0071",
    where: "the overseer's coat in the plantation office",
    text: "Client: the Plantation Foreman. Service: two Hired Guns in matching vests, to stand by one safe and look expensive. Rate: 30 bananas a day, helmets extra. Late fee: we take the safe. Thank you for choosing Hired Guns. We're already behind you.",
  },
  {
    id: "note_ferry_manifest",
    title: "Prison Ferry Manifest",
    where: "the ferry guard's coat",
    text: "Passengers: one. Crime: creative accounting, 312 counts. Luggage: one suit, one briefcase, one bowler (prisoner refused to part with it). Destination: the Island. Return trip: none scheduled. Captain's note: he tried to sell me a timeshare. I nearly bought it.",
  },
  {
    id: "note_gang_dues",
    title: "Peel Gang Dues Book",
    where: "the gang boss's safe at the camp",
    reveals: "gang",
    text: "Monthly dues: 5 bananas. Members who paid: 0. Members who say they paid: all of them. Treasury: one button, some string and an IOU from Sal. Boss says the next one who robs the gang gets thrown out of the gang. Nobody got the joke.",
  },
  {
    id: "note_robot_memo",
    title: "Warden's Memo: Prototype R-1",
    where: "the barn's parts bins",
    text: 'To all staff. Security prototype R-1 was shipped to the plantation barn by mistake. Do not open its panel. Do not feed it bananas. Do not say "audit" near it. If it starts counting, leave the barn. The Warden. P.S. Who ordered forty robots?',
  },
  // a hint at the later acts' twist (LORE.md "The tech boom and the twist"): intriguing, gives nothing away, gates
  // nothing
  {
    id: "note_courier_slip",
    title: "Mainland Courier Slip",
    where: "the ferry's guard locker, where the captain kept the mail",
    text: "SEALED. CAPTAIN'S EYES ONLY. A certain investor, V.P., will make the crossing once the exile's enterprise is worth the trip. Extend every courtesy. Ask nothing. Our usual arrangement applies. Burn after reading. (Pressed in green wax: a bank seal, filed off. Badly.)",
  },
];
export const noteOf = (id: string) => NOTES.find((n) => n.id === id);
/** items with writing on them: clicking one reads its note (the Warden's crate and its label) */
export const READS_AS: Record<string, string> = { warden_crate: "note_crate_label" };
export const isNote = (type: string) => NOTES.some((n) => n.id === type);

/** Uncle Barney's tutorial note: in the crate he leaves by the hatch on your first raid (story/tutorial.ts) */
NOTES.push({
  id: "note_barney_welcome",
  title: "Barney's Welcome Note",
  where: "Barney's crate by the hatch",
  // the audit's rewrite 2: the same jokes and warnings, shown in three chunks (dialogue.ts paperHtml)
  text:
    "Opened a crate? Congratulations. That's most of the job. Take what fits. Run from what doesn't. " +
    "Get home before it gets you. The hatch ring is home. Tab opens your pack. M opens the map. " +
    "Don't trust Sal. Do work for him. B.",
});
// ---- the story bible's demo plants (research/story/STORY_BIBLE.md section 8): text as written
NOTES.push(
  {
    id: "note_timeshare_brochure",
    title: "Soggy Timeshare Brochure",
    where: "the flotsam pile on Exile Beach",
    text: "BANANAVILLE. Paradise, eventually. Own one week a year on an unspoiled tropical island. Phase One opens soon. Ocean views. No neighbours. No refunds. Small print: artist's impression. Island not yet visited by vendor. (The print date is twenty years old. It still says soon.)",
  },
  {
    id: "note_lookout_second",
    title: "Lookout's Second Report",
    where: "the lookout's lunch at Lookout Bend",
    text: "To the boss. The green light came back. Three small shapes got out. They had luggage. One held up a paper, pointed at the beach, then at the paper, then at the beach. They looked let down. I know that look. I've been to the cove. Still requesting those binoculars.",
  },
  {
    id: "note_sal_receipt",
    title: "Receipt for a Warning",
    where: "Foreman Knucklebark's pockets, with the payroll",
    text: "RECEIVED from Foreman Knucklebark: 15 bananas. FOR: advance warning that one (1) suit is coming for the payroll. Warning was accurate and is non-refundable. Thank you for your business. Signed, S. Notarised by S. Witnessed by S., who was passing.",
  },
  {
    id: "note_crate_label",
    title: "Label on the Warden's Crate",
    where: "the Warden's crate from the loading yard",
    text: "TO: THE WARDEN. WEEKLY. THIS WAY UP. Under the stencil, an older address shows through in neat pencil: c/o The Vault, Exile Beach. Collection: Thursdays, after dark. Signed for: in pencil, then rubbed out. Every week. For twenty years.",
  },
  {
    id: "note_trust_page",
    title: "Trust Ledger, Page One",
    where: "the filing behind Barney's armchair",
    text: 'HELD IN TRUST. Account 0001. Collected weekly from every gang on the island, billed as "the Warden\'s cut" because they pay that faster. Withdrawals in twenty years: none. Biscuits bought with it: none. Not even the cheap ones. Account holder: has not called. Counted every Sunday. B.L.',
  },
  {
    id: "note_bottle_80",
    title: "Quarterly Return No. 80",
    where: "a bottle on the tide line at Exile Beach",
    text: "Quarterly return No. 80. New arrival on the morning ferry. One suit, one briefcase, one bowler. Opening balance: nil. Prospects: appalling. Confidence: also appalling, in the other direction. I give him a year. I gave myself a year. The first exile.",
  },
  {
    id: "note_bottle_81",
    title: "Quarterly Return No. 81",
    where: "a bottle on the tide line at Exile Beach",
    text: "Quarterly return No. 81. He sold a coconut today and called it revenue. He's right, which is the annoying part. Entered under income. First entry in that column since I got here. I had to rule a new line. The first exile.",
  },
  {
    id: "note_bottle_82",
    title: "Quarterly Return No. 82",
    where: "a bottle on the tide line at Exile Beach",
    text: "Quarterly return No. 82. To whom it may concern at the Bureau. If any of these arrive, please send a stamp. I'm running low on bottles and the corks are giving me a look. Yours in arrears, the first exile.",
  },
  {
    id: "note_alien_voucher",
    title: "Laminated Voucher",
    where: "the sealed saucer pod",
    text: "ADMIT ONE FAMILY. WEEK 32. OCEAN VIEW. BANANAVILLE, PHASE ONE. Check in at reception. Non-refundable. On the back, in a neat and very strange hand, something that looks like a complaint. It runs to nine pages.",
  },
);
/** the bottle notes wash up in this order, one per raid, after Barney's "Bottle Post" */
export const BOTTLE_NOTES = ["note_bottle_80", "note_bottle_81", "note_bottle_82"];
/** the secret caches a note reveals: what the map calls them */
export const CACHE_LABEL: Record<string, string> = {
  saltbeard: "Saltbeard's buried chest",
  gang: "The Peel Gang's rainy-day stash",
};
/** Uncle Barney's ledger of island tips: the lore codex in the Notes tab, his last tutorial reward (codex:barney) */
/** unlock = a ledger page that needs a job first (the ninth, "Trust", is paid by Dial's "Follow the Crate") */
export const BARNEY_LEDGER: { title: string; text: string; unlock?: string }[] = [
  {
    title: "Crates first",
    text: 'Crates first, questions later. The second question is usually "was that a bandit?" The answer is usually yes.',
  },
  {
    title: "The cheek pouch",
    text: "The first two slots of your pack come home even if you get bonked. Put the good stuff there. Put the road maps there.",
  },
  {
    title: "Noise",
    text: "A crate lid draws monkeys. A gunshot draws all of them. The briefcase is quiet. So is running away.",
  },
  {
    title: "The ring",
    text: "The hatch ring wants five seconds of you standing in it. Getting hit doesn't stop the count. Panicking does.",
  },
  {
    title: "Weight",
    text: "Past three-quarters of your load you waddle. A waddling businessman is a bandit's favourite businessman.",
  },
  {
    title: "Who pays",
    text: "Sal pays in jobs, the Fence pays in bananas, I pay in advice. Guess which one's worth the most. Don't answer that.",
  },
  {
    title: "Notes",
    text: "Read every note. Half of them are lies and the other half are maps. Some are both. Those are the good ones.",
  },
  {
    title: "Further out",
    text: "Further from the hatch, better crates. Also further to run. The island charges interest either way.",
  },
  {
    title: "Trust",
    text: "Never steal from a client. Steal for a client. It's the same work and you sleep better. I haven't slept in twenty years, but that's the armchair.",
    unlock: "codex:tip9",
  },
];
export const STORY_ITEMS: Record<string, ItemDef> = {
  ...Object.fromEntries(
    NOTES.map((n) => [
      n.id,
      {
        id: n.id,
        name: n.title,
        icon: "📜",
        rarity: "common" as const,
        value: 1,
        maxStack: 1,
        kind: "note" as const,
        weight: 0.05,
      },
    ]),
  ),
  // quest items: kind "key" keeps them safe from the Fence and in the cheek pouch. Tiers (loot/tiers.ts, Duckov
  // quality): notes are paper worth a banana, Petty (q1); the two quest items Premium (q3: blue, a 1 s reveal, never
  // slowed down); the carving is a trophy, Boardroom (q5)
  comms_antenna: { id: "comms_antenna", name: "Antenna Coil", icon: "📡", rarity: "rare", value: 0, maxStack: 1, kind: "key", weight: 0.8 },
  comms_regulator: { id: "comms_regulator", name: "Power Regulator", icon: "🔋", rarity: "rare", value: 0, maxStack: 1, kind: "key", weight: 1.2 },
  comms_receiver: { id: "comms_receiver", name: "Marine Receiver", icon: "📻", rarity: "rare", value: 0, maxStack: 1, kind: "key", weight: 1 },
  launch_engine: { id: "launch_engine", name: "Marine Engine", icon: "⚙️", rarity: "rare", value: 0, maxStack: 1, kind: "key", weight: 36 },
  launch_fuel: { id: "launch_fuel", name: "Sealed Fuel Tank", icon: "🛢️", rarity: "rare", value: 0, maxStack: 1, kind: "key", weight: 4 },
  launch_navigation: { id: "launch_navigation", name: "Navigation Unit", icon: "🧭", rarity: "rare", value: 0, maxStack: 1, kind: "key", weight: 0.8 },
  road_map: {
    id: "road_map",
    name: "Foreman's Road Map",
    icon: "🗺️",
    rarity: "uncommon",
    value: 0,
    maxStack: 1,
    kind: "key",
    weight: 0.1,
  },
  cove_flare: {
    id: "cove_flare",
    name: "Cove Signal Flare",
    icon: "🧨",
    rarity: "uncommon",
    value: 0,
    maxStack: 1,
    kind: "key",
    weight: 0.3,
  },
  // the Grove Keeper's trade good: an epic curiosity (it goes on the trophy wall), priced above what the Fence pays
  // the story bible's demo items: Barney's bottles (food and trash finds), the Warden's crate (heavy: you waddle)
  empty_bottle: {
    id: "empty_bottle",
    name: "Empty Bottle",
    icon: "🍾",
    rarity: "common",
    value: 2,
    maxStack: 1,
    kind: "sell",
    weight: 0.4,
  },
  warden_crate: {
    id: "warden_crate",
    name: "The Warden's Crate",
    icon: "📦",
    rarity: "rare",
    value: 0,
    maxStack: 1,
    kind: "key",
    weight: 36,
  },
  // a build material only a job pays (research/look/vault/PROGRESSION.md: the Coupon Press needs it): Sal's hedge
  printing_plate: {
    id: "printing_plate",
    name: "Printing Plate",
    icon: "🖨️",
    rarity: "rare",
    value: 0,
    maxStack: 1,
    kind: "key",
    weight: 1.2,
  },
  keeper_carving: {
    id: "keeper_carving",
    name: "Keeper Seed Carving",
    icon: "🪵",
    rarity: "epic",
    value: 70,
    maxStack: 1,
    kind: "sell",
    weight: 0.4,
  },
};
/** the item tag's one line about each (ui/itemcopy.ts BLURB style) */
export const STORY_BLURBS: Record<string, string> = {
  road_map: "The foreman's map of the inland roads. Sal wants it: with it, the pod can fly you to the plantation road.",
  cove_flare:
    "A green flare the Rum Runners answer. Keep it in your stash and the pod can drop you at Smuggler's Cove.",
  keeper_carving:
    "A seed pod carved into a tiny lantern by the Grove Keepers. Collectors pay well. The trophy wall pays better.",
  empty_bottle: "An empty bottle. Barney calls it a postal service. I call it inventory.",
  warden_crate: "Heavy for a crate addressed to nobody in particular. Click it to read the label.",
  printing_plate: "An engraving plate for coupons. Sal swears it's for coupons. The Coupon Press takes it.",
  ...Object.fromEntries(NOTES.map((n) => [n.id, "A note. Click it to read it."])),
};
