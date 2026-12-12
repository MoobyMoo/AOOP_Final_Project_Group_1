import { sanitizeTrainingBests } from "../home/training-records";
import type { MonkeyLook, SaveV1, Gear, GunSlots } from "../contracts";
import { BOUND_KIT, SLOTS, equipDef, fmtInst, parseInst } from "../loot/equipment";
import { DEFAULT_LOOK, sanitizeLook, type MonkeyLookX } from "../actors/look";
import { KINGPIN, HEALS } from "../combat/weapons";
import { PRICES } from "../loot/tables";
import { ITEMS, itemDef } from "../loot/items";
import { EMPTY_GUN, isAttachment, sanitizeGun } from "../loot/attachments";
import { GUNS, gunOf } from "../combat/guns";
import { CALIBER_IDS, noRounds, type Rounds } from "../combat/calibers";
import { emptyBase, legacyArrivals, legacyBase, sanitizeBase } from "../home/facilities";
import { itemType, own } from "../loot/instances";
import { mergeStacks } from "../loot/stacks";
import { stashRounds } from "../loot/rounds-home";
import { claimDelivery, identifySave, isLockerItem, settleRaid, validateOwnership } from "./settlement";
import { freshQuests, grantArrivals, markArrived, qs, sanitizeQuests } from "./quests";
import { credit, freshEcon, sanitizeEcon } from "./wallet";
import { refreshMarket } from "../loot/market";
import { freshSurvival, sanitizeSurvival } from "./survival";
import { LOCAL_PROFILE, type ProfileId } from "./state";
import { migrateActiveRaid, migrateQuestLedgerKeys, migrateSettlements } from "./participation";
import { sanitizeAchievementClaims } from "./achievements";
import { rememberItemDiscoveries, sanitizeDiscoveries } from "./item-codex";
import { currentSaveSlot, slotSaveKey } from "./save-slots";
import { sanitizeDailyClaims } from "./daily-challenges";
import { isDifficulty } from "./difficulty";
import { sanitizeAccessoryClaims } from "./accessories";
import { sanitizeLoadouts } from "./loadouts";
import { sanitizeWishlist } from "./wishlist";
import { sanitizePets } from "./pets";
import { sanitizeSupplyPending } from "./supplies";
import { sanitizeShelters } from "./shelter-state";
import { syncMainStory } from "./main-story";

/** 3: the creator's cosmetic layer (actors/kit.ts: look.x.kit; v2's look.x.gear tints move onto it). 2: the
 *  per-participant settlement keys (core/participation.ts). 1 and older migrate on load */
export const SAVE_VERSION = 3 as const;

export function retainKeys(save: SaveV1, kept: readonly string[]) {
  for (const id of kept)
    if (itemDef(id).kind === "key" && !save.keys.includes(itemType(id))) save.keys.push(itemType(id));
}

/** Local characters have three slots. Slot 1 keeps the original key; other co-op profiles retain their own keys. */
export const profileKey = (profile: ProfileId = LOCAL_PROFILE) =>
  profile === LOCAL_PROFILE ? slotSaveKey(currentSaveSlot) : `bv_g1:${profile}`;
type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as RecordValue) : {};
const integer = (value: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : fallback;
const boolean = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0))]
    : [];
const scalar = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
const color = (value: unknown, fallback: string): string =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value : fallback;
const choice = <Value extends string>(value: unknown, fallback: Value, choices: readonly Value[]): Value =>
  typeof value === "string" && choices.includes(value as Value) ? (value as Value) : fallback;

function fresh(): SaveV1 {
  const out: SaveV1 = {
    survival: freshSurvival(),
    v: SAVE_VERSION,
    createdAt: new Date().toISOString(),
    raids: 0,
    money: 0,
    ammo: { ...noRounds(), ammo45: KINGPIN.startAmmo },
    look: structuredClone(DEFAULT_LOOK),
    lookDone: false,
    gear: { ...BOUND_KIT },
    locker: [],
    satchel: null,
    upgrades: { mag: 0, pack: 0, heart: 0 },
    keys: [],
    trophies: [],
    reserved: [],
    order: null,
    fixtures: [],
    salMovedIn: false,
    guns: [{ inst: "kingpin", atts: { ...EMPTY_GUN } }, null],
    stats: { bonkOuts: 0, extracts: 0, best: 0 },
    base: emptyBase(), // a new vault starts empty (G1.5 row 17)
    quests: freshQuests(), // no jobs yet; the intro hasn't played (core/quests.ts)
    econ: freshEcon(), // the banana ledger, net worth 0 (Intern), no lines (core/wallet.ts)
  };
  refreshMarket(out);
  return out;
}

function look(value: unknown): MonkeyLook {
  const defaults = DEFAULT_LOOK;
  const raw = object(value);
  const ears = object(raw.ears),
    eyes = object(raw.eyes),
    brows = object(raw.brows);
  const tie = object(raw.tie),
    feet = object(raw.feet),
    tail = object(raw.tail);
  const ext = (sanitizeLook({ ...raw, v: 2 }) as MonkeyLookX | null)?.x;
  return {
    v: 2,
    fur: color(raw.fur, defaults.fur),
    face: color(raw.face, defaults.face),
    headSize: scalar(raw.headSize, defaults.headSize, -0.25, 0.25),
    ears: {
      style: choice(ears.style, defaults.ears.style, ["round", "pointy", "floppy"]),
      size: scalar(ears.size, defaults.ears.size, 0.75, 1.35),
    },
    eyes: {
      style: choice(eyes.style, defaults.eyes.style, ["round", "sleepy", "sparkle", "beady"]),
      spacing: scalar(eyes.spacing, defaults.eyes.spacing, 0.85, 1.15),
    },
    brows: {
      style: choice(brows.style, defaults.brows.style, ["bold", "thin", "bushy", "none"]),
      tilt: scalar(brows.tilt, defaults.brows.tilt, -1, 1),
    },
    mouth: choice(raw.mouth, defaults.mouth, ["smile", "grin", "smirk", "toothy", "whistle"]),
    suit: color(raw.suit, defaults.suit),
    pants: color(raw.pants, defaults.pants),
    tie: {
      style: choice(tie.style, defaults.tie.style, ["tie", "bowtie", "none"]),
      color: color(tie.color, defaults.tie.color),
    },
    tail: { curl: scalar(tail.curl, defaults.tail.curl, 0, 1) },
    feet: {
      style: choice(feet.style, defaults.feet.style, ["round", "shoes"]),
      color: color(feet.color, defaults.feet.color),
    },
    // creator extras (build, jacket, pocket square, extra colour zones, your kit): look.ts sanitizes them, and moves a
    // v2 save's gear tints onto the kit (actors/kit.ts)
    ...(ext ? { x: ext } : {}),
  } as MonkeyLook;
}

function gear(value: unknown, legacy: boolean): Gear {
  const raw = object(value),
    out: Gear = { ...BOUND_KIT };
  for (const slot of SLOTS) {
    const inst = raw[slot],
      parsed = typeof inst === "string" ? parseInst(inst) : null;
    if (inst === null) out[slot] = slot === "body" && legacy ? "suit" : null;
    else if (parsed && equipDef(inst as string)?.slot === slot) out[slot] = fmtInst(inst as string, parsed.dur);
  }
  return out;
}
/** G1.5 row 36: the old one-off "extended_mag" item is the magazine attachment now */
const renamed = (inst: string) => (inst === "extended_mag" ? "att_mag_ext" : inst);
/** the locker: equipment instances, gun attachment ids and guns off the slots (a Kingpin too, since it is unbound) */
const instances = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((raw) => {
        const inst = typeof raw === "string" ? renamed(raw) : null,
          parsed = inst ? parseInst(inst) : null;
        return parsed ? [fmtInst(inst!, parsed.dur)] : inst && (isAttachment(inst) || gunOf(inst)) ? [inst] : [];
      })
    : [];
/** per-caliber loose rounds. A save from before calibers holds one .45 count (number) */
function rounds(value: unknown, fallback: Rounds): Rounds {
  if (typeof value === "number") return { ...noRounds(), ammo45: integer(value, fallback.ammo45) };
  const raw = object(value);
  if (!Object.keys(raw).length) return { ...fallback };
  return Object.fromEntries(CALIBER_IDS.map((c) => [c, integer(raw[c], 0)])) as Rounds;
}
/** the two gun slots. A save from before gun slots has the Kingpin's attachments in "gun": they stay on the Kingpin,
 *  which goes into gun 1. Unknown guns are dropped; a bare "kingpin" is the old bound one's instance; attachments are
 *  re-checked against the gun's own slots (one that no longer fits goes to the locker) */
function guns(raw: RecordValue, kingpinInst: string, locker: string[]): GunSlots {
  const out: GunSlots = [null, null];
  if (!Object.hasOwn(raw, "guns")) {
    out[0] = { inst: kingpinInst, atts: sanitizeGun(raw.gun, GUNS.kingpin45.slots) };
    return out;
  }
  const list = Array.isArray(raw.guns) ? raw.guns : [];
  for (const k of [0, 1] as const) {
    const slot = object(list[k]),
      inst = typeof slot.inst === "string" ? slot.inst : null,
      def = gunOf(inst);
    if (!inst || !def) continue;
    const atts = sanitizeGun(slot.atts, def.slots),
      all = sanitizeGun(slot.atts);
    for (const [s2, a] of Object.entries(all)) if (a && !atts[s2 as keyof typeof atts]) locker.push(a);
    out[k] = { inst: inst === "kingpin" ? kingpinInst : inst, atts };
  }
  return out;
}
const loot = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((raw) => {
        if (typeof raw !== "string" || !raw) return [];
        const inst = renamed(raw),
          parsed = parseInst(inst);
        return parsed
          ? [fmtInst(inst, parsed.dur)]
          : Object.hasOwn(ITEMS, itemType(inst)) && ITEMS[itemType(inst)].kind !== "wear"
            ? [inst]
            : [];
      })
    : [];
function satchel(value: unknown): SaveV1["satchel"] {
  const raw = object(value),
    items = loot(raw.items).filter((inst) => !equipDef(inst)?.bound);
  return items.length &&
    typeof raw.x === "number" &&
    Number.isFinite(raw.x) &&
    typeof raw.z === "number" &&
    Number.isFinite(raw.z)
    ? { items, x: raw.x, z: raw.z }
    : null;
}
export function migrate(value: unknown, profile: ProfileId = LOCAL_PROFILE): SaveV1 {
  const defaults = fresh();
  try {
    const raw = object(value);
    if (raw.v !== undefined && ![0, 1, 2, SAVE_VERSION].includes(raw.v as number)) return defaults;
    const upgrades = object(raw.upgrades),
      stats = object(raw.stats),
      order = object(raw.order);
    const rawGear = object(raw.gear);
    const legacy =
      Array.isArray(raw.wardrobe) ||
      (!Object.hasOwn(rawGear, "body") && !Object.hasOwn(rawGear, "ears")) ||
      (rawGear.body === null &&
        strings(raw.locker).some((inst) => equipDef(inst)?.bound && Object.values(rawGear).includes(inst)));
    const worn = gear(raw.gear, legacy);
    const locker = instances(raw.locker ?? raw.wardrobe);
    if (legacy)
      for (const inst of Object.values(worn)) {
        const index = inst ? locker.indexOf(inst) : -1;
        if (index >= 0) locker.splice(index, 1);
      }
    locker.push(...instances(raw.reserved));
    // the gun slots. A save from before attachments has no "gun": its extended mag (found in the vault = the
    // "extended_mag" fixture, or bought at the workbench = upgrades.mag) becomes the Kingpin's fitted magazine.
    const bound = object(raw.boundWeapons),
      kingpinInst =
        typeof bound.kingpin === "string" && /^kingpin(@|$)/.test(bound.kingpin) ? bound.kingpin : "kingpin";
    const slots = guns(raw, kingpinInst, locker),
      fixtures = strings(raw.fixtures);
    // the Kingpin is no longer bound (2026-11-29 death rule): one on the rack (in no slot) goes to the locker as an
    // ordinary owned gun, so an old save keeps it
    if (kingpinInst !== "kingpin" && !slots.some((gs) => gs?.inst === kingpinInst)) locker.push(kingpinInst);
    if (
      !Object.hasOwn(raw, "gun") &&
      !Object.hasOwn(raw, "guns") &&
      (fixtures.includes("extended_mag") || integer(upgrades.mag, 0) > 0) &&
      !locker.includes("att_mag_ext") &&
      slots[0]
    )
      slots[0].atts.mag ??= "att_mag_ext";
    const fixturesOut = fixtures.filter((f) => f !== "extended_mag");
    for (const slot of SLOTS) {
      const starter = BOUND_KIT[slot];
      if (starter && equipDef(worn[slot])?.id !== starter && !locker.some((inst) => equipDef(inst)?.id === starter))
        locker.push(starter);
    }
    const money = integer(raw.money, defaults.money);
    const out: SaveV1 = {
      ...(Array.isArray(raw.quickCleared) ? {quickCleared:[...new Set(raw.quickCleared.filter((id:unknown):id is string=>typeof id==="string"&&Object.hasOwn(HEALS,id)))].slice(0,64) as string[]} : {}),
      survival: sanitizeSurvival(raw.survival),
      ...(raw.activeRaid && typeof raw.activeRaid === "object"
        ? { activeRaid: migrateActiveRaid(raw.activeRaid, profile) }
        : {}),
      ...(Array.isArray(raw.settlements) ? { settlements: migrateSettlements(raw.settlements, profile) } : {}),
      ...(Array.isArray(raw.achievementClaims)
        ? { achievementClaims: sanitizeAchievementClaims(raw.achievementClaims) }
        : {}),
      ...(Array.isArray(raw.discoveredItems) ? { discoveredItems: sanitizeDiscoveries(raw.discoveredItems) } : {}),
      ...(Array.isArray(raw.dailyClaims) ? { dailyClaims: sanitizeDailyClaims(raw.dailyClaims) } : {}),
      ...(isDifficulty(raw.difficulty) ? { difficulty: raw.difficulty } : {}),
      ...(Array.isArray(raw.accessoryClaims) ? { accessoryClaims: sanitizeAccessoryClaims(raw.accessoryClaims) } : {}),
      ...(Array.isArray(raw.loadouts) ? { loadouts: sanitizeLoadouts(raw.loadouts) } : {}),
      ...(Array.isArray(raw.wishlist) ? { wishlist: sanitizeWishlist(raw.wishlist) } : {}),
      ...(raw.pets ? { pets: sanitizePets(raw.pets) } : {}),
      ...(Array.isArray(raw.supplyPending) ? { supplyPending: sanitizeSupplyPending(raw.supplyPending) } : {}),
      ...(Array.isArray(raw.supplyReceipts) ? { supplyReceipts: strings(raw.supplyReceipts).slice(-1000) } : {}),
      ...(typeof raw.worldTime === "number" && Number.isFinite(raw.worldTime) && raw.worldTime >= 0 ? { worldTime: Math.min(1e12, raw.worldTime) } : {}),
      ...(Array.isArray(raw.shelters) ? { shelters: sanitizeShelters(raw.shelters) } : {}),
      ...(integer(object(raw.trainingCourse).seconds, -1) >= 0 && integer(object(raw.trainingCourse).accuracy, -1, 100) >= 0
        ? { trainingCourse: { seconds: object(raw.trainingCourse).seconds as number, accuracy: object(raw.trainingCourse).accuracy as number } }
        : {}),
      ...(raw.trainingBests ? {trainingBests:sanitizeTrainingBests(raw.trainingBests)} : {}),
      ...(Array.isArray(raw.delivery) ? { delivery: loot(raw.delivery) } : {}),
      ...(Array.isArray(raw.pack) ? { pack: loot(raw.pack) } : {}),
      ...(Array.isArray(raw.quick)
        ? { quick: raw.quick.slice(0, 6).map((q: unknown) => (typeof q === "string" ? q : "")) }
        : {}),
      ...(typeof object(raw.deployReceipt).id === "string" && integer(object(raw.deployReceipt).paid, -1) >= 0
        ? {
            deployReceipt: {
              id: object(raw.deployReceipt).id as string,
              paid: object(raw.deployReceipt).paid as number,
            },
          }
        : {}),
      v: SAVE_VERSION,
      createdAt:
        typeof raw.createdAt === "string" && Number.isFinite(Date.parse(raw.createdAt))
          ? raw.createdAt
          : defaults.createdAt,
      raids: integer(raw.raids, defaults.raids),
      money,
      ammo: rounds(raw.ammo, defaults.ammo),
      look: look(raw.look),
      lookDone: boolean(raw.lookDone, defaults.lookDone),
      gear: worn,
      locker,
      satchel: satchel(raw.satchel),
      upgrades: {
        mag: integer(upgrades.mag, 0, PRICES.upgrades.mag.length),
        pack: integer(upgrades.pack, 0, PRICES.upgrades.pack.length),
        heart: integer(upgrades.heart, 0, PRICES.upgrades.heart.length),
      },
      keys: strings(raw.keys),
      trophies: strings(raw.trophies),
      reserved: loot(raw.reserved).filter((inst) => !isLockerItem(inst)),
      order:
        typeof order.id === "string" && order.id.length > 0
          ? {
              id: order.id,
              progress: Object.fromEntries(
                Object.entries(object(order.progress)).filter(
                  (entry): entry is [string, number] => integer(entry[1], -1) >= 0,
                ),
              ),
              done: boolean(order.done, false),
            }
          : null,
      fixtures: fixturesOut,
      salMovedIn: boolean(raw.salMovedIn, defaults.salMovedIn),
      guns: slots,
      stats: {
        bonkOuts: integer(stats.bonkOuts, 0),
        extracts: integer(stats.extracts, 0),
        best: integer(stats.best, 0),
      },
      // a save from before the buildable vault had the fixed room's stations: the bench and trophy shelf come along,
      // already placed; the Fence and Sal become arrivals (vaultProgress)
      base: Object.hasOwn(raw, "base") ? sanitizeBase(raw.base) : Object.keys(raw).length ? legacyBase() : emptyBase(),
      // jobs (G1.5 row 40): validated, or built for a save from before them (Sal moved in = his first two jobs done; a
      // return already made keeps the plantation road it used to open; the intro never plays for a played save)
      quests: sanitizeQuests(raw.quests, {
        salMovedIn: boolean(raw.salMovedIn, false),
        extracts: integer(stats.extracts, 0),
        raids: integer(raw.raids, 0),
        lookDone: boolean(raw.lookDone, false),
      }),
      // Progression v0.2 (core/wallet.ts): validated, or started for a save from before it (net worth = what it holds)
      econ: sanitizeEcon(raw.econ, { money, items: loot }),
      ...(typeof object(raw.boundWeapons).briefcase === "string"
        ? { boundWeapons: { briefcase: object(raw.boundWeapons).briefcase as string } }
        : {}),
    };
    if (out.quests) migrateQuestLedgerKeys(out.quests.ledger, profile);
    rememberItemDiscoveries(out, true);
    vaultProgress(out, raw);
    refreshMarket(out);
    return out;
  } catch {
    return defaults;
  }
}

/** the vault that grows with you (PROGRESSION.md section 6): an old save keeps everything. A Fence's
 *  window, Sal's desk or radio desk it had built (or the old fixed room's, for a save from before layouts) is that
 *  person's arrival, already seen; any arrival the rules say is due is granted (core/quests.ts grantArrivals) and plays
 *  once on the next visit; a hedge paid before the Printing Plate existed gets its plate in delivery. */
function vaultProgress(out: SaveV1, raw: RecordValue) {
  const oldRoom = Object.keys(raw).length ? (["fence", "sal"] as const) : [];
  const had = Object.hasOwn(raw, "base") ? legacyArrivals(raw.base) : oldRoom;
  const s = qs(out);
  for (const id of had) {
    if (!s.unlocks.includes(`npc:${id}`)) s.unlocks.push(`npc:${id}`);
    markArrived(out, id);
  }
  // a vault laid out before the move-ins
  if (had.length && !s.seen.includes("vault:legacy")) s.seen.push("vault:legacy");
  grantArrivals(out);
  const all = [...out.reserved, ...(out.delivery ?? []), ...out.locker];
  const owned = all.some((inst) => itemType(inst) === "printing_plate");
  const pressed = out.base.items.some((i) => i.def === "coupon") || !!out.base.tokens.coupon;
  if (s.done.includes("sal_hedge") && !owned && !pressed && !s.seen.includes("grant:printing_plate")) {
    (out.delivery ??= []).push(own("printing_plate"));
    s.seen.push("grant:printing_plate");
  }
}

export function load(profile: ProfileId = LOCAL_PROFILE): SaveV1 {
  let next: SaveV1, raw: string | null;
  try {
    raw = globalThis.localStorage.getItem(profileKey(profile));
    next = identifySave(migrate(raw === null ? null : JSON.parse(raw), profile));
    // the stash's stacks merge once per load; between loads it keeps the splits made on the storage screen
    next.reserved = mergeStacks(next.reserved);
    stashRounds(next); // rounds are items: an old save's ammunition pouch becomes stash stacks (loot/rounds-home.ts)
    validateOwnership(next);
  } catch {
    return identifySave(fresh());
  }
  try {
    if (next.activeRaid) return commitSave(settleRaid(next, "reload", 2), profile);
    if (next.deployReceipt) {
      const refunded = structuredClone(next);
      credit(refunded, "refund", refunded.deployReceipt!.paid, { note: "fare refund on reload" });
      delete refunded.deployReceipt;
      return commitSave(refunded, profile);
    }
    if (JSON.stringify(next) !== raw) return commitSave(next, profile);
  } catch {
    // storage may be unavailable or full; return the migrated save in memory
  }
  return next;
}

export function commitSave(value: SaveV1, profile: ProfileId = LOCAL_PROFILE): SaveV1 {
  const next = identifySave(value);
  syncMainStory(next);
  stashRounds(next); // a loose count at home (a gun's rounds, the ammo machine) becomes stash stacks
  claimDelivery(next);
  validateOwnership(next);
  rememberItemDiscoveries(next);
  globalThis.localStorage.setItem(profileKey(profile), JSON.stringify(next));
  return next;
}

/** Persist a SaveV1 already identified, delivery-claimed and ownership-validated by the raid checkpoint path. */
export function writeCommittedSave(value: SaveV1, profile: ProfileId = LOCAL_PROFILE): SaveV1 {
  rememberItemDiscoveries(value);
  globalThis.localStorage.setItem(profileKey(profile), JSON.stringify(value));
  return value;
}

export function save(value: SaveV1): boolean {
  try {
    Object.assign(value, commitSave(value));
    return true;
  } catch {
    return false;
  }
}

export function reset(): SaveV1 {
  const value = identifySave(fresh());
  try {
    globalThis.localStorage.removeItem(profileKey());
  } catch {
    // ignore storage errors when clearing
  }
  save(value);
  return value;
}
