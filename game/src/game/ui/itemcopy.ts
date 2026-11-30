// What an item is and does, for the item card (UI v3 G1.5 row 24 "find out what an item does" without help; UI v6 cut
// it to a kind tag and label/value rows). Numbers come from the systems (combat/weapons.ts HEALS, loot/equipment.ts);
// the words live here.
import { HEALS } from "../combat/weapons";
import { FOODS } from "../core/survival-data";
import { itemType } from "../loot/instances";
import { equipDef } from "../loot/equipment";
import { itemDef } from "../loot/items";
import { gearRows, SLOT_NAME } from "./equipui";
import { attachmentDef, SLOT_LABEL, statLines, type StatLine } from "../loot/attachments";
import { TIERS } from "../loot/tiers";
import { CLASS_LABEL, gunOf } from "../combat/guns";
import { CALIBERS, isCaliber } from "../combat/calibers";
import { STORY_BLURBS } from "../loot/storyitems";

/** the tier names (loot/tiers.ts) */
const RARITY: Record<string, string> = Object.fromEntries(Object.values(TIERS).map((t) => [t.key, t.name]));
/** one short line about the thing itself, written as the Businessman would label it */
const BLURB: Record<string, string> = {
  banana: "A bunch of island bananas. The Fence takes them by the crate.",
  coconut: "Heavy, hairy and worth a little at the Fence.",
  vine_rope: "Strong jungle rope. Smuggler Sal is always short of it.",
  golden_banana: "A banana that is somehow gold all the way through.",
  honey_pot: "Wild honey in a clay pot. Sells well.",
  paper: "A ream of office paper. The coupon press eats it.",
  ink: "A green ink cartridge. Very convincing green.",
  premium_bunch: "Ripened in the vault, polished by hand. The Fence pays extra.",
  machine_parts: "Pressed from scrap in the vault. Precise, shiny, very sellable.",
  lockbox_fine: "Sealed tight. The odds are printed on the tag. The Fence has the key.",
  lockbox_uncommon: "Sealed tight. The odds are printed on the tag. The Fence has the key.",
  lockbox_rare: "An executive's lockbox. Heavy. Rattles promisingly.",
  lockbox_epic: "A boardroom lockbox with a brass seal. Somebody important lost this.",
  old_gear: "A rusty cog from the plantation machines. Sal wants these.",
  sunset_mango: "The island's best mango. Collectors pay for it.",
  brass_compass: "An old ship's compass. It still points north.",
  banana_idol: "A carved idol the Sleeper guards. Worth a fortune.",
  smoothie: "Thick banana smoothie. Slow to drink, heals a lot.",
  bandage: "A banana-leaf wrap. Quick to put on, heals a little.",
  firstaid: "A proper first-aid kit from the ferry.",
  boomerang: "A bandit's banana boomerang. Sells as a curiosity.",
  ammo45: "Pistol and SMG rounds: the Kingpin and every .45 gun take them.",
  ammo_rifle: "Rifle rounds for assault rifles and the machine gun.",
  ammo_shell: "Shotgun shells, five pellets in each.",
  ammo_sniper: "Long, heavy sniper rounds.",
  vine_key: "Opens the vault door. Get it home and it stays on your keyring.",
  radio_key: "Opens the radio shack.",
  plantation_seal: "The workshop seal from the Old Plantation.",
  spring: "A coiled spring. Useful for repairs.",
  plank: "A sturdy plank. Heavy for what it is worth.",
  kingpin: "A sturdy .45 pistol. Lose it and the case outside the hatch has another.",
  briefcase: "Your briefcase. Swing it with V when the gun runs dry.",
};

/** the item card's words (UI v6, mockup "Pack"): a short kind tag for the white pill, the label/value rows, and an
 *  attachment's stat lines (each marked better or worse for you). How to use it is the card's buttons, not a
 *  sentence */
export type ItemCopy = {
  name: string;
  rarity: string;
  tag: string;
  blurb: string;
  rows: [string, string][];
  lines?: StatLine[];
};
export function itemCopy(inst: string): ItemCopy {
  const d = itemDef(inst),
    e = equipDef(inst),
    id = itemType(inst);
  const r = RARITY[d.rarity] ?? "Common";
  let rows: [string, string][] = [],
    lines: StatLine[] | undefined,
    tag = "Valuable";
  let blurb = BLURB[id] ?? STORY_BLURBS[id] ?? "";
  if (e) {
    rows = gearRows(inst);
    tag = e.bound ? "Yours for good" : `${SLOT_NAME[e.slot]} gear`;
  } else if (FOODS[id]) {
    tag = "Food";
  } else if (d.kind === "heal") {
    const h = HEALS[id];
    if (h)
      rows = [
        ["Heals", `${h.heal}`],
        ["Takes", `${h.time} s`],
        ...(h.uses ? [["Uses", `${h.uses}`] as [string, string]] : []),
      ];
    tag = "Healing";
  } else if (d.kind === "gun") {
    const g = gunOf(inst);
    if (g) {
      blurb = g.blurb;
      tag = g.bound ? "Yours for good" : CLASS_LABEL[g.cls];
    }
  } else if (d.kind === "ammo") {
    const cal = id.split("~")[0];
    rows = [["Caliber", isCaliber(cal) ? CALIBERS[cal].short : "—"]];
    tag = "Ammo";
  } else if (d.kind === "note") {
    tag = "Note";
  } else if (d.kind === "key") {
    tag = id === "road_map" || id === "cove_flare" ? "Job item" : "Key";
  } else if (d.kind === "attachment") {
    const a = attachmentDef(id);
    lines = statLines(id);
    blurb = a?.blurb ?? blurb;
    tag = a ? `${SLOT_LABEL[a.slot]} part` : "Gun part";
  } else if (d.kind === "lockbox") {
    tag = "Lockbox";
  } else if (d.kind === "part") {
    tag = "Part";
  }
  return { name: d.name, rarity: r, tag, blurb, rows, lines };
}
