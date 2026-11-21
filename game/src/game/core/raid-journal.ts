import type { Gear, GunSlots, SaveV1 } from "../contracts";
import { CALIBER_IDS, noRounds, type Rounds } from "../combat/calibers";
import { fillHeldRounds } from "../combat/arsenal";
import { ATT_SLOTS } from "../loot/attachments";
import { SLOTS } from "../loot/equipment";
import { instanceId, itemType } from "../loot/instances";
import { unitKeys } from "../loot/stacks";
import { localPlayer } from "./players";
import { stepUnchangedRaidCheckpoint } from "./raid-ledger";
import { commitSave, writeCommittedSave } from "./save";
import { checkpointRaid } from "./settlement";
import { G } from "./state";

type Satchel = SaveV1["satchel"];
type LastSnapshot = {
  valid: boolean;
  raidId: string;
  sec: number;
  pack: string[];
  gear: Gear;
  guns: GunSlots;
  world: string[];
  consumed: string[];
  ammo: Rounds;
  satchel: Satchel;
  locker: string[];
  fixtures: string[];
  save: SaveV1 | null;
};

const ammoScratch: Rounds = noRounds();
const last: LastSnapshot = {
  valid: false,
  raidId: "",
  sec: -1,
  pack: [],
  gear: { head: null, face: null, body: null, back: null, ears: null },
  guns: [null, null],
  world: [],
  consumed: [],
  ammo: noRounds(),
  satchel: null,
  locker: [],
  fixtures: [],
  save: null,
};

/** extra item holders the world lists don't cover (the ?dev test containers in ui/devhooks.ts): their items count as
 *  present */
export const externalHolders: (() => string[])[] = [];

export function consumeInstance(inst: string) {
  const active = G.save.activeRaid;
  if (active) {
    const consumed = new Set(unitKeys(active.consumed)),
      units = unitKeys([inst]);
    if (units.every((unit) => consumed.has(unit))) return;
    if (units.some((unit) => consumed.has(unit))) throw new Error("Partially consumed stack recorded twice");
    active.consumed.push(inst);
  }
}

/** something a wager can ask about happened this raid ("ko:boss"); saved with the raid checkpoint, so a reload keeps
 *  it */
export function noteFeat(feat: string) {
  const active = G.save.activeRaid;
  if (active && !(active.feats ??= []).includes(feat)) active.feats.push(feat);
}

function sameStrings(a: readonly string[], b: readonly string[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameGear(a: Gear, b: Gear) {
  for (let i = 0; i < SLOTS.length; i++) {
    const s = SLOTS[i];
    if (a[s] !== b[s]) return false;
  }
  return true;
}

function sameGuns(a: GunSlots, b: GunSlots) {
  for (let k = 0; k < 2; k++) {
    const ga = a[k],
      gb = b[k];
    if (ga === gb) continue;
    if (!ga || !gb || ga.inst !== gb.inst) return false;
    for (let i = 0; i < ATT_SLOTS.length; i++) {
      const s = ATT_SLOTS[i];
      if (ga.atts[s] !== gb.atts[s]) return false;
    }
  }
  return true;
}

function sameRounds(a: Rounds, b: Rounds) {
  for (let i = 0; i < CALIBER_IDS.length; i++) {
    const c = CALIBER_IDS[i];
    if (a[c] !== b[c]) return false;
  }
  return true;
}

function sameSatchel(a: Satchel, b: Satchel) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.z === b.z && sameStrings(a.items, b.items);
}

/** Zero-allocation check that the live world items and satchel match `last.world` and `last.satchel` in exact order. */
function worldAndSatchelUnchanged(): boolean {
  const prevWorld = last.world,
    prevLen = prevWorld.length;
  let wi = 0,
    satchelCrate: (typeof G.crates)[number] | null = null;
  for (let i = 0; i < G.pickups.length; i++) {
    if (wi >= prevLen || prevWorld[wi++] !== G.pickups[i].item) return false;
  }
  for (let i = 0; i < G.crates.length; i++) {
    const crate = G.crates[i];
    if (crate.fixed === "satchel") {
      satchelCrate = crate;
      continue;
    }
    if (crate.session) {
      const slots = crate.session.slots;
      for (let j = 0; j < slots.length; j++) {
        if (!slots[j].taken && (wi >= prevLen || prevWorld[wi++] !== slots[j].item)) return false;
      }
    } else if (crate.items) {
      for (let j = 0; j < crate.items.length; j++) {
        if (wi >= prevLen || prevWorld[wi++] !== crate.items[j]) return false;
      }
    }
  }
  if (satchelCrate) {
    const prev = last.satchel;
    if (satchelCrate.session) {
      const slots = satchelCrate.session.slots;
      let count = 0;
      for (let j = 0; j < slots.length; j++) {
        if (slots[j].taken) continue;
        if (!prev || count >= prev.items.length || prev.items[count] !== slots[j].item) return false;
        count++;
      }
      if (
        count === 0
          ? prev !== null
          : !prev || prev.items.length !== count || prev.x !== satchelCrate.x || prev.z !== satchelCrate.z
      )
        return false;
    } else {
      const items = satchelCrate.items ?? [];
      if (items.length === 0) {
        if (prev !== null) return false;
      } else if (!prev || prev.x !== satchelCrate.x || prev.z !== satchelCrate.z || !sameStrings(items, prev.items)) {
        return false;
      }
    }
  } else if (!sameSatchel(G.save.satchel, last.satchel)) {
    return false;
  }
  for (let i = 0; i < externalHolders.length; i++) {
    const items = externalHolders[i]();
    for (let j = 0; j < items.length; j++) {
      if (wi >= prevLen || prevWorld[wi++] !== items[j]) return false;
    }
  }
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    for (let j = 0; j < e.stolen.length; j++) if (wi >= prevLen || prevWorld[wi++] !== e.stolen[j]) return false;
    for (let j = 0; j < e.carry.length; j++) if (wi >= prevLen || prevWorld[wi++] !== e.carry[j]) return false;
    const g = e.gear;
    if (g) {
      for (const k in g) {
        const inst = g[k as keyof Gear];
        if (inst && (wi >= prevLen || prevWorld[wi++] !== inst)) return false;
      }
    }
  }
  return wi === prevLen;
}

function gunsIdentified(guns: GunSlots, kingpin: string | undefined) {
  for (let k = 0; k < 2; k++) {
    const gs = guns[k];
    if (!gs) continue;
    if (itemType(gs.inst) === "kingpin") {
      if (gs.inst !== kingpin) return false;
    } else if (!instanceId(gs.inst)) return false;
    for (let i = 0; i < ATT_SLOTS.length; i++) {
      const att = gs.atts[ATT_SLOTS[i]];
      if (att && !instanceId(att)) return false;
    }
  }
  return true;
}

function collectWorldAndSatchel(): { world: string[]; satchel: Satchel } {
  const world: string[] = [];
  for (let i = 0; i < G.pickups.length; i++) world.push(G.pickups[i].item);
  let satchel = G.save.satchel;
  for (let i = 0; i < G.crates.length; i++) {
    const crate = G.crates[i];
    if (crate.fixed === "satchel") {
      const items: string[] = [];
      if (crate.session) {
        for (const slot of crate.session.slots) if (!slot.taken) items.push(slot.item);
      } else if (crate.items) {
        for (const inst of crate.items) items.push(inst);
      }
      satchel = items.length ? { items, x: crate.x, z: crate.z } : null;
    } else if (crate.session) {
      for (const slot of crate.session.slots) if (!slot.taken) world.push(slot.item);
    } else if (crate.items) {
      for (const inst of crate.items) world.push(inst);
    }
  }
  for (let i = 0; i < externalHolders.length; i++) {
    const items = externalHolders[i]();
    for (let j = 0; j < items.length; j++) world.push(items[j]);
  }
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    for (let j = 0; j < e.stolen.length; j++) world.push(e.stolen[j]);
    for (let j = 0; j < e.carry.length; j++) world.push(e.carry[j]);
    const g = e.gear;
    if (g) {
      for (const k in g) {
        const inst = g[k as keyof Gear];
        if (inst) world.push(inst);
      }
    }
  }
  return { world, satchel };
}

function copyRounds(src: Rounds, dst: Rounds) {
  for (let i = 0; i < CALIBER_IDS.length; i++) {
    const c = CALIBER_IDS[i];
    dst[c] = src[c];
  }
}

function recordLast(
  raidId: string,
  sec: number,
  pack: readonly string[],
  gear: Gear,
  guns: GunSlots,
  world: string[],
  consumed: readonly string[],
  ammo: Rounds,
  satchel: Satchel,
  locker: readonly string[],
  fixtures: readonly string[],
  committed: SaveV1,
) {
  last.valid = true;
  last.raidId = raidId;
  last.sec = sec;
  last.pack = [...pack];
  last.gear = { ...gear };
  last.guns = [
    guns[0] ? { inst: guns[0].inst, atts: { ...guns[0].atts } } : null,
    guns[1] ? { inst: guns[1].inst, atts: { ...guns[1].atts } } : null,
  ];
  last.world = world;
  last.consumed = [...consumed];
  copyRounds(ammo, last.ammo);
  last.satchel = satchel ? { items: [...satchel.items], x: satchel.x, z: satchel.z } : null;
  last.locker = [...locker];
  last.fixtures = [...fixtures];
  last.save = committed;
}

export function checkpointInventory(force = false) {
  const me = localPlayer(),
    active = G.save.activeRaid;
  if (!active) return;
  const sec = Math.floor(G.raidT);
  fillHeldRounds(me, ammoScratch);
  const canCompare = last.valid && last.raidId === active.id;
  const invSame =
    canCompare &&
    sameStrings(me.pack, last.pack) &&
    sameGear(me.gear, last.gear) &&
    sameGuns(G.save.guns, last.guns) &&
    sameStrings(active.consumed, last.consumed) &&
    sameStrings(G.save.locker, last.locker) &&
    sameStrings(G.save.fixtures, last.fixtures) &&
    worldAndSatchelUnchanged();
  if (!force && invSame && sec === last.sec && sameRounds(ammoScratch, last.ammo)) return;
  if (!force && invSame && G.save === last.save) {
    const stepped = stepUnchangedRaidCheckpoint(G.save, me.pp.x, me.pp.z, G.raidT, ammoScratch);
    if (stepped) {
      G.save = writeCommittedSave(stepped);
      last.sec = sec;
      copyRounds(ammoScratch, last.ammo);
      last.save = G.save;
      return;
    }
  }
  const { world, satchel } = collectWorldAndSatchel();
  const ammo: Rounds = { ...ammoScratch };
  const snapshot = {
    pack: me.pack,
    gear: me.gear,
    guns: G.save.guns,
    world,
    consumed: active.consumed,
    ammo,
    x: me.pp.x,
    z: me.pp.z,
    elapsed: G.raidT,
  };
  const next = checkpointRaid({ ...G.save, satchel }, snapshot);
  const skipIdentify =
    !force &&
    G.save === last.save &&
    !G.save.delivery?.length &&
    sameStrings(G.save.locker, last.locker) &&
    // against the committed (already merged) satchel, not the last raw one: commitSave merges partial stacks, so a raw
    // satchel that still differs from it must take the full commit (review of neon/perf-fight)
    sameSatchel(satchel, G.save.satchel) &&
    gunsIdentified(G.save.guns, G.save.boundWeapons?.kingpin);
  G.save = skipIdentify ? writeCommittedSave(next) : commitSave(next);
  recordLast(
    active.id,
    sec,
    me.pack,
    me.gear,
    G.save.guns,
    world,
    active.consumed,
    ammo,
    satchel,
    G.save.locker,
    G.save.fixtures,
    G.save,
  );
}
