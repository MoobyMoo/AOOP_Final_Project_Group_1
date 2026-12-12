// G1 worker contracts (v2, after the Fable advisor review items 29-31). Every parallel worker builds against these
// types; only the lead edits this file. Units: world units (1 u ~ 1 m), seconds, radians. +y up; yaw 0 faces +z.
// Gameplay owns all clocks: rigs and guns keep no timers of their own and must not allocate per frame.
import type * as THREE from "three";
import type { Rounds } from "./combat/calibers";
import type { EconSave, QuestSave, SettlementKey } from "./core/save-types";
export type { SettlementKey };

// ---------------------------------------------------------------- actors/ (Fable A: rig v2)
/** Everything the character creator sets (the body). DEFAULT_LOOK (actors/look.ts) = the brand Businessman (BRAND.md).
 *  Wearables are NOT part of the body: shades, hats and packs are gear on sockets (Duckov's CharacterModel has
 *  helmet/face/backpack/armor/hand sockets, and a helmet or mask can hide hair/mouth), so they can be swapped,
 *  found in raids and knocked off by hits. */
/** the armed factions (ai/factions.ts has their gear and presets) */
export type Faction = "wild" | "hired" | "pirate";
export type MonkeyLook = {
  v: 2;
  fur: string;
  face: string; // hex colours
  headSize: number; // -0.25..0.25 offset on the default head scale
  ears: { style: EarStyle; size: number }; // size 0.75..1.35
  eyes: { style: EyeStyle; spacing: number }; // spacing 0.85..1.15 (always modelled: visible when no face gear)
  brows: { style: BrowStyle; tilt: number }; // tilt -1 (worried)..1 (scheming)
  mouth: MouthStyle;
  suit: string;
  pants: string;
  tie: { style: TieStyle; color: string };
  tail: { curl: number }; // 0 (loose)..1 (tight curl)
  feet: { style: FeetStyle; color: string };
};
export type EarStyle = "round" | "pointy" | "floppy";
export type EyeStyle = "round" | "sleepy" | "sparkle" | "beady";
export type BrowStyle = "bold" | "thin" | "bushy" | "none";
export type MouthStyle = "smile" | "grin" | "smirk" | "toothy" | "whistle";
export type TieStyle = "tie" | "bowtie" | "none";
export type FeetStyle = "round" | "shoes";
/** EQUIPMENT (G1-23, Duckov CharacterEquipmentController: Armor/Helmat/FaceMask/Backpack/Headset slots). Gear is what
 *  you wear; it is loot, not creator cosmetics. Each slot holds an item INSTANCE string: "id" (full condition) or
 *  "id#d" with d = durability 0..100 (integer). parseInst/fmtInst live in loot/equipment.ts.
 *  Default Businessman: suit + bowler + shades + satchel, all BOUND (never lost, never sold). */
export type Gear = {
  head: string | null;
  face: string | null;
  body: string | null;
  back: string | null;
  ears: string | null;
};
export type WearSlot = keyof Gear;
export type Wearable = {
  id: string;
  slot: WearSlot;
  name: string;
  rarity: Rarity;
  hidesEars?: boolean;
  hidesBrows?: boolean;
  hidesTie?: boolean;
};
/** equipment stats (our numbers; Duckov mechanisms in research/duckov-re: CODE_FINDINGS 2.2 armor, FINDINGS E2 ranges).
 *  headArmor is used for enemy critical hits, bodyArmor for the rest: damage x 2 / (max(0, A - pen) + 2).
 *  An armor piece loses durability on every hit it mitigates; at 0 it gives no armor (still worn) until repaired. */
export type EquipDef = Wearable & {
  value: number;
  weight: number; // sale value at full condition (scales with durability), kg
  headArmor?: number;
  bodyArmor?: number; // 0..4 (head) / 0..4 (body)
  dur?: number; // has durability when set (max 100)
  packSlots?: number;
  maxWeight?: number; // back/body pockets: extra pack slots, extra carry kg
  perk?: {
    crit?: number;
    critDmg?: number;
    aim?: number;
    notice?: number;
    search?: number;
    heal?: number;
    hearing?: number;
    speed?: number;
  };
  // crit +chance 0..1, critDmg +mult, aim = magnet deg, notice = enemy notice-range factor (<1 = stealthier), search =
  // crate open-time factor (<1 faster), heal = heal amount factor, hearing = show enemy footsteps within N u, speed =
  // move factor
  bound?: boolean; // starter piece: never dropped on a bonk-out, never sold; goes home when replaced
};
/** non-player looks: wild monkeys, bandits (bandana, mask, striped shirt, sack), gorillas */
export type EnemyStyle = { kind: "wild" | "bandit" | "brute" | "sleeper"; seed: number };

export type RigAction =
  | "idle"
  | "run"
  | "fire"
  | "reload"
  | "melee"
  | "roll"
  | "hurt"
  | "throw"
  | "defeat" // monkey
  | "sleep"
  | "walk"
  | "windup"
  | "slam"
  | "charge"
  | "stunned"; // gorilla (+ idle, hurt, defeat)
export type SwimStroke = "idle" | "swim" | "sprint" | "drown";
export type RigState = {
  time: number; // gameplay clock (s), for loops (breath, tail, run cycle phase)
  speed: number; // u/s along moveYaw; drives the run cycle; strafing/backpedal must look right
  moveYaw: number; // legs/hips heading
  faceYaw: number; // upper body + head + arms aim heading (twist up to ~75 deg from moveYaw, beyond that the hips turn)
  action: RigAction;
  actionT: number; // 0..1 progress through timed actions (fire, reload, melee, roll, hurt, throw, windup, slam, defeat)
  // "long": the two-handed long-gun hold (SMG, rifle, shotgun, sniper, LMG)
  armed: "none" | "pistol" | "long" | "briefcase";
  flash: number; // 0..1 hurt/hit flash, per instance (never mutate shared materials)
  /** the long-gun hold (armed "long"): the off hand's point on the gun (gun space), how far the stock reaches behind
   *  the grip and the bore's height above it (gun units), and the gun's scale in the hand */
  hold?: { support: THREE.Vector3; reach: number; bore: number; scale: number } | null;
  /** where a held gun is: "ready" (the default) = on the aim, two hands on a long gun; "carry" = across the chest,
   *  muzzle up, for when it cannot fire (sprinting, a loot screen, a heal, the moment after a swap) */
  stance?: "ready" | "carry";
  /** how hard the gun in hand rocks the shooter back on a shot, against a rifle (actors/rig-tune.ts KICK_BY_CLASS) */
  kick?: number;
  /** 0..1: swimming in deep water (actors/swim.ts); `stroke` picks the loop (Fable's swim clips in monkey.glb):
   *  treading water, the dog paddle, the sprint crawl, or flailing while drowning */
  swim?: number;
  stroke?: SwimStroke;
  /** gorillas: a clip played on the full-body layer at actionT (ai/bossanim.ts), crossfading over `blend` s; null =
   *  the walk and idle blend only. When present it takes the place of `action` */
  clip?: string | null;
  blend?: number;
};
export interface Rig {
  root: THREE.Group; // gameplay sets root.position and root.rotation.y = moveYaw; pose() never moves root.position
  sockets: {
    handR: THREE.Object3D;
    handL: THREE.Object3D;
    back: THREE.Object3D;
    head: THREE.Object3D;
    face?: THREE.Object3D;
    body?: THREE.Object3D;
    ears?: THREE.Object3D;
  }; // monkeys also expose face/body/ears (G1-23); body armor is skinned, the body socket is for rigid extras
  bounds: { radius: number; height: number };
  pose(s: RigState): void;
  /** monkeys: the held gun's orientation in the world after pose(): level along aimYaw when the hold is ready,
   *  turned toward the carry or canted by a reload otherwise (actors/rig-hold.ts). The gun's view takes it. */
  aimGun?(out: THREE.Quaternion, aimYaw: number): THREE.Quaternion;
  /** monkeys: 0..1, how far the held gun is off the aim after pose() (0 = level along it) */
  readonly offAim?: number;
  /** monkeys: while offAim is above 0, where the grip would be with the gun on the aim (world) */
  readonly readyGrip?: THREE.Vector3;
  setLook?(look: MonkeyLook): void; // monkeys: rebuild the changed parts live (creator)
  fume?(k: number): void; // the Plantation boss enraged (phase 3): 0..1 blends a redder, angrier face
  dressBoss?(): void; // gorillas: the Plantation boss look (bigger, armor plates, head left bare: headshots count)
  shedPlates?(): void; // the Plantation boss in phase 3: his plates burst off (no shot glances after)
  setGear?(gear: Gear): void; // monkeys: swap wearables on the head/face/back sockets
  // detach a wearable (world space) for the hit gag; gameplay animates it and re-attaches via setGear
  knockOff?(slot: WearSlot): THREE.Object3D | null;
  dispose(): void;
}
// actors/rig.ts exports: createRig(plan: "monkey", look: MonkeyLook): Rig; createRig(plan: "monkey" | "gorilla", style:
// EnemyStyle): Rig actors/wearables.ts exports: WEARABLES: Wearable[], DEFAULT_GEAR: Gear, buildWearable(id):
// THREE.Object3D (for icons/pickups too) actors/look.ts exports: DEFAULT_LOOK, LOOK_PRESETS: {name, look}[],
// randomLook(rng), encodeLook(l): string, decodeLook(s): MonkeyLook | null Budget per rig: <= 8 draw calls, <= 6k
// triangles, zero allocation in pose().

// ---------------------------------------------------------------- combat/ (Fable B: the Kingpin .45)
export interface GunView {
  root: THREE.Group; // grip at origin, barrel along +z; long enough (>= 0.9 u incl. slide) to read at camera dist 40
  muzzle: THREE.Object3D;
  eject: THREE.Object3D;
  setVariant(v: { extMag: boolean }): void;
  /** fitted attachments (G1.5 row 36): shows each on its named socket (socket_sight / socket_muzzle / socket_mag /
   *  socket_rail) when the models are loaded; a slot with no model, or a gun with no sockets, shows nothing */
  setAttachments?(fitted: GunAtts): void;
  /** the fitted laser's beam origin (null with no laser, or no laser model) */
  laser?: THREE.Object3D | null;
  // fireT: 0..1 after a shot (slide back/forward), reloadT: 0..1 (or -1 = not reloading)
  pose(s: { fireT: number; reloadT: number }): void;
  /** how the monkey holds it: "one" = the pistol hold; "two" = a long gun, shouldered, the off hand on `support`
   *  (actors/rig.ts long-gun hold). Absent = "one". */
  hold?: "one" | "two";
  /** the off hand's target on the gun (gun space, under the fore-end / handguard), for "two" */
  support?: THREE.Object3D | null;
  /** how far the stock reaches behind the grip (gun units, positive = toward -z), for "two"; 0 = no stock */
  stockReach?: number;
}
export interface GunFx {
  // pooled; no per-shot allocation
  // flash + light + shell + tracer + impact puff
  fire(muzzle: THREE.Object3D, eject: THREE.Object3D, to: THREE.Vector3, hit: "enemy" | "wall" | "none"): void;
  update(dt: number): void;
  /** a bullet landed (projectile bullets call this on arrival instead of fire() drawing an instant tracer) */
  impact?(at: THREE.Vector3, dir: THREE.Vector3, hit: "enemy" | "wall"): void;
}
// combat/kingpin.ts exports: createKingpin(): GunView; createGunFx(scene: THREE.Scene): GunFx

// ---------------------------------------------------------------- world/kit (Fable C)
export type MatId = "matte" | "foliage" | "emissive";
/** geometry, not meshes: the world merges pieces per 16 u chunk (draw-call budget <= 700 per frame) */
export type KitPiece = {
  geo: THREE.BufferGeometry /* position, normal, color (vertex colours) */;
  mat: MatId;
  footprint: number;
  blocksMove: boolean;
  blocksShot: boolean;
  tall: boolean;
  /** a tall plant: the see-through clears it round the hero and the aim point (render/cutout.ts). Other tall pieces
   *  stay whole */
  veg?: boolean;
};
// ---------------------------------------------------------------- map v3 (G1-22, lead-owned)
/** collision shapes in a piece's local space (+y up, front +z, origin on the ground). move = blocks walking;
 *  shot = blocks bullets and LOS; low = waist-high cover (blocks walking, not shots or sight over it). */
export type Collider =
  | {
      t: "box";
      x: number;
      z: number;
      w: number;
      d: number;
      yaw?: number;
      move: boolean;
      shot: boolean;
      low?: boolean;
      id?: string;
    }
  | { t: "circle"; x: number; z: number; r: number; move: boolean; shot: boolean; low?: boolean; id?: string }
  | {
      t: "seg";
      ax: number;
      az: number;
      bx: number;
      bz: number;
      thick: number;
      move: boolean;
      shot: boolean;
      low?: boolean;
      id?: string;
    };
/** one placed kit instance in a map file. k = builder id ("palm", "building:cellblock", "wall:stone"...), o = builder
 *  options */
export type Placed = {
  k: string;
  x: number;
  z: number;
  yaw?: number;
  s?: number;
  o?: Record<string, unknown>;
  id?: string;
};
/** an enterable building (Duckov OcclusionFade + DarkRoomFade + Door, our implementation). All transforms in the
 *  building's local space; parts live under parts.root. */
export type BuildingDef = {
  pieces: KitPiece[]; // static merged geometry: floors, lower walls, interior props
  parts: Record<string, THREE.Object3D>; // must include root, roof (fades), upper (upper walls/front walls that fade)
  colliders: Collider[]; // walls, interior furniture, door leaves (door colliders carry the door id)
  interiors: { x: number; z: number; w: number; d: number; h: number }[]; // inside volumes: roof fade + dark tint
  doors: {
    id: string;
    leaf: string /* parts key */;
    axis: "y";
    open: number;
    breakable?: boolean;
    locked?: string; /* key item id */
  }[];
  lights: string[]; // parts keys of point-light anchors inside
  // breakable wall parts (collider carries the id)
  breakables?: { id: string; intact: string; debris: string; remains: string }[];
};
// world/kit_house.ts (Fable W2) exports preloadHouse(), building(id, opts?): BuildingDef, houseModule(name, opts?) for
//   one-off assembly. Each kit (nature/build/house) also exports collidersFor(k, o?): Collider[] for its placed pieces.

// world/kit2.ts exports builders (seeded rng param) returning KitPiece[] for: palm, broadTree, bush, fern, bigLeaf,
// bananaPlant,
//   rock, log, stump, crate(tier), barrel, sack, tent, campfire, lantern, fence, tarp, ruin pieces, vine door, raft,
//   hatch, driftwood/shells, plus the bunker room set. Lights/animated parts are returned separately as Object3D.

// ---------------------------------------------------------------- loot/ (Codex Sol)
/** ITEM TIERS (Duckov's item quality, POLISH_FINDINGS 17 "Item quality"): seven levels, index = Duckov quality 0..6.
 *  The keys are code names; loot/tiers.ts has our display names and colours. The four pre-tier names keep the
 *  quality they always mapped to (common 1, uncommon 3, rare 4, epic 5), so no item changes worth by the extension. */
export type Rarity = "junk" | "common" | "fine" | "uncommon" | "rare" | "epic" | "legendary";
// note = a readable lore note (loot/storyitems.ts); lockbox = a sealed box the Fence opens (loot/lockbox.ts)
type ItemKind = "sell" | "heal" | "key" | "ammo" | "attachment" | "part" | "wear" | "gun" | "note" | "lockbox";
export type ItemDef = {
  id: string;
  name: string;
  icon: string;
  rarity: Rarity;
  value: number;
  kind: ItemKind;
  maxStack: number;
  stack?: number;
  weight?: number;
};
export type CrateTier = "wood" | "green" | "gold";
export type RaidLootCtx = {
  raid: number;
  cratesOpened: number;
  usefulFound: number;
  emptyStreak: number;
  ammoFound: number;
  orderNeeds: string[];
};
// loot/tables.ts exports: ITEMS, CRATE_TABLES, rollCrate(tier, ctx, rng): string[] (may be [] = honest empty),
// rollEnemyDrop(kind, ctx, rng): string[] Seeded: never Math.random. Explicit probabilities, independent of list order.

/** GUN ATTACHMENTS (G1.5 row 36; Duckov's gun SlotCollection, research/duckov-re/POLISH_FINDINGS.md "Attachments").
 *  The Kingpin is a pistol, so it has a pistol's slots. Each holds an attachment item id (loot/attachments.ts) or null.
 *  Attachments carry stat modifiers (add, percent, multiply, applied in that order) onto the gun's handling stats. */
export type AttSlot = "sight" | "muzzle" | "mag" | "laser" | "grip" | "stock";
export type GunAtts = Record<AttSlot, string | null>;
/** WEAPON SLOTS (Duckov's primary / secondary gun slots, POLISH_FINDINGS 17): a gun instance
 *  ("contraband_carbine@uuid") and what is fitted on it. Index 0 = key 1, index 1 = key 2; the briefcase (V) is the
 *  melee slot and never leaves. */
export type GunSlot = { inst: string; atts: GunAtts };
export type GunSlots = [GunSlot | null, GunSlot | null];

/** a raid in progress, as saved (core/settlement.ts beginRaid writes it, settles it at the end) */
export type RaidCheckpoint = {
  id: string;
  participation?: SettlementKey;
  pack: string[];
  gear: Gear;
  guns?: GunSlots;
  world: string[];
  consumed: string[];
  x: number;
  z: number;
  ammo: Rounds;
  elapsed: number;
  origin: string[];
  introduced: string[];
  rounds?: Rounds;
  spentRounds?: Rounds;
  /** what happened this raid that a wager can ask about ("ko:boss"), noted by core/raid-journal.ts noteFeat */
  feats?: string[];
};

/** a settled raid: what was kept, lost, used and left behind (core/settlement.ts) */
export type Settlement = {
  id: string;
  finalMission?: { outcome: "escaped" | "failed" | "aborted"; stages: number;
    lastStep?: "activate" | "pickup" | "deliver" | "defend" | "board"; cause?: "timeout" | "defeated" | "interrupted";
    souvenir?: { character: string; raids: number; extracts: number; pet?: { name: string; species: import("./core/pets").PetSpecies } } };
  /** Optional debrief details; older settlements still appear in raid history. */
  report?: { finishedAt: number; kills: number; crates: number; difficulty?: "easy" | "normal" | "hard"; event?: string;
    jobs?: { title: string; text: string; ready: boolean }[]; advice?: string;
    damage?: { source: string; amount: number }[]; defeatCause?: string };
  participation?: SettlementKey;
  reason: string;
  kept: string[];
  lost: string[];
  consumed: string[];
  abandoned: string[];
  before: string[];
  after: string[];
  elapsed: number;
  value: number;
  bonus: number;
  rounds: { before: Rounds; after: Rounds; spent: Rounds; abandoned: Rounds };
};

// ---------------------------------------------------------------- core/save.ts (Codex Sol)
// v2 adds per-participant settlement keys (SettlementKey), v3 the creator's kit (look.x.kit, actors/kit.ts); v0-v2
// saves migrate in place with nothing lost.
export type SaveV1 = {
  quickCleared?: string[];
  survival: import("./core/survival").SurvivalState;
  activeRaid?: RaidCheckpoint;
  settlements?: Settlement[];
  /** Achievement rewards already claimed by this profile; absent on older saves. */
  achievementClaims?: string[];
  /** Item types this profile has owned; retained after selling, using or losing them. */
  discoveredItems?: string[];
  /** Date and objective ids for daily challenge rewards already paid. */
  dailyClaims?: string[];
  difficulty?: "easy" | "normal" | "hard";
  accessoryClaims?: string[];
  loadouts?: import("./core/loadouts").LoadoutPreset[];
  wishlist?: import("./core/wishlist").WishlistEntry[];
  trainingCourse?: { seconds: number; accuracy: number };
  trainingBests?: import("./home/training-records").TrainingBests;
  pets?: import("./core/pets").PetState;
  supplyPending?: import("./core/supplies").SupplyPending[];
  supplyReceipts?: string[];
  /** World seconds across solo raids; daytime lasts 420 seconds, nighttime 180. */
  worldTime?: number;
  shelters?: import("./core/shelter-state").ShelterRecord[];
  delivery?: string[];
  deployReceipt?: { id: string; paid: number };
  /** the briefcase, the melee you always have. An older save's `kingpin` here migrates to an ordinary owned Kingpin
   *  (core/settlement.ts identifySave; the 2026-11-29 death rule: a bonk-out loses the Kingpin too) */
  boundWeapons?: { briefcase: string };
  v: 3;
  createdAt: string;
  raids: number;
  money: number;
  /** loose rounds at home, per caliber (combat/guns.ts CALIBERS). Guns are unloaded at home: their rounds live here */
  ammo: Rounds;
  look: MonkeyLook;
  lookDone: boolean;
  gear: Gear;
  /** quick slots 3-8 (ui/quickslots.ts): "type|unit" for the bound stack, "" for an empty slot. Absent = none yet */
  quick?: string[];
  /** the home pack (Moo, 2026-11-28: the backpack works in the vault too): what you packed at home for the next raid.
   *  It goes out with you (core/raid.ts) and is empty while a raid owns the loadout; extraction still stashes the
   *  haul. Absent on older saves (= empty) */
  pack?: string[];
  locker: string[]; // gear = worn instances; locker = equipment and gun attachments kept at home (instances / ids)
  // pack dropped on a bonk-out: recoverable once next raid (Duckov corpse rule)
  satchel: { items: string[]; x: number; z: number } | null;
  upgrades: { mag: number; pack: number; heart: number };
  keys: string[];
  trophies: string[];
  reserved: string[]; // keys auto-kept, trophies shown in the bunker, order items reserved
  order: { id: string; progress: Record<string, number>; done: boolean } | null;
  fixtures: string[];
  salMovedIn: boolean;
  guns: GunSlots; // gun 1 / gun 2 with their attachments (the bound Kingpin starts in gun 1)
  stats: { bonkOuts: number; extracts: number; best: number };
  // the vault's built facilities (home/facilities.ts; G1.5 row 17). Old saves migrate to the old room's stations
  base: BaseLayout;
  // the banana ledger, net worth, factory lines, market, wagers (core/wallet.ts; Progression v0.2). core/save.ts always
  // fills it
  econ?: EconSave;
  // jobs, notes read, unlocks and the quest payout ledger (core/quests.ts; G1.5 row 40). core/save.ts always fills it
  quests?: QuestSave;
};
/** the vault's saved layout (Duckov BuildingManager save: building id, grid cell, rotation, tokens). x, z = the
 *  footprint's min-corner cell, r = quarter turns; tokens = facilities packed up into storage (placing one is free) */
export type BaseLayout = {
  v: 1 | 2;
  next: number;
  items: { uid: number; def: string; x: number; z: number; r: 0 | 1 | 2 | 3 }[];
  tokens: Record<string, number>;
  /** v2 (research/look/vault/PROGRESSION.md): a facility type's paid level (2 or 3; absent = 1) */
  levels?: Record<string, number>;
  /** the one pinned plan ("bench" to build, "lv:bench" its next level): its missing materials get the wrench badge */
  pin?: string;
  /** builds a load had to put back in storage (their cell is someone's now, or they no longer fit): the facility and
   *  why. `seen` once the vault has told you (home/storage-notice.ts); kept for the Notes log either way */
  moved?: { def: string; why: string; seen: boolean }[];
};
// core/save.ts exports: load(): SaveV1; save(s: SaveV1): void (called only at home); reset(): SaveV1; migrate(raw:
// unknown): SaveV1

// ---------------------------------------------------------------- core/bot.ts (Codex Sol)
export type BotView = {
  t: number;
  scene: "creator" | "bunker" | "raid" | "summary";
  player: {
    x: number;
    z: number;
    hearts: number;
    maxHearts: number;
    ammo: number;
    mag: number;
    reloading: boolean;
    rolling: boolean;
    packFree: number;
    packValue: number;
    /** both gun slots empty (core/botdrive.ts) */
    unarmed?: boolean;
  };
  enemies: {
    id: number;
    kind: EnemyStyle["kind"];
    x: number;
    z: number;
    state: string;
    hp: number;
    windup: boolean;
    awake: boolean;
  }[];
  /** starter: the starter case beside the arrival (loot/crates.ts STARTER_CASE) */
  crates: { id: number; x: number; z: number; tier: CrateTier; opened: boolean; starter?: boolean }[];
  pickups: { id: number; x: number; z: number; item: string }[];
  // tunnel opens once the grotto rubble is broken
  exits: { id: string; kind: import("./world/extraction").ExitKind; x: number; z: number; open?: boolean }[];
  stations: { id: "sell" | "bench" | "orders" | "ladder" | "mirror" | "sal"; x: number; z: number }[];
  walkable(x: number, z: number): boolean;
  path(fx: number, fz: number, tx: number, tz: number): { x: number; z: number }[];
  los(ax: number, az: number, bx: number, bz: number): boolean;
  raidT: number;
  money: number;
  raids: number;
  doorOpen: boolean;
  hasKey: boolean;
};
export type BotInput = {
  move: [number, number];
  aim?: [number, number];
  /** world height of the aim point (default chest height): aiming at a head */
  aimY?: number;
  fire?: boolean;
  melee?: boolean;
  roll?: boolean;
  interact?: boolean;
  reload?: boolean;
  heal?: boolean;
  buy?: "mag" | "pack" | "heart";
  ui?: "start" | "leave";
  /** draw gun 1 or 2 */
  swap?: 1 | 2;
};
// core/bot.ts exports: createBot(opts: { greed: number; reactionLag: number; seed: number }): { tick(v: BotView, dt:
// number): BotInput; events: object[] }
