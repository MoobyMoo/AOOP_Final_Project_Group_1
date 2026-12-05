// The NPC dialogue, the job rows and the tracker line. Pure HTML from the save; the vault (story/vault.ts) and the raid
// (story/raid.ts) show them and handle the clicks; story/typewriter.ts animates the lines; story/joblog.ts is the job
// log.
//   dialogue  UI v6 (mockup scene "Dialogue", Duckov's DoSubtitle): the giver's lines in a subtitle box at the bottom
//             centre, paged and typed (every line kept: the audit's G2), your replies as pills under it; on the right
//             ONE job card (ready, else the one you're on, else the recommended offer) with its current task first, the
//             giver's other jobs one click below (G10), and the NPC's extras (Sal's book and shop, the Keeper's trades)
//   tracker   one line for the HUD from story/guidance.ts: the one thing to do, in the game's voice. Never "Next:"
import type { SaveV1 } from "../contracts";
import {
  TUTORIAL_RECOVERY,
  jobsOf,
  qs,
  rewardText,
  taskProgress,
  trackedQuest,
  type NpcId,
  type QuestDef,
  type QuestStatus,
} from "../core/quests";
import { noteOf } from "../loot/storyitems";
import { countItems } from "../loot/stacks";
import { NPCS, greetLine } from "./npcs";
import { portrait } from "./portrait";
import { guide, planNote, questGuide, recommendedOffer, type GuideCtx, type Guidance } from "./guidance";
import { taskTags } from "./quest-tags";
import { paginate } from "./typewriter";
import { legacyCap, padButton } from "../ui/glyphs";
import "./talk6.css";
import { mainStory } from "../core/main-story";

export const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** the side card's strip, by the job's state */
const STRIP: Record<QuestStatus, string> = {
  locked: "Job",
  available: "New job",
  active: "Your job",
  ready: "Job done",
  done: "Done",
};
/** a task's key as a glyph from the live bindings (ui/glyphs.ts) */
const kbd = (key: string | undefined, ctx: "raid" | "vault" = "vault") => (key ? ` ${legacyCap(key, ctx)}` : "");
/** the tracker keeps a plain label: the raid swaps it for a cap per frame key (story/raid.ts updateTracker) */
const rawKbd = (key: string | undefined) => (key ? ` <kbd>${esc(key)}</kbd>` : "");

// ---------------------------------------------------------------- the dialogue card (story/typewriter.ts reveals it)
/** a giver's lines as a paged card: one page shows, the rest wait their click. key = what the lines are (a re-render
 *  of the same lines keeps its place instead of retyping) */
export function linesHtml(id: NpcId, lines: readonly string[], o: { you?: string; key?: string } = {}) {
  const pages = paginate(lines);
  const pageHtml = pages
    .map((text, i) => {
      const hidden = i ? " hidden" : "";
      return (
        `<p class="npc3-page" data-text="${esc(text)}"${hidden}><span class="tw-on">${esc(text)}</span>` +
        `<span class="tw-rest"></span></p>`
      );
    })
    .join("");
  const you = o.you ? `<p class="npc3-you">${esc(o.you)}</p>` : "";
  const many = pages.length > 1;
  const foot = many
    ? `<span class="npc3-foot"><span class="npc3-more">1/${pages.length} ▸</span>` +
      // how to go on (the keyboard contract): a click or Enter on a keyboard, A on a pad
      `<span class="npc3-next"><span class="kbonly">Click / Enter</span>${padButton(0)}</span>` +
      `<button type="button" class="ghost npc3-skip">Skip</button></span>`
    : "";
  const key = esc(o.key ?? pages.join("|").slice(0, 80));
  return (
    `<div class="npc3-lines" data-voice="${NPCS[id].voice}" data-key="${key}" data-pages="${pages.length}" ` +
    `data-state="${many ? "done" : "end"}" tabindex="0">${you}${pageHtml}${foot}</div>`
  );
}

// ---------------------------------------------------------------- job rows
/** a job's task rows, done ones dimmed. items = what fetch tasks count (home: the stash; raid jobs: the pack) */
export function tasksHtml(save: SaveV1, q: QuestDef, items?: readonly string[], pack: readonly string[] = []) {
  const rows = q.tasks.map((t, i) => {
    const p = taskProgress(save, q, i, items);
    const carried = t.t === "fetch" && q.turnIn === "home" && !p.ok ? countItems(pack, t.item) : 0;
    const where = "where" in t && t.where && !p.ok ? `<small>${esc(t.where)}</small>` : "";
    const inPack = carried ? ` <em>+${carried} in your pack</em>` : "";
    const num = p.need > 1 || t.t === "fetch" ? `${p.have}/${p.need}` : "";
    return (
      `<li class="${p.ok ? "ok" : ""}"><i>${p.ok ? "✔" : "◇"}</i>` +
      `<span>${esc(t.text)}${kbd(t.key)}${inPack}${tagsHtml(taskTags(t))}${where}</span><b class="num">${num}</b></li>`
    );
  });
  return `<ul class="q3-tasks">${rows.join("")}</ul>`;
}
/** the reward as one line: the bananas big, the rest after them */
function rewardHtml(q: QuestDef) {
  const all = q.rewards.map(rewardText),
    money = all.find((r) => r.startsWith("🍌")),
    rest = all.filter((r) => r !== money);
  const perks = rest.length > 2 ? `${rest.slice(0, 2).join(", ")}, +${rest.length - 2} more` : rest.join(", ");
  return `<div class="rwd">${
    money
      ? `<span class="bunch" aria-hidden="true">🍌</span><b class="num">` + `${esc(money.replace("🍌", "").trim())}</b>`
      : ""
  }<span>${esc(perks)}</span></div>`;
}
/** the one current-task line for a job: the same words the tracker uses when it's tracked */
function nowHtml(g: Guidance) {
  const count = g.count ? `${g.count.have}/${g.count.need}` : "";
  const carried = g.carried ? ` <em>+${g.carried} in pack</em>` : "";
  const where = g.where ? `<span class="where">${esc(g.where)}</span>` : "";
  return (
    `<div class="obj"><i></i><b>${esc(g.action)}${kbd(g.key)}${carried}</b><span class="cnt num">${count}</span>` +
    `${tagsHtml(g.tags)}${where}</div>`
  );
}
/** the current task of one job: a tutorial step asks the tutorial (it may be the ride back), any other job its own
 *  state */
const cueFor = (save: SaveV1, q: QuestDef, ctx: GuideCtx): Guidance =>
  q.tutorial ? guide(save, ctx) : questGuide(save, q, ctx);

// ---------------------------------------------------------------- the dialogue
type DialogueOpts = {
  lines?: string[];
  you?: string;
  extra?: string;
  items?: readonly string[];
  pack?: readonly string[];
  /** your replies, as pill buttons under the subtitle */
  foot?: string;
  ctx?: GuideCtx;
};
/** the lines an NPC opens with, when nothing overrides them */
function openingLines(id: NpcId, save: SaveV1, jobs: { q: QuestDef; st: QuestStatus }[], ctx: GuideCtx) {
  if (id === "barney" && guide(save, ctx).purpose === "recover:tutorial-raid") return TUTORIAL_RECOVERY;
  const ready = jobs.find((j) => j.st === "ready");
  if (ready) return ["That's the stuff. Hand it over."];
  const offer = leadOffer(save, jobs);
  if (offer) return offer.q.offer;
  const on = jobs.find((j) => j.st === "active");
  return on ? [on.q.progress] : [greetLine(id, save)];
}
/** the offer this giver leads with: the save's recommended job if it's theirs, else their newest */
function leadOffer(save: SaveV1, jobs: { q: QuestDef; st: QuestStatus }[]) {
  const offers = jobs.filter((j) => j.st === "available");
  const rec = recommendedOffer(save);
  return offers.find((j) => j.q.id === rec?.id) ?? offers.find((j) => j.q.main) ?? offers.at(-1);
}
/** a job on the side card: its title, the task (all of them on an offer, else the current one), the reward, and the one
 *  thing to do with it */
/** a job's one primary action (take it, hand it in), or "" */
function primaryOf(q: QuestDef, st: QuestStatus) {
  if (st === "available") return `<button class="v6-btn pri" data-a="q:accept:${q.id}">Take the job</button>`;
  if (st === "ready") return `<button class="v6-btn pri" data-a="q:turnin:${q.id}">Hand it in</button>`;
  return "";
}
/** pinned = the lead card, whose primary sits pinned under the scrolling side panel (dialogueHtml) */
function jobCard(save: SaveV1, q: QuestDef, st: QuestStatus, o: DialogueOpts, ctx: GuideCtx, pinned = false) {
  const tracked = qs(save).tracked === q.id;
  const action =
    primaryOf(q, st) && !pinned
      ? primaryOf(q, st)
      : primaryOf(q, st) || tracked
        ? ""
        : `<button class="v6-btn" data-a="q:track:${q.id}">Track it</button>`;
  const body = st === "available" ? tasksHtml(save, q, o.items, o.pack) : nowHtml(cueFor(save, q, ctx));
  const tag = tracked && st === "active" ? `<small>Tracked</small>` : "";
  return (
    `<div class="q3-job ${st}"><div class="v6-strip">${STRIP[st]}${tag}</div><div class="jh"><b>${esc(q.title)}</b>` +
    `</div><div class="gp">${body}${rewardHtml(q)}</div>${action ? `<div class="btnrow">${action}</div>` : ""}</div>`
  );
}
/** the dialogue: the subtitle at the bottom, the side card on the right. lines = override (a turn-in's thanks); extra =
 *  NPC-specific rows under the jobs; foot = your replies */
export function dialogueHtml(id: NpcId, save: SaveV1, o: DialogueOpts = {}) {
  const ctx = o.ctx ?? { scene: id === "keeper" ? "raid" : "home", pack: o.pack ?? [], sellable: 1 };
  const npc = NPCS[id];
  const jobs = jobsOf(save, id, o.items);
  const lines = o.lines ?? openingLines(id, save, jobs, ctx);
  const ready = jobs.find((j) => j.st === "ready");
  const on = jobs.find((j) => j.st === "active" && j.q.id === qs(save).tracked) ?? jobs.find((j) => j.st === "active");
  const lead = ready ?? on ?? leadOffer(save, jobs);
  const rest = jobs.filter((j) => j !== lead);
  const img = portrait(id);
  const face = img ? `<img src="${img}" alt="">` : `<b>${esc(npc.name[0])}</b>`;
  const more = rest.length
    ? `<details class="more q3-more"><summary>More work <span class="num">${rest.length}</span></summary>` +
      `${rest.map((j) => jobCard(save, j.q, j.st, o, ctx)).join("")}</details>`
    : "";
  // One thing on screen at a time, as Duckov talks (research/ux/AFFORDANCE_AUDIT.md 6.3; Moo, 2026-11-28: "how duckov
  // does ... dialogue ... still seems a lot better than us"): the lines first, alone in the box; then the job on offer
  // as one card with its buttons pinned under it; then, if this giver has more (a shop, a stash, other work), their
  // counter. The stage is the lines' state (story/typewriter.ts sets data-talk); story/talk-stage.css shows one of the
  // three. Before this the card, the shop and the lines were all up from the first frame.
  const act = lead ? primaryOf(lead.q, lead.st) : "";
  const offer = lead && act ? lead : null;
  const who = `<div class="who"><span class="npc3-face">${face}</span><b>${esc(npc.name)}</b></div>`;
  const replies = o.foot ? `<div class="replies">${o.foot}</div>` : "";
  const later = `<button type="button" class="v6-btn" data-talk-later="${offer?.q.id ?? ""}">Not now</button>`;
  const offerHtml = offer
    ? `<div class="talk-offer"><div class="v6-panel talk-side talk-card">${who}${jobCard(save, offer.q, offer.st, o, ctx, true)}` +
      `</div><div class="talk-act">${replies}${later}${act}</div></div>`
    : "";
  const status = lead && !offer ? jobCard(save, lead.q, lead.st, o, ctx, true) : "";
  const counter = more || o.extra;
  const side = counter
    ? `<div class="talk-col"><div class="v6-panel talk-side">${who}<!--hello-->${offer ? "" : replies}${status}${more}` +
      `${o.extra ? `<div class="xtra">${o.extra}</div>` : ""}</div></div>`
    : "";
  const put = offer && laterFor === offer.q.id;
  // Nothing new to say (a greeting, "how's the job going") and a counter to show: the counter is up at once, the
  // line a quote on it. Duckov has no talk at all then (its Trade prompt opens the shop); a pitch, a thanks or a
  // story beat is what holds the stage.
  const plain = !o.lines && !offer && !!side;
  const hello = plain ? `<p class="talk-hello">${esc(lines.join(" "))}</p>` : "";
  return (
    `<div class="ui-ref talk6" data-talk="${plain ? "end" : "lines"}" data-plain="${plain ? 1 : 0}" ` +
    `data-offer="${offer && !put ? 1 : 0}" data-side="${side ? 1 : 0}">` +
    `<div class="talk-sub"><div class="who">${esc(npc.name)}</div>${linesHtml(id, lines, { you: o.you })}` +
    `${offer || side ? "" : replies}${status && !side ? `<div class="talk-now">${status}</div>` : ""}</div>` +
    `${offerHtml}${side.replace("<!--hello-->", hello)}</div>`
  );
}
/** the offer the player put off with "Not now" in this conversation: it stays put off through a redraw (a purchase at
 *  the counter redraws the panel) and comes back the next time they walk up */
let laterFor: string | null = null;
export function putOffOffer(id: string | null) {
  laterFor = id;
}

/** what Dial said on the radio in this session's raids, newest first: radio story is deferred, never deleted (G12) */
const radioLog: string[] = [];
const RADIO_KEEP = 12;
/** the radio log for the Notes page (story/joblog.ts) */
export const radioLines = (): readonly string[] => radioLog;
export function logRadio(line: string) {
  if (radioLog[0] === line) return;
  radioLog.unshift(line);
  radioLog.length = Math.min(radioLog.length, RADIO_KEEP);
}

// ---------------------------------------------------------------- the tracker line
/** the tracker: one line from story/guidance.ts, with its keycap, count and place */
export function trackerHtml(save: SaveV1, ctx: GuideCtx) {
  const g = guide(save, ctx);
  const story = mainStory(save), tracked = trackedQuest(save);
  const category = story.quest && tracked?.id === story.quest.id ? `Main Story · Chapter ${story.chapter + 1}/4`
    : tracked ? (tracked.main || tracked.tutorial ? "Main Story" : "Side Job") : "Exploration";
  const resume = story.quest && qs(save).active.includes(story.quest.id) && tracked?.id !== story.quest.id
    ? `<button class="v6-btn" data-a="q:track:${story.quest.id}">Track Main Story</button>` : "";
  const map = ctx.scene === "raid" && g.area && /^(quest|ready):/.test(g.purpose)
    ? `<button class="v6-btn" data-a="q:map:${esc(g.purpose.split(":")[1])}">Show on map</button>`
    : ctx.scene === "raid" && tracked?.main && g.target === "exit" && /^(quest|ready):/.test(g.purpose)
      ? `<button class="v6-btn" data-a="q:exit:${esc(g.purpose.split(":")[1])}">Show available extraction</button>` : "";
  const count = g.count ? ` <b class="num">${g.count.have}/${g.count.need}</b>` : "";
  const carried = g.carried ? ` <em>+${g.carried} in pack</em>` : "";
  const where = g.where ? `<small class="q3-where">${esc(g.where)}</small>` : "";
  const tags = tagsHtml(g.tags);
  const note = g.purpose.startsWith("plan:") ? "" : planNote(save);
  const plan = note ? `<small class="q3-plan">🔧 ${esc(note)}</small>` : "";
  return (
    `<span class="q3-dia">◆</span><span class="q3-t" data-purpose="${esc(g.purpose)}" data-target="${esc(g.target)}">` +
      `<small class="q3-category">${category}</small><b>${esc(g.title)}</b><span>${esc(g.action)}${rawKbd(g.key)}${count}${carried}</span>${tags}${where}${plan}${map}${resume}</span>`
  );
}
/** a task's conditions as pills beside its line (story/quest-tags.ts): the tracker and the job log */
export function tagsHtml(tags: Guidance["tags"]) {
  if (!tags?.length) return "";
  return `<small class="q3-tags">${tags.map((t) => `<i class="q3-tag ${t.k}">${esc(t.text)}</i>`).join("")}</small>`;
}

/** a note's full text for the item tag (read in the loot or Tab screen), one paragraph per chunk */
export function noteTagHtml(type: string) {
  const n = noteOf(type);
  if (!n) return "";
  const paper = paginate([n.text])
    .map((t) => `<p>${esc(t)}</p>`)
    .join("");
  return `<div class="q3-paper"><h4>${esc(n.title)}</h4>${paper}<small>Found: ${esc(n.where)}</small></div>`;
}
