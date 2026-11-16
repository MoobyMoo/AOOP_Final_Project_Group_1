// The one thing to do next, in the game's own words (Moo: "They need to know exactly what to do next"; "We shouldn't
// literally have 'what do I do next' shown"). Pure: no DOM, no three.js. The tracker (dialogue.ts trackerHtml), the
// tutorial card and arrow (tutorial.ts), the NPC "!" marks (vault.ts) and the map pin (raid.ts) all read this, so they
// can never point at two different purposes at once (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, "one primary purpose").
//
// Order of authority, first match wins:
//   1 Barney's tutorial step; back in the vault mid-lesson it is the ride back (G1), with nothing to sell it is a raid
//   2 the tracked job (or the first one you're on): its current task, by state. A fetch task is "search" while you
//     don't have it, "Extract with" while it rides in your pack, "Give Sal" once it's home (G5); a build you can't
//     afford names the missing material and where it turns up (G8)
//   3 the recommended offer: the critical-path job first, else a side job, at the giver's desk (G3, G11)
//   4 a pinned build plan that is short of materials
//   5 the end of the demo's story (the investor headline): free play, said once, not a fake objective
//   6 nothing at all on: a raid
import type { SaveV1 } from "../contracts";
import {
  QUESTS, arrived, homeItems, jobsOf, qs, questStatus, taskProgress, trackedQuest, tutorialStep,
  type NpcId, type QuestDef, type TaskDef,
} from "../core/quests";
import { canBuild, defOf, matsRows, pinnedPlan } from "../home/facilities";
import { itemDef } from "../loot/tables";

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

/** "2 Planks", "1 Old Gear" */
const plural = (name: string, n: number) => (n === 1 || /s$|Paper$/.test(name) ? name : `${name}s`);
const countOf = (list: readonly string[], item: string) => list.filter((i) => i.split(/[@#]/)[0] === item).length;
const firstOpen = (save: SaveV1, q: QuestDef, items: readonly string[]) =>
  q.tasks.findIndex((_, i) => !taskProgress(save, q, i, items).ok);

/** the one primary cue for this save and place */
export function guide(save: SaveV1, ctx: GuideCtx): Guidance {
  const s = qs(save);
  const step = s.tutorial === "on" ? tutorialStep(save) : null;
  if (step) return tutorialGuide(save, step, ctx);
  const q = trackedQuest(save);
  if (q) return questGuide(save, q, ctx);
  const offer = recommendedOffer(save);
  if (offer && ctx.scene === "home") return offerGuide(offer);
  const plan = planGuide(save, ctx);
  if (plan) return plan;
  if (s.done.includes("dial_crate")) {
    return {
      purpose: "endpoint", title: "The island's yours", action: "Raid, sell and build as you like",
      target: ctx.scene === "home" ? "station:pod" : "exit", endpoint: true,
    };
  }
  if (ctx.scene === "raid") return { purpose: "raid", title: "On the island", action: "Loot what you can, then get home", target: "exit" };
  return { purpose: "raid", title: "The Banana Express", action: "Raid the island for loot", key: "E", target: "station:pod" };
}

/** the job to recommend when nothing is tracked: the critical path first, then a vault giver's side job */
export function recommendedOffer(save: SaveV1): QuestDef | null {
  const offered = QUESTS.filter((q) => !q.tutorial && q.giver !== "keeper"
    && questStatus(save, q.id) === "available" && jobsOf(save, q.giver).some((j) => j.q.id === q.id));
  return offered.find((q) => q.main) ?? offered[0] ?? null;
}
function offerGuide(q: QuestDef): Guidance {
  return { purpose: `offer:${q.id}`, title: q.title, action: HEAR[q.giver], target: `npc:${q.giver}`, npc: q.giver };
}

function tutorialGuide(save: SaveV1, step: QuestDef, ctx: GuideCtx): Guidance {
  const home = ctx.scene === "home";
  // back in the vault during an island lesson (bonked, quit or reloaded): the credit so far stays, the pod is the way
  // back, and Barney's crate is laid out again for any step before the note is read (tutorial.ts stageTutorialRaid)
  if (home && RAID_STEPS.has(step.id)) {
    return {
      purpose: "recover:tutorial-raid", title: step.title, action: "Ride back to Exile Beach", key: "E",
      target: "station:pod",
    };
  }
  if (!home && !RAID_STEPS.has(step.id) && step.id !== "barney_pod") {
    return { purpose: `tutorial:${step.id}`, title: step.title, action: "Stand in the hatch ring", target: "exit" };
  }
  if (step.id === "barney_sell" && ctx.sellable === 0) {
    return {
      purpose: "recover:nothing-to-sell", title: step.title, action: "Ride to Exile Beach for loot", key: "E",
      target: "station:pod",
    };
  }
  const items = home ? homeItems(save) : ctx.pack;
  const i = Math.max(0, firstOpen(save, step, items));
  const t = step.tasks[i];
  if (t.t === "build") {
    const short = buildShort(save, t.facility, step.title, `tutorial:${step.id}`, ctx);
    if (short) return short;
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
  if (t.t === "fetch" || t.t === "note") return `item:${t.t === "fetch" ? t.item : t.note}`;
  return "self";
}

/** one job's current task as a cue (the tracker's logic for any job you're on: the job log asks it per job) */
export function questGuide(save: SaveV1, q: QuestDef, ctx: GuideCtx): Guidance {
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
  if (t.t === "fetch" && q.turnIn === "home") {
    const carried = countOf(ctx.pack, t.item);
    if (!home && p.have + carried >= p.need) {
      return { ...base, purpose: `${purpose}:carry`, action: `Extract with ${t.noun}`, count, carried, target: "exit", where: undefined, area: undefined };
    }
    return { ...base, purpose, action: t.text, key: t.key, count, carried: carried || undefined, target: taskTarget(t) };
  }
  if (t.t === "fetch") {
    // a raid giver counts your pack: at home, the job waits for the island
    return { ...base, purpose, action: t.text, count, target: `npc:${q.giver}` };
  }
  if (t.t === "extract" && home) {
    const to = t.dest ? DEST_NAMES[t.dest] ?? "the island" : "the island";
    return { ...base, purpose, action: `Ride the pod to ${to}`, key: "E", target: "station:pod" };
  }
  if (t.t === "build") {
    if (!home) return { ...base, purpose, action: `Get home to build the ${shortName(t.facility)}`, target: "exit" };
    const short = buildShort(save, t.facility, q.title, purpose, ctx);
    if (short) return short;
  }
  if (t.t === "act" && t.act === "panel") return { ...base, purpose, action: t.text, target: "station:barney" };
  return { ...base, purpose, action: t.text, key: t.key, count, target: taskTarget(t) };
}

function readyGuide(q: QuestDef, ctx: GuideCtx): Guidance {
  const who = GIVER[q.giver];
  const purpose = `ready:${q.id}`;
  if (q.turnIn === "raid") {
    return { purpose, title: q.title, action: `Give ${who} ${q.deliver ?? "the goods"}`, target: `npc:${q.giver}`, npc: q.giver, area: "keeper" };
  }
  if (ctx.scene === "raid") {
    const action = q.deliver ? `Extract and give ${who} ${q.deliver}` : `Extract and report to ${who}`;
    return { purpose, title: q.title, action, target: "exit" };
  }
  const action = q.deliver ? `Give ${who} ${q.deliver}` : `Report to ${who}`;
  return { purpose, title: q.title, action, target: `npc:${q.giver}`, npc: q.giver };
}

/** a facility's name without its leading article ("Supply Shelves") */
const shortName = (facility: string) => (defOf(facility)?.name ?? facility).replace(/^(The|A) /, "");

/** a build you can't start yet: the first thing missing, as an action (null when you can build it) */
function buildShort(save: SaveV1, facility: string, title: string, purpose: string, ctx: GuideCtx): Guidance | null {
  const def = defOf(facility);
  const can = canBuild(save, facility);
  if (!def || can.ok) return null;
  const missing = matsRows(save, def.mats).find((r) => r.have < r.need);
  if (missing && !can.free) {
    const n = missing.need - missing.have;
    const name = plural(itemDef(missing.id).name, n);
    return {
      purpose: `${purpose}:short`, title, action: `Find ${n} ${name} for the ${shortName(facility)}`,
      count: { have: missing.have, need: missing.need }, where: SOURCES[missing.id], target: `item:${missing.id}`,
    };
  }
  if (can.reason.startsWith("Needs 🍌")) {
    if (ctx.sellable > 0) {
      return { purpose: `${purpose}:money`, title, action: "Sell spare loot at the Fence", key: "E", target: "station:sell" };
    }
    return { purpose: `${purpose}:money`, title, action: "Raid the island for loot to sell", key: "E", target: "station:pod" };
  }
  return null;
}

/** a pinned plan that is short of materials, when nothing else is on */
function planGuide(save: SaveV1, ctx: GuideCtx): Guidance | null {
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
