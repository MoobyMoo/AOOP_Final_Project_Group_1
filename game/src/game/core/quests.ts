// Jobs (G1.5 row 40; SYSTEMS_PORT E03, E01 stock unlocks, R01 destination prerequisites). Data and rules only, no
// three.js and no DOM: story/ draws the NPCs, dialogue and quest log; core/settlement.ts payQuest() pays a finished job
// through the item ledger; core/save.ts persists QuestSave.
//
// Duckov mechanism, ported (Quest / Task / Reward / QuestManager, research/duckov-re):
//  - a quest is available when every prerequisite quest is finished and its extra conditions hold (MeetsPrerequisit);
//  - it completes when every task is finished (AreTasksFinished); task status is saved per task;
//  - task types: submit items (counted when you hand them in, consumed then), kill counts (only while the quest is
//    active, optionally in a given scene), reach a location, evacuate, build, use an item (ours: read a note);
//  - each reward has its own claimed state and pays once (Reward.Claim: claimable && !claimed); rewards include
//    money, items and shop-stock unlocks; a finished task queues a notice.
// Ours: rewards pay together at the turn-in, in one atomic transaction with a ledger record (payQuest). Event credit
// is de-duplicated per raid (extracts by settlement id; knockouts by enemy id inside the raid that saw them).
import type { SaveV1 } from "../contracts";
import type { QuestPayout, QuestSave } from "./save-types";
export type { QuestPayout };
import { countItems } from "../loot/stacks";
import { ARRIVALS, MOVERS, type ArrivalRule, type Mover } from "./arrivals";

import { QUESTS, type NpcId, type QuestDef, type RewardDef, type TaskDef } from "./quest-data";
export {
  QUESTS,
  TUTORIAL_RECOVERY,
  type KoKind,
  type NpcId,
  type QuestDef,
  type RewardDef,
  type TaskDef,
} from "./quest-data";

export const questOf = (id: string) => QUESTS.find((q) => q.id === id);

// ---------------------------------------------------------------- saved state
export const freshQuests = (): QuestSave => ({
  v: 1,
  intro: false,
  active: [],
  done: [],
  tracked: null,
  tracking: "auto",
  progress: {},
  notes: [],
  unlocks: [],
  seen: [],
  counted: [],
  ledger: [],
  tutorial: "new",
});
/** the quest state on a save (a save written before quests gets an empty one) */
export function qs(save: SaveV1): QuestSave {
  return (save.quests ??= freshQuests());
}

const strs = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 80))]
    : [];
const obj = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
/** validate a saved QuestSave, or build one for a save from before jobs (the migration). legacy = the raw save. An old
 *  save keeps what it already had: Sal moved in (his first three jobs count as done) and, after a return, the
 *  plantation road that one extraction used to open (with the road map job done). The intro never plays for a save that
 *  has already been played. */
export function sanitizeQuests(
  value: unknown,
  legacy: { salMovedIn: boolean; extracts: number; raids: number; lookDone: boolean },
): QuestSave {
  const raw = obj(value),
    out = freshQuests();
  if (!Object.keys(raw).length) {
    // migration from a save with no jobs
    out.intro = legacy.lookDone || legacy.raids > 0;
    if (out.intro) out.tutorial = "skipped"; // a played save skips Barney's tutorial
    if (legacy.extracts > 0) {
      out.done.push("sal_roadmap");
      out.unlocks.push("dest:plantation");
    }
    if (legacy.salMovedIn) {
      out.done.push(...(legacy.extracts > 0 ? [] : ["sal_roadmap"]), "sal_office", "sal_supplies");
      out.unlocks.push("flag:salMovedIn", "npc:radio");
    }
    return out;
  }
  const known = (id: string) => !!questOf(id);
  out.intro = raw.intro === true;
  // saves from before the tutorial existed skip it; otherwise keep its state
  out.tutorial =
    typeof raw.tutorial === "string" && ["new", "on", "done", "skipped"].includes(raw.tutorial)
      ? (raw.tutorial as QuestSave["tutorial"])
      : "skipped";
  out.done = strs(raw.done).filter(known);
  out.active = strs(raw.active).filter((id) => known(id) && !out.done.includes(id));
  out.tracked =
    typeof raw.tracked === "string" && out.active.includes(raw.tracked) ? raw.tracked : (out.active[0] ?? null);
  out.tracking=raw.tracking==="auto"||raw.tracking==="manual"?raw.tracking:out.tracked?"manual":"auto";
  for (const [k, n] of Object.entries(obj(raw.progress))) {
    const [q, i] = k.split("/"),
      def = questOf(q),
      task = def?.tasks[Number(i)];
    if (task && typeof n === "number" && Number.isSafeInteger(n) && n > 0) out.progress[k] = Math.min(n, need(task));
  }
  out.notes = strs(raw.notes);
  out.unlocks = strs(raw.unlocks);
  out.seen = strs(raw.seen).slice(-200);
  out.counted = strs(raw.counted).slice(-40);
  out.ledger = Array.isArray(raw.ledger)
    ? raw.ledger
        .filter((r) => typeof obj(r).quest === "string" && known(obj(r).quest as string))
        .map((r) => structuredClone(r) as QuestPayout)
    : [];
  // a paid job is done even if the done list was damaged (the ledger is the authority: it can never pay twice)
  for (const r of out.ledger)
    if (!out.done.includes(r.quest)) {
      out.done.push(r.quest);
      out.active = out.active.filter((id) => id !== r.quest);
    }
  // a job finished before it paid a newer unlock (G1.5 row 51 added blueprints and stock to old jobs): grant the unlock
  // now. Unlocks only: money and items were paid when the job was (the ledger keeps what was paid)
  for (const id of out.done)
    for (const r of questOf(id)!.rewards) if (r.t === "unlock" && !out.unlocks.includes(r.key)) out.unlocks.push(r.key);
  return out;
}

// ---------------------------------------------------------------- rules
export type QuestStatus = "locked" | "available" | "active" | "ready" | "done";
const need = (t: TaskDef) => ("n" in t ? t.n : 1);
export const taskKey = (quest: string, i: number) => `${quest}/${i}`;
/** what you own at home that a fetch task can count (the stash, the locker and anything waiting in delivery) */
export const homeItems = (save: SaveV1) => [
  ...save.reserved,
  ...save.locker,
  ...(save.delivery ?? []),
  ...(save.pack ?? []),
];
export const unlocked = (save: SaveV1, key: string) =>
  qs(save).unlocks.includes(key) || (key === "flag:salMovedIn" && save.salMovedIn);
export function isBuilt(save: SaveV1, facility: string) {
  return save.base.items.some((i) => i.def === facility);
}

// ---------------------------------------------------------------- who has moved in (PROGRESSION.md)
export type { Mover } from "./arrivals";
export const arrived = (save: SaveV1, id: NpcId) =>
  id === "barney" || id === "keeper" || qs(save).unlocks.includes(`npc:${id}`);
/** is an arrival rule met on this save (core/arrivals.ts) */
function ruleMet(save: SaveV1, rule: ArrivalRule) {
  const s = qs(save);
  if (rule.t === "extracts") return save.stats.extracts >= rule.n;
  if (rule.t === "tutorialOver") return s.tutorial === "done" || s.tutorial === "skipped";
  return s.done.includes(rule.id);
}
/** grant every arrival whose rule is met (saved in unlocks); returns the new ones */
export function grantArrivals(save: SaveV1): Mover[] {
  const s = qs(save),
    out: Mover[] = [];
  for (const a of ARRIVALS) {
    const key = `npc:${a.id}`;
    if (s.unlocks.includes(key) || !ruleMet(save, a.rule)) continue;
    s.unlocks.push(key);
    out.push(a.id);
  }
  return out;
}
/** the next arrival scene still to play (each plays once: quests.seen "arrive:<id>") */
export function arrivalPending(save: SaveV1): Mover | null {
  const seen = qs(save).seen;
  return MOVERS.find((id) => arrived(save, id) && !seen.includes(`arrive:${id}`)) ?? null;
}
export function markArrived(save: SaveV1, id: Mover) {
  const s = qs(save);
  if (!s.seen.includes(`arrive:${id}`)) s.seen.push(`arrive:${id}`);
}
/** the Radio Operator is in once he's moved in (Sal's "Office Supplies" brings him) */
export const radioIn = (save: SaveV1) => arrived(save, "radio");

/** one task's progress. items = what a fetch task counts (default: what you own at home) */
export function taskProgress(
  save: SaveV1,
  q: QuestDef,
  i: number,
  items: readonly string[] = homeItems(save),
): { have: number; need: number; ok: boolean } {
  const t = q.tasks[i],
    n = need(t),
    s = qs(save);
  let have: number;
  if (s.done.includes(q.id)) have = n;
  else if (t.t === "fetch") have = countItems(items, t.item);
  else if (t.t === "build") have = isBuilt(save, t.facility) ? 1 : 0;
  else if (t.t === "note")
    have = s.notes.includes(t.note) ? 1 : 0; // a note read before the job still counts: notes are found once
  else have = s.progress[taskKey(q.id, i)] ?? 0;
  have = Math.min(have, n);
  return { have, need: n, ok: have >= n };
}
export function giverPresent(save: SaveV1, giver: NpcId) {
  return arrived(save, giver);
}
/** Duckov MeetsPrerequisit: every required quest finished (and the giver is around to offer it) */
export function meetsPrereqs(save: SaveV1, q: QuestDef) {
  const s = qs(save);
  if (q.giver === "sal" && s.tutorial === "on") return false; // Barney hands you to Sal when he's done with you
  if (q.tutorial && s.tutorial !== "on") return false; // his steps only run while the tutorial does
  if (q.afterTutorial && s.tutorial === "on") return false; // Barney's own jobs wait until his lessons are over
  return q.requires.every((r) => s.done.includes(r)) && giverPresent(save, q.giver);
}
export function questStatus(save: SaveV1, id: string, items?: readonly string[]): QuestStatus {
  const q = questOf(id),
    s = qs(save);
  if (!q) return "locked";
  if (s.done.includes(id)) return "done";
  if (s.active.includes(id)) return q.tasks.every((_, i) => taskProgress(save, q, i, items).ok) ? "ready" : "active";
  return meetsPrereqs(save, q) ? "available" : "locked";
}
/** at most this many side jobs on offer from one giver at a time (DUCKOV_YOUTUBE_PAIN.md: early quest overload, 10 of
 *  20 videos; the story bible's two parallel threads per giver). The critical path is never held back */
export const OFFERS_PER_GIVER = 2;
/** the giver's jobs in the order to show them: ready first, then active, then the ones on offer (the critical path,
 *  and two side jobs at most) */
export function jobsOf(save: SaveV1, giver: NpcId, items?: readonly string[]) {
  let offers = 0;
  const shown = (j: { q: QuestDef; st: QuestStatus }) => {
    if (j.st === "locked") return false;
    if (j.st !== "available" || j.q.main) return true;
    return offers++ < OFFERS_PER_GIVER;
  };
  return QUESTS.filter((q) => q.giver === giver)
    .map((q) => ({ q, st: questStatus(save, q.id, items) }))
    .filter(shown);
}
/** take a job (Duckov: the quest giver's accept). Tracks it only if nothing you're still on is tracked: a job you
 *  pinned keeps its pin, and "Track it" is the separate choice (the audit's G6) */
export function accept(save: SaveV1, id: string): boolean {
  const s = qs(save),
    q = questOf(id);
  if (questStatus(save, id) !== "available") return false;
  if (q && !q.tutorial && !jobsOf(save, q.giver).some((j) => j.q.id === id)) return false; // not on offer yet
  s.active.push(id);
  const pinned = s.tracked !== null && s.tracked !== id && s.active.includes(s.tracked);
  if (!pinned) s.tracked = id;
  return true;
}
export function track(save: SaveV1, id: string | null) {
  const s = qs(save);
  if (id === null || s.active.includes(id)) { s.tracked = id;s.tracking=id===null?"auto":"manual"; }
}
export const trackedQuest = (save: SaveV1) => {
  const s = qs(save),
    id = s.tracked && s.active.includes(s.tracked) ? s.tracked
      : s.active.find((id) => questOf(id)?.main) ?? s.active[0];
  return id ? (questOf(id) ?? null) : null;
};
/** the item types active fetch tasks still want (loot weighting, quest item spawns) */
export function wantedItems(save: SaveV1, items?: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of qs(save).active) {
    const q = questOf(id)!;
    q.tasks.forEach((t, i) => {
      if (t.t === "fetch" && !taskProgress(save, q, i, items).ok) out.add(t.item);
    });
  }
  return [...out];
}
/** does any active job still need this note read */
export const wantsNote = (save: SaveV1, note: string) =>
  qs(save).active.some((id) =>
    questOf(id)!.tasks.some((t, i) => t.t === "note" && t.note === note && !taskProgress(save, questOf(id)!, i).ok),
  );

// ---------------------------------------------------------------- events (raid and home)
/** a knockout. kind = the enemy's kind; fauna = the animal (boar, croc); faction = an armed enemy's (wild, hired);
 *  area = the map area it went down in. by = the local player landed it, with this weapon (a gun id or "briefcase",
 *  and the gun's class) and with or without a headshot (story/raid.ts sends each KO once without `by`, and once more
 *  with it when it was yours) */
export type KoEvent = {
  t: "ko";
  kind: string;
  boss: boolean;
  fauna?: string;
  faction?: string;
  area?: string;
  by?: { weapon: string; cls?: string; head: boolean };
};
export type QuestEvent =
  | KoEvent
  | { t: "visit"; area: string }
  | { t: "note"; note: string }
  | { t: "extract"; dest: string; raid: string; via?: string }
  | { t: "act"; act: string };
type KoTask = Extract<TaskDef, { t: "ko" }>;
/** does this KO's enemy fit the task's kind (quest-types.ts KoKind) */
function koKind(t: KoTask, ev: KoEvent) {
  if (ev.fauna) return t.kind === "fauna" || t.kind === ev.fauna;
  if (t.kind === "any") return true;
  if (t.kind === "boss" || ev.boss) return t.kind === "boss" && ev.boss;
  if (t.kind === "gunner") return !!ev.faction;
  if (t.kind === "hired") return ev.faction === "hired";
  return t.kind === ev.kind;
}
/** a task with a weapon or headshot condition counts only your own KOs, and the others only the scan's: one KO
 *  never counts twice */
const wantsYours = (t: TaskDef) => t.t === "ko" && (!!t.weapon || !!t.headshot);
function koHit(t: KoTask, ev: KoEvent) {
  if (wantsYours(t) !== !!ev.by || !koKind(t, ev)) return false;
  if (t.area && t.area !== ev.area) return false;
  const by = ev.by;
  if (!by) return true;
  if (t.weapon && t.weapon !== by.weapon && t.weapon !== by.cls) return false;
  return !t.headshot || (t.headshot === "required") === by.head;
}
/** a task that moved: what to tell the player (U01 notice) */
export type QuestNotice = { quest: string; title: string; text: string; have: number; need: number; ready: boolean };
/** credit an event to every active job that wants it (Duckov: tasks listen only while their quest is active). Returns
 *  the notices for the tasks that moved. Notes are remembered as read even with no job asking. */
export function questEvent(save: SaveV1, ev: QuestEvent): QuestNotice[] {
  const s = qs(save),
    out: QuestNotice[] = [];
  if (ev.t === "note" && !s.notes.includes(ev.note)) s.notes.push(ev.note);
  if (ev.t === "extract") {
    if (s.counted.includes(ev.raid)) return out;
    s.counted = [...s.counted, ev.raid].slice(-40);
  }
  for (const id of s.active) {
    const q = questOf(id)!;
    q.tasks.forEach((t, i) => {
      const k = taskKey(id, i),
        before = taskProgress(save, q, i);
      if (before.ok) return;
      const hit =
        (ev.t === "ko" && t.t === "ko" && koHit(t, ev)) ||
        (ev.t === "act" && t.t === "act" && t.act === ev.act) ||
        (ev.t === "visit" && t.t === "visit" && t.area === ev.area) ||
        (ev.t === "note" && t.t === "note" && t.note === ev.note) ||
        (ev.t === "extract" && t.t === "extract" && (!t.dest || t.dest === ev.dest) && (!t.via || t.via === ev.via));
      if (!hit) return;
      s.progress[k] = Math.min(need(t), (s.progress[k] ?? 0) + 1);
      const now = taskProgress(save, q, i);
      out.push({
        quest: id,
        title: q.title,
        text: t.text,
        have: now.have,
        need: now.need,
        ready: questStatus(save, id) === "ready",
      });
    });
  }
  return out;
}
const REWARD_NAMES: Record<string, string> = {
  cove_flare: "Cove Signal Flare",
  firstaid: "Jungle First-Aid Kit",
  keeper_carving: "Keeper Seed Carving",
  plank: "Planks",
  printing_plate: "Printing Plate (for the Coupon Press)",
  sunset_mango: "Sunset Mangoes",
};
/** the job's rewards in plain words (dialogue, quest log) */
export function rewardText(r: RewardDef): string {
  if (r.t === "money") return `🍌 ${r.n}`;
  if (r.t === "item") return `${r.n > 1 ? `${r.n} × ` : ""}${REWARD_NAMES[r.item] ?? r.item}`;
  return r.text;
}

// ---------------------------------------------------------------- Uncle Barney's tutorial (story/tutorial.ts runs it)
export const TUTORIAL = QUESTS.filter((q) => q.tutorial);
/** the step running now (null when the tutorial isn't) */
export function tutorialStep(save: SaveV1): QuestDef | null {
  const s = qs(save);
  if (s.tutorial !== "on") return null;
  return TUTORIAL.find((q) => s.active.includes(q.id)) ?? null;
}
/** start it (a new player arriving): the first step is taken and tracked */
export function startTutorial(save: SaveV1) {
  const s = qs(save);
  if (s.tutorial !== "new") return false;
  s.tutorial = "on";
  accept(save, TUTORIAL[0].id);
  return true;
}
/** the next step after a paid one (Duckov: the guide's next quest becomes available; ours is taken for you). When the
 *  last is done the tutorial is done and Sal's first job is tracked as the next thing to do */
export function advanceTutorial(save: SaveV1) {
  const s = qs(save);
  if (s.tutorial !== "on") return null;
  const next = TUTORIAL.find((q) => !s.done.includes(q.id));
  if (!next) {
    s.tutorial = "done";
    s.tracked = s.active[0] ?? null;
    grantArrivals(save); // Barney's chain is over: Sal moves in (core/arrivals.ts)
    return null;
  }
  if (!s.active.includes(next.id)) accept(save, next.id);
  return next;
}
/** skip it (the settings menu): the steps not yet done are dropped unpaid; Barney's ledger is yours anyway */
export function skipTutorial(save: SaveV1) {
  const s = qs(save);
  if (s.tutorial !== "on" && s.tutorial !== "new") return false;
  s.active = s.active.filter((id) => !questOf(id)?.tutorial);
  s.tutorial = "skipped";
  if (!s.unlocks.includes("codex:barney")) s.unlocks.push("codex:barney");
  if (s.tracked && !s.active.includes(s.tracked)) s.tracked = s.active[0] ?? null;
  grantArrivals(save); // skipped is over too: Sal moves in
  return true;
}
/** the tutorial's first raid runs safer (story/tutorial.ts thins the monkeys near the spawn; G.tutorialRaid is the flag
 *  the AI can read to keep them unarmed) */
/** the steps that happen in the vault, not in a raid */
const VAULT_STEPS = ["barney_legs", "barney_window", "barney_sell", "barney_bench"];
export const tutorialRaid = (save: SaveV1) =>
  qs(save).tutorial === "on" && !!tutorialStep(save) && !VAULT_STEPS.includes(tutorialStep(save)!.id);
