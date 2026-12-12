// The Jobs and Notes pages in UI v6 (mockup scene "Jobs"; Duckov's quest view: a list on the left, the picked entry on
// the right). One markup for the raid's menu pages (ui/menubar.ts openPage) and the vault's Tab (story/vault.ts
// openQuestLog), on the reference layer:
//   Jobs   left (x60, 480): every job you're on, the tracked one first, as its current action and its count; then Done.
//          Right (x580, 720): the picked job's title and giver, the current step with where it is (and Show on map in a
//          raid), the reward, then the giver's pitch and all steps one click below (G14: the story goes with the job).
//   Notes  left: notes read, Barney's ledger, hiding places, what Dial said; right: the picked entry's text.
// Rows are buttons with data-pick; a pick redraws through joblogHooks.refresh (the raid page or the vault panel).
import { movedLine } from "../home/storage-notice";
import { dailyChallenges } from "../core/daily-challenges";
import { storyChaptersHtml } from "./main-story-ui";
import { defOf } from "../home/facilities-place";
import type { SaveV1 } from "../contracts";
import {
  QUESTS,
  qs,
  questOf,
  questStatus,
  rewardText,
  taskProgress,
  trackedQuest,
  unlocked,
  type QuestDef,
} from "../core/quests";
import { NOTES, BARNEY_LEDGER, CACHE_LABEL } from "../loot/storyitems";
import { portrait } from "./portrait";
import { GIVER, guide, questGuide, type GuideCtx, type Guidance } from "./guidance";
import { esc, linesHtml, radioLines, tagsHtml, tasksHtml } from "./dialogue";
import { paginate } from "./typewriter";
import { legacyCap } from "../ui/glyphs";
import "./joblog6.css";
import { CLEARINGS } from "../world/layout";
import { objectiveIcon } from "../ui/objective-art";
import { iconHtml } from "../ui/itemicon";
import { supplySourcesHtml } from "./supply-sources";

/** the picked job and note, kept while the log is open across redraws */
let pickJob: string | null = null,
  pickNote: string | null = null;
let noteCategory = "all";
let noteQuery = "";
let jobQuery = "";
let readyOnly = false;
let completedOpen = false;
const matchesJob=(q:QuestDef)=>`${q.title} ${q.brief} ${giverName(q)} ${q.tasks.map(t=>t.text).join(" ")}`.toLocaleLowerCase("en").includes(jobQuery.trim().toLocaleLowerCase("en"));
/** redraw listeners registered by each page host (story/raid.ts: refreshPage; story/vault.ts: openQuestLog) */
const refreshers: (() => void)[] = [];
export function addJobLogRefresh(fn: () => void) {
  if (!refreshers.includes(fn)) refreshers.push(fn);
}
type LogOpts = { items?: readonly string[]; pack?: readonly string[]; ctx: GuideCtx };

const BUNCH = `<span class="bunch" aria-hidden="true">🍌</span>`;
const PIN =
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 1 7 7c0 5-7 13-7 ` +
  `13S5 14 5 9a7 7 0 0 1 7-7zm0 4.5A2.5 2.5 0 1 0 12 11.5 2.5 2.5 0 0 0 12 6.5z"/></svg>`;
const CHEV =
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" ` +
  `stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>`;
/** the current step of a job: a tutorial step asks the tutorial, any other job its own state */
const cueFor = (save: SaveV1, q: QuestDef, ctx: GuideCtx): Guidance =>
  q.tutorial ? guide(save, ctx) : questGuide(save, q, ctx);
const giverName = (q: QuestDef) => (q.giver === "keeper" ? "The Keeper" : GIVER[q.giver]);
const face = (q: QuestDef) => {
  const img = portrait(q.giver);
  return img ? `<img src="${img}" alt="">` : "";
};

// ---------------------------------------------------------------- Jobs
export function jobLogHtml(save: SaveV1, o: LogOpts) {
  const s = qs(save),
    tracked = trackedQuest(save);
  const on = s.active
    .map((id) => questOf(id)!)
    .filter(Boolean)
    .filter(matchesJob)
    .filter(q=>!readyOnly || questStatus(save,q.id,q.turnIn==="raid"?o.ctx.pack:o.items)==="ready")
    .sort((a, b) => Number(b.id === tracked?.id) - Number(a.id === tracked?.id));
  const done = (readyOnly ? [] : s.done)
    .map((id) => questOf(id)!)
    .filter(Boolean)
    .filter(matchesJob)
    .reverse();
  if (!pickJob || ![...on, ...done].some((q) => q.id === pickJob)) pickJob = on[0]?.id ?? done[0]?.id ?? null;
  const row = (q: QuestDef, isDone: boolean) => {
    const g = isDone ? null : cueFor(save, q, o.ctx);
    const ready = !isDone && questStatus(save, q.id, q.turnIn === "raid" ? o.ctx.pack : o.items) === "ready";
    const readyText = q.turnIn === "auto" ? "Objective complete" : q.turnIn === "raid" ? "Ready for field hand-in" : "Ready to deliver";
    const head = g ? g.action : q.title;
    const sub = isDone
      ? giverName(q)
      : `${q.id === tracked?.id ? `<span class="tr">Tracked</span> · ` : ""}` +
        `${ready ? `<span class="jready">${readyText}</span> · ` : ""}${esc(q.title)}`;
    const right = !isDone && g?.count ? `${g.count.have}/${g.count.need}` : ""; // the Done strip says it once
    return (
      `<button class="jrow${q.id === pickJob ? " on" : ""}" data-pick="q:${q.id}"><b>${esc(head)}</b>` +
      `<span class="c2 num">${right}</span><span class="sub">${isDone ? esc(sub) : sub}</span></button>`
    );
  };
  const offered = QUESTS.filter((q) => questStatus(save, q.id, o.items) === "available");
  const givers = [...new Set(offered.map(giverName))];
  const none = on.length
    ? ""
    : `<p class="jdim">${readyOnly ? "No accepted jobs are ready to deliver." : givers.length ? `Work on offer: ${esc(givers.join(", "))}` : "No work on offer"}</p>`;
  const list =
    `<div class="v6-panel jl"><div class="v6-strip">Jobs<small class="num">${on.length} active</small></div>` +
    `<form class="j-search" data-job-search-form><label>Find a job<input type="search" data-job-query maxlength="80" value="${esc(jobQuery)}" placeholder="Title, giver or objective"></label><button class="jpill" type="submit">Find</button><button class="jpill" type="button" data-job-clear>Clear</button></form><button type="button" class="jpill" data-job-ready aria-pressed="${readyOnly}">✓ Ready to deliver only</button>` +
    `<div class="jscroll">${storyChaptersHtml(save)}` +
    (jobQuery&&!on.length&&!done.length?'<p class="jdim">No accepted or completed jobs match this search.</p>':"") +
    `<div class="v6-strip grp">Main Story</div>${on.filter((q) => q.main || q.tutorial).map((q) => row(q, false)).join("")}` +
    `<div class="v6-strip grp">Side Jobs</div>${on.filter((q) => !q.main && !q.tutorial).map((q) => row(q, false)).join("")}${none}` +
    `<details class="story-chapters"><summary>Daily Challenges</summary>${dailyChallenges(save).map((goal) =>
      `<p><b>${esc(goal.name)}</b> · ${goal.progress}/${goal.target}${goal.claimed ? " · Claimed" : ""}` +
      `<br>${esc(goal.text)}<br>Reward: 🍌 ${goal.reward}. Claim from Daily challenges at the vault.</p>`).join("")}</details>` +
    `${done.length ? `<details class="story-chapters" data-completed-jobs ${completedOpen||done.some(q=>q.id===pickJob)?"open":""}><summary>Completed jobs · ${done.length}</summary>${done.map((q) => row(q, true)).join("")}</details>` : ""}</div></div>`;
  const picked = pickJob ? questOf(pickJob) : null;
  return `<div class="jlog6" data-part="jobs">${list}${picked ? jobDetail(save, picked, o) : ""}</div>`;
}
function jobDetail(save: SaveV1, q: QuestDef, o: LogOpts) {
  const st = questStatus(save, q.id, q.turnIn === "raid" ? o.ctx.pack : o.items),
    isDone = st === "done";
  const tracked = trackedQuest(save)?.id === q.id;
  const track = !isDone && !tracked ? `<button class="jpill" data-a="q:track:${q.id}">Track</button>` : "";
  const kind = q.main ? "main story" : "side job";
  const head =
    `<div class="ttl"><b>${esc(q.title)}</b><span class="from">${face(q)}${esc(giverName(q))}'s job, ${kind}` +
    `</span></div>`;
  const now = isDone ? "" : stepHtml(cueFor(save, q, o.ctx), q, o);
  const rewards = q.rewards.map(rewardText),
    money = rewards.find((r) => r.startsWith("🍌"));
  const perks = rewards.filter((r) => r !== money);
  const perkText = perks.length > 2 ? `${perks.slice(0, 2).join(", ")}, +${perks.length - 2} more` : perks.join(", ");
  const reward =
    `<div class="rwd">${money ? `${BUNCH}<b class="num">${esc(money.replace("🍌", "").trim())}</b>` : ""}` +
    `<span>${esc(perkText)}</span>${isDone ? `<em>Paid</em>` : ""}</div>`;
  const lines = isDone ? [...q.offer, ...(q.almost ?? []), ...q.done] : q.offer;
  const pitch =
    `<details class="more q3-story"><summary>${esc(giverName(q))}'s pitch ${CHEV}</summary><div class="say">` +
    `${face(q)}${linesHtml(q.giver, lines, { key: `story:${q.id}:${isDone ? "done" : "on"}` })}</div>` +
    `<div class="replay"><button type="button" class="jpill ghost npc3-replay">Replay</button></div></details>`;
  const doneN = q.tasks.filter((_, i) => taskProgress(save, q, i, o.items).ok).length;
  const steps =
    q.tasks.length > 1
      ? `<details class="more"><summary>All steps <span class="num">${doneN}/${q.tasks.length}</span>${CHEV}</summary>` +
        `${tasksHtml(save, q, o.items, o.pack)}</details>`
      : "";
  return (
    `<div class="v6-panel jd"><div class="v6-strip">Job${track}</div>${head}<div class="gp">${now}${reward}</div>` +
    `${!isDone ? supplySourcesHtml(save, q, o.ctx.scene === "raid" ? o.ctx.pack : []) : ""}${pitch}${steps}</div>`
  );
}
/** the one current step: action, key, count, where; Show on map in a raid when the step has a place on it */
function stepHtml(g: Guidance, q: QuestDef, o: LogOpts) {
  const count = g.count ? `${g.count.have}/${g.count.need}` : "";
  const carried = g.carried ? ` <em>+${g.carried} in pack</em>` : "";
  const map =
    o.ctx.scene === "raid" && g.area ? `<button class="jpill" data-a="q:map:${q.id}">${PIN}Show on map</button>` : "";
  const where = g.where || map ? `<span class="where">${esc(g.where ?? "")}${map}</span>` : "";
  const key = g.key ? ` ${legacyCap(g.key, o.ctx.scene === "raid" ? "raid" : "vault")}` : "";
  const tags = tagsHtml(g.tags);
  return (
    `<div class="obj"><i></i><b>${esc(g.action)}${key}${carried}</b><span class="cnt num">${count}</span>` +
    `${tags}${where}</div>`
  );
}

// ---------------------------------------------------------------- Notes
type NoteEntry = { id: string; group: string; title: string; body: string; paper: boolean };
function noteEntries(save: SaveV1): NoteEntry[] {
  const s = qs(save),
    out: NoteEntry[] = [];
  for (const n of NOTES.filter((q) => s.notes.includes(q.id))) {
    out.push({ id: `n:${n.id}`, group: "Notes", title: n.title, body: n.text, paper: true });
  }
  if (unlocked(save, "codex:barney")) {
    for (const t of BARNEY_LEDGER.filter((q) => !q.unlock || unlocked(save, q.unlock))) {
      out.push({ id: `l:${t.title}`, group: "Barney's ledger", title: t.title, body: t.text, paper: false });
    }
  }
  for (const id of Object.keys(CACHE_LABEL).filter((k) => unlocked(save, `cache:${k}`))) {
    out.push({ id: `c:${id}`, group: "Hiding places", title: CACHE_LABEL[id], body: "On your map.", paper: false });
  }
  radioLines().forEach((l, i) => out.push({ id: `r:${i}`, group: "On the radio", title: l, body: l, paper: false }));
  // builds a load put back in storage (home/storage-notice.ts), newest first
  [...(save.base.moved ?? [])].reverse().forEach((m, i) => {
    const name = defOf(m.def)?.name ?? m.def;
    out.push({ id: `m:${i}`, group: "Moved to storage", title: name, body: movedLine(m), paper: false });
  });
  return out;
}
export function notesLogHtml(save: SaveV1) {
  const category = (id: string) => /radio_service/.test(id) ? "comms" : /pirate|launch|escape|navigation/.test(id) ? "escape" : "island";
  const list = noteEntries(save).filter(entry=>`${entry.title} ${entry.body} ${entry.group}`.toLocaleLowerCase("en").includes(noteQuery.trim().toLocaleLowerCase("en"))).filter(entry => noteCategory === "all" || entry.id.startsWith("n:") && category(entry.id) === noteCategory),
    read = qs(save).notes.length;
  const explored = CLEARINGS.filter(area => qs(save).seen.includes(`explored:${area.id}`));
  const journal = `<details class="story-chapters exploration-journal"><summary>🧭 Exploration record · ${explored.length} places</summary>` +
    `<p>Visits are recorded from this update onward.</p><ul>${explored.map(area => `<li>✓ ${esc(area.name)}</li>`).join("") || "<li>No recorded visits yet.</li>"}</ul>` +
    `<p>📄 Read clues: ${read}/${NOTES.length}</p><p>${qs(save).done.includes("comms_restore") ? "✓" : "○"} Communication console restored</p>` +
    `<p>${qs(save).done.includes("escape_ready") ? "✓" : "○"} Escape launch repaired</p></details>`;
  if (!pickNote || !list.some((e) => e.id === pickNote)) pickNote = list[0]?.id ?? null;
  let groups = "",
    last = "";
  for (const e of list) {
    if (e.group !== last) {
      last = e.group;
      const count = e.group === "Notes" ? `<small class="num">${read}/${NOTES.length}</small>` : "";
      groups += `<div class="v6-strip${groups ? " grp" : ""}">${e.group}${count}</div>`;
    }
    groups += `<button class="jrow clue-card${e.id === pickNote ? " on" : ""}" data-pick="${esc(e.id)}">${e.id.startsWith("n:") ? iconHtml(e.id.slice(2), 40) : objectiveIcon("note")}<b>${esc(e.title)}</b><small>${esc(e.group)}</small></button>`;
  }
  if (!list.length)
    groups = `<p class="jdim">No discovered entries in this category.</p>`;
  const pick = list.find((e) => e.id === pickNote);
  const body = pick
    ? `<div class="v6-panel jd"><div class="v6-strip">${esc(pick.group)}</div><div class="ttl"><b>${esc(pick.title)}</b>` +
      `</div>${pick.id.startsWith("n:") ? `<div class="clue-art">${iconHtml(pick.id.slice(2), 80)}<span>Discovered clue · Available to read again</span></div>` : ""}${
        pick.paper
          ? `<div class="paper">${paginate([pick.body])
              .map((t) => `<p>${esc(t)}</p>`)
              .join("")}</div>`
          : pick.body !== pick.title
            ? `<p class="plain">${esc(pick.body)}</p>`
            : ""
      }</div>`
    : "";
  const filters = [["all", "All entries"], ["comms", "📻 Communications"], ["escape", "⛵ Escape clues"], ["island", "🧭 Island notes"]]
    .map(([id, label]) => `<button class="jpill" data-note-category="${id}" aria-pressed="${noteCategory === id}">${label}</button>`).join("");
  return `<div class="jlog6" data-part="notes"><div class="v6-panel jl"><div class="jscroll">${journal}<form class="j-search" data-note-search-form><label>Find discovered clue<input type="search" data-note-query maxlength="80" value="${esc(noteQuery)}" placeholder="Search title or contents"></label><button type="submit" class="jpill">Find</button><button type="button" class="jpill" data-note-clear>Clear</button></form><nav class="clue-filters" aria-label="Clue categories">${filters}</nav>${groups}</div></div>${body}</div>`;
}

/** A job log row picked: remember it and redraw the page in place. Called once by main.ts at boot, in its fixed order
 *  (it used to run when this module loaded) */
export function initJobLog() {
  document.addEventListener("toggle",event=>{const details=event.target;if(details instanceof HTMLDetailsElement&&details.matches("[data-completed-jobs]")&&details.isConnected)completedOpen=details.open;},true);
  document.addEventListener("submit",event=>{const notes=(event.target as Element)?.closest("[data-note-search-form]");if(notes){event.preventDefault();noteQuery=notes.querySelector<HTMLInputElement>("[data-note-query]")?.value.slice(0,80)??"";for(const fn of refreshers)fn();return;}const form=(event.target as Element)?.closest("[data-job-search-form]");if(!form)return;event.preventDefault();jobQuery=form.querySelector<HTMLInputElement>("[data-job-query]")?.value.slice(0,80)??"";for(const fn of refreshers)fn();});
  document.addEventListener("click", (e) => {
    if((e.target as Element)?.closest("[data-note-clear]")){noteQuery="";for(const fn of refreshers)fn();return;}
    if((e.target as Element)?.closest("[data-job-ready]")){readyOnly=!readyOnly;for(const fn of refreshers)fn();return;}
    if((e.target as Element)?.closest("[data-job-clear]")){jobQuery="";for(const fn of refreshers)fn();return;}
    const filter = (e.target as Element | null)?.closest<HTMLElement>(".jlog6 [data-note-category]");
    if (filter) { noteCategory = filter.dataset.noteCategory!; for (const fn of refreshers) fn(); return; }
    const b = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".jlog6 [data-pick]");
    if (!b) return;
    const v = b.dataset.pick!;
    if (v.startsWith("q:")) pickJob = v.slice(2);
    else pickNote = v;
    for (const fn of refreshers) fn();
    document.querySelector<HTMLElement>(`.jlog6 [data-pick="${CSS.escape(v)}"]`)?.focus({ preventScroll: true });
  });
}
