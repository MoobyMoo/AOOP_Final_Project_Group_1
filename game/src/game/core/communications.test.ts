import { migrate } from "./save";
import { identifySave, payQuest, validateOwnership } from "./settlement";
import { qs, questEvent, questOf } from "./quests";
import { tuneCommunications } from "./communications";
import { mainStory, syncMainStory } from "./main-story";
import { own } from "../loot/instances";
import { STORY_SOCKETS } from "../world/map/grove";
import { communicationClues } from "../story/comms-clues";
import { destinationState, ENTRY_POINTS } from "./deployment";

let checks = 0;
function assert(value: unknown, text: string): asserts value {
  checks++;
  if (!value) throw new Error(text);
}
function preparedSave() {
  const save = identifySave(migrate(null));
  Object.assign(qs(save), { tutorial: "skipped", done: ["sal_roadmap", "sal_supplies", "radio_static"] });
  syncMainStory(save);
  return save;
}
{
  const save = preparedSave();
  assert(qs(save).active.includes("comms_parts"), "old investigation progress leads to component recovery");
  assert(payQuest(save, "comms_parts") === null, "missing components cannot be delivered");
  const parts = [own("comms_antenna"), own("comms_regulator"), own("comms_receiver")];
  save.reserved.push(...parts);
  const delivered = payQuest(save, "comms_parts");
  assert(delivered, "all three components can be delivered");
  assert(delivered.record.consumed.join() === parts.join(), "delivery consumes original identities exactly once");
  assert(!delivered.save.reserved.some(item => parts.includes(item)), "installed parts leave inventory");
  assert(payQuest(delivered.save, "comms_parts") === null, "components cannot pay twice");
  validateOwnership(delivered.save);
  const loaded = migrate(delivered.save);
  assert(qs(loaded).done.includes("comms_parts"), "delivered components persist across reloads");
  assert(qs(loaded).active.includes("comms_restore"), "tuning opens immediately after delivery");
  for (const task of questOf("comms_parts")!.tasks) {
    if (task.t !== "fetch") continue;
    assert(STORY_SOCKETS.items.some(socket => socket.item === task.item && socket.container === task.at), "component has an authored container source");
  }
}
{
  const save = preparedSave();
  save.reserved.push(own("comms_antenna"), own("comms_regulator"), own("comms_receiver"));
  const installed = payQuest(save, "comms_parts")!.save;
  const settings = { carrier: 7, bandwidth: 3, polarity: "amber" };
  assert(tuneCommunications(installed, settings) === null, "tuning requires investigating the service log");
  questEvent(installed, { t: "note", note: "note_radio_service" });
  const before = JSON.stringify(installed);
  assert(tuneCommunications(installed, { ...settings, carrier: 2 }) === null, "wrong frequency cannot repair radio");
  assert(JSON.stringify(installed) === before, "failed tuning loses no items or progress");
  const restored = tuneCommunications(installed, settings);
  assert(restored && qs(restored).done.includes("comms_restore"), "investigation and correct settings restore communications");
  assert(mainStory(restored).chapter === 2 && mainStory(restored).communicationsRestored, "restoring radio completes chapter two");
  assert(mainStory(migrate(restored)).chapter === 2, "completed chapter persists on old-save migration");
  assert(tuneCommunications(restored, settings) === null, "restoration is one-time");
}
{
  const save = preparedSave();
  assert(communicationClues(save).length === 3, "all missing components have simultaneous search regions");
  const clues = communicationClues(save, [own("comms_antenna")]);
  assert(clues.length === 2 && clues.every(clue => clue.r === 9), "carried component removes its hint and others retain search radius");
  qs(save).active = [];
  assert(communicationClues(save).length === 0, "unaccepted objectives do not reveal clues");
}
{
  const save = preparedSave();
  assert(!destinationState("anchorage", save).unlocked, "anchorage route is locked before radio restoration");
  save.reserved.push(own("comms_antenna"), own("comms_regulator"), own("comms_receiver"));
  const installed = payQuest(save, "comms_parts")!.save;
  questEvent(installed, { t: "note", note: "note_radio_service" });
  const restored = tuneCommunications(installed, { carrier: 7, bandwidth: 3, polarity: "amber" })!;
  assert(destinationState("anchorage", restored).ok, "radio restoration opens a fare-free anchorage route");
  const oldRestored = structuredClone(restored);
  qs(oldRestored).unlocks = qs(oldRestored).unlocks.filter(key => key !== "dest:anchorage");
  assert(destinationState("anchorage", migrate(oldRestored)).ok, "already repaired saves receive the new route without new rewards");
  assert(ENTRY_POINTS.filter(entry => entry.group === "anchorage").length === 2, "route has explicit landing candidates");
}
console.log(`Communications: ${checks} checks passed`);
