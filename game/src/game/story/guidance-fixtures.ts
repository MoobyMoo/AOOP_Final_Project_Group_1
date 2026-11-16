import type { SaveV1 } from "../contracts";
import { migrate } from "../core/save";
import { QUESTS, grantArrivals, markArrived, qs, type QuestDef, type TaskDef } from "../core/quests";
import { own } from "../loot/instances";
import { type GuideCtx } from "./guidance";
import { CATALOG } from "../home/catalog";
import { identifySave } from "../core/settlement";
import { AREA, checkPlace, defOf } from "../home/facilities";

export type GuideFixture = { id: string; save: SaveV1; context: GuideCtx; family: string };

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
    id: `${quest.id}/${boundary}/${scene}`, save, context: { scene, pack: [], sellable: 1 }, family: "quest-boundary",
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
    if (quest.turnIn === "raid") fixture.context.pack = [...fixture.context.pack, ...items];
    else save.reserved.push(...items);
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
  for (const scene of ["home", "raid"] as const) {
    for (const storage of ["pack", "stash", "delivery", "sold", "discarded"] as const) {
      for (const amount of [...new Set([0, Math.max(0, task.n - 1), task.n])]) {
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
  for (const facility of CATALOG) {
    for (const shortage of ["materials", "money", "gate", "capacity"] as const) {
      const fixture = fixtureFor(office, 0, "home");
      fixture.save.quests!.active = [];
      fixture.save.quests!.tracked = null;
      fixture.save.quests!.done = QUESTS.map((quest) => quest.id);
      fixture.save.base.pin = facility.id;
      fixture.id = `G8/${facility.id}/${shortage}`;
      fixture.family = "G8";
      if (shortage === "money") {
        fixture.save.money = 0;
        for (const [item, count] of Object.entries(facility.mats)) {
          fixture.save.reserved.push(...Array.from({ length: count }, () => own(item)));
        }
      }
      if (shortage === "capacity") {
        for (let index = 0; index < facility.maxCount; index++) {
          install(fixture.save, facility.id);
        }
      }
      fixtures.push(fixture);
    }
    facility.levels?.forEach((level, index) => {
      for (const shortage of ["materials", "money"] as const) {
        const fixture = fixtureFor(office, 0, "home");
        fixture.save.quests!.active = [];
        fixture.save.quests!.tracked = null;
        fixture.save.quests!.done = QUESTS.map((quest) => quest.id);
        install(fixture.save, facility.id);
        fixture.save.base.levels = { [facility.id]: index + 1 };
        fixture.save.base.pin = `lv:${facility.id}`;
        fixture.id = `G8/lv:${facility.id}/${index + 2}/${shortage}`;
        fixture.family = "G8";
        if (shortage === "money") {
          fixture.save.money = 0;
          for (const [item, count] of Object.entries(level.mats)) {
            fixture.save.reserved.push(...Array.from({ length: count }, () => own(item)));
          }
        }
        fixtures.push(fixture);
      }
    });
  }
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
