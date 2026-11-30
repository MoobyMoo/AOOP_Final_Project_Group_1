/* eslint-disable max-lines -- flat save & migration unit test suite */
import { DEFAULT_LOOK } from "../actors/look";
import { KINGPIN } from "../combat/weapons";
import { SAVE_VERSION, load, migrate, reset, save, retainKeys } from "./save";
import { CATALOG, STARTERS, build, canBuild, craft, move, packUp, stashCapacity } from "../home/facilities";
import { checkPlace, defOf } from "../home/facilities-place";
import { canDeploy, cancelDeploy, deploy, pickEntry, settleDeploy, ENTRY_POINTS } from "./deployment";
import {
  startTutorial,
  skipTutorial,
  tutorialStep,
  questStatus as qst,
  advanceTutorial,
  tutorialRaid,
  questEvent,
} from "./quests";
import { countItems, quantity, unitKeys } from "../loot/stacks";
import { instanceId, itemType, own, randomId } from "../loot/instances";
import { beginRaid, identifySave, payQuest, settleRaid, validateOwnership } from "./settlement";
import "../loot/equipment.test";
import "../loot/inventory-metrics.test";
import "../home/storage-capacity.test";
import "../loot/equipment-actions.test";
import "../loot/search.test";
import "../ai/boss.test";
import "../home/progression.test";
import "../actors/kit.test";

let checks = 0;
function assert(ok: boolean, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(message);
}
function equal(actual: unknown, expected: unknown, message: string) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
}

const data = new Map<string, string>();
const storage = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => {
    data.set(key, value);
  },
  removeItem: (key: string) => {
    data.delete(key);
  },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

const bananas = (items: string[]) => items.filter((i) => itemType(i) === "banana");
{
  const legacyStacks = migrate({
    reserved: Array.from({ length: 17 }, () => "banana"),
    locker: ["hardhat#38", "hardhat#38"],
  });
  save(legacyStacks);
  const merged = load();
  assert(
    // (a new save's starting rounds are a stash stack too now: loot/rounds-home.ts)
    countItems(merged.reserved, "banana") === 17 && bananas(merged.reserved).length === 4,
    "legacy singles merge without changing quantities",
  );
  assert(
    bananas(merged.reserved).every((inst) => quantity(inst) <= 5),
    "legacy migration respects stack limits",
  );
  const units = unitKeys(merged.reserved).sort().join();
  save(merged);
  assert(unitKeys(load().reserved).sort().join() === units, "migrated stack provenance survives repeated save/load");
  assert(merged.locker.filter((inst) => itemType(inst) === "hardhat").length === 2, "migration never stacks worn gear");
  data.clear();
}

// HTTP play over LAN/Tailscale has getRandomValues, but no secure-context randomUUID.
const uuidDescriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, value: undefined });
try {
  let httpSave: ReturnType<typeof load> | undefined;
  try {
    httpSave = load();
  } catch {
    /* asserted below with the browser's failing behavior */
  }
  assert(!!httpSave, "HTTP/Tailscale fresh save starts without crypto.randomUUID");
  const first = own("banana"),
    second = own("banana");
  assert(
    !!instanceId(first) && !!instanceId(second) && instanceId(first) !== instanceId(second),
    "HTTP items have distinct valid identities",
  );
  assert(
    own("banana@existing-http-id") === "banana@existing-http-id",
    "HTTP ownership preserves existing saved identities",
  );
  save(httpSave);
  equal(load(), httpSave, "HTTP save identities survive a save/load round-trip");
  const raidId = randomId(),
    receiptId = randomId();
  assert(raidId !== receiptId, "HTTP raid and fare identities are distinct");
  const raidSave = beginRaid(httpSave, raidId, [], httpSave.gear);
  save(raidSave);
  assert(
    !!load().settlements?.some((record) => record.id === raidId),
    "HTTP raid identity survives interrupted-raid recovery",
  );
} finally {
  if (uuidDescriptor) Object.defineProperty(globalThis.crypto, "randomUUID", uuidDescriptor);
  else Reflect.deleteProperty(globalThis.crypto, "randomUUID");
  data.clear();
}

const fresh = load();
retainKeys(fresh, ["radio_key", "vine_key", "radio_key", "banana"]);
save(fresh);
equal(load().keys, ["radio_key", "vine_key"], "all extracted key kinds persist once, not ordinary loot");
reset();
assert(fresh.v === SAVE_VERSION && fresh.money === 0 && fresh.raids === 0, "missing storage returns defaults");
assert(Number.isFinite(Date.parse(fresh.createdAt)), "creation date is valid");
equal(fresh.look, DEFAULT_LOOK, "brand default look");
fresh.look.tie.color = "#000000";
assert(load().look.tie.color === DEFAULT_LOOK.tie.color, "fresh nested defaults are not shared");
assert(
  itemType(fresh.gear.head!) === "bowler" && itemType(fresh.gear.face!) === "shades" && fresh.satchel === null,
  "default gear and no satchel",
);
assert(
  itemType(fresh.gear.body!) === "suit" && fresh.gear.ears === null && fresh.locker.length === 0,
  "bound starter worn, not duplicated in locker",
);
data.set("bv_g1", "{bad json");
assert(load().money === 0, "corrupt JSON recovers");
for (const raw of [null, undefined, 2, false, "bad", [], { v: 999, money: 100 }]) {
  assert(migrate(raw).money === 0, "invalid root/future version recovers");
}
const partial = migrate({ v: 0, money: 42, raids: 2, look: { eyes: { style: "monocle" }, fur: "#aabbcc" } });
assert(
  partial.money === 42 && partial.raids === 2 && partial.look.eyes.style === "round",
  "older partial save migrates (monocle is gear now, eyes fall back to round)",
);
assert(partial.look.eyes.spacing === 1 && partial.look.fur === "#aabbcc", "nested partials merge independently");
const bad = migrate({
  money: "30",
  raids: -1,
  ammo: NaN,
  lookDone: "true",
  createdAt: "nonsense",
  upgrades: { mag: 1, pack: 900, heart: 0.5 },
  keys: ["vine_key", null, 3, "vine_key"],
  trophies: false,
  reserved: ["vine_rope"],
  salMovedIn: true,
  fixtures: ["lamp"],
  look: {
    headSize: Infinity,
    ears: { style: "triangle", size: 8 },
    brows: { style: "thin", tilt: -0.5 },
    tie: { style: "bowtie", color: "red" },
    tail: { curl: 2 },
  },
  gear: { head: "crown", face: "nope", back: "satchel" },
  locker: ["crown", 5],
  satchel: { items: ["golden", 3], x: 4, z: "x" },
  stats: { bonkOuts: -5, extracts: 3, best: "9" },
  order: { id: "sal", progress: { vine_rope: 2, old_gear: "3", bad: -2 }, done: "yes" },
});
equal(
  [bad.money, bad.raids, bad.ammo.ammo45, bad.lookDone],
  [0, 0, KINGPIN.startAmmo, false],
  "reject wrong scalar types/ranges",
);
equal(bad.upgrades, { mag: 1, pack: 0, heart: 0 }, "upgrade levels validated");
equal(bad.keys, ["vine_key"], "mixed arrays sanitized and deduplicated");
equal(bad.trophies, [], "wrong list type defaults");
equal(bad.reserved, ["vine_rope"], "valid sibling list retained");
assert(
  bad.look.headSize === DEFAULT_LOOK.headSize && bad.look.ears.size === DEFAULT_LOOK.ears.size,
  "invalid look numbers default",
);
assert(
  bad.look.ears.style === DEFAULT_LOOK.ears.style && bad.look.tie.color === DEFAULT_LOOK.tie.color,
  "invalid enum/color defaults",
);
assert(
  bad.look.tie.style === "bowtie" && bad.look.brows.tilt === -0.5 && bad.look.brows.style === "thin",
  "valid look siblings survive",
);
assert(
  bad.gear.head === "crown" && bad.gear.face === "shades" && !bad.locker.includes("crown") && bad.satchel === null,
  "legacy ownership list transfers worn piece, not duplicates",
);
const wardrobe = migrate({ wardrobe: ["bowler", "shades", "satchel", "hardhat", "crown"], gear: { head: "crown" } });
assert(
  wardrobe.gear.head === "crown" && wardrobe.locker.includes("hardhat") && wardrobe.locker.includes("bowler"),
  "wardrobe ids migrate to owned instances",
);
const interim = migrate({
  locker: ["bowler", "shades", "satchel", "crown"],
  gear: { head: "crown", face: "shades", body: null, back: "satchel", ears: null },
});
assert(
  interim.gear.body === "suit" &&
    interim.gear.head === "crown" &&
    !interim.locker.includes("crown") &&
    interim.locker.includes("bowler"),
  "five-slot interim id ownership migrates without cloning worn finds",
);
const reservedGear = migrate({ reserved: ["hardhat#25", "banana", "banana"] });
assert(
  reservedGear.locker.includes("hardhat#25") && reservedGear.reserved.length === 2,
  "legacy stash equipment migrates into locker without losing duplicate supplies",
);
const instances = migrate({
  gear: { head: "hardhat#999", face: "goggles#-4", body: "cap", ears: "walkman#nope" },
  locker: ["hardhat#50", "hardhat#50", "__proto__", "hardhat#x", "crown#-2"],
  satchel: { items: ["hardhat#-8", "hardhat#bad", "banana", "banana"], x: 1, z: 2 },
});
equal(
  instances.locker,
  ["hardhat#50", "hardhat#50", "crown#0", "bowler", "shades"],
  "locker preserves duplicate instances and rejects corrupt strings",
);
assert(
  instances.gear.head === "hardhat" &&
    instances.gear.face === "goggles#0" &&
    instances.gear.body === "suit" &&
    instances.gear.ears === null,
  "gear condition clamps and slot validation",
);
equal(
  instances.satchel?.items,
  ["hardhat#0", "banana", "banana"],
  "satchel keeps multiplicity and sanitizes equipment",
);
equal(migrate(instances), instances, "instance migration is idempotent");
equal(bad.stats, { bonkOuts: 0, extracts: 3, best: 0 }, "stats validated field by field");
equal(bad.order, { id: "sal", progress: { vine_rope: 2 }, done: false }, "order progress sanitized");
assert(migrate({ order: { id: false } }).order === null, "invalid order id rejected");
assert(migrate({ money: Infinity }).money === 0, "infinite money rejected");
assert(migrate({ raids: Number.MAX_SAFE_INTEGER + 1 }).raids === 0, "unsafe counters rejected");
equal(migrate({ keys: { 0: "vine_key" } }).keys, [], "array-like objects rejected");
save(partial);
equal(load(), partial, "save round-trip");
assert(data.has("bv_g1"), "correct versioned key");
const clean = reset();
assert(clean.money === 0 && clean.raids === 0 && load().createdAt === clean.createdAt, "reset persists a fresh save");
const protectedProgress = migrate(
  JSON.parse('{"order":{"id":"safe","progress":{"__proto__":2,"constructor":3},"done":true}}'),
);
assert(protectedProgress.order?.progress["__proto__"] === 2, "progress keys do not mutate prototypes");
const hostile = new Proxy(
  {},
  {
    get() {
      throw new Error("hostile getter");
    },
  },
);
assert(migrate(hostile).v === SAVE_VERSION, "hostile raw input cannot throw");
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  get() {
    throw new Error("SecurityError");
  },
});
assert(load().money === 0, "blocked storage read cannot throw");
save(partial);
assert(reset().money === 0, "blocked storage reset cannot throw");
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    ...storage,
    setItem() {
      throw new Error("QuotaExceededError");
    },
  },
});
save(partial);
assert(load().v === SAVE_VERSION, "quota errors cannot throw");
Reflect.deleteProperty(globalThis, "localStorage");
assert(load().v === SAVE_VERSION, "Node without storage recovers");
save(partial);
assert(reset().v === SAVE_VERSION, "Node without storage resets");
{
  // creator extras (look.x) survive migration and are sanitized
  const withX = migrate({
    v: 1,
    look: {
      ...DEFAULT_LOOK,
      x: { build: 0.5, jacket: "vest", pocketSquare: true, colors: { shirt: "#AABBCC", eyes: "nope" } },
    },
  });
  const x = (
    withX.look as unknown as {
      x?: { build?: number; jacket?: string; pocketSquare?: boolean; colors?: Record<string, string> };
    }
  ).x;
  assert(x?.build === 0.5 && x.jacket === "vest" && x.pocketSquare === true, "look.x survives migration");
  assert(x?.colors?.shirt === "#aabbcc" && x.colors.eyes === undefined, "look.x colours are sanitized");
  const bad = migrate({ v: 1, look: { ...DEFAULT_LOOK, x: { build: 9, jacket: "cape" } } });
  const bx = (bad.look as unknown as { x?: { build?: number; jacket?: string } }).x;
  assert(bx?.build === 1 && bx.jacket === "two", "look.x out-of-range values clamp to safe defaults");
}
{
  // gun attachments (G1.5 row 36), now on gun slots: old saves fold their extended mag into the Kingpin's magazine
  // slot, once
  const k0 = (sv: { guns: import("../contracts").GunSlots }) => sv.guns[0]!.atts;
  const E = { sight: null, muzzle: null, mag: null, laser: null, grip: null, stock: null };
  const fresh = migrate(null);
  equal(k0(fresh), E, "a fresh save has a bare Kingpin");
  assert(
    itemType(fresh.guns[0]!.inst) === "kingpin" && fresh.guns[1] === null,
    "a fresh save holds the Kingpin in gun 1 and nothing in gun 2",
  );
  equal(
    fresh.ammo,
    { ammo45: KINGPIN.startAmmo, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
    "a fresh save starts with .45 only",
  );
  const vaultMag = migrate({ v: 1, fixtures: ["extended_mag", "open:wall_1"], locker: ["hardhat"] });
  assert(
    k0(vaultMag).mag === "att_mag_ext" &&
      !vaultMag.fixtures.includes("extended_mag") &&
      vaultMag.fixtures.includes("open:wall_1"),
    "an old vault extended mag becomes the fitted magazine attachment",
  );
  assert(!vaultMag.locker.includes("att_mag_ext"), "the migrated mag is not duplicated into the locker");
  const boughtMag = migrate({ v: 1, upgrades: { mag: 1, pack: 0, heart: 0 } });
  assert(
    k0(boughtMag).mag === "att_mag_ext" && boughtMag.upgrades.mag === 1,
    "a bought extended mag becomes the fitted magazine attachment and the bench stays done",
  );
  const noMag = migrate({ v: 1, upgrades: { mag: 0, pack: 1, heart: 0 } });
  assert(k0(noMag).mag === null, "no extended mag, nothing fitted");
  // a pre-slots save: its "gun" (the Kingpin's parts) moves onto the Kingpin in gun 1; a removed mag stays removed
  const takenOff = migrate({
    v: 1,
    upgrades: { mag: 1, pack: 0, heart: 0 },
    gun: { sight: "att_sight_2x", muzzle: null, mag: null, laser: null },
    locker: ["att_mag_ext"],
  });
  assert(
    k0(takenOff).mag === null &&
      k0(takenOff).sight === "att_sight_2x" &&
      takenOff.locker.filter((i) => i === "att_mag_ext").length === 1,
    "a removed mag stays in the locker, never re-granted",
  );
  const badGun = migrate({
    v: 1,
    gun: {
      sight: "att_muzzle_supp",
      muzzle: "att_muzzle_supp",
      mag: 5,
      laser: "__proto__",
      extra: "att_laser",
      grip: "att_grip_steady",
    },
  });
  equal(
    k0(badGun),
    { ...E, muzzle: "att_muzzle_supp" },
    "wrong-slot, unknown, non-string attachments and slots the Kingpin lacks are dropped",
  );
  const oldItems = migrate({
    v: 1,
    reserved: ["extended_mag", "banana", "att_laser"],
    satchel: { items: ["extended_mag", "att_sight_holo"], x: 1, z: 2 },
    locker: ["att_laser", "nope"],
  });
  assert(
    oldItems.locker.includes("att_mag_ext") &&
      oldItems.locker.filter((i) => i === "att_laser").length === 2 &&
      !oldItems.locker.includes("nope"),
    "attachments in the stash move to the locker; the locker keeps attachment ids",
  );
  equal(oldItems.reserved, ["banana"], "the Fence's stash keeps only sellable loot");
  equal(oldItems.satchel?.items, ["att_mag_ext", "att_sight_holo"], "a dropped satchel keeps its attachments");
  equal(migrate(vaultMag), vaultMag, "attachment migration is idempotent");
  equal(migrate(takenOff), takenOff, "a current save round-trips unchanged");
}
{
  // two gun slots and calibers (POLISH_FINDINGS 17): the single .45 count becomes the per-caliber ledger; slots keep
  // any gun, re-check each gun's attachments against its own slots, and never hold two Kingpins
  const old = migrate({
    v: 1,
    ammo: 37,
    gun: { sight: null, muzzle: "att_muzzle_comp", mag: null, laser: null },
    boundWeapons: { kingpin: "kingpin@abc", briefcase: "briefcase@def" },
  });
  equal(
    old.ammo,
    { ammo45: 37, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
    "an old .45 count becomes the .45 reserve",
  );
  assert(
    old.guns[0]!.inst === "kingpin@abc" && old.guns[0]!.atts.muzzle === "att_muzzle_comp" && old.guns[1] === null,
    "the old Kingpin, its identity and its parts land in gun 1",
  );
  const two = migrate({
    v: 1,
    ammo: { ammo45: 3, ammo_rifle: 40, ammo_shell: -2, ammo_sniper: "x" },
    boundWeapons: { kingpin: "kingpin@abc", briefcase: "briefcase@def" },
    guns: [
      {
        inst: "contraband_carbine@c1",
        atts: { grip: "att_grip_steady@g1", stock: "att_stock_crate@s1", sight: "att_sight_2x@x1" },
      },
      { inst: "kingpin@abc", atts: { stock: "att_stock_padded@s2", mag: "att_mag_ext@m1" } },
    ],
  });
  equal(
    two.ammo,
    { ammo45: 3, ammo_rifle: 40, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
    "per-caliber rounds survive; bad counts drop to zero",
  );
  assert(
    two.guns[0]!.inst === "contraband_carbine@c1" &&
      two.guns[0]!.atts.grip === "att_grip_steady@g1" &&
      two.guns[0]!.atts.stock === "att_stock_crate@s1",
    "a rifle keeps its grip and stock",
  );
  assert(
    two.guns[1]!.inst === "kingpin@abc" &&
      two.guns[1]!.atts.mag === "att_mag_ext@m1" &&
      two.guns[1]!.atts.stock === null &&
      two.locker.includes("att_stock_padded@s2"),
    "a part a gun has no slot for comes off into the locker (the Kingpin has no stock)",
  );
  const dupes = migrate({
    v: 1,
    guns: [
      { inst: "kingpin@a", atts: {} },
      { inst: "kingpin@b", atts: {} },
    ],
  });
  // the Kingpin is an ordinary gun since the 2026-11-29 death rule: two are two guns (the starter case hands out more)
  assert(
    dupes.guns[0]!.inst === "kingpin@a" && dupes.guns[1]!.inst === "kingpin@b",
    "two Kingpins are two guns, each kept in its slot",
  );
  const junk = migrate({ v: 1, guns: [{ inst: "laser_cannon@z", atts: {} }, "nope"] });
  assert(junk.guns[0] === null && junk.guns[1] === null, "unknown guns are dropped");
  const rack = migrate({
    v: 1,
    guns: [null, { inst: "peel_sprayer@p1", atts: {} }],
    locker: ["long_ledger@l1", "kingpin@nope"],
  });
  assert(
    rack.guns[0] === null &&
      rack.guns[1]!.inst === "peel_sprayer@p1" &&
      rack.locker.includes("long_ledger@l1") &&
      rack.locker.includes("kingpin@nope"),
    "guns keep in the locker, a Kingpin too now that it is unbound",
  );
  equal(migrate(two), two, "the slot migration is idempotent");
  // tiers (loot/tiers.ts): the stored items keep their identities; their tier comes from the table, so an old
  // trophy list (epic finds) is kept as earned even where the re-tier moved a part down (the Gilded Pointer, q4)
  const tro = migrate({ v: 1, trophies: ["att_laser_gold", "golden_banana"] });
  equal(tro.trophies, ["att_laser_gold", "golden_banana"], "trophies earned under the old tiers are kept");
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  const saved = load();
  assert(
    save({
      ...saved,
      guns: [
        saved.guns[0],
        {
          inst: "board_meeting",
          atts: { sight: null, muzzle: "att_muzzle_supp", mag: null, laser: null, grip: null, stock: null },
        },
      ],
    }),
    "a save with two guns commits",
  );
  const back = load();
  assert(
    back.guns[1]!.inst.startsWith("board_meeting@") && back.guns[1]!.atts.muzzle!.startsWith("att_muzzle_supp@"),
    "a gun in a slot and its parts persist through save and load, owned",
  );
  reset();
  if (prevStorage) Object.defineProperty(globalThis, "localStorage", prevStorage);
}
// read through a call: TS would narrow save.money to the last asserted literal
const cash = (save: { money: number }) => save.money;
{
  // the buildable vault (G1.5 row 17; research/look/vault/PROGRESSION.md): new saves start empty; an old save keeps
  // its stations, and the Fence and Sal it had become arrivals already seen
  const blank = migrate(null);
  equal(blank.base, { v: 2, next: 1, items: [], tokens: {}, levels: {} }, "a new vault starts empty");
  equal(
    blank.quests!.unlocks.filter((k) => k.startsWith("npc:")),
    [],
    "nobody has moved in on a new save",
  );
  const old = migrate({
    v: 1,
    raids: 4,
    money: 120,
    salMovedIn: true,
    upgrades: { mag: 1, pack: 0, heart: 0 },
    trophies: ["golden_banana"],
  });
  equal(
    old.base.items.map((item) => item.def),
    ["bench", "trophy"],
    "an old save keeps the old room's bench and trophies",
  );
  const oldQ = old.quests!;
  assert(
    ["fence", "sal"].every((id) => oldQ.unlocks.includes(`npc:${id}`) && oldQ.seen.includes(`arrive:${id}`)),
    "the old room's Fence and Sal are arrivals already seen: no scene replays",
  );
  assert(old.salMovedIn && old.upgrades.mag === 1 && old.money === 120, "the old save's progress is untouched");
  const others = (uid: number) => ({ ...old.base, items: old.base.items.filter((other) => other.uid !== uid) });
  const fits = (item: (typeof old.base.items)[number]) =>
    checkPlace(others(item.uid), defOf(item.def)!, item.x, item.z, item.r).ok;
  const valid = old.base.items.every(fits);
  assert(valid, "the migrated stations stand in valid, reachable spots");
  equal(migrate(JSON.parse(JSON.stringify(old))).base, old.base, "a migrated layout round-trips");
  const emptySaved = migrate({ v: 1, base: { v: 1, next: 1, items: [], tokens: {} } });
  assert(emptySaved.base.items.length === 0, "an empty saved vault stays empty (not re-seeded)");
  // bad layouts: unknown ids dropped, overlaps, alcoves and out-of-bounds go into storage as tokens (never lost); an
  // old
  // Fence's window or Sal's desk, wherever it stood, is that person's arrival
  const messy = migrate({
    v: 1,
    base: {
      v: 1,
      next: 9,
      tokens: { press: 1, nope: 3, med: -2 },
      items: [
        { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
        { uid: 2, def: "bench", x: -12, z: -12, r: 0 },
        { uid: 3, def: "sal", x: 99, z: 0, r: 0 },
        { uid: 4, def: "unicorn", x: 0, z: 0, r: 0 },
        { uid: 1, def: "plant", x: 10, z: 10, r: 7 },
        { uid: 5, def: "plant", x: 12, z: 10, r: 1 },
      ],
    },
  });
  equal(
    messy.base.items.map((item) => item.def),
    ["plant"],
    "only valid placements stay built",
  );
  equal(messy.base.tokens, { press: 1, bench: 1, plant: 1 }, "overlaps, alcove cells and bad cells go into storage");
  assert(
    ["fence", "sal"].every((id) => messy.quests!.seen.includes(`arrive:${id}`)),
    "built NPC stations became arrivals",
  );
  assert(messy.base.next > Math.max(...messy.base.items.map((item) => item.uid)), "the uid counter stays ahead");
  // the build transaction: a token pays first, otherwise bananas and materials together, exactly once; moving is free;
  // packing up returns a token
  const s = migrate(null);
  s.money = 100;
  assert(
    !canBuild(s, "bench").ok && canBuild(s, "bench").reason === "Needs materials",
    "the workbench needs its planks",
  );
  s.reserved.push(own("plank"), own("plank"), own("plank"));
  const held = () => s.reserved.length;
  assert(!build(s, "bench", -1, -9, 0).ok && cash(s) === 100 && held() === 3, "blocked spot charges nothing");
  assert(build(s, "bench", 4, -4, 0).ok && cash(s) === 85 && held() === 1, "the workbench: 15 and 2 planks");
  assert(!canBuild(s, "bench").ok, "max count 1");
  assert(
    !canBuild(s, "press").ok && canBuild(s, "press").reason.includes("Generator"),
    "the press needs the generator",
  );
  const uid = s.base.items[0].uid;
  assert(move(s, uid, 4, 2, 1).ok && cash(s) === 85 && s.base.items[0].r === 1, "moving is free");
  assert(packUp(s, uid).ok && s.base.tokens.bench === 1 && cash(s) === 85, "packing up returns one token, no refund");
  s.reserved = [];
  const fromStorage = canBuild(s, "bench").free && build(s, "bench", 4, 2, 0).ok;
  assert(
    fromStorage && cash(s) === 85 && !s.base.tokens.bench,
    "placing from storage is free: no bananas, no materials",
  );
  s.money = 0;
  assert(
    !canBuild(s, "shelf").ok && !build(s, "shelf", 8, 2, 0).ok && cash(s) === 0,
    "can't build what you can't afford",
  );
  const first = defOf("bench")!;
  assert(
    first.cost <= 20 && Object.keys(first.mats).length === 1 && Object.values(first.mats)[0] === 2,
    "the first build is Duckov's basic workshop: a small price and 2 of one material (SYSTEMS_PORT H02 #01)",
  );
  assert(
    !CATALOG.some((def) => def.station === "sell" || def.station === "sal" || def.station === "radio"),
    "the Fence, Sal and Dial are never player builds: they move in",
  );
  // walkway rule: walling in a station is refused
  const w = migrate(null);
  w.money = 999;
  w.reserved = ["plank", "plank", "plank", "plank", "plank"].map(own);
  assert(build(w, "bench", -6, 0, 0).ok, "workbench placed");
  assert(checkPlace(w.base, defOf("stash")!, -5, 2, 0).ok, "a station needs only part of its front row free");
  const desk = checkPlace(w.base, defOf("desk")!, -6, 2, 0);
  assert(!desk.ok && desk.reason.includes("Workbench"), "covering a station's whole front row is refused");
  // stash capacity and crafting: atomic, inputs from the stash
  const c = migrate(null);
  c.money = 999;
  const mats = { plank: 2, vine_rope: 4, honey_pot: 1, scrap_tin: 4, spring: 3, old_gear: 3 };
  c.reserved = Object.entries(mats).flatMap(([id, n]) => Array.from({ length: n }, () => own(id)));
  c.reserved.push(...["banana", "banana", "spring"].map(own));
  assert(!craft(c, "bandage"), "no kiosk, no craft");
  assert(!build(c, "med", 4, 4, 0).ok && canBuild(c, "med").reason.includes("Workbench"), "the kiosk needs the bench");
  build(c, "bench", -8, 4, 0);
  assert(build(c, "med", 4, 4, 0).ok, "the kiosk: bench first, then bananas, rope and honey");
  const bandages = () => countItems(c.reserved, "bandage");
  assert(craft(c, "bandage") && bandages() === 2, "a vine rope makes two bandages");
  assert(!canBuild(c, "generator").ok && canBuild(c, "generator").reason.includes("Dial"), "Dial wires the generator");
  c.quests!.unlocks.push("npc:radio");
  assert(build(c, "generator", 12, 4, 0).ok, "the generator once Dial has moved in");
  assert(
    !canBuild(c, "press").ok && canBuild(c, "press").reason.includes("Gang Frequencies"),
    "the press blueprint comes from a job",
  );
  c.quests!.unlocks.push("fac:press");
  assert(build(c, "press", 8, 4, 0).ok, "the press with its blueprint");
  const ammo = c.ammo.ammo45;
  assert(craft(c, "rounds8") && c.ammo.ammo45 === ammo + 8, "a spring presses 8 rounds");
  assert(stashCapacity(c) === 32, "32 stash slots to start");
  c.reserved.push(...["plank", "plank", "vine_rope"].map(own));
  assert(build(c, "shelf", -12, 6, 0).ok && stashCapacity(c) === 62, "the supply shelves add 30");
  c.reserved.push(...["scrap_tin", "scrap_tin", "old_gear"].map(own));
  assert(build(c, "stash", -6, 8, 0).ok && stashCapacity(c) === 112, "a safe-deposit wall adds 50");
  c.reserved = Array(112).fill("banana");
  c.locker = [];
  assert(!craft(c, "smoothie") || c.reserved.length <= 112, "crafting respects the expanded stash");
  assert(
    STARTERS.every((starter) => !CATALOG.some((def) => def.id === (starter.id as string))),
    "starters are not buildable",
  );
}
{
  // deploying (G1.5 row 33): the plantation road opens after one return; the fare is paid once
  const d = migrate(null);
  d.money = 50;
  let writes = 0;
  const write = () => {
      writes++;
    },
    count = () => writes;
  assert(canDeploy("beach", d).ok && !canDeploy("plantation", d).ok, "only the beach is open at first");
  d.stats.extracts = 1;
  assert(
    !canDeploy("plantation", d).ok && canDeploy("plantation", d).reason.includes("road map"),
    "a return alone no longer opens it: the road map job does",
  );
  d.quests!.unlocks.push("dest:plantation");
  assert(canDeploy("plantation", d).ok, "the road map job's unlock opens the plantation road");
  assert(
    !canDeploy("cove", d).ok && canDeploy("cove", d).reason.includes("flare"),
    "the cove needs a signal flare in the stash",
  );
  d.reserved.push("cove_flare");
  assert(canDeploy("cove", d).ok, "a flare in the stash opens the cove (it isn't spent)");
  d.reserved.pop();
  const first = deploy("plantation", d, write),
    second = deploy("plantation", d, write);
  assert(
    first.ok && !second.ok && cash(d) === 30 && count() === 1,
    "a second confirm while one is on its way pays nothing",
  );
  cancelDeploy(d, write);
  assert(cash(d) === 50 && count() === 2 && canDeploy("plantation", d).ok, "a failed load refunds the fare");
  assert(deploy("plantation", d, write).ok && cash(d) === 30, "paid again on a fresh confirm");
  settleDeploy();
  d.money = 10;
  assert(!canDeploy("plantation", d).ok && canDeploy("beach", d).ok, "can't afford the fare; the beach is free");
  // spawns: walkable, 12 u clear of enemies, explicit fallbacks
  const open = () => true,
    beach = ENTRY_POINTS.filter((e) => e.group === "beach");
  assert(
    beach.length === 3 && ENTRY_POINTS.filter((e) => e.group === "plantation-road").length >= 2,
    "3 beach candidates, inland ones from the roads",
  );
  const crowd = beach.slice(0, 2).map((e) => ({ x: e.x + 3, z: e.z }));
  for (let seed = 0; seed < 20; seed++) {
    const pick = pickEntry("beach", crowd, open, seed);
    assert(
      pick.entry.id === beach[2].id && !pick.fallback && pick.clearance >= 12,
      "enemies within 12 u rule a candidate out",
    );
  }
  const all = pickEntry(
    "beach",
    beach.map((e) => ({ x: e.x + 1, z: e.z })),
    open,
    1,
  );
  assert(all.fallback === "crowded", "every candidate crowded: explicit fallback");
  const none = pickEntry("plantation-road", [], () => false, 1);
  assert(none.fallback === "start", "nothing walkable: explicit fallback to the hatch START");
  equal(
    pickEntry("beach", [], open, 7).entry.id,
    pickEntry("beach", [], open, 7).entry.id,
    "the pick is seeded per raid",
  );
}
{
  // jobs in the save (G1.5 row 40): a fresh save, the migration from a save before jobs, validation, idempotence
  const fresh = migrate(null);
  equal(
    {
      intro: fresh.quests!.intro,
      active: fresh.quests!.active,
      done: fresh.quests!.done,
      unlocks: fresh.quests!.unlocks,
    },
    { intro: false, active: [], done: [], unlocks: [] },
    "a new save has no jobs and the intro to come",
  );
  const old = migrate({
    v: 1,
    raids: 6,
    money: 50,
    lookDone: true,
    salMovedIn: true,
    stats: { extracts: 3, bonkOuts: 1, best: 90 },
  });
  assert(
    old.quests!.intro && ["sal_roadmap", "sal_office", "sal_supplies"].every((id) => old.quests!.done.includes(id)),
    "an old save where Sal moved in counts his first three jobs done; no intro",
  );
  assert(
    old.quests!.unlocks.includes("dest:plantation") && canDeploy("plantation", old).ok,
    "an old save that had made a return keeps the plantation road",
  );
  assert(
    old.quests!.unlocks.includes("npc:radio"),
    "Sal's radio-parts job done: Dial has moved in (he used to need a desk built)",
  );
  const early = migrate({ v: 1, raids: 0, money: 0, lookDone: false });
  assert(
    !early.quests!.intro && !early.quests!.unlocks.includes("dest:plantation"),
    "a save that never played still gets the intro, no free routes",
  );
  const messy = migrate({
    v: 1,
    quests: {
      v: 1,
      intro: true,
      active: ["sal_roadmap", "nope", "sal_office"],
      done: ["sal_office"],
      tracked: "nope",
      progress: { "sal_office/0": 9, "x/1": 2, "radio_gang/0": -1 },
      notes: ["note_gang_dues", 3],
      unlocks: ["dest:plantation"],
      seen: [],
      counted: [],
      ledger: [{ quest: "sal_payroll", at: "home", consumed: [], granted: [], money: 120, unlocks: [] }],
    },
  });
  const m = messy.quests!;
  assert(
    m.active.join() === "sal_roadmap" && m.tracked === "sal_roadmap",
    "unknown and finished jobs leave the active list; tracking falls back",
  );
  assert(
    m.done.includes("sal_payroll") && !m.active.includes("sal_payroll"),
    "the payout ledger is the authority: a paid job is done",
  );
  equal(m.progress, { "sal_office/0": 1 }, "progress is clamped to the task and unknown keys dropped");
  equal(m.notes, ["note_gang_dues"], "only valid note ids survive");
  equal(migrate(JSON.parse(JSON.stringify(messy))).quests, messy.quests, "the job state round-trips unchanged");
}
// Progression v0.2: the economy state migrates and round-trips (core/wallet.ts sanitizeEcon)
{
  const old = migrate({ v: 1, raids: 12, money: 2400, salMovedIn: true });
  assert(
    old.econ!.lifetime === 2400 &&
      old.econ!.reviewed === 2 &&
      old.econ!.market.serial === 12 &&
      Object.keys(old.econ!.market.movers).length === 6,
    "a save from before the economy starts at the net worth it holds (Manager, already reviewed) with today's market",
  );
  const cur = migrate({
    v: 1,
    raids: 3,
    money: 90,
    econ: {
      v: 1,
      lifetime: 700,
      reviewed: 0,
      seq: 9,
      ledger: [
        { seq: 8, k: "sale", n: 90, earned: 90, at: 2 },
        { seq: 3, k: "printMoney", n: 1e6 },
      ],
      totals: { sale: 700, fake: 5 },
      lines: {
        ripen: { tier: 2, staff: 1, tray: ["premium_bunch@aa11", "nope@bb22"], cash: 0, rounds: 0, runs: ["r1"] },
        coupon: { tier: 9, staff: -4, tray: "x", cash: -5 },
      },
      wager: { id: "haul300", stake: 50, state: "placed" },
      rolled: ["r1", "r1"],
      betNet: -100,
      betHigh: 40,
      market: { serial: 3, movers: { coconut: 1.35, banana: 99 } },
    },
  });
  const e = cur.econ!;
  assert(
    e.lifetime === 700 &&
      e.reviewed === 0 &&
      e.ledger.length === 1 &&
      e.ledger[0].k === "sale" &&
      e.totals.sale === 700 &&
      !("fake" in e.totals),
    "valid ledger lines and totals survive; unknown kinds are dropped",
  );
  equal(e.lines.ripen.tray, ["premium_bunch@aa11"], "a tray keeps real item types only");
  assert(
    e.lines.coupon.tier === 1 &&
      e.lines.coupon.staff === 1 &&
      e.lines.coupon.cash === 0 &&
      e.lines.coupon.tray.length === 0,
    "bad line state falls back to tier 1, unstaffed, empty",
  );
  assert(
    e.wager?.id === "haul300" &&
      e.wager.state === "placed" &&
      e.rolled.length === 1 &&
      e.betHigh === 40 &&
      e.betNet === -100,
    "a placed wager, the rolled raids and betting's high-water mark survive",
  );
  equal(e.market.movers, { coconut: 1.35 }, "an out-of-range market factor is dropped");
  save(cur);
  equal(load(), cur, "the economy round-trips through storage");
  assert(
    load().econ!.lines.ripen.tray.every((inst) => /@/.test(inst)),
    "tray items keep owned identities",
  );
  assert(
    migrate({ v: 1, money: 5, econ: "garbage" }).econ!.lifetime === 5,
    "garbage economy data restarts from the wallet",
  );
}
{
  // Uncle Barney's tutorial in the save (G1.5 row 51): new players get it, saves with progress skip it
  const fresh = migrate(null);
  assert(fresh.quests!.tutorial === "new" && !tutorialStep(fresh), "a new save: the tutorial waits for the arrival");
  assert(qst(fresh, "sal_roadmap") === "locked", "before it starts Sal hasn't moved in: his first job waits for him");
  assert(
    startTutorial(fresh) &&
      (fresh.quests!.tutorial as string) === "on" &&
      tutorialStep(fresh)?.id === "barney_legs" &&
      fresh.quests!.tracked === "barney_legs",
    "arriving starts it: step 1 taken and tracked",
  );
  assert(!startTutorial(fresh), "it starts once");
  assert(qst(fresh, "sal_roadmap") === "locked", "Sal's work waits while Barney teaches");
  assert(!tutorialRaid(fresh), "step 1 is in the vault: not a tutorial raid");
  fresh.quests!.done.push("barney_legs");
  fresh.quests!.active = [];
  advanceTutorial(fresh);
  assert(
    tutorialStep(fresh)?.id === "barney_pod" && tutorialRaid(fresh),
    "the next step is taken for you; the launch step makes the next raid a tutorial raid",
  );
  const played = migrate({ v: 1, raids: 3, money: 80, lookDone: true, stats: { extracts: 2, bonkOuts: 0, best: 50 } });
  assert(
    played.quests!.tutorial === "skipped" && !startTutorial(played),
    "a save from before jobs, already played: skipped",
  );
  const before = migrate({
    v: 1,
    lookDone: true,
    quests: {
      v: 1,
      intro: true,
      active: ["sal_roadmap"],
      done: [],
      tracked: "sal_roadmap",
      progress: {},
      notes: [],
      unlocks: [],
      seen: [],
      counted: [],
      ledger: [],
    },
  });
  assert(
    before.quests!.tutorial === "skipped" && qst(before, "sal_roadmap") === "active",
    "a save with jobs from before the tutorial: skipped, its jobs untouched",
  );
  const on = migrate(null);
  startTutorial(on);
  assert(
    skipTutorial(on) &&
      on.quests!.tutorial === "skipped" &&
      !on.quests!.active.some((id) => id.startsWith("barney_")) &&
      on.quests!.unlocks.includes("codex:barney"),
    "skipping drops the steps unpaid and gives Barney's ledger",
  );
  assert(qst(on, "sal_roadmap") === "available", "after a skip Sal's first job is open");
  equal(migrate(JSON.parse(JSON.stringify(on))).quests!.tutorial, "skipped", "the tutorial state round-trips");
  // a job finished before it paid a newer unlock gets the unlock on load (money and items were paid at the time)
  const old = migrate({
    v: 1,
    lookDone: true,
    quests: {
      v: 1,
      intro: true,
      active: [],
      done: ["sal_roadmap", "sal_office", "sal_supplies"],
      tracked: null,
      progress: {},
      notes: [],
      unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio"],
      seen: [],
      counted: [],
      ledger: [],
    },
  });
  assert(
    old.quests!.unlocks.includes("fac:bottler"),
    "Office Supplies' newer blueprint (the bottling line) is granted to a save that already did it",
  );
}
{
  // the story bible's demo plants (G1.5 story bible v1): new items and jobs survive a save and an older save is
  // untouched
  const s = migrate({
    v: 1,
    lookDone: true,
    raids: 4,
    reserved: ["empty_bottle", "empty_bottle", "warden_crate", "note_trust_page", "note_bottle_80"],
  });
  assert(
    ["empty_bottle", "warden_crate", "note_trust_page", "note_bottle_80"].every((id) =>
      s.reserved.some((inst) => itemType(inst) === id),
    ),
    "the new notes and items load as owned loot",
  );
  assert(
    qst(s, "barney_bottles") === "available",
    "Bottle Post is open for a save past the tutorial (an old save skipped it)",
  );
  assert(
    qst(s, "dial_crate") === "locked" && qst(s, "sal_hedge") === "locked",
    "Follow the Crate and the Hedge wait for their prerequisites",
  );
  const on = migrate(null);
  startTutorial(on);
  assert(qst(on, "barney_bottles") === "locked", "Barney's own job waits while he teaches");
  const back = migrate(JSON.parse(JSON.stringify(s)));
  equal(back.reserved.map(itemType).sort(), s.reserved.map(itemType).sort(), "they round-trip");
}
{
  // v2 save migration: per-participant settlement keys (sessionId, profileId, participationId), COOP_FEASIBILITY §6E
  const legacyV1 = {
    v: 1,
    raids: 2,
    money: 120,
    lookDone: true,
    reserved: ["banana@b1"],
    activeRaid: {
      id: "raid-active-1",
      pack: [],
      gear: { head: "bowler@h1", face: "shades@f1", body: "suit@s1", back: "satchel@k1", ears: null },
      world: [],
      consumed: [],
      x: 1,
      z: 2,
      ammo: { ammo45: 16, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
      elapsed: 12,
      origin: [],
      introduced: [],
    },
    settlements: [
      {
        id: "raid-done-1",
        reason: "hatch",
        kept: ["banana@b1"],
        lost: [],
        consumed: [],
        abandoned: [],
        before: ["banana@b1"],
        after: ["banana@b1"],
        elapsed: 45,
        value: 8,
        bonus: 0,
        rounds: {
          before: { ammo45: 24, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
          after: { ammo45: 20, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
          spent: { ammo45: 4, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
          abandoned: { ammo45: 0, ammo_rifle: 0, ammo_shell: 0, ammo_sniper: 0, ammo_plasma: 0 },
        },
      },
    ],
    quests: {
      v: 1,
      intro: true,
      active: [],
      done: ["sal_roadmap"],
      tracked: null,
      progress: {},
      notes: [],
      unlocks: ["dest:plantation"],
      seen: [],
      counted: ["raid-done-1"],
      ledger: [
        {
          quest: "sal_roadmap",
          at: "raid",
          raid: "raid-done-1",
          consumed: [],
          granted: [],
          money: 30,
          unlocks: ["dest:plantation"],
        },
      ],
      tutorial: "done",
    },
  };
  const migrated = migrate(legacyV1);
  assert(migrated.v === SAVE_VERSION, "v1 save migrates to the current version (v2's settlement keys, v3's kit)");
  assert(migrated.money === 120 && migrated.raids === 2, "v1 money and raids survive v2 migration");
  equal(
    (migrated.settlements![0] as { participation?: unknown }).participation,
    { sessionId: "raid-done-1", profileId: "local", participationId: "raid-done-1" },
    "v1 settlement gets a deterministic per-participant key",
  );
  equal(
    (migrated.activeRaid as { participation?: unknown } | undefined)?.participation,
    { sessionId: "raid-active-1", profileId: "local", participationId: "raid-active-1" },
    "v1 activeRaid gets a deterministic per-participant key",
  );
  equal(
    (migrated.quests!.ledger[0] as { participation?: unknown }).participation,
    { sessionId: "raid-done-1", profileId: "local", participationId: "raid-done-1" },
    "v1 raid quest payout gets a deterministic per-participant key",
  );
  equal(migrate(JSON.parse(JSON.stringify(migrated))), migrated, "v2 migration is idempotent");
  // explicit participation keys survive migration untouched
  const customKey = { sessionId: "sess-9", profileId: "friend", participationId: "part-2" };
  const withCustom = migrate({
    ...migrated,
    settlements: [{ ...migrated.settlements![0], participation: customKey }],
  });
  equal(
    (withCustom.settlements![0] as { participation?: unknown }).participation,
    customKey,
    "existing per-participant key is preserved verbatim",
  );
  // non-local profile backfills profileId into participation keys
  const friendSave = migrate(legacyV1, "friend" as never);
  equal(
    friendSave.settlements![0].participation,
    { sessionId: "raid-done-1", profileId: "friend", participationId: "raid-done-1" },
    "non-local profile fills profileId during v1->v2 migration",
  );
  equal(
    friendSave.activeRaid?.participation,
    { sessionId: "raid-active-1", profileId: "friend", participationId: "raid-active-1" },
    "non-local profile fills activeRaid profileId",
  );
  // same participation deduplicates, while same session with a fresh participationId settles separately
  const base = identifySave(migrate(null));
  const p1 = { sessionId: "sess-coop", profileId: "host", participationId: "part-1" };
  const p2 = { sessionId: "sess-coop", profileId: "host", participationId: "part-2" };
  const r1 = beginRaid(base, "sess-coop", [], base.gear, p1);
  equal(r1.activeRaid?.participation, p1, "beginRaid stamps explicit participation key");
  const s1 = settleRaid(r1, "hatch", 0);
  validateOwnership(s1);
  equal(s1.settlements!.at(-1)?.participation, p1, "settleRaid persists participation key");
  assert(!beginRaid(s1, "sess-coop", [], s1.gear, p1).activeRaid, "replaying the same participation is a no-op");
  const r2 = beginRaid(s1, "sess-coop", [], s1.gear, p2);
  assert(!!r2.activeRaid, "re-entering the same session with a new participationId starts a fresh raid");
  const s2 = settleRaid(r2, "hatch", 0);
  assert(s2.settlements!.length === 2, "two participations in one session record two settlements");
  equal(s2.settlements![1].participation, p2, "second settlement carries the second participationId");
  // in-raid quest payout records the active raid's participation key
  const qBase = identifySave(migrate(null));
  startTutorial(qBase);
  const qRaid = beginRaid(qBase, "sess-q", [], qBase.gear, p1);
  for (const act of ["walk", "sprint", "dash"]) questEvent(qRaid, { t: "act", act });
  const paid = payQuest(qRaid, "barney_legs", { pack: [], slots: 8 });
  assert(!!paid, "in-raid auto quest pays out during an active raid");
  equal(paid.record.participation, p1, "in-raid quest payout carries activeRaid participation key");
}
console.log(`Save self-test: PASS (${checks} checks; migration, corrupt data, nested types, storage failures, reset)`);
