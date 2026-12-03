// The one thing to do next, in the game's own words (Moo: "They need to know exactly what to do next"; "We shouldn't
// literally have 'what do I do next' shown"). Pure: no DOM, no three.js. The tracker (dialogue.ts trackerHtml), the
// tutorial card and arrow (tutorial.ts), the NPC "!" marks (vault.ts, raid.ts) and the map pin (raid.ts) all read
// this, so they can never point at two different purposes at once (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, "one
// primary purpose").
//
// Order of authority, first match wins:
//   1 Barney's tutorial step; back in the vault mid-lesson it is the ride back (G1), with nothing to sell it is a raid
//   2 the tracked job (or the first one you're on): its current task, by state. A fetch task is "search" while you
//     don't have it, "Extract with" while it rides in your pack, "Give Sal" once it's home (G5); a build you can't
//     start names the first thing in the way (G8)
//   3 the recommended offer: the critical-path job first, else a side job, at the giver's desk (G3, G11)
//   4 a pinned build plan that isn't built yet: whatever stands in its way, or the build itself (G8)
//   5 the end of the demo's story (the investor headline): free play, said once, not a fake objective
//   6 nothing at all on: a raid
// Every cue must point at something reachable from where you stand (research/ux/G8_G13_LOGIC_SPECS.md). In the vault,
// anything out on the island goes through the pod, and the pod checks the fare first (G13).
import type { SaveV1 } from "../contracts";
import {
  QUESTS,
  arrived,
  homeItems,
  jobsOf,
  qs,
  questOf,
  questStatus,
  taskProgress,
  trackedQuest,
  tutorialStep,
  TUTORIAL,
  type NpcId,
  type QuestDef,
  type TaskDef,
} from "../core/quests";
import { ARRIVALS } from "../core/arrivals";
import { destOf, destinationState, prereqMet } from "../core/deployment";
import { matsRows, pinnedPlan } from "../home/facilities";
import { itemDef } from "../loot/items";
import { itemType } from "../loot/instances";
import { READS_AS } from "../loot/storyitems";
import {
  ACT_TARGET,
  DEST_NAMES,
  FREE_DEST,
  FREE_RIDE,
  GIVER,
  HEAR,
  LOOT_HOME,
  MAX_DEPTH,
  RAID_STEPS,
  countOf,
  plural,
  type Cued,
  type GuideCtx,
  type Guidance,
} from "./guidance-data";
import { taskTags } from "./quest-tags";
import { buildBlocker, buildCue, freeRide, shortName, wayOut, type BuildAsk, type Routes } from "./guidance-build";

export { GIVER, type Guidance, type GuideCtx } from "./guidance-data";

const firstOpen = (save: SaveV1, q: QuestDef, items: readonly string[]) =>
  q.tasks.findIndex((_, i) => !taskProgress(save, q, i, items).ok);

/** the one primary cue for this save and place */
export function guide(save: SaveV1, ctx: GuideCtx): Guidance {
  const s = qs(save);
  const step = s.tutorial === "on" ? tutorialStep(save) : null;
  if (step) return reach(save, ctx, tutorialGuide(save, step, ctx));
  const q = trackedQuest(save);
  if (q) return questGuide(save, q, ctx);
  if (s.done.includes("final_escape")) return {
    purpose: "postgame", title: "Island escape completed", action: "Choose an expedition or finish side jobs",
    target: ctx.scene === "home" ? "station:pod" : "self", dest: ctx.scene === "home" ? FREE_DEST : undefined, endpoint: true,
  };
  const offer = recommendedOffer(save);
  if (offer && ctx.scene === "home") return reach(save, ctx, offerGuide(offer, ctx));
  const plan = planGuide(save, ctx);
  if (plan) return reach(save, ctx, plan);
  const home = ctx.scene === "home";
  if (s.done.includes("dial_crate")) {
    return {
      purpose: "endpoint",
      title: "The island's yours",
      action: "Raid, sell and build as you like",
      target: home ? "station:pod" : "exit",
      dest: home ? FREE_DEST : undefined,
      endpoint: true,
    };
  }
  if (!home) {
    return { purpose: "raid", title: "On the island", action: LOOT_HOME, target: "exit" };
  }
  return {
    purpose: "raid",
    title: "The Banana Express",
    action: "Raid the island for loot",
    key: "E",
    target: "station:pod",
    dest: FREE_DEST,
  };
}

/** the job to recommend when nothing is tracked: the critical path first, then a vault giver's side job */
export function recommendedOffer(save: SaveV1): QuestDef | null {
  const offered = QUESTS.filter(
    (q) =>
      !q.tutorial &&
      q.giver !== "keeper" &&
      questStatus(save, q.id) === "available" &&
      jobsOf(save, q.giver).some((j) => j.q.id === q.id),
  );
  return offered.find((q) => q.main) ?? offered[0] ?? null;
}
function offerGuide(q: QuestDef, ctx: GuideCtx): Cued {
  const purpose = `offer:${q.id}`;
  if (ctx.scene === "raid" && q.giver !== "keeper") {
    return { purpose, title: q.title, action: `Get home to hear ${GIVER[q.giver]} out`, target: "exit" };
  }
  return { purpose, title: q.title, action: HEAR[q.giver], target: `npc:${q.giver}`, npc: q.giver };
}

// ---------------------------------------------------------------- reachability (G13)
/** places only the island has: a search area, Barney's crate, the tutorial monkey, the Keeper's camp */
function islandOnly(save: SaveV1, target: string) {
  const [kind, id] = target.split(":");
  if (kind === "area" || kind === "crate" || kind === "enemy" || target === "exit") return true;
  if (target === "npc:keeper") return true;
  return kind === "item" && !homeItems(save).some((inst) => itemType(inst) === id);
}
/** places only the vault has: its stations and the givers who moved in */
const vaultOnly = (target: string) =>
  target.startsWith("station:") || (target.startsWith("npc:") && target !== "npc:keeper");

/** the last word on a cue: in the vault, anything out on the island goes through the pod (and its fare); on the
 *  island, anything in the vault goes through the hatch. The action keeps its words, so the tracker still says what
 *  the trip is for */
function reach(save: SaveV1, ctx: GuideCtx, g: Cued, depth = 0): Guidance {
  const target = g.target ?? "self";
  if (ctx.scene === "raid") {
    if (!vaultOnly(target)) return { ...g, target };
    return { ...g, target: "exit", key: undefined, npc: undefined, dest: undefined };
  }
  if (target === "station:pod") return viaPod(save, ctx, g, g.dest ?? FREE_DEST, depth);
  if (!islandOnly(save, target)) return { ...g, target };
  return viaPod(save, ctx, { ...g, key: undefined, npc: undefined }, FREE_DEST, depth);
}

/** the pod, to `dest` if it is open and you can pay; otherwise the fare's recovery: what opens the route, or a sale,
 *  or the free beach (G13). The intended job keeps its title, so it is there again once the fare is in hand */
function viaPod(save: SaveV1, ctx: GuideCtx, g: Cued, dest: string, depth: number): Guidance {
  const state = destinationState(dest, save);
  if (state.ok) return { ...g, target: "station:pod", dest };
  const def = destOf(dest);
  if (!state.unlocked && def) {
    const unmet = def.requires.find((p) => !prereqMet(p, save));
    const route = unmet ? sourceRoute(save, ctx, unmetKey(unmet), depth + 1) : null;
    return route ?? freeRide(g.purpose, g.title, state.reason);
  }
  const fare = def?.cost ?? 0;
  const where = `🍌 ${save.money} of the 🍌 ${fare} fare`;
  if (arrived(save, "fence") && ctx.sellable > 0) {
    return {
      purpose: `${g.purpose}:fare`,
      title: g.title,
      action: "Sell spare loot at the Fence",
      key: "E",
      target: "station:sell",
      where,
    };
  }
  return freeRide(`${g.purpose}:fare`, g.title, where);
}
/** a destination condition as the thing that grants it */
const unmetKey = (p: { unlock: string } | { item: string } | { netWorth: number }) =>
  "unlock" in p ? { unlock: p.unlock } : "item" in p ? { item: p.item } : { netWorth: p.netWorth };

/** the job behind an unlock, an item reward or a giver's arrival, as that job's cue. null: nothing routable */
function sourceRoute(
  save: SaveV1,
  ctx: GuideCtx,
  need: { unlock: string } | { item: string } | { netWorth: number },
  depth: number,
): Guidance | null {
  if ("netWorth" in need) return null;
  const job = QUESTS.find((q) =>
    q.rewards.some((r) =>
      "unlock" in need ? r.t === "unlock" && r.key === need.unlock : r.t === "item" && r.item === need.item,
    ),
  );
  return job ? jobRoute(save, job, ctx, depth) : null;
}
/** a job as the way to something: its own cue if you're on it, the giver's offer if it's open, else what it waits on */
function jobRoute(save: SaveV1, q: QuestDef, ctx: GuideCtx, depth: number): Guidance | null {
  if (depth > MAX_DEPTH) return null;
  const st = questStatus(save, q.id, q.turnIn === "raid" ? ctx.pack : homeItems(save));
  if (st === "active" || st === "ready") return questGuide(save, q, ctx);
  if (st === "available") return reach(save, ctx, offerGuide(q, ctx), depth);
  if (st !== "locked") return null;
  const before = q.requires.map((id) => questOf(id)!).find((r) => !qs(save).done.includes(r.id));
  if (before) return jobRoute(save, before, ctx, depth + 1);
  return arrived(save, q.giver) ? null : arrivalRoute(save, q.giver, ctx, depth + 1);
}
/** someone who hasn't moved in yet: what brings them (core/arrivals.ts) */
function arrivalRoute(save: SaveV1, npc: NpcId, ctx: GuideCtx, depth: number): Guidance | null {
  const rule = ARRIVALS.find((a) => a.id === npc)?.rule;
  if (!rule || depth > MAX_DEPTH) return null;
  if (rule.t === "quest") return jobRoute(save, questOf(rule.id)!, ctx, depth);
  if (rule.t !== "extracts") return null;
  return reach(save, ctx, wayOut(ctx, `arrive:${npc}`, "The Banana Express"), depth);
}

// ---------------------------------------------------------------- Barney's tutorial
function tutorialGuide(save: SaveV1, active: QuestDef, ctx: GuideCtx): Cued {
  const home = ctx.scene === "home";
  // back in the vault during an island lesson (bonked, quit or reloaded): the credit so far stays, the pod is the way
  // back, and Barney's crate is laid out again for any step before the note is read (tutorial.ts stageTutorialRaid)
  if (home && RAID_STEPS.has(active.id)) {
    return {
      purpose: "recover:tutorial-raid",
      title: active.title,
      action: "Ride back to Exile Beach",
      key: "E",
      target: "station:pod",
    };
  }
  // landed but the launch isn't counted yet (tutorial.ts credits it on the first raid frame): the crate is next
  const step = !home && active.id === "barney_pod" ? TUTORIAL[TUTORIAL.indexOf(active) + 1] : active;
  if (!home && !RAID_STEPS.has(step.id)) {
    // a vault lesson, caught out on the island: the bench lesson's missing planks are worth picking up on the way
    const bench = step.tasks.find((t) => t.t === "build");
    const short =
      bench?.t === "build"
        ? buildBlocker(ask(save, ctx, step.title, true), { id: bench.facility, level: false }, `tutorial:${step.id}`)
        : null;
    // a vault lesson caught out on an ordinary raid: its open exits are drawn per raid (world/exit-pick.ts), so the
    // hatch may be shut; the tracker's arrow points at the nearest open one
    const ring = "Stand in an exit ring";
    return short ?? { purpose: `tutorial:${step.id}`, title: step.title, action: ring, target: "exit" };
  }
  if (step.id === "barney_sell" && ctx.sellable === 0) {
    return {
      purpose: "recover:nothing-to-sell",
      title: step.title,
      action: FREE_RIDE,
      key: "E",
      target: "station:pod",
    };
  }
  const items = home ? homeItems(save) : ctx.pack;
  const i = Math.max(0, firstOpen(save, step, items));
  const t = step.tasks[i];
  if (t.t === "build") {
    const build = { id: t.facility, level: false };
    const blocker = buildBlocker(ask(save, ctx, step.title, true), build, `tutorial:${step.id}`);
    if (blocker) return blocker;
  }
  const p = taskProgress(save, step, i, items);
  return {
    purpose: `tutorial:${step.id}`,
    title: step.title,
    action: t.text,
    key: t.key,
    count: p.need > 1 ? { have: p.have, need: p.need } : undefined,
    target: taskTarget(t),
  };
}

function taskTarget(t: TaskDef): string {
  if (t.t === "act") return ACT_TARGET[t.act] ?? "self";
  if (t.t === "build") return "station:desk";
  if (t.t === "extract" && !t.at) return "exit"; // an extract by a given way out points at it (`at`: exit:<id>)
  if (t.t === "ko" && t.kind === "any") return "enemy:tutorial";
  if (t.t === "note" && t.note === "note_barney_welcome") return "item:note_barney_welcome";
  if (t.at) return `area:${t.at}`;
  if (t.t === "note") {
    const carrier = Object.keys(READS_AS).find((item) => READS_AS[item] === t.note);
    return `item:${carrier ?? t.note}`;
  }
  if (t.t === "fetch") return `item:${t.item}`;
  return "self";
}

// ---------------------------------------------------------------- jobs
/** one job's current task as a cue (the tracker's logic for any job you're on: the job log asks it per job) */
export function questGuide(save: SaveV1, q: QuestDef, ctx: GuideCtx): Guidance {
  return reach(save, ctx, questCue(save, q, ctx));
}
function questCue(save: SaveV1, q: QuestDef, ctx: GuideCtx): Cued {
  const home = ctx.scene === "home";
  if (q.id === "final_escape") return {
    purpose: "quest:final_escape", title: q.title,
    action: home ? "Deploy to Final Evacuation" : "Follow the final evacuation objectives",
    target: home ? "station:pod" : "self", dest: home ? "final-evacuation" : undefined,
  };
  const items = q.turnIn === "raid" ? ctx.pack : homeItems(save);
  const st = questStatus(save, q.id, items);
  if (st === "ready") return readyGuide(q, ctx);
  const i = Math.max(0, firstOpen(save, q, items));
  const t = q.tasks[i];
  const p = taskProgress(save, q, i, items);
  const tags = taskTags(t);
  const base = {
    title: q.title,
    where: "where" in t ? t.where : undefined,
    area: t.at,
    tags: tags.length ? tags : undefined,
  };
  const purpose = `quest:${q.id}:${i}`;
  const count = p.need > 1 || t.t === "fetch" ? { have: p.have, need: p.need } : undefined;
  if (t.t === "fetch" && q.turnIn !== "raid") {
    // counted at home (a home hand-in, or a job that pays itself: Follow the Crate): carried means extract
    const carried = countOf(ctx.pack, t.item);
    if (!home && p.have + carried >= p.need) {
      return {
        ...base,
        purpose: `${purpose}:carry`,
        action: `Extract with ${t.noun}`,
        count,
        carried,
        target: "exit",
        where: undefined,
        area: undefined,
      };
    }
    // at home the rest is out on the island, even with some of it in the stash
    const target = home ? "station:pod" : taskTarget(t);
    const key = home ? undefined : t.key;
    return { ...base, purpose, action: t.text, key, count, carried: carried || undefined, target };
  }
  if (t.t === "fetch") {
    // a raid giver counts your pack: at home, the job waits for the island
    return { ...base, purpose, action: t.text, count, target: `npc:${q.giver}` };
  }
  if (t.t === "extract" && home) {
    const to = t.dest ? (DEST_NAMES[t.dest] ?? "the island") : "the island";
    return {
      ...base,
      purpose,
      action: `Ride the Express to ${to}`,
      key: "E",
      target: "station:pod",
      dest: t.dest,
    };
  }
  if (t.t === "build") {
    const blocker = buildBlocker(ask(save, ctx, q.title, true), { id: t.facility, level: false }, purpose);
    if (blocker) return blocker;
    if (!home) return { ...base, purpose, action: `Get home to build the ${shortName(t.facility)}`, target: "exit" };
  }
  if (t.t === "act" && t.act === "panel") {
    if (!home) return { ...base, purpose, action: "Get home to Barney's armchair", target: "exit" };
    return { ...base, purpose, action: t.text, target: "station:barney" };
  }
  if (t.t === "act" && t.act === "wagerwin") return wagerCue(save, ctx, { ...base, purpose, action: t.text });
  if (t.t === "act" && t.act === "comms_tune") {
    return { ...base, purpose, action: home ? "Open Communications and tune the transmitter" : "Return to the vault to tune the transmitter", target: home ? "npc:radio" : "exit" };
  }
  if (t.t === "act" && t.act === "escape_seaworthy") {
    return { ...base, purpose, action: home ? "Open Escape launch and run the seaworthiness check" : "Return to the vault for the seaworthiness check", target: home ? "npc:radio" : "exit" };
  }
  return { ...base, purpose, action: t.text, key: t.key, count, target: taskTarget(t) };
}

/** Sal's wager job: bet at his desk, ride with it, win it out there (core/gamble.ts) */
function wagerCue(save: SaveV1, ctx: GuideCtx, g: Omit<Cued, "target">): Cued {
  const wager = save.econ?.wager;
  if (ctx.scene === "raid") {
    if (wager?.state === "riding") return { ...g, target: "self" };
    return { ...g, action: "Get home to bet with Sal", target: "exit" };
  }
  if (wager) return { ...g, key: "E", target: "station:pod" };
  return { ...g, target: "npc:sal", npc: "sal" };
}

function readyGuide(q: QuestDef, ctx: GuideCtx): Cued {
  const who = GIVER[q.giver];
  const purpose = `ready:${q.id}`;
  if (q.turnIn === "raid") {
    return {
      purpose,
      title: q.title,
      action: `Give ${who} ${q.deliver ?? "the goods"}`,
      target: `npc:${q.giver}`,
      npc: q.giver,
      area: "keeper",
    };
  }
  if (ctx.scene === "raid") {
    const action = q.deliver ? `Extract and give ${who} ${q.deliver}` : `Extract and report to ${who}`;
    return { purpose, title: q.title, action, target: "exit" };
  }
  const action = q.deliver ? `Give ${who} ${q.deliver}` : `Report to ${who}`;
  return { purpose, title: q.title, action, target: `npc:${q.giver}`, npc: q.giver };
}

// ---------------------------------------------------------------- builds and upgrades (G8: story/guidance-build.ts)
/** the jobs that open a blueprint or bring someone in, for the build resolver */
const routes = (save: SaveV1, ctx: GuideCtx): Routes => ({
  unlock: (key, depth) => sourceRoute(save, ctx, { unlock: key }, depth),
  arrival: (npc, depth) => arrivalRoute(save, npc, ctx, depth),
});
const ask = (save: SaveV1, ctx: GuideCtx, title: string, named: boolean): BuildAsk => ({
  save,
  ctx,
  title,
  named,
  routes: routes(save, ctx),
});

/** the pinned plan, when nothing else is on: whatever stands in its way, or the build itself (G8). An explicit pin
 *  outlives the story's end */
function planGuide(save: SaveV1, ctx: GuideCtx): Cued | null {
  const plan = pinnedPlan(save);
  if (!plan) return null;
  const build = { id: plan.key.replace(/^lv:/, ""), level: plan.key.startsWith("lv:") };
  const purpose = `plan:${plan.key}`;
  const question = ask(save, ctx, plan.name, false);
  return buildBlocker(question, build, purpose) ?? buildCue(question, build, purpose);
}

/** the pinned plan's shortage as a quiet second line under a job (the plan is never the primary purpose then) */
export function planNote(save: SaveV1): string {
  const plan = pinnedPlan(save);
  if (!plan) return "";
  const missing = matsRows(save, plan.mats).find((r) => r.have < r.need);
  if (!missing) return "";
  const n = missing.need - missing.have;
  return `${plan.name}: ${n} ${plural(itemDef(missing.id).name, n)} short`;
}

/** the payout slip's last line: the one thing to do now, back home. With nothing on, a sale if the Fence has moved
 *  in and something is worth selling (the audit's G9: never a sale before he exists) */
export function receiptLine(save: SaveV1, sellable: number): string {
  const g = guide(save, { scene: "home", pack: [], sellable });
  const idle = g.purpose === "raid" || !!g.endpoint;
  if (idle && arrived(save, "fence") && sellable > 0) return "Sell spare loot at the Fence";
  return g.action;
}
