// The vault that grows with you (research/look/vault/PROGRESSION.md): the start state, the arrivals, material builds
// and paid levels, the one needs query, the first-station route, the old-save migration, and the golden-path timeline
// walked as a gate graph (no soft-locks; the arc ends inside 45-60 minutes). Run by npm run test:save.
import { migrate } from "../core/save";
import {
  arrived,
  arrivalPending,
  grantArrivals,
  jobsOf,
  markArrived,
  qs,
  questOf,
  skipTutorial,
  startTutorial,
  QUESTS,
  OFFERS_PER_GIVER,
} from "../core/quests";
import { ARRIVALS, MOVERS } from "../core/arrivals";
import { allNeeds, availableFor, needsOf, owned, reservedFor, shortfall } from "../core/needs";
import { countItems, mergeStacks, unitKeys } from "../loot/stacks";
import { planBonus } from "../loot/bot-priority";
import { itemType, own } from "../loot/instances";
import {
  AREA,
  ALCOVES,
  CATALOG,
  STARTERS,
  build,
  canLevel,
  levelOf,
  levelUp,
  packUp,
  matsHave,
  takeMats,
  pinnedPlan,
  reservedCells,
  stashCapacity,
  togglePin,
  walkBlocked,
} from "./facilities";
import { checkPlace, defOf } from "./facilities-place";
import { movedLine, takeStorageNotice } from "./storage-notice";
import { feedable } from "./factory";
import { LINES } from "./lines";
import { FIRST_ROUTE, ROUTE_UNTIL } from "./route";
import { DEMO_END_QUEST, DEMO_MINUTES, TIMELINE } from "./timeline";
import { CONTAINER_SOCKETS, inDemo } from "../world/map/grove";
import type { SaveV1 } from "../contracts";

let checks = 0;
function assert(ok: unknown, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(`progression: ${message}`);
}
const give = (s: SaveV1, mats: Record<string, number>) => {
  for (const [id, n] of Object.entries(mats)) for (let k = 0; k < n; k++) s.reserved.push(own(id));
};
const count = (s: SaveV1, id: string) => countItems(s.reserved, id);
const cash = (s: SaveV1) => s.money; // read through a call: TS would narrow s.money to the last asserted literal

{
  // the start state: the arrival corner only, nobody moved in, at least 90% of the lot vacant (POLISH_FINDINGS 11)
  const s = migrate(null);
  const lot = (AREA.maxX - AREA.minX + 1) * (AREA.maxZ - AREA.minZ + 1);
  const used = STARTERS.reduce((n, st) => n + st.w * st.d, 0);
  assert(s.base.items.length === 0 && (lot - used) / lot >= 0.9, `the lot starts at least 90% vacant (${used}/${lot})`);
  assert(MOVERS.every((id) => !arrived(s, id)) && arrived(s, "barney"), "only Barney is home at minute one");
  assert(walkBlocked(s).size === used, "empty alcoves are walkable floor");
  assert(reservedCells(s).length === ALCOVES.reduce((n, a) => n + a.w * a.d, 0), "every alcove is reserved");
  const fence = ALCOVES.find((a) => a.id === "fence")!,
    bench = defOf("bench")!;
  const onAlcove = checkPlace(s.base, bench, fence.x, fence.z, 0);
  assert(!onAlcove.ok && onAlcove.reason === "Reserved for the Fence's window", "an alcove can't be built on");
}
{
  // arrivals: the rules in core/arrivals.ts, granted once, played once, per save
  const s = migrate(null);
  assert(grantArrivals(s).length === 0, "nothing is due on a new save");
  s.stats.extracts = 1;
  assert(grantArrivals(s).join() === "fence" && arrivalPending(s) === "fence", "the first extraction brings the Fence");
  markArrived(s, "fence");
  assert(arrivalPending(s) === null && grantArrivals(s).length === 0, "his scene plays once");
  assert(walkBlocked(s).size > reservedCells(migrate(null)).length, "his alcove blocks walking once he's in");
  assert(startTutorial(s) && skipTutorial(s) && arrived(s, "sal"), "skipping Barney's chain brings Sal");
  qs(s).done.push("sal_supplies");
  assert(grantArrivals(s).join() === "radio", "Sal's radio-parts job brings Dial");
  const other = migrate(null);
  assert(!arrived(other, "fence") && !arrived(other, "sal"), "arrivals are per save, never global");
  assert(
    ARRIVALS.every((a) => a.line.length > 0 && MOVERS.includes(a.id)),
    "every arrival has a line",
  );
}
{
  // builds and levels: bananas and materials together, at once (no timers); the level stays with the type
  const s = migrate(null);
  s.money = 500;
  give(s, { plank: 2 });
  assert(
    build(s, "bench", 4, -4, 0).ok && count(s, "plank") === 0 && cash(s) === 485,
    "the workbench takes 15 and 2 planks",
  );
  const ledger = s.econ!.ledger.at(-1)!;
  assert(ledger.k === "build" && ledger.in?.length === 2, "the materials leave a ledger entry with their instances");
  assert(!canLevel(s, "bench").ok && canLevel(s, "bench").reason === "Needs materials", "level 2 needs its materials");
  give(s, { spring: 2, old_gear: 1 });
  assert(levelUp(s, "bench") && levelOf(s, "bench") === 2 && cash(s) === 425, "level 2 is paid at once");
  const uid = s.base.items[0].uid;
  assert(packUp(s, uid).ok && levelOf(s, "bench") === 2, "packing up keeps the level");
  give(s, { plank: 2, vine_rope: 1 });
  assert(build(s, "shelf", -8, 4, 0).ok && stashCapacity(s) === 62, "shelves level 1: +30");
  give(s, { plank: 2, scrap_tin: 2 });
  assert(levelUp(s, "shelf") && stashCapacity(s) === 92, "shelves level 2: +30 more");
  for (const def of CATALOG) {
    const bills = [def.mats, ...(def.levels ?? []).map((l) => l.mats)];
    assert(
      bills.every((m) => Object.keys(m).length >= 1 && Object.keys(m).length <= 4),
      `${def.id}: 1-4 materials a bill`,
    );
  }
  for (const line of LINES) {
    assert(
      line.upgradeMats.every((m) => Object.keys(m).length <= 4),
      `${line.id}: short tier bills`,
    );
  }
}
{
  // the one needs query: accepted jobs, the pinned plan and running lines; owned counts stash plus pack; no spoilers
  const s = migrate(null);
  s.money = 500;
  skipTutorial(s);
  const offered = questOf("sal_roadmap")!;
  assert(!allNeeds(s).some((n) => n.id === offered.id), "a job on offer is not a need (no spoilers)");
  qs(s).active.push("sal_supplies");
  const rope = needsOf(s, "vine_rope", [own("vine_rope")]);
  assert(
    rope.needs.some((n) => n.source === "quest" && n.need === 3) && rope.owned.pack === 1,
    "an accepted job's need",
  );
  togglePin(s, "bench");
  assert(pinnedPlan(s)?.name === defOf("bench")!.name, "a pinned plan");
  give(s, { plank: 1, vine_rope: 2, banana: 3 });
  assert(shortfall(s, ["plan"]).plank === 1 && shortfall(s, ["quest"]).vine_rope === 1, "what each source still lacks");
  const keep = reservedFor(s, ["quest", "plan"], s.reserved);
  assert(keep.size === 3, "a sale keeps back the plan's plank and the job's two ropes");
  assert(owned(s, "plank").total === 1, "owned counts the stash");
  // production never eats reserved materials (DUCKOV_PLAYER_PAIN.md F1)
  give(s, { plank: 2, vine_rope: 2 });
  build(s, "bench", -8, 4, 0);
  s.base.items.push({ uid: s.base.next++, def: "ripen", x: 4, z: 4, r: 0 });
  togglePin(s, "lv:bench");
  give(s, { spring: 2, old_gear: 1 });
  qs(s).active.push("keeper_fruit");
  assert(count(s, "banana") === 3 && feedable(s, LINES[0]) === 0, "a job's bananas don't feed the ripening room");
  assert(
    needsOf(s, "banana").needs.some((n) => n.source === "line"),
    "a running line's next batch is a need too",
  );
}
{
  // pacing: two side jobs per giver at most, and the critical path is never held back behind them
  const s = migrate(null);
  skipTutorial(s);
  qs(s).done.push("sal_roadmap", "sal_office", "sal_supplies", "radio_static", "sal_payroll");
  grantArrivals(s);
  const dial = jobsOf(s, "radio")
    .filter((j) => j.st === "available")
    .map((j) => j.q.id);
  assert(dial.includes("dial_crate"), "Follow the Crate is on offer even with both side jobs open");
  assert(dial.filter((id) => !questOf(id)!.main).length <= OFFERS_PER_GIVER, "side jobs are capped per giver");
}
{
  // the first-station route: two fixed sockets on the first raid's path, in the demo, while the plank builds are open
  for (const stop of FIRST_ROUTE) {
    const socket = CONTAINER_SOCKETS.find((c) => c.id === stop.container);
    assert(socket && inDemo(socket.x, socket.z), `${stop.container} is a demo container socket`);
  }
  const planks = FIRST_ROUTE.filter((r) => r.item === "plank").reduce((n, r) => n + r.n, 0);
  assert(planks >= defOf("bench")!.mats.plank, "one pass of the route covers the workbench's planks");
  assert(ROUTE_UNTIL.includes("bench"), "the route runs until the first build is up");
}
{
  // old saves: a hedge paid before the Printing Plate existed gets its plate once
  const q = {
    v: 1,
    intro: true,
    active: [],
    done: ["sal_payroll", "sal_hedge"],
    tracked: null,
    progress: {},
    notes: [],
    unlocks: [],
    seen: [],
    counted: [],
    ledger: [],
  };
  const s = migrate({ v: 1, lookDone: true, raids: 7, quests: q });
  assert(
    (s.delivery ?? []).some((inst) => itemType(inst) === "printing_plate"),
    "the plate arrives in delivery",
  );
  const again = migrate(JSON.parse(JSON.stringify(s)));
  const plates = [...again.reserved, ...(again.delivery ?? [])].filter((inst) => itemType(inst) === "printing_plate");
  assert(plates.length === 1, "and only once");
}
{
  // the golden path as a gate graph (level-design skill: validate the critical path's key order, not connectivity)
  const s = migrate(null);
  s.money = 1e6;
  const done = qs(s).done,
    unlocks = qs(s).unlocks;
  const built = new Set<string>();
  let lastMinute = -1;
  qs(s).tutorial = "on";
  for (const beat of TIMELINE) {
    assert(beat.minute >= lastMinute, `minutes run forward at raid ${beat.raid}`);
    lastMinute = beat.minute;
    for (const g of beat.grants) {
      const [kind, id] = g.split(":");
      if (kind === "extract") {
        s.stats.extracts++;
        continue;
      }
      if (kind === "quest") {
        const q = questOf(id);
        assert(q, `${id} is a job`);
        assert(
          q.requires.every((r) => done.includes(r)),
          `${id}: its prerequisites come first`,
        );
        assert(arrived(s, q.giver), `${id}: ${q.giver} has moved in by raid ${beat.raid}`);
        for (const t of q.tasks) {
          if (t.t === "build") assert(built.has(t.facility), `${id}: ${t.facility} is built first`);
        }
        done.push(id);
        for (const r of q.rewards) if (r.t === "unlock" && !unlocks.includes(r.key)) unlocks.push(r.key);
        if (q.tutorial && !QUESTS.some((t) => t.tutorial && !done.includes(t.id))) qs(s).tutorial = "done";
        continue;
      }
      if (kind === "npc") {
        assert(grantArrivals(s).includes(id as never) || arrived(s, id as never), `${id} is due at raid ${beat.raid}`);
        continue;
      }
      const def = defOf(id);
      assert(def, `${id} is a facility`);
      if (kind === "build") {
        assert(
          def.requires.every((r) => built.has(r)),
          `${id}: its buildings come first`,
        );
        assert(!def.unlock || unlocks.includes(def.unlock.key), `${id}: its blueprint is paid by raid ${beat.raid}`);
        assert(!def.npc || arrived(s, def.npc.id), `${id}: ${def.npc?.id} has moved in by raid ${beat.raid}`);
        built.add(id);
      }
      if (kind === "level") assert(built.has(id) && def.levels?.length, `${id}: built before its level`);
    }
  }
  const benchBeat = TIMELINE.find((b) => b.grants.includes("build:bench"))!;
  assert(benchBeat.raid <= 2, "the first build lands after 1-2 raids");
  assert(
    MOVERS.every((id) => TIMELINE.some((b) => b.grants.includes(`npc:${id}`))),
    "everyone moves in on the path",
  );
  const end = TIMELINE.find((b) => b.grants.includes(`quest:${DEMO_END_QUEST}`))!;
  assert(
    end && end.minute >= DEMO_MINUTES.min && end.minute <= DEMO_MINUTES.max,
    `the arc ends at minute ${end?.minute}`,
  );
  const keys = CATALOG.flatMap((d) => (d.unlock ? [d.unlock.key] : []));
  const paid = new Set(QUESTS.flatMap((q) => q.rewards.flatMap((r) => (r.t === "unlock" ? [r.key] : []))));
  assert(
    keys.every((k) => paid.has(k)),
    "every blueprint gate is paid by some job (no orphan gates)",
  );
}
{
  const s = migrate(null);
  s.reserved = mergeStacks(Array.from({ length: 5 }, () => own("plank")));
  const before = unitKeys(s.reserved).sort();
  assert(matsHave(s, "plank") === 5, "material bills count units, not occupied slots");
  const used = takeMats(s, { plank: 2 });
  assert(countItems(used, "plank") === 2 && matsHave(s, "plank") === 3, "bills consume a partial stack");
  assert(
    JSON.stringify(unitKeys([...used, ...s.reserved]).sort()) === JSON.stringify(before),
    "material payment conserves every unit identity",
  );
  const snapshot = JSON.stringify(s);
  let rejected = false;
  try {
    takeMats(s, { plank: 1, spring: 1 });
  } catch {
    rejected = true;
  }
  assert(rejected && JSON.stringify(s) === snapshot, "an invalid material bill cannot consume earlier rows");
  togglePin(s, "bench");
  const keep = [...reservedFor(s, ["plan"], s.reserved)];
  const free = availableFor(s, ["plan"], s.reserved);
  assert(
    countItems(keep, "plank") === 2 && countItems(free, "plank") === 1,
    "a pinned bill reserves only its units, not the whole stack",
  );
  s.delivery = mergeStacks([own("plank"), own("plank")]);
  const inPack = mergeStacks([own("plank"), own("plank")]);
  const have = owned(s, "plank", inPack);
  assert(have.stash === 5 && have.pack === 2 && have.total === 7, "needs count units in stash, delivery and pack");
  qs(s).active.push("keeper_fruit");
  s.reserved = mergeStacks(Array.from({ length: 6 }, () => own("banana")));
  assert(feedable(s, LINES[0]) === 1, "a line can feed on the surplus above a four-unit job reservation");
  assert(
    countItems(availableFor(s, ["quest"], s.reserved), "banana") === 2,
    "Sell everything exposes only the two surplus units",
  );
  assert(
    planBonus(own("banana"), s.reserved, { banana: 4 }) === 0,
    "the bot does not keep fetching materials after a stack covers its plan",
  );
}
// no silent loss (vault polish, 2026-11-28): a save with builds on cells that became someone's spot (Barney's spot, the
// pod's door, Dial's deeper alcove) loads with each in storage and a line saying why, told once
{
  const raw = JSON.parse(JSON.stringify(migrate(null))) as SaveV1;
  raw.base.items = [
    { uid: 1, def: "plant", x: 2, z: -7, r: 0 },
    { uid: 2, def: "plant", x: 0, z: -9, r: 0 },
    { uid: 3, def: "plant", x: 14, z: -11, r: 0 },
    { uid: 4, def: "plant", x: 4, z: -5, r: 0 },
  ];
  raw.base.next = 5;
  const s = migrate(raw),
    moved = s.base.moved ?? [];
  assert(s.base.items.length === 1 && s.base.items[0].uid === 4, "only the palm on a free cell stays built");
  assert(s.base.tokens.plant === 3, "the three moved palms are in storage");
  assert(moved.length === 3 && moved.every((m) => !m.seen), "each moved build is recorded, not yet told");
  const lines = moved.map(movedLine);
  assert(/Barney needed his spot back\. Your Potted Palm is in storage\./.test(lines[0]), `Barney's line: ${lines[0]}`);
  assert(/Banana Express needs its door clear/.test(lines[1]), `the pod door's line: ${lines[1]}`);
  assert(/Dial needed room for his desk/.test(lines[2]), `Dial's line: ${lines[2]}`);
  const html = takeStorageNotice(s);
  assert(html.includes("Moved to storage") && (html.match(/<p>/g) ?? []).length === 3, "the notice lists all three");
  assert(takeStorageNotice(s) === "", "told once");
  const again = migrate(JSON.parse(JSON.stringify(s)));
  assert(again.base.moved?.length === 3 && again.base.moved.every((m) => m.seen), "the record survives a reload");
  assert(again.base.tokens.plant === 3 && !again.base.moved.some((m) => !m.seen), "a reload moves nothing more");
}
const covered =
  "start state, arrivals, builds, levels, needs, pacing, route, timeline, stacked materials, moved to storage";
console.log(`Progression self-test: PASS (${checks} checks; ${covered})`);
