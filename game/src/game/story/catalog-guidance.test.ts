import { CATALOG } from "../home/catalog";
import { canBuild, canLevel } from "../home/facilities";
import { defOf } from "../home/facilities-place";
import { qs } from "../core/quests";
import { eligibleFor, place, stock } from "./guidance-fixtures";
import { guide } from "./guidance";

export function runCatalogGuidanceChecks() {
  const failures: { id: string; rule: string; detail: string }[] = [];
  let checks = 0;
  let cases = 0;
  const check = (ok: boolean, id: string, rule: string, detail: string) => {
    checks++;
    if (!ok) failures.push({ id, rule, detail });
  };
  for (const definition of CATALOG) {
    const ready = eligibleFor(definition);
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
        check(
          cue.target !== "station:desk" || buildsPrerequisite,
          id,
          "build-gate",
          `Build action before ${allowed.reason}: ${cue.action}`,
        );
      }
    }
    definition.levels?.forEach((level, index) => {
      for (const variant of ["ready", "materials", "money", "missing-building"]) {
        cases++;
        const save = eligibleFor(definition);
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
