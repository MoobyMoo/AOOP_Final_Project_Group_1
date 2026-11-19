import { CATALOG, type FacilityDef, type Mats } from "../home/catalog";
import { AREA, canBuild, canLevel, checkPlace, defOf } from "../home/facilities";
import { TITLES } from "../core/networth";
import { QUESTS, qs, markArrived } from "../core/quests";
import { MOVERS } from "../core/arrivals";
import { own } from "../loot/instances";
import { fixtureFor } from "./guidance-fixtures";
import { guide } from "./guidance";
import type { SaveV1 } from "../contracts";

function place(save: SaveV1, id: string) {
  if (save.base.items.some((item) => item.def === id)) return;
  const definition = defOf(id)!;
  for (let row = AREA.minZ; row <= AREA.maxZ; row++) {
    for (let column = AREA.minX; column <= AREA.maxX; column++) {
      if (!checkPlace(save.base, definition, column, row, 0).ok) continue;
      save.base.items.push({ uid: save.base.next++, def: id, x: column, z: row, r: 0 });
      return;
    }
  }
  throw new Error(`No legal fixture placement for ${id}`);
}

function stock(save: SaveV1, materials: Mats) {
  save.reserved = Object.entries(materials).flatMap(([item, count]) => Array.from({ length: count }, () => own(item)));
}

function eligible(definition: FacilityDef) {
  const quest = QUESTS.find((candidate) => candidate.id === "sal_office")!;
  const { save } = fixtureFor(quest, 0, "home");
  qs(save).active = [];
  qs(save).tracked = null;
  qs(save).done = QUESTS.map((candidate) => candidate.id);
  for (const npc of MOVERS) {
    qs(save).unlocks.push(`npc:${npc}`);
    markArrived(save, npc);
  }
  for (const facility of CATALOG) {
    if (facility.unlock) qs(save).unlocks.push(facility.unlock.key);
  }
  const install = (facility: FacilityDef) => {
    for (const required of facility.requires) {
      install(CATALOG.find((candidate) => candidate.id === required)!);
      place(save, required);
    }
  };
  install(definition);
  save.money = definition.cost;
  save.econ!.lifetime = TITLES.at(-1)!.at;
  save.econ!.reviewed = TITLES.length - 1;
  save.base.pin = definition.id;
  stock(save, definition.mats);
  return save;
}

export function runCatalogGuidanceChecks() {
  const failures: { id: string; rule: string; detail: string }[] = [];
  let checks = 0;
  let cases = 0;
  const check = (ok: boolean, id: string, rule: string, detail: string) => {
    checks++;
    if (!ok) failures.push({ id, rule, detail });
  };
  for (const definition of CATALOG) {
    const ready = eligible(definition);
    check(canBuild(ready, definition.id).ok, `catalog/${definition.id}`, "fixture", "Expected eligible blueprint");
    const variants = ["ready", "materials", "money", ...definition.requires.map((id) => `station:${id}`)];
    if (definition.unlock) variants.push("blueprint");
    if (definition.npc) variants.push("npc");
    if (definition.netWorth) variants.push("rank");
    for (const variant of variants) {
      cases++;
      const save = structuredClone(ready);
      if (variant === "materials") save.reserved = [];
      if (variant === "money") save.money = Math.max(0, definition.cost - 1);
      if (variant.startsWith("station:")) {
        save.base.items = save.base.items.filter((item) => item.def !== variant.slice(8));
      }
      if (variant === "blueprint") qs(save).unlocks = qs(save).unlocks.filter((key) => key !== definition.unlock!.key);
      if (variant === "npc") {
        qs(save).seen = qs(save).seen.filter((key) => key !== `arrive:${definition.npc!.id}`);
        qs(save).unlocks = qs(save).unlocks.filter((key) => key !== `npc:${definition.npc!.id}`);
      }
      if (variant === "rank") save.econ!.lifetime = 0;
      const id = `catalog/${definition.id}/${variant}`;
      const allowed = canBuild(save, definition.id);
      const cue = guide(save, { scene: "home", pack: [], sellable: 0 });
      check(variant === "ready" ? allowed.ok : !allowed.ok, id, "fixture", allowed.reason);
      check(!cue.endpoint, id, "pinned-plan", `${allowed.reason || "Ready to build"}; ${cue.action}`);
      if (!allowed.ok) {
        // the desk is right only for building a missing prerequisite (G8 spec 2), never the gated facility itself
        const required = variant.startsWith("station:") ? defOf(variant.slice(8)) : undefined;
        const prerequisite = required?.name.replace(/^(The|A) /u, "") ?? "";
        const buildsPrerequisite = !!prerequisite && cue.action === `Build the ${prerequisite}`;
        check(cue.target !== "station:desk" || buildsPrerequisite, id, "build-gate",
          `Build action before ${allowed.reason}: ${cue.action}`);
      }
    }
    definition.levels?.forEach((level, index) => {
      for (const variant of ["ready", "materials", "money", "missing-building"]) {
        cases++;
        const save = eligible(definition);
        if (variant !== "missing-building") place(save, definition.id);
        save.base.levels = { [definition.id]: index + 1 };
        save.base.pin = `lv:${definition.id}`;
        save.money = variant === "money" ? level.cost - 1 : level.cost;
        stock(save, variant === "materials" ? {} : level.mats);
        const id = `catalog/${definition.id}/level-${index + 2}/${variant}`;
        const allowed = canLevel(save, definition.id);
        check(variant === "ready" ? allowed.ok : !allowed.ok, id, "fixture", allowed.reason);
        const cue = guide(save, { scene: "home", pack: [], sellable: 0 });
        check(!cue.endpoint, id, "pinned-plan", `${allowed.reason || "Ready to upgrade"}; ${cue.action}`);
      }
    });
  }
  return { checks, cases, failures };
}
