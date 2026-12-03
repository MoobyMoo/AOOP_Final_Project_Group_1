// The shapes and words story/guidance.ts and story/guidance-build.ts share: what a cue is, who the givers are called,
// where materials turn up, and what each tutorial action points at. Data only.
import type { NpcId } from "../core/quests";
import type { TaskTag } from "./quest-tags";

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
  /** the task's conditions, drawn beside the action like the count (story/quest-tags.ts) */
  tags?: TaskTag[];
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
/** a cue before story/guidance.ts reach() has checked where it points */
export type Cued = Omit<Guidance, "target"> & { target?: string };

/** how each giver is named in a line ("Give Sal the road map") */
export const GIVER: Record<NpcId, string> = {
  sal: "Sal",
  fence: "the Fence",
  radio: "Dial",
  keeper: "the Keeper",
  barney: "Barney",
};
/** the line that sends you to a giver with work on offer, in the place they stand */
export const HEAR: Record<NpcId, string> = {
  sal: "Hear Sal out at his desk",
  fence: "Hear the Fence out at his window",
  radio: "Hear Dial out at the radio desk",
  keeper: "Find the Keeper by the mangrove jetty",
  barney: "Hear Barney out by his armchair",
};
/** where generic materials turn up (the authored hints in core/quest-data.ts; a category, never an exact pin) */
export const SOURCES: Record<string, string> = {
  plank: "crates and junk heaps",
  vine_rope: "sacks and crates",
  old_gear: "toolboxes",
  spring: "junk heaps",
  scrap_tin: "junk heaps",
  honey_pot: "baskets and sacks",
  empty_bottle: "food baskets and junk heaps",
  paper: "desks, filing and junk heaps",
  coconut: "palms and baskets",
  machine_parts: "the scrap press",
};
/** the tutorial steps that happen on the island (the rest are in the vault) */
export const RAID_STEPS = new Set(["barney_crate", "barney_note", "barney_fight", "barney_home"]);
/** what each tutorial action points at */
export const ACT_TARGET: Record<string, string> = {
  walk: "self",
  sprint: "self",
  dash: "self",
  deploy: "station:pod",
  open: "crate:barney",
  take: "crate:barney",
  reload: "self",
  map: "self",
  fence: "station:sell",
  sell: "station:sell",
  panel: "station:barney",
  wagerwin: "station:pod",
};
export const DEST_NAMES: Record<string, string> = {
  anchorage: "Smuggler's Anchorage",
  plantation: "the Old Plantation Road",
  cove: "Smuggler's Cove",
};
/** the free landing: always open, so there is always a way out to the island */
export const FREE_DEST = "beach";
/** the ride a short wallet or a closed gate falls back on (G13 recovery; the tutorial's nothing-to-sell line) */
export const FREE_RIDE = "Ride to Exile Beach for loot";
/** the generic island line: nothing specific to find, so take what's there and get it home */
export const LOOT_HOME = "Loot what you can, then get home";
/** how far a gate can chain (a job behind a job behind a giver) before the resolver stops looking */
export const MAX_DEPTH = 4;

/** "2 Planks", "1 Old Gear" */
export const plural = (name: string, n: number) => (n === 1 || /s$|Paper$/.test(name) ? name : `${name}s`);
export const countOf = (list: readonly string[], item: string) =>
  list.filter((i) => i.split(/[@#]/)[0] === item).length;
