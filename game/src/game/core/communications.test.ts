import { migrate } from "./save";
import { identifySave, payQuest, validateOwnership } from "./settlement";
import { qs, questOf } from "./quests";
import { syncMainStory } from "./main-story";
import { own } from "../loot/instances";
import { STORY_SOCKETS } from "../world/map/grove";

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
console.log(`Communications: ${checks} checks passed`);
