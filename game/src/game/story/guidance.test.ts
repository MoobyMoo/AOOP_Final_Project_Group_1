import { guide, receiptLine } from "./guidance";
import { guidanceFixtures, fixtureFor, type GuideFixture } from "./guidance-fixtures";
import { accept, arrived, homeItems, qs, QUESTS, questStatus, taskProgress } from "../core/quests";
import { questArea } from "./quest-areas";
import { destinationState } from "../core/deployment";
import { beginRaid, ownedItems, payQuest, settleRaid } from "../core/settlement";
import { commitSave, load, migrate } from "../core/save";
import { own } from "../loot/instances";
import { canBuild, canLevel, stashCapacity, stashUsed } from "../home/facilities";
import { runCatalogGuidanceChecks } from "./catalog-guidance.test";

export function reachable(fixture: GuideFixture, target: string): string | null {
  const { save, context } = fixture;
  const [kind, id] = target.split(":");
  if (kind === "npc" || (kind === "station" && ["sell", "sal", "radio", "barney"].includes(id))) {
    const npc = id === "sell" ? "fence" : id;
    if ((npc === "keeper") !== (context.scene === "raid")) return `${target} is in the other scene`;
    if (npc !== "keeper" && !arrived(save, npc as "sal")) return `${target} has not arrived`;
  }
  if (kind === "station" && context.scene === "raid") return `${target} is in the vault`;
  if (["area", "crate", "enemy"].includes(kind) && context.scene === "home") {
    return `${target} needs an explicit pod route`;
  }
  if (kind === "area" && !questArea(target.slice(5))) return `${target} does not resolve`;
  if (kind === "item" && context.scene === "home") {
    const owns = homeItems(save).some((item) => item.split(/[@#]/u)[0] === id);
    if (!owns) return `${target} is not at home; route to a reachable source`;
  }
  if (target === "station:pod") {
    const cue = guide(save, context);
    // the cue's explicit departure (G8_G13_LOGIC_SPECS.md "One resolver"); the words are only a fallback
    const destination =
      cue.dest ?? (cue.action.includes("Plantation") ? "plantation" : cue.action.includes("Cove") ? "cove" : "beach");
    if (!destinationState(destination, save).ok) return `${destination} is unaffordable or locked`;
  }
  if (target === "exit" && context.scene !== "raid") return "No extraction ring in the vault";
  if (!/^(?:npc|station|area|crate|enemy|item):|^(?:self|exit)$/u.test(target)) return `Unknown target ${target}`;
  return null;
}

export function runGuidanceChecks() {
  const failures: { id: string; rule: string; detail: string }[] = [];
  let checks = 0;
  const check = (ok: unknown, id: string, rule: string, detail: string) => {
    checks++;
    if (!ok) failures.push({ id, rule, detail });
  };
  const fixtures = guidanceFixtures();
  const catalog = runCatalogGuidanceChecks();
  checks += catalog.checks;
  failures.push(...catalog.failures);
  for (const fixture of fixtures) {
    const before = JSON.stringify(fixture.save);
    const cue = guide(fixture.save, fixture.context);
    check(!!cue.purpose && !!cue.target && !!cue.action, fixture.id, "one-purpose", JSON.stringify(cue));
    check(cue.action.split(/\s+/u).length <= 8, fixture.id, "words", cue.action);
    check(!/\b(?:Next:|Next step|Objective:|what do I do next)/iu.test(cue.action), fixture.id, "meta", cue.action);
    const problem = reachable(fixture, cue.target);
    check(!problem, fixture.id, "reachable", problem ?? cue.target);
    check(before === JSON.stringify(fixture.save), fixture.id, "pure", "Guidance must not consume or advance state");
    const repeated = guide(migrate(JSON.parse(before)), fixture.context);
    check(
      repeated.purpose === cue.purpose && repeated.action === cue.action,
      fixture.id,
      "reload",
      `${cue.purpose} -> ${repeated.purpose}`,
    );
    if (fixture.family === "endpoint") check(cue.endpoint, fixture.id, "endpoint", "Do not invent a mandatory job");
    if (fixture.family === "G8" && fixture.claim) {
      // the fixture proves the state it claims before its cue counts (G8 spec: "A test fixture must first prove ...")
      const pin = fixture.save.base.pin ?? "";
      const reason = pin.startsWith("lv:")
        ? canLevel(fixture.save, pin.slice(3)).reason
        : canBuild(fixture.save, pin).reason;
      check(fixture.claim.test(reason), fixture.id, "fixture", `Claimed ${fixture.claim}; the catalog says ${reason}`);
    }
    if (fixture.family === "G8" && /\/money(?:-spare)?$/u.test(fixture.id)) {
      check(!cue.endpoint, fixture.id, "plan-money", "An explicitly pinned unaffordable plan still needs recovery");
    }
    if (cue.area) check(!!questArea(cue.area), fixture.id, "area", cue.area);
    if (fixture.family === "fetch") {
      const [questId, boundary] = fixture.id.split("/");
      const quest = QUESTS.find((candidate) => candidate.id === questId)!;
      const items =
        quest.turnIn !== "raid"
          ? homeItems(fixture.save)
          : fixture.context.scene === "raid"
            ? fixture.context.pack
            : [];
      // the cue describes the first task still open with these items: at home nothing counts for a raid giver, so an
      // earlier task can be open again (its stock went to the stash on extraction)
      const open = quest.tasks.findIndex((_, index) => !taskProgress(fixture.save, quest, index, items).ok);
      const index = open >= 0 && open < Number(boundary) ? open : Number(boundary);
      const task = quest.tasks[index];
      const progress = taskProgress(fixture.save, quest, index, items);
      if (!progress.ok && task.t === "fetch") {
        check(
          cue.count?.have === progress.have && cue.count?.need === progress.need,
          fixture.id,
          "eligible-count",
          `Expected ${progress.have}/${progress.need}; got ${JSON.stringify(cue.count)}`,
        );
        const carried = fixture.context.pack.filter((item) => item.split(/[@#]/u)[0] === task.item).length;
        if (quest.turnIn !== "raid" && fixture.context.scene === "raid" && progress.have + carried >= progress.need) {
          check(cue.target === "exit" && /^Extract\b/u.test(cue.action), fixture.id, "carry", cue.action);
        }
      }
    }
    if (!arrived(fixture.save, "fence")) {
      check(!/Fence/u.test(receiptLine(fixture.save, 1)), fixture.id, "receipt", "Receipt names an absent Fence");
    }
  }
  const roadmap = QUESTS.find((quest) => quest.id === "sal_roadmap")!;
  const pinned = fixtureFor(roadmap, 0, "home").save;
  qs(pinned).unlocks.push("npc:fence");
  check(
    accept(pinned, "fence_quiet") && qs(pinned).tracked === roadmap.id,
    "G6",
    "pin",
    "Accepting a side job must preserve the main pin",
  );
  const paidFixture = fixtureFor(roadmap, roadmap.tasks.length, "home");
  while (paidFixture.save.reserved.length < stashCapacity(paidFixture.save)) {
    paidFixture.save.reserved.push(own("plank"));
  }
  const paid = payQuest(paidFixture.save, roadmap.id);
  check(!!paid, "G13/full-stash", "payment", "A full stash must not prevent turn-in");
  if (paid) {
    const reload = migrate(JSON.parse(JSON.stringify(paid.save)));
    check(payQuest(reload, roadmap.id) === null, "G13/full-stash", "idempotent", "Reload must not repay the job");
    check(questStatus(reload, roadmap.id) === "done", "G13/full-stash", "credit", "Paid credit survives reload");
    const cue = guide(reload, { scene: "home", pack: [], sellable: 0 });
    check(!reachable({ ...paidFixture, save: reload }, cue.target), "G13/full-stash", "cue", cue.action);
  }
  const hedge = QUESTS.find((quest) => quest.id === "sal_hedge")!;
  const full = fixtureFor(hedge, hedge.tasks.length, "home").save;
  while (stashUsed(full) < stashCapacity(full)) full.reserved.push(own("coconut"));
  const reward = payQuest(full, hedge.id);
  check(reward?.save.delivery?.length === 1, "G13/reward-overflow", "delivery", "Item reward waits in delivery");
  if (reward) {
    const restored = migrate(JSON.parse(JSON.stringify(reward.save)));
    check(
      ownedItems(restored).includes(reward.record.granted[0]),
      "G13/reward-overflow",
      "ownership",
      "Overflow reward survives reload with its identity",
    );
    check(payQuest(restored, hedge.id) === null, "G13/reward-overflow", "idempotent", "Reward pays once");
  }
  const fight = QUESTS.find((quest) => quest.id === "barney_fight")!;
  for (const reason of ["bonked", "quit", "reload"]) {
    for (const inPouch of [true, false]) {
      const fixture = fixtureFor(fight, 1, "home");
      const note = own("note_barney_welcome");
      const pack = inPouch ? [note] : [own("plank"), own("plank"), note];
      const raid = beginRaid(fixture.save, `recovery-${reason}-${inPouch}`, pack, fixture.save.gear);
      const recovered = settleRaid(raid, reason, 2);
      const id = `G13/${reason}/${inPouch ? "pouch" : "satchel"}`;
      const cue = guide(recovered, { scene: "home", pack: [], sellable: 0 });
      check(qs(recovered).progress[`${fight.id}/0`] === 1, id, "credit", "Reload credit must survive recovery");
      check(cue.target === "station:pod" && cue.purpose === "recover:tutorial-raid", id, "cue", cue.action);
      check(
        inPouch ? homeItems(recovered).includes(note) : recovered.satchel?.items.includes(note),
        id,
        "note",
        "The note must be in the eligible pouch or recoverable satchel",
      );
      const again = beginRaid(recovered, `${id}-again`, [], recovered.gear);
      const replaced = settleRaid(again, "bonked", 2);
      check(inPouch || !replaced.satchel?.items.includes(note), id, "satchel-replaced", "Second bonk replaces satchel");
      check(
        guide(replaced, { scene: "home", pack: [], sellable: 0 }).target === "station:pod",
        id,
        "repeat-cue",
        "The old satchel must not be required to resume the tutorial",
      );
    }
  }
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  });
  try {
    const interrupted = fixtureFor(
      QUESTS.find((quest) => quest.id === "sal_office")!,
      0,
      "home",
    ).save;
    interrupted.money = 0;
    interrupted.deployReceipt = { id: "G13-transition", paid: 20 };
    commitSave(interrupted);
    const refunded = load();
    check(
      refunded.money === 20 && !refunded.deployReceipt,
      "G13/deploy-reload",
      "refund",
      "Reload before raid entry refunds exactly one fare",
    );
    check(load().money === 20, "G13/deploy-reload", "idempotent", "A second reload cannot refund twice");
    const cue = guide(refunded, { scene: "home", pack: [], sellable: 0 });
    check(
      destinationState("plantation", refunded).ok && cue.target === "station:pod",
      "G13/deploy-reload",
      "cue",
      "After refund, the intended route is reachable again",
    );
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
  return { checks, fixtures: fixtures.length, catalogCases: catalog.cases, failures };
}
