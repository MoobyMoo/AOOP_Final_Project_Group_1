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
  QUESTS, arrived, homeItems, jobsOf, qs, questOf, questStatus, taskProgress, trackedQuest, tutorialStep, TUTORIAL,
  type NpcId, type QuestDef, type TaskDef,
} from "../core/quests";
import { ARRIVALS } from "../core/arrivals";
import { destOf, destinationState, prereqMet } from "../core/deployment";
import { canBuild, defOf, matsRows, pinnedPlan } from "../home/facilities";
import { itemDef } from "../loot/tables";
import { itemType } from "../loot/instances";
import { READS_AS } from "../loot/storyitems";

export type Cue = "tracker" | "npc-mark" | "world-pin" | "landmark";
export type Guidance = {
  /** what this cue is for; two cues with the same purpose are one instruction (a tracker line and its pin) */
  purpose: string;
  /** context above the action: the job's title */
  title: string;
  /** the action, verb first, at most 8 words */
  action: string;
  key?: string;
  /** eligible / required, and how many more ride in your pack (counted at home once you extract) */
  count?: { have: number; need: number };
  carried?: number;
  /** the place or the kind of container */
  where?: string;
  /** what the action points at: npc:<id>, station:<id>, area:<at>, exit, item:<type>, crate:barney, enemy:tutorial */
  target: string;
  /** with target station:pod, the departure the cue means (core/deployment.ts DESTINATIONS) */
  dest?: string;
  /** an NPC whose "!" is the primary cue (the others with work show a quieter one) */
  npc?: NpcId;
  /** the tracked task's map area (story/quest-areas.ts) */
  area?: string;
  /** the demo's story is over: optional play, no required task */
  endpoint?: boolean;
};
export type GuideCtx = {
  scene: "home" | "raid";
  /** the live pack in a raid (empty at home) */
  pack: readonly string[];
  /** stash items the Fence would buy right now (home/econ-ui.ts sellable) */
  sellable: number;
};
type Cued = Omit<Guidance, "target"> & { target?: string };

/** how each giver is named in a line ("Give Sal the road map") */
export const GIVER: Record<NpcId, string> = {
  sal: "Sal", fence: "the Fence", radio: "Dial", keeper: "the Keeper", barney: "Barney",
};
/** the line that sends you to a giver with work on offer, in the place they stand */
const HEAR: Record<NpcId, string> = {
  sal: "Hear Sal out at his desk",
  fence: "Hear the Fence out at his window",
  radio: "Hear Dial out at the radio desk",
  keeper: "Find the Keeper by the mangrove jetty",
  barney: "Hear Barney out by his armchair",
};
/** where generic materials turn up (the authored hints in core/quest-data.ts; a category, never an exact pin) */
const SOURCES: Record<string, string> = {
  plank: "crates and junk heaps", vine_rope: "sacks and crates", old_gear: "toolboxes", spring: "junk heaps",
  scrap_tin: "junk heaps", honey_pot: "baskets and sacks", empty_bottle: "food baskets and junk heaps",
  paper: "desks, filing and junk heaps", coconut: "palms and baskets", machine_parts: "the scrap press",
};
/** the tutorial steps that happen on the island (the rest are in the vault) */
const RAID_STEPS = new Set(["barney_crate", "barney_note", "barney_fight", "barney_home"]);
/** what each tutorial action points at */
const ACT_TARGET: Record<string, string> = {
  walk: "self", sprint: "self", dash: "self", deploy: "station:pod", open: "crate:barney", take: "crate:barney",
  reload: "self", map: "self", fence: "station:sell", sell: "station:sell", panel: "station:barney",
  wagerwin: "station:pod",
};
const DEST_NAMES: Record<string, string> = { plantation: "the Old Plantation Road", cove: "Smuggler's Cove" };
/** the free landing: always open, so there is always a way out to the island */
const FREE_DEST = "beach";
/** the ride a short wallet or an unlocked gate falls back on (G13 recovery; the tutorial's nothing-to-sell line) */
const FREE_RIDE = "Ride to Exile Beach for loot";
/** how far a gate can chain (a job behind a job behind a giver) before the resolver stops looking */
const MAX_DEPTH = 4;

/** "2 Planks", "1 Old Gear" */
const plural = (name: string, n: number) => (n === 1 || /s$|Paper$/.test(name) ? name : `${name}s`);
const countOf = (list: readonly string[], item: string) => list.filter((i) => i.split(/[@#]/)[0] === item).length;
const firstOpen = (save: SaveV1, q: QuestDef, items: readonly string[]) =>
  q.tasks.findIndex((_, i) => !taskProgress(save, q, i, items).ok);

/** the one primary cue for this save and place */
export function guide(save: SaveV1, ctx: GuideCtx): Guidance {
  const s = qs(save);
  const step = s.tutorial === "on" ? tutorialStep(save) : null;
  if (step) return reach(save, ctx, tutorialGuide(save, step, ctx));
  const q = trackedQuest(save);
  if (q) return questGuide(save, q, ctx);
  const offer = recommendedOffer(save);
  if (offer && ctx.scene === "home") return reach(save, ctx, offerGuide(offer, ctx));
  const plan = planGuide(save, ctx);
  if (plan) return reach(save, ctx, plan);
  const home = ctx.scene === "home";
  if (s.done.includes("dial_crate")) {
    return {
      purpose: "endpoint", title: "The island's yours", action: "Raid, sell and build as you like",
      target: home ? "station:pod" : "exit", dest: home ? FREE_DEST : undefined, endpoint: true,
    };
  }
  if (!home) {
    return { purpose: "raid", title: "On the island", action: "Loot what you can, then get home", target: "exit" };
  }
  return {
    purpose: "raid", title: "The Banana Express", action: "Raid the island for loot", key: "E",
    target: "station:pod", dest: FREE_DEST,
  };
}

/** the job to recommend when nothing is tracked: the critical path first, then a vault giver's side job */
export function recommendedOffer(save: SaveV1): QuestDef | null {
  const offered = QUESTS.filter((q) => !q.tutorial && q.giver !== "keeper"
    && questStatus(save, q.id) === "available" && jobsOf(save, q.giver).some((j) => j.q.id === q.id));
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
  if (state.ok) return { ...g, target: "station:pod", dest, key: g.key ?? "E" };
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
      purpose: `${g.purpose}:fare`, title: g.title, action: "Sell spare loot at the Fence", key: "E",
      target: "station:sell", where,
    };
  }
  return freeRide(`${g.purpose}:fare`, g.title, where);
}
const freeRide = (purpose: string, title: string, where?: string): Guidance => ({
  purpose, title, action: FREE_RIDE, key: "E", target: "station:pod", dest: FREE_DEST, where,
});
/** a destination condition as the thing that grants it */
const unmetKey = (p: { unlock: string } | { item: string } | { netWorth: number }) =>
  "unlock" in p ? { unlock: p.unlock } : "item" in p ? { item: p.item } : { netWorth: p.netWorth };

/** the job behind an unlock, an item reward or a giver's arrival, as that job's cue. null: nothing routable */
function sourceRoute(
  save: SaveV1, ctx: GuideCtx, need: { unlock: string } | { item: string } | { netWorth: number }, depth: number,
): Guidance | null {
  if ("netWorth" in need) return null;
  const job = QUESTS.find((q) => q.rewards.some((r) => ("unlock" in need
    ? r.t === "unlock" && r.key === need.unlock
    : r.t === "item" && r.item === need.item)));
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
/** the generic way forward when only a raid helps: out to the free beach, or home with what you found */
function wayOut(ctx: GuideCtx, purpose: string, title: string, where?: string): Cued {
  if (ctx.scene === "raid") {
    return { purpose, title, action: "Loot what you can, then get home", where, target: "exit" };
  }
  return freeRide(purpose, title, where);
}

// ---------------------------------------------------------------- Barney's tutorial
function tutorialGuide(save: SaveV1, active: QuestDef, ctx: GuideCtx): Cued {
  const home = ctx.scene === "home";
  // back in the vault during an island lesson (bonked, quit or reloaded): the credit so far stays, the pod is the way
  // back, and Barney's crate is laid out again for any step before the note is read (tutorial.ts stageTutorialRaid)
  if (home && RAID_STEPS.has(active.id)) {
    return {
      purpose: "recover:tutorial-raid", title: active.title, action: "Ride back to Exile Beach", key: "E",
      target: "station:pod",
    };
  }
  // landed but the launch isn't counted yet (tutorial.ts credits it on the first raid frame): the crate is next
  const step = !home && active.id === "barney_pod" ? TUTORIAL[TUTORIAL.indexOf(active) + 1] : active;
  if (!home && !RAID_STEPS.has(step.id)) {
    return { purpose: `tutorial:${step.id}`, title: step.title, action: "Stand in the hatch ring", target: "exit" };
  }
  if (step.id === "barney_sell" && ctx.sellable === 0) {
    return {
      purpose: "recover:nothing-to-sell", title: step.title, action: FREE_RIDE, key: "E", target: "station:pod",
    };
  }
  const items = home ? homeItems(save) : ctx.pack;
  const i = Math.max(0, firstOpen(save, step, items));
  const t = step.tasks[i];
  if (t.t === "build") {
    const blocker = buildBlocker(save, { id: t.facility, level: false }, step.title, `tutorial:${step.id}`, ctx, true);
    if (blocker) return blocker;
  }
  const p = taskProgress(save, step, i, items);
  return {
    purpose: `tutorial:${step.id}`, title: step.title, action: t.text, key: t.key,
    count: p.need > 1 ? { have: p.have, need: p.need } : undefined, target: taskTarget(t),
  };
}

function taskTarget(t: TaskDef): string {
  if (t.t === "act") return ACT_TARGET[t.act] ?? "self";
  if (t.t === "build") return "station:desk";
  if (t.t === "extract") return "exit";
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
  const items = q.turnIn === "raid" ? ctx.pack : homeItems(save);
  const st = questStatus(save, q.id, items);
  if (st === "ready") return readyGuide(q, ctx);
  const i = Math.max(0, firstOpen(save, q, items));
  const t = q.tasks[i];
  const p = taskProgress(save, q, i, items);
  const base = { title: q.title, where: "where" in t ? t.where : undefined, area: t.at };
  const purpose = `quest:${q.id}:${i}`;
  const count = p.need > 1 || t.t === "fetch" ? { have: p.have, need: p.need } : undefined;
  if (t.t === "fetch" && q.turnIn !== "raid") {
    // counted at home (a home hand-in, or a job that pays itself: Follow the Crate): carried means extract
    const carried = countOf(ctx.pack, t.item);
    if (!home && p.have + carried >= p.need) {
      return {
        ...base, purpose: `${purpose}:carry`, action: `Extract with ${t.noun}`, count, carried, target: "exit",
        where: undefined, area: undefined,
      };
    }
    return {
      ...base, purpose, action: t.text, key: t.key, count, carried: carried || undefined, target: taskTarget(t),
    };
  }
  if (t.t === "fetch") {
    // a raid giver counts your pack: at home, the job waits for the island
    return { ...base, purpose, action: t.text, count, target: `npc:${q.giver}` };
  }
  if (t.t === "extract" && home) {
    const to = t.dest ? DEST_NAMES[t.dest] ?? "the island" : "the island";
    return { ...base, purpose, action: `Ride the pod to ${to}`, key: "E", target: "station:pod", dest: t.dest };
  }
  if (t.t === "build") {
    const blocker = buildBlocker(save, { id: t.facility, level: false }, q.title, purpose, ctx, true);
    if (blocker) return blocker;
    if (!home) return { ...base, purpose, action: `Get home to build the ${shortName(t.facility)}`, target: "exit" };
  }
  if (t.t === "act" && t.act === "panel") {
    if (!home) return { ...base, purpose, action: "Get home to Barney's armchair", target: "exit" };
    return { ...base, purpose, action: t.text, target: "station:barney" };
  }
  if (t.t === "act" && t.act === "wagerwin") return wagerCue(save, ctx, { ...base, purpose, action: t.text });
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
      purpose, title: q.title, action: `Give ${who} ${q.deliver ?? "the goods"}`, target: `npc:${q.giver}`,
      npc: q.giver, area: "keeper",
    };
  }
  if (ctx.scene === "raid") {
    const action = q.deliver ? `Extract and give ${who} ${q.deliver}` : `Extract and report to ${who}`;
    return { purpose, title: q.title, action, target: "exit" };
  }
  const action = q.deliver ? `Give ${who} ${q.deliver}` : `Report to ${who}`;
  return { purpose, title: q.title, action, target: `npc:${q.giver}`, npc: q.giver };
}

// ---------------------------------------------------------------- builds and upgrades (G8)
/** a facility's name without its leading article ("Supply Shelves") */
const shortName = (facility: string) => (defOf(facility)?.name ?? facility).replace(/^(The|A) /, "");
type Build = { id: string; level: boolean };

/** a build you can't start yet: the first thing missing, as an action (null when you can build it) */
function buildBlocker(
  save: SaveV1, plan: Build, title: string, purpose: string, ctx: GuideCtx, _named: boolean,
): Cued | null {
  const def = defOf(plan.id);
  const can = canBuild(save, plan.id);
  if (!def || can.ok) return null;
  const missing = matsRows(save, def.mats).find((r) => r.have < r.need);
  if (missing && !can.free) {
    const n = missing.need - missing.have;
    const name = plural(itemDef(missing.id).name, n);
    return {
      purpose: `${purpose}:short`, title, action: `Find ${n} ${name} for the ${shortName(plan.id)}`,
      count: { have: missing.have, need: missing.need }, where: SOURCES[missing.id], target: `item:${missing.id}`,
    };
  }
  if (can.reason.startsWith("Needs 🍌")) {
    if (ctx.sellable > 0) {
      return { purpose: `${purpose}:money`, title, action: "Sell spare loot at the Fence", key: "E", target: "station:sell" };
    }
    return wayOut(ctx, `${purpose}:money`, title);
  }
  return null;
}

/** a pinned plan that is short of materials, when nothing else is on */
function planGuide(save: SaveV1, ctx: GuideCtx): Cued | null {
  const plan = pinnedPlan(save);
  if (!plan) return null;
  const missing = matsRows(save, plan.mats).find((r) => r.have < r.need);
  if (!missing) return null;
  const n = missing.need - missing.have;
  const inPack = countOf(ctx.pack, missing.id);
  return {
    purpose: `plan:${plan.key}`, title: plan.name, action: `Find ${n} ${plural(itemDef(missing.id).name, n)}`,
    count: { have: missing.have, need: missing.need }, carried: inPack || undefined, where: SOURCES[missing.id],
    target: `item:${missing.id}`,
  };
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
