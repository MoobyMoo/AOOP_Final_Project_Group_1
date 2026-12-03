import { migrate } from "./save";
import { mainStory, syncMainStory } from "./main-story";
import { accept, qs, questEvent, questStatus, skipTutorial, startTutorial, track } from "./quests";
import { identifySave, payQuest, validateOwnership } from "./settlement";
import { own } from "../loot/instances";
import { countItems } from "../loot/stacks";

let checks = 0;
function assert(ok: unknown, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(message);
}
const readySave = () => {
  const save = identifySave(migrate(null));
  skipTutorial(save);
  syncMainStory(save);
  return save;
};

// New characters retain the real tutorial; story synchronization never skips it.
{
  const save = migrate(null);
  syncMainStory(save);
  assert(!qs(save).active.includes("sal_roadmap"), "new character starts with Barney");
  startTutorial(save);
  const before = JSON.stringify(qs(save));
  syncMainStory(save);
  assert(JSON.stringify(qs(save)) === before, "running tutorial is unchanged");
}

// First delivery is an atomic, one-time hand-in, followed by the radio repair job.
{
  const save = readySave();
  assert(qs(save).tracked === "sal_roadmap", "first expedition is tracked by default");
  const map = own("road_map");
  save.reserved.push(map);
  assert(payQuest(save, "sal_roadmap") === null, "carried map alone cannot skip a successful return");
  questEvent(save, { t: "extract", dest: "beach", raid: "story-first-return", via: "hatch" });
  const paid = payQuest(save, "sal_roadmap");
  assert(paid, "successful return and map allow delivery");
  assert(paid.record.consumed.includes(map), "delivery consumes the original item identity");
  assert(countItems(paid.save.reserved, "road_map") === 0, "delivered map is no longer owned");
  assert(paid.save.money === save.money + 20, "road map reward pays once");
  assert(mainStory(paid.save).chapter === 1, "delivery advances to communications preparation");
  assert(qs(paid.save).tracked === "sal_supplies", "repair job is accepted and tracked immediately");
  assert(!qs(paid.save).done.includes("sal_office"), "optional shelves do not block radio preparation");
  assert(payQuest(paid.save, "sal_roadmap") === null, "completed chapter cannot pay twice");
  const before = JSON.stringify(paid.save);
  syncMainStory(paid.save);
  assert(JSON.stringify(paid.save) === before, "story synchronization is idempotent");
  validateOwnership(paid.save);
  const old = migrate(structuredClone(paid.save));
  const money = old.money;
  syncMainStory(old);
  assert(mainStory(old).firstDelivery && old.money === money, "reload preserves chapter and never pays migration rewards");
  assert(qs(old).ledger.length === qs(paid.save).ledger.length, "reload preserves the quest payout ledger");
}

// A player's manual side-job pin and all old inventory identities survive adoption.
{
  const save = readySave();
  qs(save).done.push("sal_roadmap");
  qs(save).active = [];
  qs(save).tracked = null;
  assert(accept(save, "sal_office"), "existing shelves job remains available");
  track(save, "sal_office");
  const inventory = JSON.stringify([save.reserved, save.locker, save.guns]);
  syncMainStory(save);
  assert(qs(save).tracked === "sal_office", "explicit side-job pin is preserved");
  assert(qs(save).active.includes("sal_supplies"), "story is available alongside the pinned side job");
  assert(JSON.stringify([save.reserved, save.locker, save.guns]) === inventory, "adopting story never rewrites inventory");
  qs(save).done.push("sal_supplies");
  qs(save).active = qs(save).active.filter((id) => id !== "sal_supplies");
  syncMainStory(save);
  assert(questStatus(save, "sal_supplies") === "done", "old radio delivery remains completed");
  assert(mainStory(save).chapter === 1, "preparing radio parts does not falsely complete future chapters");
}

console.log(`Main story: ${checks} checks passed`);
