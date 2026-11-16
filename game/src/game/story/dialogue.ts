// The dialogue panel, the job log and the tracker line (UI v3 "Corner office": the same pinstripe .panel plates as
// every station). Pure HTML from the save; the vault (story/vault.ts) and the raid (story/raid.ts) show them and
// handle the clicks; story/typewriter.ts animates the dialogue card.
//   dialogue  portrait, name and role, the giver's lines as a paged card (every line kept: the audit's G2), then ONE
//             job card (ready, else the one you're on, else the recommended offer) with its current task first; the
//             giver's other jobs sit one click below in "More work" (G10). NPC extras (Sal's shop, the Fence's counter,
//             the Keeper's trades) go underneath.
//   quest log every job you're on (the tracked one first) and every job you've finished. Each leads with the action,
//             its count, where, the reward and where to hand it in; the giver's lines ("the story so far") are one
//             click below with a Replay, for finished jobs too (G14; Moo: the story goes with the quests)
//   tracker   one line for the HUD from story/guidance.ts: the one thing to do, in the game's voice. Never "Next:"
import type { SaveV1 } from "../contracts";
import {
  QUESTS, TUTORIAL_RECOVERY, unlocked, jobsOf, qs, questOf, questStatus, rewardText, taskProgress, trackedQuest,
  type NpcId, type QuestDef, type QuestStatus,
} from "../core/quests";
import { NOTES, noteOf, BARNEY_LEDGER, CACHE_LABEL } from "../loot/storyitems";
import { itemType } from "../loot/instances";
import { NPCS, greetLine } from "./npcs";
import { portrait } from "./portrait";
import { GIVER, guide, planNote, questGuide, recommendedOffer, type GuideCtx, type Guidance } from "./guidance";
import { paginate } from "./typewriter";

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const STATUS: Record<QuestStatus, string> = {
  locked: "Locked", available: "On offer", active: "On it", ready: "Ready to hand in", done: "Done",
};
/** where each giver takes a hand-in */
const HAND_IN: Record<NpcId, string> = {
  sal: "Sal's desk, in the vault", fence: "the Fence's window, in the vault", radio: "Dial's radio desk, in the vault",
  keeper: "the Keeper's camp, from your pack", barney: "Barney's armchair, in the vault",
};
const kbd = (key: string | undefined) => (key ? ` <kbd>${esc(key)}</kbd>` : "");

// ---------------------------------------------------------------- the dialogue card (story/typewriter.ts reveals it)
/** a giver's lines as a paged card: one page shows, the rest wait their click. key = what the lines are (a re-render
 *  of the same lines keeps its place instead of retyping) */
export function linesHtml(id: NpcId, lines: readonly string[], o: { you?: string; key?: string } = {}) {
  const pages = paginate(lines);
  const pageHtml = pages.map((text, i) => {
    const hidden = i ? " hidden" : "";
    return `<p class="npc3-page" data-text="${esc(text)}"${hidden}><span class="tw-on">${esc(text)}</span>` +
      `<span class="tw-rest"></span></p>`;
  }).join("");
  const you = o.you ? `<p class="npc3-you">${esc(o.you)}</p>` : "";
  const many = pages.length > 1;
  const foot = many
    ? `<span class="npc3-foot"><span class="npc3-more">1/${pages.length} ▸</span>` +
      `<button type="button" class="ghost npc3-skip">Skip</button></span>`
    : "";
  const key = esc(o.key ?? pages.join("|").slice(0, 80));
  return `<div class="npc3-lines" data-voice="${NPCS[id].voice}" data-key="${key}" data-pages="${pages.length}" ` +
    `data-state="${many ? "done" : "end"}" tabindex="0">${you}${pageHtml}${foot}</div>`;
}

// ---------------------------------------------------------------- job rows
/** a job's task rows, done ones dimmed. items = what fetch tasks count (home: the stash; raid jobs: the pack) */
export function tasksHtml(save: SaveV1, q: QuestDef, items?: readonly string[], pack: readonly string[] = []) {
  const rows = q.tasks.map((t, i) => {
    const p = taskProgress(save, q, i, items);
    const carried = t.t === "fetch" && q.turnIn === "home" && !p.ok
      ? pack.filter((inst) => itemType(inst) === t.item).length
      : 0;
    const where = "where" in t && t.where && !p.ok ? `<small>${esc(t.where)}</small>` : "";
    const inPack = carried ? ` <em>+${carried} in your pack</em>` : "";
    const num = p.need > 1 || t.t === "fetch" ? `${p.have}/${p.need}` : "";
    return `<li class="${p.ok ? "ok" : ""}"><i>${p.ok ? "✔" : "◇"}</i>` +
      `<span>${esc(t.text)}${kbd(t.key)}${inPack}${where}</span><b class="num">${num}</b></li>`;
  });
  return `<ul class="q3-tasks">${rows.join("")}</ul>`;
}
const rewardsHtml = (q: QuestDef) =>
  `<p class="q3-reward"><span>Reward</span> ${q.rewards.map((r) => esc(rewardText(r))).join(" · ")}</p>`;
const handInHtml = (q: QuestDef) =>
  q.turnIn === "auto" ? "" : `<p class="q3-turnin"><span>Hand in</span> ${esc(HAND_IN[q.giver])}</p>`;

/** the one current-task line for a job: the same words the tracker uses when it's tracked */
function nowHtml(g: Guidance) {
  const count = g.count ? ` <b class="num">${g.count.have}/${g.count.need}</b>` : "";
  const carried = g.carried ? ` <em>+${g.carried} in your pack</em>` : "";
  const where = g.where ? `<small>${esc(g.where)}${g.area ? " · on your map" : ""}</small>` : "";
  return `<p class="q3-now"><i>◇</i><span>${esc(g.action)}${kbd(g.key)}${count}${carried}${where}</span></p>`;
}
/** the current task of one job, for its card and log entry: a tutorial step asks the tutorial (it may be the ride
 *  back), any other job its own state */
const cueFor = (save: SaveV1, q: QuestDef, ctx: GuideCtx): Guidance => (q.tutorial ? guide(save, ctx) : questGuide(save, q, ctx));

// ---------------------------------------------------------------- the dialogue panel
type DialogueOpts = {
  lines?: string[]; you?: string; extra?: string; items?: readonly string[]; pack?: readonly string[]; foot?: string;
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
function jobCard(save: SaveV1, q: QuestDef, st: QuestStatus, o: DialogueOpts, ctx: GuideCtx) {
  const tracked = qs(save).tracked === q.id;
  const action = st === "available"
    ? `<button data-a="q:accept:${q.id}">Take the job</button>`
    : st === "ready"
      ? `<button data-a="q:turnin:${q.id}">Hand it in</button>`
      : tracked ? `<em class="q3-trk">Tracked</em>` : `<button class="ghost" data-a="q:track:${q.id}">Track it</button>`;
  const body = st === "available" ? tasksHtml(save, q, o.items, o.pack) : nowHtml(cueFor(save, q, ctx));
  return `<div class="q3-job ${st}"><div class="q3-jh"><b>${esc(q.title)}</b><em>${STATUS[st]}</em></div>` +
    `${body}${rewardsHtml(q)}${handInHtml(q)}<div class="actions">${action}</div></div>`;
}
/** the dialogue panel. lines = override (a turn-in's thanks); extra = NPC-specific rows under the jobs */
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
    ? `<details class="q3-more"><summary>More work · ${rest.length}</summary>` +
      `${rest.map((j) => jobCard(save, j.q, j.st, o, ctx)).join("")}</details>`
    : "";
  return `<header><h2>${esc(npc.name)}</h2><small>${esc(npc.role)}</small></header>
    <div class="npc3"><span class="npc3-face">${face}</span>${linesHtml(id, lines, { you: o.you })}</div>
    ${lead ? jobCard(save, lead.q, lead.st, o, ctx) : ""}${more}${o.extra ?? ""}${o.foot ?? ""}`;
}

// ---------------------------------------------------------------- the job log
/** the giver's lines for a job so far: the pitch, and the thanks once it's done, replayable (no effect on the job) */
function storyHtml(q: QuestDef, done: boolean, open = false) {
  const lines = done ? [...q.offer, ...(q.almost ?? []), ...q.done] : q.offer;
  const who = q.giver === "keeper" ? "The Keeper" : GIVER[q.giver];
  const label = done ? `${who}'s story` : `${who}'s pitch`;
  return `<details class="q3-story"${open ? " open" : ""}><summary>${esc(label)} · the story so far</summary>` +
    `${linesHtml(q.giver, lines, { key: `story:${q.id}:${done ? "done" : "on"}` })}` +
    `<p class="q3-brief">${esc(q.brief)}</p>` +
    `<div class="actions"><button type="button" class="ghost npc3-replay">Replay</button></div></details>`;
}
/** the quest log: jobs (tracked first, then on, then done, each with its story) and the notes read */
export function questLogHtml(save: SaveV1, o: {
  items?: readonly string[]; pack?: readonly string[]; part?: "jobs" | "notes"; ctx?: GuideCtx;
} = {}) {
  const s = qs(save), tracked = trackedQuest(save);
  const ctx = o.ctx ?? { scene: o.pack ? "raid" : "home", pack: o.pack ?? [], sellable: 1 };
  const on = s.active.map((id) => questOf(id)!).sort((a, b) => Number(b.id === tracked?.id) - Number(a.id === tracked?.id));
  const done = s.done.map((id) => questOf(id)!).filter(Boolean);
  const job = (q: QuestDef) => {
    const st = questStatus(save, q.id, q.turnIn === "raid" ? ctx.pack : o.items);
    const isTracked = q.id === tracked?.id;
    const doneN = q.tasks.filter((_, i) => taskProgress(save, q, i, o.items).ok).length;
    const steps = q.tasks.length > 1
      ? `<details class="q3-steps"><summary>Every step · ${doneN} of ${q.tasks.length} done</summary>` +
        `${tasksHtml(save, q, o.items, o.pack)}</details>`
      : "";
    const track = isTracked ? "" : `<div class="actions"><button class="ghost" data-a="q:track:${q.id}">Track it</button></div>`;
    return `<div class="q3-job ${st}${isTracked ? " tracked" : ""}"><div class="q3-jh"><b>${esc(q.title)}</b>` +
      `<em>${isTracked ? "Tracked · " : ""}${STATUS[st]}</em></div>${nowHtml(cueFor(save, q, ctx))}` +
      `${rewardsHtml(q)}${handInHtml(q)}${storyHtml(q, false)}${steps}${track}</div>`;
  };
  const offered = QUESTS.filter((q) => questStatus(save, q.id, o.items) === "available");
  const givers = offered.map((q) => GIVER[q.giver]).filter((g, i, a) => a.indexOf(g) === i);
  const none = givers.length
    ? `<p class="q3-dim">No jobs on the go. Work on offer from ${esc(givers.join(", "))}.</p>`
    : `<p class="q3-dim">No jobs on the go, and nobody's asking. The island's yours.</p>`;
  const doneHtml = done.length
    ? `<h4>Done</h4><div class="q3-done">${done.map((q) => `<div class="q3-donejob"><b>✔ ${esc(q.title)}</b>` +
      `${storyHtml(q, true)}</div>`).join("")}</div>`
    : "";
  const jobsHtml = `${on.length ? on.map(job).join("") : none}${doneHtml}`;
  return `<div class="q3-log">${o.part === "notes" ? "" : jobsHtml}${o.part === "jobs" ? "" : notesHtml(save)}</div>`;
}
/** the Notes part: notes read, hiding places a note gave away, Barney's ledger, and what Dial said on the radio */
function notesHtml(save: SaveV1) {
  const s = qs(save);
  const notes = NOTES.filter((n) => s.notes.includes(n.id));
  const read = notes.length
    ? notes.map((n) => `<details class="q3-note"><summary>📜 ${esc(n.title)}</summary>${paperHtml(n.text)}</details>`).join("")
    : `<p class="q3-dim">Notes you read in a raid are kept here.</p>`;
  const head = `<h4>Notes <span class="q3-dim num">${notes.length} of ${NOTES.length}</span></h4>${read}`;
  // Uncle Barney's ledger (his last tutorial reward, or yours on a skip): island tips, a lore codex under the notes
  const tips = BARNEY_LEDGER.filter((t) => !t.unlock || unlocked(save, t.unlock))
    .map((t) => `<details class="q3-note ledger"><summary>✎ ${esc(t.title)}</summary><p>${esc(t.text)}</p></details>`);
  const ledger = unlocked(save, "codex:barney") ? `<h4>Barney's ledger <span class="q3-dim">island tips</span></h4>${tips.join("")}` : "";
  const caches = Object.keys(CACHE_LABEL).filter((id) => unlocked(save, `cache:${id}`))
    .map((id) => `<li>📍 ${esc(CACHE_LABEL[id])} <span class="q3-dim">(on your map)</span></li>`).join("");
  const radio = radioLog.length
    ? `<h4>On the radio <span class="q3-dim">this session</span></h4><ul class="q3-radio">` +
      `${radioLog.map((l) => `<li>📻 ${esc(l)}</li>`).join("")}</ul>`
    : "";
  return head + (caches ? `<h4>Hiding places</h4><ul class="q3-done">${caches}</ul>` : "") + ledger + radio;
}
/** a note's paper, one paragraph per chunk (the audit's rewrite 2: readable chunks, no line removed) */
function paperHtml(text: string) {
  return paginate([text]).map((t) => `<p>${esc(t)}</p>`).join("");
}
/** what Dial said on the radio in this session's raids, newest first: radio story is deferred, never deleted (G12) */
const radioLog: string[] = [];
const RADIO_KEEP = 12;
export function logRadio(line: string) {
  if (radioLog[0] === line) return;
  radioLog.unshift(line);
  radioLog.length = Math.min(radioLog.length, RADIO_KEEP);
}

// ---------------------------------------------------------------- the tracker line
/** the tracker: one line from story/guidance.ts, with its keycap, count and place */
export function trackerHtml(save: SaveV1, ctx: GuideCtx) {
  const g = guide(save, ctx);
  const count = g.count ? ` <b class="num">${g.count.have}/${g.count.need}</b>` : "";
  const carried = g.carried ? ` <em>+${g.carried} in pack</em>` : "";
  const where = g.where ? `<small class="q3-where">${esc(g.where)}</small>` : "";
  const note = g.purpose.startsWith("plan:") ? "" : planNote(save);
  const plan = note ? `<small class="q3-plan">🔧 ${esc(note)}</small>` : "";
  return `<span class="q3-dia">◆</span><span class="q3-t" data-purpose="${esc(g.purpose)}" data-target="${esc(g.target)}">` +
    `<b>${esc(g.title)}</b><span>${esc(g.action)}${kbd(g.key)}${count}${carried}</span>${where}${plan}</span>`;
}

/** a note's full text for the item tag (read in the loot or Tab screen), one paragraph per chunk */
export function noteTagHtml(type: string) {
  const n = noteOf(type); if (!n) return "";
  return `<div class="q3-paper"><h4>${esc(n.title)}</h4>${paperHtml(n.text)}<small>Found: ${esc(n.where)}</small></div>`;
}
