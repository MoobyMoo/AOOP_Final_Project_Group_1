import { migrate } from "./save";
import { identifySave, payQuest, validateOwnership } from "./settlement";
import { qs, questEvent } from "./quests";
import { syncMainStory } from "./main-story";
import { escapeCraft } from "./escape-craft";
import { own } from "../loot/instances";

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
console.log(`Escape craft: ${checks} checks passed`);
