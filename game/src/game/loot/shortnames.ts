// Short labels for item cells and quick slots (the lead's phase 1 review: "Banana-...", "Jungle F..." were cut by CSS).
// Duckov's cells print a name band under the icon; ours print these, so a band never needs an ellipsis. The full name
// stays on the tooltip, the aria-label and everywhere else. A name that already fits needs no entry.
// tools/screens6.mjs renders every item's label in a real cell band and quick-slot band and fails on any overflow.
import { itemType } from "./instances";
import { itemDef } from "./raidloot";

export const SHORT: Readonly<Record<string, string>> = {
  banana: "Bananas", golden_banana: "Gold Nana", sunset_mango: "Mango", brass_compass: "Compass", banana_idol: "Idol",
  smoothie: "Smoothie", bandage: "Bandage", firstaid: "First Aid", boomerang: "Boomerang", honey_pot: "Honey",
  ammo45: ".45 Ammo", ammo_rifle: "Rifle Ammo", ammo_shell: "Shells", ammo_sniper: "Sniper", ammo_plasma: "Plasma",
  radio_key: "Radio Key", factory_parts: "Proto Parts", cutlass: "Cutlass", plantation_seal: "Seal", hide: "Hide",
  banana_notes: "Banknotes", paper: "Paper", ink: "Ink", premium_bunch: "Premium", machine_parts: "Parts",
  lockbox_fine: "Lockbox", lockbox_uncommon: "Lockbox", lockbox_rare: "Lockbox", lockbox_epic: "Lockbox",
  note_guard_log: "Guard Log", note_foreman_ledger: "Ledger", note_foreman_tally: "Tally Book",
  note_pirate_iou: "IOU", note_alien_report: "Odd Report", note_grove_board: "Board", note_merc_invoice: "Invoice",
  note_ferry_manifest: "Manifest", note_gang_dues: "Dues Book", note_robot_memo: "R-1 Memo",
  note_courier_slip: "Slip", note_barney_welcome: "Welcome", note_timeshare_brochure: "Brochure",
  note_lookout_second: "Report 2", note_sal_receipt: "Receipt", note_crate_label: "Label",
  note_trust_page: "Trust Page", note_bottle_80: "Return 80", note_bottle_81: "Return 81", note_bottle_82: "Return 82",
  note_alien_voucher: "Voucher", road_map: "Road Map", cove_flare: "Flare", empty_bottle: "Bottle",
  warden_crate: "Crate", printing_plate: "Plate", keeper_carving: "Carving",
  att_sight_holo: "Dot Sight", att_sight_2x: "2x Scope", att_muzzle_comp: "Comp", att_muzzle_horn: "Horn",
  att_mag_ext: "Ext Mag", att_mag_drum: "Drum Mag", att_mag_quick: "Fast Mag", att_laser: "Laser",
  att_laser_gold: "Gold Laser", att_grip_quick: "Foregrip", att_grip_steady: "Vine Grip",
  att_stock_crate: "Slat Stock", att_stock_padded: "Pad Stock",
  pocket_change: "Pocket", kingpin45: "Kingpin", kingpin: "Kingpin", golden_parachute: "Parachute",
  peel_sprayer: "Sprayer", insider_trader: "Insider", bootleg_rifle: "Bootleg", contraband_carbine: "Carbine",
  board_meeting: "Meeting", pipe_dream: "Pipe Dream", coconut_cracker: "Cracker", bean_counter: "Counter",
  long_ledger: "Long Gun", hostile_takeover: "Takeover",
  oar: "Oar", suit: "Suit", bowler: "Bowler", pot_helmet: "Pot", pith: "Pith Hat", coconut_helmet: "Coco Hat",
  guard_helmet: "Guard Hat", guard_plate: "Guard Vest", warden_helmet: "Riot Hat", goggles: "Goggles",
  heartglasses: "Hearts", banditmask: "Mask", snorkel: "Snorkel", leaf_vest: "Leaf Vest", life_jacket: "Life Vest",
  peel_jacket: "Peel Coat", bamboo_plate: "Bamboo", coconut_cuirass: "Cuirass", warden_vest: "Kevlar",
  bigpack: "Big Pack", cratepack: "Crate Pack", walkman: "Walkman", radio_headset: "Headset", tricorn: "Tricorn",
  pirate_bandana: "Bandana", pirate_coat: "Rum Coat",
};
/** the label a cell or quick slot prints for an item (its full name when that already fits) */
export function shortName(inst: string) {
  const id = itemType(inst);
  return SHORT[id] ?? itemDef(inst).name;
}
