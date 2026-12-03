import { migrate } from "./save";
import { beginRaid, identifySave, payQuest, settleRaid, validateOwnership } from "./settlement";
import { qs, questEvent } from "./quests";
import { mainStory, syncMainStory } from "./main-story";
import { escapeCraft, escapeReadiness, finishEscapeRepair, installEscapePart } from "./escape-craft";
import { own } from "../loot/instances";
import { protectedPouchItems } from "../loot/large-cargo";
import { itemDef } from "../loot/items";

let checks = 0;
function assert(value: unknown, text: string): asserts value { checks++; if (!value) throw new Error(text); }
function surveySave() {
  const save = identifySave(migrate(null));
  Object.assign(qs(save), { tutorial: "skipped", done: ["sal_roadmap", "sal_supplies", "radio_static", "comms_parts", "comms_restore"] });
  syncMainStory(save); return save;
}
function partsSave() {
  const save = surveySave();
  questEvent(save, { t: "extract", dest: "anchorage", raid: "launch-survey", via: "hatch" });
  return payQuest(save, "escape_survey")!.save;
}
{
  const save = surveySave();
  assert(qs(save).active.includes("escape_survey"), "restored radio offers the launch survey");
  questEvent(save, { t: "extract", dest: "beach", raid: "wrong-survey" });
  assert(payQuest(save, "escape_survey") === null, "other deployment routes cannot satisfy the survey");
  const parts = partsSave();
  assert(escapeCraft(parts).surveyed, "anchorage expedition records the hull survey");
  for (const id of ["escape_engine", "escape_fuel", "escape_navigation"]) assert(qs(parts).active.includes(id), "component jobs progress in parallel");
  const fuel = own("launch_fuel"); parts.reserved.push(fuel);
  const installed = payQuest(parts, "escape_fuel");
  assert(installed && installed.record.consumed[0] === fuel, "fuel installation consumes the original tank identity");
  assert(escapeCraft(installed.save).parts.find(part => part.id === "fuel")!.installed, "fuel can be installed before the engine");
  assert(payQuest(installed.save, "escape_fuel") === null, "installed fuel cannot be handed in again");
  validateOwnership(installed.save);
}
{
  const save = partsSave();
  save.reserved.push(own("launch_engine"), own("launch_navigation"));
  assert(payQuest(save, "escape_engine") === null, "engine ownership does not bypass the boss challenge");
  questEvent(save, { t: "ko", kind: "bandit", boss: false });
  assert(payQuest(save, "escape_navigation") === null, "ordinary bandits are not Hired Guns");
  questEvent(save, { t: "ko", kind: "brute", boss: true });
  assert(payQuest(save, "escape_engine"), "defeating the foreman permits engine installation");
  for (let i = 0; i < 2; i++) questEvent(save, { t: "ko", kind: "bandit", boss: false, faction: "hired" });
  assert(payQuest(save, "escape_navigation"), "two hired guards permit navigation installation");
}
{
  const save = partsSave();
  const engine = own("launch_engine"), fuel = own("launch_fuel");
  assert(itemDef(engine).weight === 36, "marine engine is a large 36 kg cargo assembly");
  assert(protectedPouchItems([engine, fuel], 2).join() === fuel, "large engine cannot use pouch protection");
  const raid = beginRaid(save, "cargo-loss", [engine, fuel], save.gear);
  const failed = settleRaid(raid, "bonked", 2);
  assert(failed.satchel?.items.includes(engine), "failed engine transport leaves its original identity at the body");
  assert(failed.reserved.includes(fuel) && !failed.reserved.includes(engine), "ordinary pouch items survive while the engine is lost");
  validateOwnership(failed);
  const success = settleRaid(beginRaid(save, "cargo-return", [engine], save.gear), "hatch", 2);
  assert(success.reserved.includes(engine), "successful extraction retains the same engine instance");
  validateOwnership(success);
}
{
  const save = partsSave(), fuel = own("launch_fuel");
  save.reserved.push(fuel);
  assert(installEscapePart(save, "unknown") === null, "arbitrary quest IDs cannot be installed as components");
  const installed = installEscapePart(save, "fuel")!;
  assert(installed && !installed.reserved.includes(fuel), "repair page installs and consumes exactly one fuel assembly");
  const failed = settleRaid(beginRaid(installed, "installed-fuel-loss", [], installed.gear), "bonked", 2);
  assert(escapeCraft(failed).parts.find(part => part.id === "fuel")!.installed, "later deaths retain installed assemblies");
  assert(installEscapePart(failed, "fuel") === null, "installed assemblies are never charged twice");
  qs(failed).done = qs(failed).done.filter(id => id !== "escape_fuel");
  const recovered = migrate(failed);
  assert(escapeCraft(recovered).parts.find(part => part.id === "fuel")!.installed, "payout ledger restores installed state when a done flag is missing");
  validateOwnership(recovered);
}
{
  let save = partsSave();
  assert(finishEscapeRepair(save) === null, "missing assemblies prevent the final check");
  save.reserved.push(own("launch_engine"), own("launch_fuel"), own("launch_navigation"));
  questEvent(save, { t: "ko", kind: "brute", boss: true });
  for (let i = 0; i < 2; i++) questEvent(save, { t: "ko", kind: "bandit", faction: "hired", boss: false });
  for (const id of ["navigation", "engine", "fuel"]) save = installEscapePart(save, id)!;
  assert(escapeReadiness(save).every(row => row.ready), "all independently installed parts satisfy the checklist");
  assert(qs(save).active.includes("escape_ready"), "finishing components opens the seaworthiness check");
  const final = finishEscapeRepair(save)!;
  assert(escapeCraft(final).repaired && mainStory(final).chapter === 3, "seaworthiness check completes chapter three");
  assert(qs(final).unlocks.includes("mission:final-evacuation"), "final mission opens after repair validation");
  assert(finishEscapeRepair(final) === null, "final preparation can only pay once");
  const failed = settleRaid(beginRaid(final, "finished-launch-loss", [], final.gear), "bonked", 2);
  assert(escapeCraft(migrate(failed)).repaired, "repaired craft survives a later failed expedition and reload");
}
console.log(`Escape craft: ${checks} checks passed`);
