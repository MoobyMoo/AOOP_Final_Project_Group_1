// The dialogue card's paged, letter-by-letter reveal (research/ux/NEXT_STEP_AND_TEXT_AUDIT.md, "Typewriter reveal and
// monkey voice calibration" and the dialogue rules; Moo: the givers tell the story in short, funny, skippable chunks).
//
// Duckov's DialogueUI.DoSubtitle (D/Dialogues/DialogueUI.cs:185-215) reveals one character per tick on unscaled time,
// blips a voice per character, lets Confirm finish the line, then waits for a fresh Confirm to advance (:299-317).
// Ours, the same contract:
//  - every authored line stays in the DOM as a page (G2: nothing is sliced away); one page shows at a time;
//  - a page is at most PAGE_WORDS words and PAGE_CHARS graphemes (the audit's 20-word, 120-grapheme budget); a longer
//    authored line is split at sentence ends, never cut;
//  - a click (or Enter or Space on the focused card) completes the page at once, with no burst of skipped blips; the
//    next separate click advances; a click inside ADVANCE_LOCK ms of completing is ignored (a double-tap can't skip);
//  - each revealed letter or digit calls murmur(voice): core/audio.ts rate-limits it; spaces and punctuation are
//    silent;
//  - prefers-reduced-motion, or a reveal speed of 0, shows every page complete at once.
// Markup (dialogue.ts linesHtml): .npc3-lines[data-voice][data-pages] holds p.npc3-page per page; data-state is
// "typing", "done" (page complete, more to come) or "end" (the last page complete). Styles: story.css.
import { murmur, type Voice } from "../core/audio";
import { tuneObject } from "../core/tune";
import { bindsTo } from "../core/bindings";
import { backOut, registerBack } from "../ui/backout";

/** the reveal speed in graphemes per second (the audit's 30 to start, 15-60 to tune; 0 = instant) */
export const REVEAL = tuneObject(
  "dialogue",
  { cps: 30 },
  {
    cps: { min: 0, max: 60, step: 1, label: "dialogue reveal (graphemes/s, 0 = instant)" },
  },
  { note: "the dialogue card's typewriter (story/typewriter.ts)" },
);
/** a dialogue page's budget (STORY_BIBLE.md:443 dialogue lines <= 20 words; the audit's 120-grapheme reveal budget) */
const PAGE_WORDS = 20;
const PAGE_CHARS = 120;
/** ms after a click completes a page during which another click does not advance (repeat and double-tap guard) */
const ADVANCE_LOCK = 120;

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;
/** user-perceived characters (Unicode graphemes, not UTF-16 code units: an emoji is one) */
function graphemes(s: string): string[] {
  if (!segmenter) return Array.from(s);
  return Array.from(segmenter.segment(s), (g) => g.segment);
}
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const fits = (s: string) => words(s) <= PAGE_WORDS && graphemes(s).length <= PAGE_CHARS;

/** split authored lines into pages: each line is one page, or several at sentence ends if it is over budget. A
 *  sentence longer than a page stays whole (tools/textcheck.mjs fails it, so a writer splits it) */
export function paginate(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    if (fits(text)) {
      out.push(text);
      continue;
    }
    // a sentence ends at the space after its . ! or ? (and any closing quote or bracket), never inside "V.P.," or
    // "I.O.U.": splitting at every full stop re-joined initials with spaces (tools/textcheck preservation)
    const sentences = text.split(/(?<=[.!?]+["')\]]*)\s+/u);
    let page = "";
    for (const s of sentences) {
      const joined = page ? `${page} ${s}` : s;
      if (page && !fits(joined)) {
        out.push(page);
        page = s;
      } else page = joined;
    }
    if (page) out.push(page);
  }
  return out;
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const SPOKEN = /[\p{L}\p{N}]/u;

type Reveal = {
  el: HTMLElement;
  voice: Voice | null;
  pages: HTMLElement[];
  page: number;
  /** graphemes of the page being typed, and how many show */
  chars: string[];
  shown: number;
  /** ms since the page started, at the last frame */
  t0: number;
  lockUntil: number;
  raf: number;
};
const live = new WeakMap<HTMLElement, Reveal>();
/** what a card showed last, so a panel re-render with the same lines (a Track click) doesn't retype them */
const remembered = new Map<string, number>();
const keyOf = (el: HTMLElement) => `${el.dataset.voice ?? ""}|${el.dataset.key ?? ""}`;

function setState(r: Reveal, state: "typing" | "done" | "end") {
  r.el.dataset.state = state;
  stage(r.el, state === "end");
  r.el.dataset.page = String(r.page + 1);
  const more = r.el.querySelector<HTMLElement>(".npc3-more");
  if (more)
    more.textContent = state === "end" ? `${r.pages.length}/${r.pages.length}` : `${r.page + 1}/${r.pages.length} ▸`;
}
/** A conversation shows one thing at a time (story/dialogue.ts dialogueHtml): the lines, then the offer or the giver's
 *  counter. The last line stays until the player presses on (it used to be replaced the moment it finished typing);
 *  lines already read through turn at once, so a redraw after a purchase keeps the counter up and a second visit
 *  with the same greeting goes straight to it */
const readThrough = new Set<string>();
/** the conversation's root if these are its lines and something waits behind them (an offer, a counter) */
function waiting(lines: HTMLElement): HTMLElement | null {
  const root = lines.closest<HTMLElement>(".talk6");
  if (!root || !lines.closest(".talk-sub")) return null;
  return root.dataset.talk !== "end" && (root.dataset.offer === "1" || root.dataset.side === "1") ? root : null;
}
function stage(lines: HTMLElement, end: boolean) {
  const root = lines.closest<HTMLElement>(".talk6");
  if (!root || !lines.closest(".talk-sub")) return;
  if (root.dataset.plain === "1") return void (root.dataset.talk = "end"); // a greeting: the counter is up at once
  const behind = root.dataset.offer === "1" || root.dataset.side === "1";
  if (end && behind && readThrough.has(keyOf(lines))) return turn(lines);
  root.dataset.talk = end && !behind ? "end" : "lines";
}
/** the lines are read: show what waits behind them, with the focus on it, so Enter takes the job */
function turn(lines: HTMLElement) {
  const root = lines.closest<HTMLElement>(".talk6");
  if (!root) return;
  readThrough.add(keyOf(lines));
  root.dataset.talk = "end";
  queueMicrotask(() => stageHooks.shown?.(root));
}
/** what the stage's turn asks of the menus (ui/menunav.ts focusFirst; set at boot, so this module imports no menu) */
export const stageHooks = {
  shown: null as null | ((root: HTMLElement) => void),
  /** an offer was put off with "Not now" (story/dialogue.ts putOffOffer) */
  later: null as null | ((quest: string | null) => void),
};
/** draw the page with `shown` graphemes visible; the rest keeps its space (no reflow while it types) */
function paint(r: Reveal) {
  const p = r.pages[r.page];
  const head = p.firstElementChild as HTMLElement | null;
  const tail = p.lastElementChild as HTMLElement | null;
  if (!head || !tail) return;
  head.textContent = r.chars.slice(0, r.shown).join("");
  tail.textContent = r.chars.slice(r.shown).join("");
}
function showPage(r: Reveal, i: number, complete: boolean) {
  r.pages.forEach((p, k) => {
    p.hidden = k !== i;
  });
  r.page = i;
  r.chars = graphemes(r.pages[i].dataset.text ?? "");
  r.shown = complete ? r.chars.length : 0;
  r.t0 = performance.now();
  paint(r);
  remembered.set(keyOf(r.el), i);
  if (complete) setState(r, i === r.pages.length - 1 ? "end" : "done");
  else {
    setState(r, "typing");
    tick(r);
  }
}
function tick(r: Reveal) {
  cancelAnimationFrame(r.raf);
  const step = () => {
    if (!r.el.isConnected) return;
    const want = Math.min(r.chars.length, Math.floor(((performance.now() - r.t0) / 1000) * REVEAL.cps));
    if (want > r.shown) {
      for (let k = r.shown; k < want; k++) if (r.voice && SPOKEN.test(r.chars[k])) murmur(r.voice);
      r.shown = want;
      paint(r);
    }
    if (r.shown >= r.chars.length) {
      setState(r, r.page === r.pages.length - 1 ? "end" : "done");
      return;
    }
    r.raf = requestAnimationFrame(step);
  };
  r.raf = requestAnimationFrame(step);
}
/** a click or key on the card: finish the page, or turn to the next */
function press(r: Reveal) {
  const now = performance.now();
  if (r.el.dataset.state === "typing") {
    cancelAnimationFrame(r.raf);
    r.shown = r.chars.length;
    paint(r);
    setState(r, r.page === r.pages.length - 1 ? "end" : "done");
    r.lockUntil = now + ADVANCE_LOCK;
    return;
  }
  if (now < r.lockUntil) return;
  if (r.page >= r.pages.length - 1) {
    if (waiting(r.el)) turn(r.el); // the last line, read: on to the offer or the counter
    return;
  }
  showPage(r, r.page + 1, instant());
}
const instant = () => REVEAL.cps <= 0 || reducedMotion();

/** start (or restore) every dialogue card under root. fresh = start at page 1 even if these lines were shown before */
export function mountDialogue(root: ParentNode, fresh = false) {
  for (const el of root.querySelectorAll<HTMLElement>(".npc3-lines[data-pages]")) {
    const pages = [...el.querySelectorAll<HTMLElement>(".npc3-page")];
    if (!pages.length) continue;
    const old = live.get(el);
    if (old) cancelAnimationFrame(old.raf);
    const r: Reveal = {
      el,
      pages,
      page: 0,
      chars: [],
      shown: 0,
      t0: 0,
      lockUntil: 0,
      raf: 0,
      voice: (el.dataset.voice || null) as Voice | null,
    };
    live.set(el, r);
    const seen = fresh ? undefined : remembered.get(keyOf(el));
    if (seen !== undefined && seen < pages.length) showPage(r, seen, true);
    else showPage(r, 0, instant() || el.closest<HTMLElement>(".talk6")?.dataset.plain === "1");
  }
}
/** skip to the last page, complete (the card's Skip) */
function skip(r: Reveal) {
  cancelAnimationFrame(r.raf);
  showPage(r, r.pages.length - 1, true);
}

/** murmur a line said all at once (a bark over a head): one grain per spoken letter at the reveal pace, capped, so
 *  barks have the speaker's voice too */
const SPEAK_MAX = 24;
export function speak(voice: Voice, text: string) {
  const letters = graphemes(text).filter((c) => SPOKEN.test(c)).length;
  const gap = 1000 / Math.max(15, REVEAL.cps || 30);
  for (let k = 0; k < Math.min(letters, SPEAK_MAX); k++) setTimeout(() => murmur(voice), k * gap);
}

/** "Not now" on an offer: the giver's counter if they have one (the shop, other work), else the talk is over */
function putOff(btn: HTMLElement) {
  const root = btn.closest<HTMLElement>(".talk6");
  if (!root) return;
  stageHooks.later?.(btn.dataset.talkLater || null);
  if (root.dataset.side !== "1") return void backOut();
  root.dataset.offer = "0";
  stageHooks.shown?.(root);
}
/** a finished conversation with nothing to press (no job to take, no reply focused): the press closes it */
function closeIfDone(e: Event) {
  const card = document.querySelector<HTMLElement>(".talk-sub .npc3-lines[data-state='end']");
  const root = card?.closest<HTMLElement>(".panel");
  if (!card || !root || root.querySelector(".pri")) return;
  const a = document.activeElement;
  if (a && a !== document.body && a !== root && a !== card && root.contains(a)) return; // a focused reply takes it
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.type === "keydown" && (e as KeyboardEvent).key === " ") spaceTurned = true;
  backOut();
}
/** a Space that turned a page: its keyup is swallowed too (initTypewriter) */
let spaceTurned = false;
/** the conversation on screen with more to say (the subtitle card of a vault panel or the Keeper's), or null */
function talking(): Reveal | null {
  for (const el of document.querySelectorAll<HTMLElement>(".talk-sub .npc3-lines[data-pages]")) {
    const r = live.get(el);
    if (!r || el.getBoundingClientRect().width <= 0) continue;
    if (el.dataset.state !== "end" || waiting(el)) return r;
  }
  return null;
}
/** a click that should turn the page: not on a control or on the side panel (those do their own thing) */
const onControl = (t: Element | null) =>
  !!t?.closest?.("button, a, input, select, summary, details, .talk-side, .lv, .mv3, .pause6, .back-chip, .menu-chip");
/** One click listener for every dialogue card, wherever it is (the vault's panels, the Keeper's panel, the job log in a
 *  raid). Called once by main.ts at boot, in its fixed order (it used to run when this module loaded).
 *  The keyboard contract (research/ux/KEYBOARD_CONTRACT.md; Moo, 2026-11-28: "pressing left click or enter should go
 *  next too in dialogue"): while a conversation has more to say, a left click anywhere off the controls, Enter, Space
 *  and E finish the line, then turn the page, and nothing else hears them (registered before core/input.ts, so the
 *  game never reads that E as "close" or that Space as a dodge). Esc jumps to the end while pages remain (its back
 *  step), the next Esc closes; on the last page Esc closes at once (one Esc right after a line, the headline
 *  complaint). On the last page Enter and Space press the default (Take the job); with no default to press, Enter,
 *  Space and a click close the conversation, which is the "next" there is. E never closes one (the affordance audit) */
export function initTypewriter() {
  registerBack(
    "talk",
    () => {
      const r = talking();
      return !!r && r.page < r.pages.length - 1;
    },
    () => {
      const r = talking();
      if (r) skip(r);
    },
  );
  addEventListener(
    "keydown",
    (e) => {
      if (e.repeat || !(e.key === "Enter" || e.key === " " || bindsTo(e.code, "use"))) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const r = talking();
      if (!r) {
        if (e.key === "Enter" || e.key === " ") closeIfDone(e);
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === " ") spaceTurned = true;
      press(r);
    },
    true,
  );
  // a button activates on Space's keyup: a Space spent turning the page must not also press the focused button
  addEventListener(
    "keyup",
    (e) => {
      if (e.key !== " " || !spaceTurned) return;
      spaceTurned = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  // a left click off the controls turns the page (capture: before the canvas's own listeners)
  addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || onControl(e.target as Element | null)) return;
      const r = talking();
      if (!r) return closeIfDone(e);
      if (r.el.contains(e.target as Node)) return; // the card itself: its own click listener below
      e.preventDefault();
      e.stopImmediatePropagation();
      press(r);
    },
    true,
  );
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    const replay = t?.closest?.<HTMLElement>(".npc3-replay");
    if (replay) {
      const host = replay.closest(".q3-story") ?? replay.parentElement;
      if (host) mountDialogue(host, true);
      return;
    }
    const later = t?.closest?.<HTMLElement>("[data-talk-later]");
    if (later) return putOff(later);
    const skipBtn = t?.closest?.<HTMLElement>(".npc3-skip");
    const card = t?.closest?.<HTMLElement>(".npc3-lines[data-pages]");
    const r = card ? live.get(card) : undefined;
    if (!r) return;
    if (skipBtn) skip(r);
    else press(r);
  });
  // a focused card elsewhere (the job log's story so far): Enter or Space turns its pages
  document.addEventListener("keydown", (e) => {
    if (e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
    const card = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".npc3-lines[data-pages]");
    const r = card ? live.get(card) : undefined;
    if (!r) return;
    e.preventDefault();
    press(r);
  });
  // a story disclosure in the job log starts its card when opened (story so far, Replay)
  document.addEventListener(
    "toggle",
    (e) => {
      const d = e.target as HTMLDetailsElement | null;
      if (d?.classList?.contains("q3-story") && d.open) mountDialogue(d, true);
    },
    true,
  );
}
