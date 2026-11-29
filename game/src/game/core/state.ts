// Shared raid state. Modules import G instead of passing a dozen references around.
import * as THREE from "three";
import type { Stage } from "../render/stage";
import type { Faction, Rig, GunView, GunFx, Gear, SaveV1 } from "../contracts";
import type { Input, Intent } from "./input";
import { gunOf } from "../combat/guns";
import { newGunInHand, newHandling, newReloadLoop } from "../combat/gun-in-hand";
import { createSwimState } from "../actors/swim-state";
import { noRounds, type Caliber } from "../combat/calibers";
import { PACK_CAPACITY } from "../loot/equipment-data";

/** a gun- or cutlass-carrying enemy's fighting state (ai/gunners.ts runs it) */
type ArmedEnemy = {
  faction: Faction;
  gun: string;
  view: GunView;
  blade: THREE.Object3D | null;
  glint: THREE.Mesh;
  loaded: number;
  burst: number;
  fireT: number;
  yaw: number;
  /** what it shoots at: a player or an enemy of a hostile faction */
  target: TargetRef;
  cover: { x: number; z: number } | null;
  relayAt: number;
  memoryAt: number;
  melee: boolean;
};

export type Enemy = {
  id: number;
  kind: "wild" | "bandit" | "brute" | "sleeper";
  rig: Rig;
  /** in the air (the foreman's leap, ai/bossleap.ts): passes over bodies and props until it lands */
  aloft?: boolean;
  p: THREE.Vector3;
  vel: THREE.Vector3;
  face: number;
  hp: number;
  max: number;
  state: string;
  t: number;
  actionT: number;
  home: THREE.Vector3;
  group?: string;
  tag?: string;
  path: { x: number; z: number }[];
  repath: number;
  flash: number;
  hitAt?: number;
  stolen: string[];
  carry: string[];
  zs: number;
  quiet: number;
  lastSeen: THREE.Vector3 | null;
  lostT: number;
  rang?: Rang | null;
  ring?: THREE.Mesh;
  stripe?: THREE.Group;
  alertMark?: THREE.Sprite;
  active: boolean;
  down: boolean;
  downT: number;
  hatOff?: boolean;
  gear?: Gear;
  gearSeed?: number;
  /** raid time it may wake (staggered activation, ai/encounters.ts); fauna = a hostile animal run by ai/fauna.ts */
  wakeAt?: number;
  fauna?: "boar" | "croc";
  /** a test target (tools/gunfeel.mjs bench): counts as active (the aim magnet sees it, as it sees a real enemy) but
   *  runs no AI and never moves */
  still?: boolean | "knock"; // "knock": also slides from hits (the feel captures show the hit reaction)
  armed?: ArmedEnemy;
  /** who knocked it out and how, when a player did (combat/bullets.ts knockOut; a co-op guest's own, from the host's
   *  hit message): the weapon (a gun id or "briefcase") and whether the last hit was a headshot. Jobs with a weapon or
   *  headshot condition count it for the player who landed it (story/raid.ts) */
  ko?: { by: Player; weapon: string; head: boolean };
  /** where floating UI over this body anchors (ui/hud.ts health bar, a bark bubble): the top of the body right now, for
   *  a rig whose clips lift the hands over the head or lay it flat (the foreman, ai/bosspose.ts bossTop). Without
   *  it the HUD uses bounds.height */
  top?: (out: THREE.Vector3) => THREE.Vector3;
};
export type Rang = {
  p: THREE.Vector3;
  from: THREE.Vector3;
  dir: THREE.Vector3;
  t: number;
  out: number;
  mesh: THREE.Object3D;
  owner: Enemy;
  hitDone: boolean;
  back: boolean;
};
/** anything you search with E (G1.5 rows 18, 27): a generic crate (tiered, fixed rewards), a typed container or a
 *  knocked-out enemy's body. session = the search (loot/search.ts): per-item reveal, kept between openings.
 *  opened = searched out (nothing left to reveal or take); started = the lid is up / the search has begun */
export type Crate = {
  id: number;
  x: number;
  z: number;
  tier: "wood" | "green" | "gold";
  fixed?: string;
  obj: THREE.Object3D;
  opened: boolean;
  search: number;
  items: string[] | null;
  beam?: THREE.Object3D;
  kind?: "crate" | "container" | "body";
  type?: import("../loot/containers").ContainerType;
  label?: string;
  socket?: string;
  session?: import("../loot/search").SearchSession | null;
  started?: boolean;
  enemy?: Enemy;
  r?: number;
  note?: string;
};
/** an item lying in the world as its own model (G1.5 row 04+). p = where it is (x, z; y = its height while it flies),
 *  v = velocity while thrown (Duckov's toss: rotation frozen), rest = settled. obj comes from a per-model pool */
export type Pickup = {
  id: number;
  item: string;
  p: THREE.Vector3;
  obj: THREE.Object3D;
  vy: number;
  landed: boolean;
  t: number;
  n?: number;
  v?: THREE.Vector3;
  key?: string;
  land?: number;
};

/** a player in this session (not a connection, an enemy id or a platform account) */
export type PlayerId = number & { readonly __player: unique symbol };
/** a persistent profile (the save a player plays and settles into); the browser's one save is "local" */
export type ProfileId = string & { readonly __profile: unique symbol };
/** the browser's one profile (its save is localStorage "bv_g1", core/save.ts profileKey) */
export const LOCAL_PROFILE = "local" as ProfileId;
/** what a hit or an attack is aimed at: a player or an enemy, never an untagged number */
export type TargetRef = { kind: "player"; id: PlayerId } | { kind: "enemy"; id: number };

/** the run counters a raid's results and the bot logs read (one set per player) */
export const freshLog = () => ({
  crates: 0,
  kills: {} as Record<string, number>,
  killsBy: { pistol: 0, briefcase: 0 },
  shots: 0,
  hits: 0,
  hurt: 0,
  rolls: 0,
  swaps: 0,
  missed: 0,
  firstShot: -1,
  firstCrate: -1,
  firstRoll: -1,
  breaks: [] as string[],
  value: 0,
});

/** a new player with the starting values the hero always had (core/raid.ts and home/bunker.ts set up a raid or the
 *  vault on top of these) */
export function createPlayer(id: PlayerId, profileId: ProfileId, local: boolean) {
  return {
    id,
    profileId,
    /** this machine shows and controls it */
    local,
    /** its commands come from the test bot (main.ts sets it with the command source; the bot keeps to the land) */
    bot: false,
    /** this step's command (core/input.ts or the bot fills it; main.ts reads it once per step) */
    intent: null as unknown as Intent,
    rig: null as unknown as Rig,
    gun: null as unknown as GunView,
    fx: null as unknown as GunFx,
    /** where the hero stands: the rig root's own position vector once a raid starts (core/raid.ts) */
    pp: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    /** the walking speed its controller chose last step (actors/player.ts; a co-op guest sends it, core/net) */
    walkSpeed: 0,
    moveYaw: 0,
    aimYaw: 0,
    aimPoint: new THREE.Vector3(),
    /** set by the pose when the gun in hand is off the aim (carried, canted by a reload): where its muzzle would be
     *  on the aim, in the world. A shot fired in that moment leaves from there (combat/combat.ts shoot), so a carry
     *  never moves where rounds start. When inactive, the shot uses the gun model’s muzzle. */
    aimedMuzzle: { position: new THREE.Vector3(), active: false },
    hp: 100,
    maxHp: 100,
    stamina: 100,
    staminaDelay: 0,
    sprinting: false,
    painT: 0,
    armor: 0,
    weight: 0,
    iframes: 0,
    alive: true,
    useItem: null as null | { id: string; t: number; time: number },
    ads: false,
    /** WEAPON SLOTS (combat/arsenal.ts; POLISH_FINDINGS 17). slot = the gun in hand (0 = key 1, 1 = key 2); each gun
     *  keeps its own loaded rounds (loaded[slot], Duckov stores them on the gun item); reserve = loose rounds by
     *  caliber. drawT = seconds since the last draw (Duckov holdStadyTime 0.15 s: no firing before it); burst =
     *  rounds left in a burst */
    slot: 0 as 0 | 1,
    loaded: [0, 0] as [number, number],
    reserve: noRounds(),
    drawT: 9,
    burstLeft: 0,
    /** loaded rounds in the gun in hand (the reload loop and the HUD read and write this) */
    get mag(): number {
      return this.loaded[this.slot];
    },
    set mag(v: number) {
      this.loaded[this.slot] = v;
    },
    /** reserve rounds that fit the gun in hand (Duckov shows and reloads only the matching type) */
    get ammo(): number {
      const c = activeCaliber(this);
      return c ? this.reserve[c] : 0;
    },
    /** rounds are pack stacks (loot/rounds.ts): a tool setting the count goes through them */
    set ammo(v: number) {
      const c = activeCaliber(this);
      if (c) ammoHooks.set?.(this as unknown as Player, c, v);
    },
    magSize: 8,
    fireCd: 0,
    fireT: 1,
    reloadT: -1,
    reloadPaused: false,
    /** the sim time (raidT) of the last unspent trigger pull (combat/trigger.ts; -Infinity: none) */
    pullAt: -Infinity,
    reloadTime: 1.2, // seconds the current reload takes (combat/reload.ts); reloadT is its 0..1 progress, -1 = none
    meleeT: -1,
    meleeHit: false,
    meleeCd: 0,
    rollT: -1,
    rollDir: new THREE.Vector3(),
    rollCd: 0,
    skidT: 0,
    rollBuffer: 0,
    hurtT: -1,
    pack: [] as string[],
    packSlots: PACK_CAPACITY.baseSlots as number,
    pouchSlots: 2,
    /** which cell of the pack each item sits in (loot/cells.ts; loot/pack-cells.ts keeps it in step with the pack) */
    cells: [] as (string | null)[],
    /** pack cells the player locked: Sort and Store all leave them alone (Duckov's hover + L) */
    locked: new Set<number>(),
    gear: null as unknown as Gear,
    equipping: null as null | { inst: string; slot: keyof Gear; source: "pack" | "worn"; t: number; time: number },
    equipmentEvents: [] as {
      type: "equipped" | "interrupted" | "hit" | "broken";
      slot?: keyof Gear;
      inst?: string;
      message?: string;
      crit?: boolean;
      damage?: number;
    }[],
    lockTarget: null as Enemy | null,
    extract: { id: "", t: 0 },
    zipping: null as null | { t: number; len: number },
    discovered: new Set<string>(),
    area: "",
    log: freshLog(),
    lootCtx: { raid: 0, cratesOpened: 0, usefulFound: 0, emptyStreak: 0, ammoFound: 0, orderNeeds: [] as string[] },
    // ---- per-player state that used to be module singletons (code-health D, co-op prep; ARCHITECTURE.md "The
    // players"): each system keeps its part here and acts on the player it is handed
    /** the gun in hand, its handling and the reload in progress (combat/gun-in-hand.ts) */
    hand: newGunInHand(),
    handling: newHandling(),
    reloadLoop: newReloadLoop(),
    /** which gun model is mounted on the rig's hand (combat/arsenal.ts mountActiveGun) */
    gunViewId: "",
    /** in the water (actors/swim.ts) */
    swim: createSwimState(),
    /** the footstep clock and the dry-trigger latch (actors/player.ts) */
    stepT: 0,
    dryLatch: false,
    /** the dash's afterimages and speed lines (actors/dash.ts): time into the dash (-1: none), the next of each, and
     *  the rig mesh they copy */
    dashFx: { t: -1, nextGhost: 0, nextLine: 0, src: null as THREE.SkinnedMesh | null },
    /** seconds of the bonk-out beat before the raid ends (core/raid.ts) */
    bonkT: 0,
    /** its HP last step (world/interact.ts: a hit cancels a held interaction), and the portal or extraction fade it is
     *  in (held meanwhile) */
    interact: { lastHp: 100, fading: false },
    /** the crate it is searching, and the pickup E would take this step (loot/loot-search.ts) */
    searching: null as Crate | null,
    selectedPickup: null as Pickup | null,
    /** the pacing bot's healing reserve and what its pinned plan still needs this raid (core/needs.ts; set at
     *  deploy) */
    botHealingReserve: 0,
    botAmmoReserve: 0,
    botPlanNeeds: {} as Readonly<Record<string, number>>,
  };
}
export type Player = ReturnType<typeof createPlayer>;
/** loot/rounds.ts fills it at boot (main.ts initRaidLoot): the pack's rounds are items, not a number to overwrite */
export const ammoHooks = { set: null as null | ((hero: Player, cal: Caliber, n: number) => void) };
export type PlayerLog = Player["log"];

/** the caliber of the gun in this player's active slot (null: empty slot or melee). The guns are the profile's: the
 *  local player's profile is G.save */
export function activeCaliber(p: Player): Caliber | null {
  const inst = G.save?.guns?.[p.slot]?.inst;
  if (!inst) return null;
  return gunOf(inst)?.caliber ?? null;
}

export const G = {
  stage: null as unknown as Stage,
  /** this machine's keyboard, mouse and pad (the local player's command source reads it) */
  input: null as unknown as Input,
  save: null as unknown as SaveV1,
  scene: "creator" as "creator" | "bunker" | "raid" | "summary" | "map",
  time: 0,
  raidT: 0,
  hitStop: 0,
  seed: 1,
  rng: Math.random as () => number,
  /** the players in this session (core/players.ts): the demo has one, the local hero. Each hero's own state is on
   *  its Player; G keeps the shared world */
  players: [createPlayer(1 as PlayerId, LOCAL_PROFILE, true)],
  enemies: [] as Enemy[],
  crates: [] as Crate[],
  pickups: [] as Pickup[],
  rangs: [] as Rang[],
  bot: false,
  /** this raid's rolled encounters (ai/encounters.ts): what spawned where, for the logs */
  encounters: [] as { id: string; count: number }[],
  /** this raid is Uncle Barney's tutorial raid (story/tutorial.ts; set before the spawn): the AI may read it to keep
   *  the monkeys near the spawn unarmed and few (the story side thins them after the spawn) */
  tutorialRaid: false,
  factionLog: {
    shots: { wild: 0, hired: 0, pirate: 0 },
    alerts: 0,
    landings: 0,
    damage: {} as Record<string, number>,
    deathCause: null as string | null,
  },
};
/** a draw that changes the game: the raid's seeded stream (core/rngs.ts explains the two kinds of randomness) */
export const simRandom = (): number => G.rng();
export const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
export const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
