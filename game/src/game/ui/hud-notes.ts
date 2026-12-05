// The HUD's notification scheduler (code-health D, split from ui/hud.ts; council fix round, track B): one transient
// message on screen at a time, the rest queued (3 at most); a note read just after or before a completion merges into
// it; completions in a live fight are a compact notice in the toast slot, never the big banner; radio chatter waits for
// a lull (dropped after 10 s).
import { G, flat } from "../core/state";
import type { NoteKind } from "./hudport";
import { localPlayer } from "../core/players";
import { Note, hs } from "./hud-state";

/** the AI states that mean a monkey is coming for you (ai/enemies.ts); patrols, sleepers and the stunned don't count */
const HOSTILE = new Set([
  "notice",
  "chase",
  "aim",
  "windup",
  "charge",
  "kite",
  "swipe",
  "slam",
  "snatch",
  "throwing",
  "roar",
  "thunk",
  "skrrt",
  "recover",
]);
/** a screen owns the player's attention: a panel, the loot or Tab screen, the map, a menu page, the tutorial card.
 *  Radio chatter waits for it (the audit's attention rule: no unrelated transient over a dialogue or a map) */
export const screenUp = () => !!document.querySelector("#ui .panel, .lv, .mv3, .mb3-page, .tut3.on");
/** a fight is on: hurt in the last 3.5 s, a reload or heal running, or a monkey engaging close by */
export function combatLive() {
  const me = localPlayer();
  if (performance.now() - hs.lastHurtAt < 3500 || me.reloadT >= 0 || me.useItem) return true;
  return G.enemies.some((e) => !e.down && e.active && !e.fauna && HOSTILE.has(e.state) && flat(e.p, me.pp) < 18);
}
function show(n: Note) {
  hs.cur = { ...n, t0: performance.now() };
  hs.toastT = n.kind === "done" ? 3.2 : 4.5;
  hs.E.toast.className = `h3-toast${n.kind === "done" ? " compact" : ""}`;
  hs.E.toast.innerHTML = n.html + (n.merged ? `<small class="n">${n.merged}</small>` : "");
  void hs.E.toast.offsetWidth;
  hs.E.toast.classList.add("on");
}
/** show the next queued note. Radio queued before a screen or a fight began (the tutorial's first raid: Dial's echo
 *  queued behind the step banner before Barney's card existed) is checked again here and held for the next lull,
 *  so it never prints over the card (Sol's tutorialtest trace, 2026-11-28) */
export function showQueued() {
  const n = hs.queue.shift();
  if (!n) return;
  if (n.kind === "radio" && (combatLive() || screenUp())) hs.held = { ...n, t0: performance.now() };
  else show(n);
}
export function notify(n: { html: string; kind: NoteKind }, first = false) {
  const now = performance.now();
  if (n.kind === "info" && hs.cur?.kind === "info" && hs.cur.html === n.html && now - hs.cur.t0 < 1500) {
    hs.cur.repeats = (hs.cur.repeats ?? 1) + 1;
    let badge = hs.E.toast.querySelector<HTMLElement>("[data-notice-count]");
    if (!badge) { badge = document.createElement("small"); badge.className = "n"; badge.dataset.noticeCount = ""; hs.E.toast.appendChild(badge); }
    badge.textContent = `×${hs.cur.repeats}`;
    return;
  }
  if (n.kind === "radio" && (combatLive() || screenUp())) {
    hs.held = { ...n, t0: now };
    return;
  } // chatter waits for a lull
  if (n.kind === "note") {
    // merge into a completion that has just shown: the banner, or the compact notice
    if (now - hs.bannerAt < 2500 && hs.bannerDone && hs.E.banner.classList.contains("on")) {
      hs.E.banner.querySelector(".bn")?.insertAdjacentHTML("beforeend", `<small class="n">${n.html}</small>`);
      return;
    }
    if (hs.cur?.kind === "done" && now - hs.cur.t0 < 2500 && !hs.cur.merged) {
      hs.cur.merged = n.html;
      hs.E.toast.insertAdjacentHTML("beforeend", `<small class="n">${n.html}</small>`);
      return;
    }
  }
  if (n.kind === "done" && hs.cur?.kind === "note" && now - hs.cur.t0 < 2500) {
    show({ ...n, t0: now, merged: hs.cur.html });
    return;
  } // the note rides along
  if (!hs.cur && n.kind !== "info" && hs.E.banner.classList.contains("on") && hs.bannerT > 0) {
    hs.queue.push({ ...n, t0: now });
    if (hs.queue.length > 3) hs.queue.shift();
    return;
  }
  if (!hs.cur) {
    show({ ...n, t0: now });
    return;
  }
  // feedback on something you just did (E on a plate, "your pack is full") answers at once; only a completion that has
  // just appeared keeps its moment first
  if (n.kind === "info" && !(hs.cur.kind === "done" && now - hs.cur.t0 < 1400)) {
    show({ ...n, t0: now });
    return;
  }
  if (hs.cur.html === n.html || hs.queue.some((q) => q.html === n.html)) return;
  if (first) hs.queue.unshift({ ...n, t0: now });
  else hs.queue.push({ ...n, t0: now });
  if (hs.queue.length > 3) hs.queue.splice(first ? 3 : 0, hs.queue.length - 3);
}
/** a transient message (the scheduler below: one at a time, queued; "note" merges into a fresh completion;
 *  "radio" chatter is dropped in a fight) */
export function hudToast(t: string, kind: NoteKind = "info") {
  if (!hs.E.toast) return;
  notify({ html: t, kind });
}
/** a big banner (area names, step and job completions). In a live fight it becomes the compact notice instead
 *  (council fix round B: no banners in combat); force = always the banner (Bonked!) */
export function hudBanner(t: string, sub = "", o: { force?: boolean; low?: boolean } = {}) {
  if (!hs.E.banner) return;
  if (!o.force && combatLive()) {
    notify({ html: `<b class="ck">✓</b><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}`, kind: "done" }, true);
    return;
  }
  // a note read just now rides along under the banner instead of a second plate: on screen, or still waiting its turn
  const now = performance.now();
  let merged = "";
  if (hs.cur && hs.cur.kind === "note" && now - hs.cur.t0 < 2500) {
    merged = hs.cur.html;
    hs.cur = null;
    hs.toastT = 0;
    hs.E.toast.classList.remove("on");
  } else {
    const k = hs.queue.findIndex((q) => q.kind === "note" && now - q.t0 < 2500);
    if (k >= 0) {
      merged = hs.queue[k].html;
      hs.queue.splice(k, 1);
    }
  }
  // the banner is the one message now: whatever else was showing waits for it, first in line
  if (hs.cur) {
    hs.queue.unshift({ ...hs.cur });
    hs.cur = null;
    hs.toastT = 0;
    hs.E.toast.classList.remove("on");
    if (hs.queue.length > 3) hs.queue.length = 3;
  }
  hs.E.banner.innerHTML = `<div class="bn"><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}${merged ? `<small class="n">${merged}</small>` : ""}</div>`;
  hs.E.banner.classList.toggle("low", !!o.low); // under the hero: the foreman's KO happens above him
  hs.E.banner.classList.remove("on");
  void hs.E.banner.offsetWidth;
  hs.E.banner.classList.add("on");
  hs.bannerT = 2.8;
  hs.bannerAt = performance.now();
  hs.bannerDone = /^(Step done|Job ready)/.test(t);
  hs.bannerForced = !!o.force;
}
