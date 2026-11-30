// Byte-identical save proof for Step 3 (core/raid-journal.ts, core/raid-ledger.ts, core/settlement.ts, loot/stacks.ts,
// core/save.ts): replays a full 60 Hz raid (movement, shots, reloads, crate sessions, pickups, satchel, stack splits,
// gear/attachment swaps, feats, settlement) and asserts every localStorage write is byte-for-byte identical to the
// pre-optimization reference implementation.
import { drawRounds } from "../loot/rounds";
import type { Gear, GunSlots, RaidCheckpoint, SaveV1 } from "../contracts";
import { CALIBER_IDS, isCaliber, noRounds, type Rounds } from "../combat/calibers";
import { heldRounds } from "../combat/arsenal";
import { own, itemType } from "../loot/instances";
import { itemDef } from "../loot/items";
import { fromUnits, quantity, splitStack, unitIds, unitKeys } from "../loot/stacks";
import { localPlayer } from "./players";
import { checkpointInventory, consumeInstance, noteFeat } from "./raid-journal";
import { commitSave, migrate, profileKey } from "./save";
import { beginRaid, identifySave, ownedItems, settleRaid, validateOwnership } from "./settlement";
import { G } from "./state";

const store = new Map<string, string>();
let writes: { step: number; raw: string }[] = [];
let currentStep = 0;

Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
      if (k === profileKey()) writes.push({ step: currentStep, raw: v });
    },
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  },
  configurable: true,
});

/* jscpd:ignore-start */
// ---------------------------------------------------------------- Pre-optimization reference implementation
function refItemRounds(items: string[]): Rounds {
  const out = noRounds();
  for (const inst of items) {
    const def = itemDef(inst),
      type = itemType(inst);
    if (def.kind === "ammo" && isCaliber(type)) out[type] += def.stack ?? 8;
  }
  return out;
}
const refAddRounds = (...list: Rounds[]): Rounds => {
  const out = noRounds();
  for (const r of list) for (const c of CALIBER_IDS) out[c] += r[c] ?? 0;
  return out;
};
const refSubRounds = (a: Rounds, b: Rounds): Rounds => {
  const out = noRounds();
  for (const c of CALIBER_IDS) out[c] = (a[c] ?? 0) - (b[c] ?? 0);
  return out;
};
const refAsRounds = (v: unknown): Rounds =>
  typeof v === "object" && v ? { ...noRounds(), ...(v as Rounds) } : noRounds();

function refCheckpointRaid(
  save: SaveV1,
  checkpoint: Omit<RaidCheckpoint, "id" | "origin" | "introduced" | "rounds" | "spentRounds">,
): SaveV1 {
  if (!save.activeRaid) return save;
  const next = structuredClone(save);
  next.activeRaid = { ...save.activeRaid, ...structuredClone(checkpoint) };
  const previous = [...save.activeRaid.origin, ...save.activeRaid.introduced];
  const previousIds = new Set(unitKeys(previous));
  const previousSources = new Set(
    previous.flatMap((inst) => [...unitIds(inst)]).map((u) => u.replace(/-u[0-9]+$/, "")),
  );
  const present = [...ownedItems(next), ...checkpoint.consumed];
  const presentIds = new Set(unitKeys(present));
  for (const identity of previousIds)
    if (!presentIds.has(identity)) throw new Error(`Item disappeared during raid: ${identity}`);
  const introduced = present.flatMap((inst) => {
    const units = [...unitIds(inst)].filter((unit) => !previousIds.has(`${itemType(inst)}:${unit}`));
    if (units.some((unit) => previousSources.has(unit.replace(/-u[0-9]+$/, ""))))
      throw new Error(`Stack quantity appeared without a source: ${inst}`);
    return units.length ? [units.length === quantity(inst) ? inst : fromUnits(inst, units)] : [];
  });
  next.activeRaid.introduced = [...save.activeRaid.introduced, ...introduced];
  const rounds = refAddRounds(checkpoint.ammo, refItemRounds(ownedItems(next)));
  const spent = refSubRounds(
    refAddRounds(
      refAsRounds(
        save.activeRaid.rounds ?? refAddRounds(refAsRounds(save.activeRaid.ammo), refItemRounds(ownedItems(save))),
      ),
      refItemRounds(introduced),
    ),
    rounds,
  );
  for (const c of CALIBER_IDS) if (spent[c] < 0) throw new Error(`Ammunition appeared without a source: ${c}`);
  next.activeRaid.rounds = rounds;
  next.activeRaid.spentRounds = refAddRounds(refAsRounds(save.activeRaid.spentRounds), spent);
  validateOwnership(next);
  return next;
}

let refSig = "";
function refCheckpointInventory(force = false) {
  const me = localPlayer();
  if (!G.save.activeRaid) return;
  const world = G.pickups.map((pickup) => pickup.item);
  let satchel = G.save.satchel;
  for (const crate of G.crates) {
    const items = crate.session
      ? crate.session.slots.filter((slot) => !slot.taken).map((slot) => slot.item)
      : (crate.items ?? []);
    if (crate.fixed === "satchel") satchel = items.length ? { items, x: crate.x, z: crate.z } : null;
    else world.push(...items);
  }
  for (const enemy of G.enemies)
    world.push(
      ...enemy.stolen,
      ...enemy.carry,
      ...Object.values(enemy.gear ?? {}).filter((inst): inst is string => !!inst),
    );
  const snapshot = {
    pack: me.pack,
    gear: me.gear,
    guns: G.save.guns,
    world,
    consumed: G.save.activeRaid.consumed,
    ammo: heldRounds(me),
    x: me.pp.x,
    z: me.pp.z,
    elapsed: G.raidT,
  };
  const nextSignature = JSON.stringify([
    snapshot.pack,
    snapshot.gear,
    snapshot.guns,
    world,
    snapshot.consumed,
    snapshot.ammo,
    satchel,
    G.save.locker,
    G.save.fixtures,
    Math.floor(G.raidT),
  ]);
  if (!force && nextSignature === refSig) return;
  const next = refCheckpointRaid({ ...G.save, satchel }, snapshot);
  G.save = commitSave(next);
  refSig = nextSignature;
}
/* jscpd:ignore-end */

// ---------------------------------------------------------------- Deterministic raid replay fixture
const fixedItems = {
  satchelLoot: own("old_gear"),
  crateLoot1: own("banana"),
  crateLoot2: own("bandage~2"),
  crateAmmo: own("ammo45"),
  packAmmo: own("ammo45~32"),
  groundMag: own("att_mag_ext"),
  groundArmor: own("guard_plate"),
  enemyCarry: own("brass_compass"),
  enemyHat: own("guard_helmet"),
  newDrop: own("banana_idol"),
};

const baseHome = identifySave(migrate(null));
baseHome.satchel = { items: [fixedItems.satchelLoot], x: 12, z: -8 };
// rounds are pack stacks (loot/rounds.ts): the raid starts with none as a count and loads the gun from the pack
baseHome.ammo = noRounds();

// new identities come from a counter reset for each replay: settling now stashes the guns' rounds as fresh stacks
// (loot/rounds-home.ts), and the two replays must differ only in the checkpoint code under test
let idSeq = 0;
Object.defineProperty(globalThis.crypto, "randomUUID", {
  configurable: true,
  value: () => `00000000-0000-4000-8000-${String(++idSeq).padStart(12, "0")}`,
});
function replayRaid(runCheckpoint: (force?: boolean) => void) {
  idSeq = 0;
  store.clear();
  writes = [];
  refSig = "";
  const me = localPlayer();
  const started = beginRaid(structuredClone(baseHome), "perf-replay-1", [fixedItems.packAmmo], baseHome.gear);
  G.save = commitSave(started);
  writes = []; // compare raid checkpoints only
  me.pack = [...G.save.activeRaid!.pack];
  me.gear = { ...G.save.activeRaid!.gear };
  me.loaded = [drawRounds(me, "ammo45", 8), 0];
  me.pp.set(0, 0, 0);
  G.raidT = 0;
  G.pickups = [
    { item: fixedItems.groundMag } as (typeof G.pickups)[number],
    { item: fixedItems.groundArmor } as (typeof G.pickups)[number],
  ];
  G.crates = [
    {
      fixed: "satchel",
      x: 12,
      z: -8,
      items: [fixedItems.satchelLoot],
      session: null,
    } as unknown as (typeof G.crates)[number],
    {
      fixed: undefined,
      x: 4,
      z: 5,
      items: [fixedItems.crateLoot1, fixedItems.crateLoot2, fixedItems.crateAmmo],
      session: null,
    } as unknown as (typeof G.crates)[number],
  ];
  G.enemies = [
    {
      stolen: [],
      carry: [fixedItems.enemyCarry],
      gear: { head: fixedItems.enemyHat, face: null, body: null, back: null, ears: null } as Gear,
    } as unknown as (typeof G.enemies)[number],
  ];

  // Initial forced checkpoint (matches raid.ts start)
  currentStep = 0;
  runCheckpoint(true);

  const dt = 1 / 60;
  for (let step = 1; step <= 600; step++) {
    currentStep = step;
    G.raidT = step * dt;
    me.pp.x = Math.sin(step * 0.05) * 20;
    me.pp.z = Math.cos(step * 0.04) * 15;

    // Fire 3 shots during the first 2 seconds (tests ammo fast path)
    if (step === 35 || step === 70 || step === 105) me.loaded[0]--;
    // Reload at step 130 (rounds move from the pack's stack into the gun: the rounds held are unchanged)
    if (step === 130) me.loaded[0] += drawRounds(me, "ammo45", 3);
    // Open crate session at step 160 and loot banana + bandage stack at step 180
    if (step === 160) {
      G.crates[1].session = {
        slots: (G.crates[1].items ?? []).map((item) => ({ item, taken: false })),
      } as unknown as (typeof G.crates)[number]["session"];
    }
    if (step === 180) {
      G.crates[1].session!.slots[0].taken = true;
      me.pack.push(fixedItems.crateLoot1);
      G.crates[1].session!.slots[1].taken = true;
      me.pack.push(fixedItems.crateLoot2);
    }
    // Consume 1 unit of the 2-bandage stack at step 240
    if (step === 240) {
      const idx = me.pack.indexOf(fixedItems.crateLoot2);
      const [used, rest] = splitStack(me.pack[idx], 1);
      me.pack[idx] = rest!;
      consumeInstance(used);
    }
    // Pick up and fit attachment onto Kingpin at step 300, equip armor at step 330
    if (step === 300) {
      G.pickups.shift();
      (G.save.guns as GunSlots)[0]!.atts.mag = fixedItems.groundMag;
    }
    if (step === 330) {
      G.pickups.shift();
      const oldBody = me.gear.body!;
      me.gear.body = fixedItems.groundArmor;
      me.pack.push(oldBody);
    }
    // Loot satchel crate completely at step 390 (satchel becomes null)
    if (step === 390) {
      G.crates[0].items = [];
      me.pack.push(fixedItems.satchelLoot);
    }
    // Introduce a brand-new boss drop at step 450 and record boss KO feat
    if (step === 450) {
      G.pickups.push({ item: fixedItems.newDrop } as (typeof G.pickups)[number]);
      noteFeat("ko:boss");
    }
    // Forced checkpoint at step 500
    if (step === 500) runCheckpoint(true);
    else runCheckpoint(false);
  }

  // Final forced checkpoint and settlement
  currentStep = 601;
  runCheckpoint(true);
  const settled = JSON.stringify(commitSave(settleRaid(G.save, "hatch", 2)));
  return { writes: [...writes], settled };
}

const ref = replayRaid(refCheckpointInventory);
const opt = replayRaid(checkpointInventory);

if (ref.writes.length !== opt.writes.length) {
  throw new Error(`Checkpoint write count mismatch: ref=${ref.writes.length} vs opt=${opt.writes.length}`);
}
for (let i = 0; i < ref.writes.length; i++) {
  if (ref.writes[i].step !== opt.writes[i].step) {
    throw new Error(`Write #${i} step mismatch: ref=${ref.writes[i].step} vs opt=${opt.writes[i].step}`);
  }
  if (ref.writes[i].raw !== opt.writes[i].raw) {
    throw new Error(`Write #${i} (step ${ref.writes[i].step}) byte mismatch!`);
  }
}
if (ref.settled !== opt.settled) {
  throw new Error("Final settled save byte mismatch!");
}

console.log(
  `Raid journal byte-identity: PASS (${opt.writes.length} checkpoints across 600 sim steps + settlement, 100% byte-identical)`,
);
