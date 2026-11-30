// Rendered 3D item icons: public/icons/<id>.png, one 256 x 256 transparent PNG per icon (G1.5 row 08, the icon spec
// in POLISH_FINDINGS 6: same camera for every icon, 30 degrees down and 35 degrees off the front, soft key light,
// only the object in the frame). Shown in 90 px inventory cells at 1080p, so 256 px covers 2x displays too.
// The ammo is icons v2 (research/look/icons_v2/NOTES.md), the guns icons v3 (research/look/icons_v3/NOTES.md): a gun
// lies along the diagonal and runs out of its square, which it fills in a cell (ui/loot6.css .ico.gun).
// Built from the Blender models in tools/items/; the ids are the short loot ids (ui/itemicon.ts maps the table ids
// to them), the wearable ids in actors/wearables.ts, and the typed containers (kit_build.ts container(type)).
// tools/items/compose.py fails if this list and the rendered set drift apart.
const ICON_IDS: string[] = [
  // loot
  "bunch",
  "coconut",
  "rope",
  "plank",
  "golden",
  "honey",
  "gear",
  "spring",
  "boomerang",
  "mango",
  "compass",
  "idol",
  "smoothie",
  "bandage",
  "firstaid",
  "ammo",
  // the other calibers, by caliber id (tools/items/models_ammo.py); the one above is the .45 box
  "ammo_rifle",
  "ammo_shell",
  "ammo_sniper",
  "ammo_plasma",
  "key",
  "extmag",
  "radio_key",
  // animal drops (ai/fauna.ts)
  "meat",
  "hide",
  // wearables: head, face, back
  "bowler",
  "tophat",
  "fedora",
  "cap",
  "hardhat",
  "pith",
  "beanie",
  "crown",
  "shades",
  "aviators",
  "monocle",
  "eyepatch",
  "goggles",
  "heartglasses",
  "banditmask",
  "satchel",
  "bigpack",
  "cratepack",
  // G1-23 loot gear: head, face, body, back, ears (tools/items/icon_gear.py stages the rig meshes), plus the bound suit
  "pot_helmet",
  "coconut_helmet",
  "warden_helmet",
  "snorkel",
  "leaf_vest",
  "life_jacket",
  "peel_jacket",
  "bamboo_plate",
  "coconut_cuirass",
  "warden_vest",
  "sack",
  "walkman",
  "radio_headset",
  "suit",
  // G1.5 row 26: the boss escorts' gear
  "guard_helmet",
  "guard_plate",
  // weapons (tools/items/icon_kingpin.py stages the game GLB)
  "kingpin",
  // the kit guns, by gunId (tools/items/icon_guns.py stages public/models/guns/<gunId>.glb)
  "pocket_change",
  "golden_parachute",
  "peel_sprayer",
  "cash_flow",
  "insider_trader",
  "bootleg_rifle",
  "contraband_carbine",
  "board_meeting",
  "pipe_dream",
  "coconut_cracker",
  "the_audit",
  "bean_counter",
  "long_ledger",
  "hostile_takeover",
  "zapper",
  // Kingpin attachments, by their node id in attachments.glb (tools/items/icon_attachments.py stages that GLB)
  "att_sight_holo",
  "att_sight_2x",
  "att_muzzle_comp",
  "att_muzzle_supp",
  "att_mag_ext",
  "att_laser",
  // typed loot containers, for the looting screen and the map legend: iconUrl(`cont_${type}`)
  "cont_weapon",
  "cont_food",
  "cont_ammo",
  "cont_parts",
  "cont_medical",
  // G2 containers (tools/blender/build/g_containers.py)
  "cont_lunchbox",
  "cont_toolbox",
  "cont_medcabinet",
  "cont_safe",
  "cont_trash",
  "cont_sack",
  "cont_jacket",
  // Factions v0.2 (tools/items/icon_factions.py): the Rum Runners' gear and the three things you open
  "tricorn",
  "pirate_bandana",
  "pirate_coat",
  "cutlass",
  "cont_treasure",
  "cont_alien_pod",
  "npc_robot_r1",
  // Progression v0.2 (tools/items/models_econ.py): the sealed lockboxes by tier, the factory's inputs and outputs
  "lockbox_fine",
  "lockbox_uncommon",
  "lockbox_rare",
  "lockbox_epic",
  "paper",
  "ink",
  "premium_bunch",
  "machine_parts",
  // the story bible's plants (tools/items/models_story.py): the Warden's crate, Barney's bottles, the saucer's voucher
  "warden_crate",
  "empty_bottle",
  "bottle_note",
  "voucher",
];

const KNOWN = new Set(ICON_IDS);

/** True when a rendered icon exists for this id (callers can fall back to the emoji otherwise). */
export function hasIcon(id: string): boolean {
  return KNOWN.has(id);
}

/** URL of the rendered icon. There is one 256 px file per icon; hiDpi is accepted for older callers and ignored. */
export function iconUrl(id: string, hiDpi = false): string {
  void hiDpi;
  return `${import.meta.env.BASE_URL}icons/${id}.png`;
}
