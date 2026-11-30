import type { SaveV1 } from "../contracts";
import { migrate } from "../core/save";
import { QUESTS, grantArrivals, markArrived, qs, type QuestDef, type TaskDef } from "../core/quests";
import { ARRIVALS, MOVERS } from "../core/arrivals";
import { TITLES } from "../core/networth";
import { own } from "../loot/instances";
import { type GuideCtx } from "./guidance";
import { CATALOG, type FacilityDef, type Mats } from "../home/catalog";
import { identifySave } from "../core/settlement";
import { AREA } from "../home/facilities";
import { checkPlace, defOf } from "../home/facilities-place";

/** claim: for a G8 fixture, the catalog's own reason (canBuild / canLevel) that proves the state it says it sets up */
export type GuideFixture = { id: string; save: SaveV1; context: GuideCtx; family: string; claim?: RegExp };

function install(save: SaveV1, facility: string) {
  const definition = defOf(facility)!;
  for (let row = AREA.minZ; row <= AREA.maxZ; row++) {
    for (let column = AREA.minX; column <= AREA.maxX; column++) {
      if (!checkPlace(save.base, definition, column, row, 0).ok) continue;
      save.base.items.push({ uid: save.base.next++, def: facility, x: column, z: row, r: 0 });
      return;
    }
  }
  throw new Error(`Fixture cannot place ${facility}`);
}

function finishPrerequisites(save: SaveV1, quest: QuestDef) {
  for (const id of quest.requires) {
    if (qs(save).done.includes(id)) continue;
    const required = QUESTS.find((item) => item.id === id)!;
    finishPrerequisites(save, required);
    qs(save).done.push(id);
    for (const reward of required.rewards) {
      if (reward.t === "unlock") qs(save).unlocks.push(reward.key);
    }
  }
}

export function fixtureFor(quest: QuestDef, boundary: number, scene: GuideCtx["scene"]): GuideFixture {
  const save = identifySave(migrate(null));
  save.lookDone = true;
  save.money = 500;
  const state = qs(save);
  state.intro = true;
  state.tutorial = quest.tutorial ? "on" : "done";
  finishPrerequisites(save, quest);
  if (!quest.tutorial) state.done.push(...QUESTS.filter((item) => item.tutorial).map((item) => item.id));
  state.done = [...new Set(state.done)];
  save.stats.extracts = state.done.includes("barney_home") ? 1 : 0;
  grantArrivals(save);
  for (const npc of ["fence", "sal", "radio"] as const) markArrived(save, npc);
  state.seen.push("line:sal-counts");
  state.active = [quest.id];
  state.tracked = quest.id;
  const fixture: GuideFixture = {
    id: `${quest.id}/${boundary}/${scene}`,
    save,
    context: { scene, pack: [], sellable: 1 },
    family: "quest-boundary",
  };
  for (let index = 0; index < boundary; index++) completeTask(fixture, quest, index);
  grantArrivals(save);
  return fixture;
}

export function completeTask(fixture: GuideFixture, quest: QuestDef, index: number) {
  const task = quest.tasks[index];
  const save = fixture.save;
  if (task.t === "fetch") {
    const items = Array.from({ length: task.n }, () => own(task.item));
    // a raid hand-in counts the live pack; at home the pack is empty (GuideCtx), so extracted items sit in the stash
    if (quest.turnIn === "raid" && fixture.context.scene === "raid") {
      fixture.context.pack = [...fixture.context.pack, ...items];
    } else save.reserved.push(...items);
  } else if (task.t === "note") qs(save).notes.push(task.note);
  else if (task.t === "build") {
    install(save, task.facility);
  } else {
    qs(save).progress[`${quest.id}/${index}`] = "n" in task ? task.n : 1;
    if (task.t === "extract") save.stats.extracts = Math.max(save.stats.extracts, task.n);
  }
}

function taskVariants(quest: QuestDef, task: TaskDef, index: number): GuideFixture[] {
  if (task.t !== "fetch") return [];
  const out: GuideFixture[] = [];
  const amounts = [...new Set([Math.max(0, task.n - 1), task.n])].filter((amount) => amount > 0);
  for (const scene of ["home", "raid"] as const) {
    // none of it anywhere is one state, whichever storage it would have been in (sold and discarded were copies)
    const none = fixtureFor(quest, index, scene);
    none.id += "/fetch/none/0";
    none.family = "fetch";
    out.push(none);
    // the live pack exists only on the island (GuideCtx: empty at home)
    const storages = scene === "raid" ? (["pack", "stash", "delivery"] as const) : (["stash", "delivery"] as const);
    for (const storage of storages) {
      for (const amount of amounts) {
        const fixture = fixtureFor(quest, index, scene);
        fixture.id += `/fetch/${storage}/${amount}`;
        fixture.family = "fetch";
        const items = Array.from({ length: amount }, () => own(task.item));
        if (storage === "pack") fixture.context.pack = [...fixture.context.pack, ...items];
        if (storage === "stash") fixture.save.reserved.push(...items);
        if (storage === "delivery") fixture.save.delivery = items;
        out.push(fixture);
      }
    }
  }
  return out;
}

export function guidanceFixtures(): GuideFixture[] {
  const fixtures: GuideFixture[] = [];
  for (const quest of QUESTS) {
    for (let boundary = 0; boundary <= quest.tasks.length; boundary++) {
      for (const scene of ["home", "raid"] as const) fixtures.push(fixtureFor(quest, boundary, scene));
    }
    quest.tasks.forEach((task, index) => fixtures.push(...taskVariants(quest, task, index)));
    if (quest.tutorial) {
      for (const recovery of ["bonk", "quit", "reload", "note-pouch", "note-satchel", "satchel-replaced"]) {
        const fixture = fixtureFor(quest, 0, "home");
        fixture.id += `/recovery/${recovery}`;
        fixture.family = "G13";
        fixture.save.money = 0;
        fixture.context.sellable = 0;
        if (recovery === "note-pouch") fixture.save.reserved.push(own("note_barney_welcome"));
        if (recovery === "note-satchel") {
          fixture.save.satchel = { x: 0, z: 100, items: [own("note_barney_welcome")] };
        }
        if (recovery === "reload") fixture.save = migrate(JSON.parse(JSON.stringify(fixture.save)));
        fixtures.push(fixture);
      }
    }
  }
  const office = QUESTS.find((quest) => quest.id === "sal_office")!;
  for (const money of [0, 19, 20]) {
    const fixture = fixtureFor(office, 0, "home");
    fixture.save.money = money;
    fixture.context.sellable = 0;
    fixture.id = `G13/fare/${money}`;
    fixture.family = "G13";
    fixtures.push(fixture);
  }
  fixtures.push(...planFixtures());
  for (const scene of ["home", "raid"] as const) {
    const fixture = fixtureFor(office, 0, scene);
    fixture.save.quests!.active = [];
    fixture.save.quests!.tracked = null;
    fixture.save.quests!.done = QUESTS.map((quest) => quest.id);
    fixture.id = `endpoint/${scene}`;
    fixture.family = "endpoint";
    fixtures.push(fixture);
  }
  for (const npc of ["fence", "sal", "radio"] as const) {
    const fixture = fixtureFor(office, 0, "home");
    fixture.id = `G13/arrival-reload/${npc}`;
    fixture.family = "transition";
    fixture.save.quests!.unlocks.push(`npc:${npc}`);
    fixture.save.quests!.seen = fixture.save.quests!.seen.filter((flag) => flag !== `arrive:${npc}`);
    fixtures.push(fixture);
  }
  return fixtures;
}

/** every job done, each with its unlocks paid (as sanitizeQuests would restore them on load) */
function finishAll(save: SaveV1) {
  const state = qs(save);
  state.active = [];
  state.tracked = null;
  state.done = QUESTS.map((quest) => quest.id);
  for (const quest of QUESTS) {
    for (const reward of quest.rewards) {
      if (reward.t === "unlock" && !state.unlocks.includes(reward.key)) state.unlocks.push(reward.key);
    }
  }
}
export function place(save: SaveV1, id: string) {
  if (!save.base.items.some((item) => item.def === id)) install(save, id);
}
export function stock(save: SaveV1, materials: Mats) {
  save.reserved = Object.entries(materials).flatMap(([item, count]) => Array.from({ length: count }, () => own(item)));
}
/** a save where this blueprint can be built right now: every job done, everyone moved in, its buildings standing,
 *  the top title, its bill in the stash and its price in the wallet. Nothing else is on, so a pin is the cue */
export function eligibleFor(definition: FacilityDef): SaveV1 {
  const quest = QUESTS.find((candidate) => candidate.id === "sal_office")!;
  const { save } = fixtureFor(quest, 0, "home");
  finishAll(save);
  for (const npc of MOVERS) {
    qs(save).unlocks.push(`npc:${npc}`);
    markArrived(save, npc);
  }
  const standOn = (facility: FacilityDef) => {
    for (const required of facility.requires) {
      standOn(CATALOG.find((candidate) => candidate.id === required)!);
      place(save, required);
    }
  };
  standOn(definition);
  save.money = definition.cost;
  save.econ!.lifetime = TITLES.at(-1)!.at;
  save.econ!.reviewed = TITLES.length - 1;
  save.base.pin = definition.id;
  stock(save, definition.mats);
  return save;
}
/** a spare item the Fence would buy that the plan doesn't need */
const spareFor = (mats: Mats) => ["paper", "spring", "coconut"].find((item) => !mats[item])!;

/** the pinned-plan states (G8 spec acceptance matrix): each starts eligible and breaks exactly one thing, which its
 *  claim proves. Only the plan's own inputs are in the stash, so nothing is spare to sell unless a case adds it */
function planFixtures(): GuideFixture[] {
  const out: GuideFixture[] = [];
  const add = (id: string, save: SaveV1, claim: RegExp, sellable = 0) => {
    out.push({ id, save, context: { scene: "home", pack: [], sellable }, family: "G8", claim });
  };
  const bananas = /^Needs 🍌/u;
  for (const facility of CATALOG) {
    const materials = eligibleFor(facility);
    materials.reserved = [];
    add(`G8/${facility.id}/materials`, materials, /^Needs materials$/u);
    const money = eligibleFor(facility);
    money.money = facility.cost - 1;
    add(`G8/${facility.id}/money`, money, bananas);
    const spare = eligibleFor(facility);
    spare.money = facility.cost - 1;
    spare.reserved.push(own(spareFor(facility.mats)));
    add(`G8/${facility.id}/money-spare`, spare, bananas, 1);
    const gate = planGate(facility);
    if (gate) add(`G8/${facility.id}/gate`, gate.save, gate.claim);
    const capacity = eligibleFor(facility);
    for (let index = 0; index < facility.maxCount; index++) install(capacity, facility.id);
    add(`G8/${facility.id}/capacity`, capacity, /built$/u);
    facility.levels?.forEach((level, index) => {
      for (const shortage of ["materials", "money"] as const) {
        const save = eligibleFor(facility);
        place(save, facility.id);
        save.base.levels = { [facility.id]: index + 1 };
        save.base.pin = `lv:${facility.id}`;
        save.money = shortage === "money" ? level.cost - 1 : level.cost;
        stock(save, shortage === "materials" ? {} : level.mats);
        const claim = shortage === "money" ? bananas : /^Needs materials$/u;
        add(`G8/lv:${facility.id}/${index + 2}/${shortage}`, save, claim);
      }
    });
  }
  return out;
}
const exactly = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}$`, "u");
/** the facility's first gate, set up for real: a building it stands on, then a blueprint, someone moving in, a title */
function planGate(facility: FacilityDef): { save: SaveV1; claim: RegExp } | null {
  const save = eligibleFor(facility);
  const required = facility.requires[0];
  if (required) {
    save.base.items = save.base.items.filter((item) => item.def !== required);
    return { save, claim: /^Needs the /u };
  }
  if (facility.unlock) {
    const key = facility.unlock.key;
    qs(save).unlocks = qs(save).unlocks.filter((unlock) => unlock !== key);
    // the job that pays this blueprint is not done yet: the gate is real, not a save with a lost unlock
    const job = QUESTS.find((quest) => quest.rewards.some((reward) => reward.t === "unlock" && reward.key === key));
    if (job) qs(save).done = qs(save).done.filter((id) => id !== job.id);
    return { save, claim: exactly(facility.unlock.reason) };
  }
  if (facility.npc) {
    const npc = facility.npc.id;
    qs(save).unlocks = qs(save).unlocks.filter((unlock) => unlock !== `npc:${npc}`);
    qs(save).seen = qs(save).seen.filter((flag) => flag !== `arrive:${npc}`);
    // and the job that brings them is not done yet, so the arrival is still ahead
    const rule = ARRIVALS.find((arrival) => arrival.id === npc)?.rule;
    if (rule?.t === "quest") qs(save).done = qs(save).done.filter((id) => id !== rule.id);
    return { save, claim: exactly(facility.npc.reason) };
  }
  if (facility.netWorth) {
    save.econ!.lifetime = 0;
    return { save, claim: /^Needs the title /u };
  }
  return null;
}
