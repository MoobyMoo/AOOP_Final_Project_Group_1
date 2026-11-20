// Banana Grove's loot sockets: the crates and the containers, placed in the pieces' own frames (at()), so they are
// built once every place call has run: grove.ts calls crateSockets() and containerSockets() after them.
// Split from grove.ts (code-health D).
import type { CrateSocket } from "./types";
import { at } from "./grove-kit";

/** Generic crate sockets: the fixed ones (key, vault, Sleeper, shrine, radio) and the north's tiered crates. The demo
 *  slice's own loot is in CONTAINER_SOCKETS (typed, G1.5-27); loot/sockets.ts picks per raid from both.
 *  Tiers rise with distance from the hatch and behind contested doors. */
export const crateSockets = (): CrateSocket[] => [
  // (G1.5-27: the slice's generic sockets in the ferry, the cove, the lookout, the camp, the plantation and the
  // mangrove became typed containers, CONTAINER_SOCKETS below.) Peel Gang camp: the key is up the tower, far from both
  // gates
  { ...at("watchtower", 0.2, 0.25), tier: "gold", fixed: "key", y: 3.07 },
  // Penal Colony: the yard, the locked evidence cell, the back yard; the vault and the shrine are gated
  { x: 59.4, z: 9.4, tier: "wood" },
  { ...at("cellblock", 5.4, 2.8), tier: "gold", in: "cellblock" },
  { x: 79, z: 9, tier: "wood" },
  { x: 82.2, z: -28.4, tier: "gold", fixed: "vault", y: 0.44 },
  { x: 64.2, z: -19.6, tier: "gold", fixed: "secret" },
  // the radio shack, the stash on the camp's north road, the bomber
  { ...at("radio", 0.3, 0.2), tier: "green", fixed: "radio", in: "radio" },
  {
    x: -72,
    z: -8.7,
    tier: "wood",
  } /* sockets nudged 0.5-0.9 u clear of the next collider (G1.5-12): an outdoor crate turns at random */,
  { x: -59.6, z: -50.3, tier: "green" },
  { x: -73.5, z: -39, tier: "wood" },
  // the hollow: the Sleeper's own chest and a stash at the tree's back
  { x: 8, z: -64, tier: "gold", fixed: "sleeper" },
  { x: -13, z: -54, tier: "green" },
  { x: -33.4, z: -55.6, tier: "wood" },
  // the falls: beside the pool, and in the nook behind the water
  { x: 55.4, z: -58.6, tier: "wood" },
  { x: 68.6, z: -83, tier: "green" },
  { x: 74.6, z: -40.4, tier: "wood" },
  // the river checkpoint and the landing
  { ...at("hut-north", -0.7, 0), tier: "wood", in: "hut-north" },
  { ...at("boathouse", 1.1, 0.4), tier: "green", in: "boathouse" },
  { x: 31.5, z: -104.5, tier: "wood" },
  { x: -54.4, z: -100.6, tier: "wood" },
  // the grotto
  { x: 173.6, z: 33, tier: "gold" },
  { x: 157.6, z: -27.6, tier: "gold" },
  { x: 146.6, z: 67.4, tier: "wood" },
];
/** Foreman Knucklebark's encounter (ai/boss.ts, Sol's numbers): the loading yard on the road from the fork to the
 *  plantation's south gate. radius = his yard (ai/bossdata.ts BOSS.yard; there is no leash: once he has seen you he
 *  hunts you for the raid). The retreat is the way out you can always take (south to the fork, then west along the
 *  trail); npm run sim checks it, and that a sprinting hero beats him from the yard to the hatch. */
/** Typed containers (G1.5-27): Sol's five pools (loot/containers.ts CONTAINERS) placed by his rules, which follow the
 *  room: ammo tins at guard posts, food baskets in kitchens and camps, parts crates by workshops and boats, medical
 *  boxes at rest and treatment spots, weapon crates in the two secured places. Budget 8 food, 6 ammo, 8 parts, 4
 *  medical, 2 weapon (DEMO_CONTAINER_BUDGET); loot/sockets.ts spawns a type-balanced share of them each raid. Each is
 *  its own model (kit_build container(type)), so it reads before you open it. Interior ones square up with their
 *  building. */
export type ContainerSocket = {
  id: string;
  type:
    | "weapon"
    | "food"
    | "ammo"
    | "parts"
    | "medical"
    | "lunchbox"
    | "toolbox"
    | "medcabinet"
    | "safe"
    | "trash"
    | "sack"
    | "jacket";
  x: number;
  z: number;
  y?: number;
  in?: string;
  yaw?: number;
  note: string;
  /** spawns every raid (the grotto's den: worth the trip) */
  always?: boolean;
  /** hung on a wall (Fable's cont_medcabinet and cont_jacket: the origin on the wall plane at its foot, the box 0.8
   *  up): no floor blocker; yaw turns its front (+z) into the room */
  wall?: boolean;
};
export const cs = (
  id: string,
  type: ContainerSocket["type"],
  p: { x: number; z: number },
  note: string,
  o: Partial<ContainerSocket> = {},
): ContainerSocket => ({ id, type, x: p.x, z: p.z, note, ...o });
export const containerSockets = (): ContainerSocket[] => [
  // food: picnics, galleys, harvests, kitchens
  cs("beach-picnic", "food", { x: -44.2, z: 97.2 }, "beach picnic by the flotsam"),
  cs("ferry-galley", "food", at("ferry", -0.4, -0.6), /* was behind cell 01's bars */ "the ferry's galley", {
    in: "ferry",
  }),
  cs("palm-harvest", "food", { x: 10.6, z: 67.4 }, "a palm harvest under the trees"),
  cs("camp-kitchen", "food", { x: -58.6, z: 27.6 }, "the camp's kitchen fire"),
  cs("farm-kitchen", "food", at("farmhouse", 3.6, 1.7), "the farmhouse kitchen", { in: "farmhouse" }),
  cs("cove-picnic", "food", { x: -78.4, z: 100.4 }, "the smugglers' picnic"),
  cs("lookout-fire", "food", { x: -35.0, z: 61.8 }, "the lookout's cookfire"),
  cs("farm-porch", "food", { x: -1.6, z: 17.8 }, "the farmhouse porch"),
  // ammo: guard posts
  cs(
    "ferry-locker",
    "ammo",
    at("ferry", -2.0, 2.0),
    /* off the sand drift, clear of the way in */ "the ferry's guard locker",
    { in: "ferry" },
  ),
  cs("hut-post", "ammo", { x: 11.0, z: 74.6 }, "the checkpoint guard's post"),
  cs("camp-gatepost", "ammo", { x: -54.8, z: 39.0 }, "the camp's south gate post"),
  cs("barn-sentry", "ammo", at("barn", -1.0, -2.0), "the barn sentry", { in: "barn" }),
  cs("lookout-post", "ammo", { x: -40.9, z: 57.8 }, "the bandit lookout"),
  cs("yard-tin", "ammo", { x: -7.4, z: 43.4 }, "the foreman's yard"),
  // parts: workshops, wrecks, boats, machines
  cs("beach-wreck", "parts", { x: 31.4, z: 101.2 }, "a wreck's worth of flotsam on the beach"),
  cs("ferry-engine", "parts", { x: 58.8, z: 103.2 }, "by the ferry's stern"),
  cs("hut-bench", "parts", { x: 9.0, z: 74.2 }, "the checkpoint hut's workbench, round the back"),
  cs("camp-workshop", "parts", { x: -71.4, z: 36.8 }, "the camp's workshop by the crate stacks"),
  cs("barn-parts", "parts", at("barn", 1.0, 1.2), "the barn's parts bins", { in: "barn" }),
  cs("cove-repair", "parts", { x: -84.8, z: 102.6 }, "the cove boat's repair kit"),
  cs("tractor", "parts", { x: 10.4, z: 29 }, "the rusted tractor"),
  cs("zip-tower", "parts", { x: 16.7, z: 7.5 }, "the zipline tower"),
  // medical: rest and treatment
  cs(
    "ferry-aid",
    "medical",
    at("ferry", 1.3, -0.6),
    /* was on the steps up to the bow deck */ "the ferry's first aid",
    { in: "ferry" },
  ),
  cs("checkpoint-bunk", "medical", { x: -4.8, z: 72.6 }, "the checkpoint's bunk"),
  cs("camp-tent", "medical", { x: -57.4, z: 22 }, "the camp's treatment tent"),
  cs("farm-bedside", "medical", at("farmhouse", -3.4, 1.4), "the farmhouse bedside", { in: "farmhouse" }),
  // weapon: the secured places
  cs(
    "hut-rack",
    "weapon",
    { x: 11.4, z: 76.6 },
    // inside, the hut is too small to stand beside it (bot softlock, G1.5 matrix)
    "the checkpoint's locked rack, behind the hut",
  ),
  // the population pass (G1.5): the small, frequent containers (Duckov's trash cans, toolboxes, cabinets) where they
  // make sense: junk and sacks round the camps and the beach, toolboxes by benches, lunchboxes where people eat,
  // pockets in jackets left on bunks and lines, safes in the office, the gang boss's corner and the smugglers' hall
  cs("beach-junk", "trash", { x: -39.2, z: 100.6 }, "the flotsam pile"),
  cs("beach-sack", "sack", { x: 36.6, z: 102.6 }, "a washed-up supply sack"),
  cs("cove-sack", "sack", { x: -85.6, z: 95.6 }, "the smugglers' supplies"),
  cs("bunk-lunch", "lunchbox", { x: -5.9, z: 72 }, "the guard's lunch"),
  cs("cart-sack", "sack", { x: -16.2, z: 68.4 }, "the looted cart's load"),
  cs("cart-tools", "toolbox", { x: -20.8, z: 63.6 }, "the cart's toolbox"),
  cs("lookout-lunch", "lunchbox", { x: -39.2, z: 61.4 }, "the lookout's lunch"),
  cs("yard-tools", "toolbox", { x: 12.3, z: 55 }, "the foreman's bench"),
  cs("camp-junk", "trash", { x: -48.5, z: 17 }, "the camp midden"),
  cs("camp-tools", "toolbox", { x: -70, z: 32 }, "the lean-to bench"),
  cs("tower-sack", "sack", { x: -72.4, z: 22.6 }, "under the watchtower"),
  cs("boss-safe", "safe", { x: -73.9, z: 28.9 }, "the gang boss's corner"),
  cs("fire-lunch", "lunchbox", { x: -63.6, z: 22 }, "by the cookfire"),
  cs("office-safe", "safe", at("farmhouse", -0.6, 1.4), "the plantation office", { in: "farmhouse" }),
  cs("farm-lunch", "lunchbox", at("farmhouse", -0.4, -1.0), "the farmhouse table", { in: "farmhouse" }),
  cs("yard-junk", "trash", { x: 8.6, z: 18.6 }, "the yard's scrap heap"),
  cs("field-sack", "sack", { x: -7.6, z: 34.6 }, "a harvest sack by the rows"),
  cs("jetty-sack", "sack", { x: 44.4, z: 68.4 }, "the jetty's landed supplies"),
  cs("bw-ammo", "ammo", { x: 64.4, z: 43.4 }, "a sentry's tin on the boardwalk"),
  cs("swamp-food", "food", { x: 55, z: 52 }, "a basket left on the boardwalk"),
  cs("hub-tools", "toolbox", { x: 46.2, z: 51.6 }, "the boardwalk hub"),
  cs("bw-junk", "trash", { x: 66.6, z: 45.6 }, "rubbish on the boardwalk"),
  cs("hall-safe", "safe", { x: 174.6, z: 30.2 }, "the smugglers' strongroom"),
  cs("hall-junk", "trash", { x: 160.4, z: 22.6 }, "the smugglers' midden"),
  cs("mouth-sack", "sack", { x: 157, z: 60 }, "a sack by the grotto mouth"),
  cs("roots-tools", "toolbox", { x: 157.8, z: -21.2 }, "a toolbox in the root chamber"),
  cs("hall-lunch", "lunchbox", { x: 162.6, z: 28.2 }, "the smugglers' supper"),
  cs("roots-cabinet", "medical", { x: 151.2, z: -19.6 }, "a medicine chest in the root chamber"),
  // the medicine cabinet hangs on the farmhouse partition's west face, between its door and the table (the north wall's
  // free stretch is a window) Fable's coat rack (cont_jacket): wall-mounted like the cabinet (the origin on the wall's
  // inner face at its foot, the rack 0.8 up, 0.30 proud, 1.22 wide), facing into the room. Each sits on a bare stretch
  // of wall, read from the building's own colliders: clear of its windows (the low wall segments), doors, shelves,
  // beds, the desk and the stove. The farmhouse: the main room's west wall between the corner shelf and the side door;
  // the plantation office: the partition's east face beside the beds. The camp has no huts with walls: its rack hangs
  // on the palisade's inner face
  cs("hut-jacket", "jacket", { x: 5.8, z: 76.69 }, "the guard's coat on the hut wall", {
    in: "hut-south",
    yaw: 0,
    wall: true,
  }),
  cs("farm-jacket", "jacket", at("farmhouse", -5.84, -1.6), "a coat by the farmhouse side door", {
    in: "farmhouse",
    yaw: Math.PI / 2,
    wall: true,
  }),
  cs("office-jacket", "jacket", at("farmhouse", 2.16, -1.9), "the overseer's coat in the plantation office", {
    in: "farmhouse",
    yaw: Math.PI / 2,
    wall: true,
  }),
  cs("ferry-jacket", "jacket", at("ferry", 0.2, -2.74), "the ferry guard's coat on the hull", {
    in: "ferry",
    yaw: 0,
    wall: true,
  }),
  cs("camp-jacket", "jacket", { x: -77.7, z: 31.5 }, "a coat on the camp palisade", { yaw: Math.PI / 2, wall: true }),
  cs("farm-cabinet", "medcabinet", at("farmhouse", 1.84, 1.35), "the farmhouse medicine cabinet", {
    in: "farmhouse",
    yaw: -Math.PI / 2,
    wall: true,
  }),
  // the grotto (open in the demo): a smugglers' den, so ammo, parts and a weapon crate, every raid
  cs("hall-ammo", "ammo", { x: 166, z: 33.2 }, "the smugglers' hall", { always: true }),
  cs("hall-parts", "parts", { x: 178, z: 24.6 }, "the smugglers' stores", { always: true }),
  cs("mouth-weapon", "weapon", { x: 151, z: 59.4 }, "a smugglers' cache in the grotto mouth", { always: true }),
  cs("barn-shelf", "weapon", at("barn", -0.6, 4.0), "the barn's secured shelf", { in: "barn" }),
  // the level pass (DEMO_LEVEL_DESIGN.md §4): the new places' clusters, and the isolated discoveries each with its
  // reason (map/level.ts ISOLATED_WHY)
  cs("keeper-larder", "food", { x: 25.8, z: 107.6 }, "the lighthouse keeper's larder"),
  cs("light-locker", "ammo", { x: 28.6, z: 112 }, "the keeper's locker at the lighthouse door"),
  cs("signal-tools", "toolbox", { x: -88.6, z: 59.2 }, "the flare-maker's kit at Signal Rock"),
  cs("signal-lunch", "lunchbox", { x: -91.2, z: 66.2 }, "the beacon watch's rations"),
  cs("signal-sack", "sack", { x: -84.4, z: 66.6 }, "smuggled goods waiting for the boat"),
  cs("crash-tools", "toolbox", { x: -27, z: 29.6 }, "the gang's salvage kit at the saucer"),
  cs("tape-sack", "sack", { x: -24.2, z: 27.6 }, "what the gang dragged off the saucer"),
  cs("east-drop", "lunchbox", { x: 82, z: 103.2 }, "a smugglers' drop past the ferry"),
  cs("east-tin", "ammo", { x: 78.6, z: 99.4 }, "the wreckers' tin"),
  cs("spit-chest", "sack", { x: -15.6, z: 118 }, "a sea chest the tide dropped on the spit"),
  cs("skiff-tools", "toolbox", { x: -46.6, z: 113.2 }, "the stranded skiff's toolbox"),
  cs("spring-lunch", "lunchbox", { x: -66.8, z: 49.8 }, "a smuggler's lunch by the spring"),
  cs("post-tin", "ammo", { x: 37.6, z: 5 }, "the Halfway Post's sentry tin"),
  cs("blind-kit", "medical", { x: 40.8, z: 30.6 }, "a hunter's kit in the blind"),
  cs("ford-sack", "sack", { x: -75.6, z: 62.6 }, "dropped at the ford in a hurry"),
];
