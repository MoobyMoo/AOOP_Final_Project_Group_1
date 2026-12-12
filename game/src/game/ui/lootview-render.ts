// Drawing the loot screen (code-health D, split from ui/lootview.ts): each side redraws only when what it shows
// changed (sigs), the item card follows the focus, and the pad's arrows step between cells.
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { carriedWeight } from "../actors/carry";
import { glyphs } from "../core/bindings";
import { refreshCaps } from "./glyphs";
import { toRef } from "./scale";
import { nearestInDirection, type Dir } from "./spatialnav";
import { L, entries, home, key, parse, popped, same, themCells, type Src } from "./loot-state";
import { packCells, recentPackItems } from "../loot/pack-cells";
import { stashCapacity } from "../home/facilities";
import { hotbarHtml, hotbarKey, leftHtml, refreshPlan, themParts } from "./loot-html";
import { cardHtml, cardKey } from "./loot-card";
import { localPlayer } from "../core/players";
import { storySuppliesKey } from "./story-supplies";

/** The loot screen's view state: when it last closed, what each side was last drawn with (it redraws only on a
change), the tag, the tooltip, the pad hint's device, and the drag in progress (the pressed cell and its ghost). */
export const lv = {
  closedAt: -1e9,
  sigLeft: "",
  sigThem: "",
  sigHot: "",
  tagKey: "",
  tipEl: null as HTMLDivElement | null,
  /** the pad hint row's device, so it redraws only when the glyph family changes */
  capsAt: -1,
  // ---------------------------------------------------------------- input: pointer drag, double-click, keys, tooltips
  press: null as { src: Src; x: number; y: number; el: HTMLElement; ctrl: boolean } | null,
  ghost: null as HTMLDivElement | null,
  /** a container opened while still searching: the focus waits on your side and moves to its first find once one is
   *  revealed (the keyboard contract: focus lands somewhere sensible) */
  focusThem: false,
  /** a click on the picked item puts it down after the double-click window (ui/lootview.ts onUp) */
  unpick: 0 as ReturnType<typeof setTimeout> | 0,
};
// ---------------------------------------------------------------- render (only on change)
function sigs() {
  const me = localPlayer();
  const g = home() ? G.save.gear : me.gear,
    q = me.equipping;
  const left = [
    G.save.money,
    packCells(me).join(","),
    [...me.locked].join(),
    Object.values(g ?? {}).join(","),
    JSON.stringify(G.save.guns),
    q ? q.slot : "",
    me.slot,
    me.packSlots,
    L.packFilter,
    L.packQuery,
    [...recentPackItems(me)].join(","),
    carriedWeight(me).toFixed(1),
    storySuppliesKey(G.save),
  ].join("|");
  const them = L.target
    ? entries()
        .map((e) => e.item + (e.revealed ? "+" : "?"))
        .join(",") +
      "|" + L.targetQuery + "|" + L.targetStory + "|" + L.targetRare + "|" +
      themCells().join(",") +
      "|" +
      (L.target.kind === "stash" ? `${stashCapacity(G.save)}:${G.save.delivery?.length??0}` : "")
    : "";
  return { left, them };
}
export function render() {
  refreshPlan();
  const root = L.root;
  if (!root) return;
  const s = sigs(),
    focus = (document.activeElement as HTMLElement | null)?.dataset?.src;
  if (s.left !== lv.sigLeft) {
    lv.sigLeft = s.left;
    const storyOpen = root.querySelector<HTMLDetailsElement>(".lv-story")?.open;
    root.querySelector<HTMLElement>(".lv-me")!.innerHTML = leftHtml();
    const story = root.querySelector<HTMLDetailsElement>(".lv-story");
    if (story && storyOpen) story.open = true;
    root.querySelector<HTMLElement>(".lv-money")!.textContent = `🍌 ${G.save.money.toLocaleString("en")}`;
  }
  const them = root.querySelector<HTMLElement>(".lv-them")!;
  if (L.target && s.them !== lv.sigThem) {
    lv.sigThem = s.them;
    const p = themParts();
    let grid = them.querySelector<HTMLElement>(".lv-grid");
    if (!grid) {
      them.innerHTML =
        `<h2 class="lv-title"></h2>` +
        `<div class="v6-panel lv-box"><div class="v6-strip lv-sect"></div>` +
        `<div class="lv-grid" data-drop="themGrid"></div></div>`;
      grid = them.querySelector<HTMLElement>(".lv-grid")!;
    }
    const title = them.querySelector<HTMLElement>(".lv-title")!;
    const strip = them.querySelector<HTMLElement>(".lv-box > .lv-sect")!;
    if (title.innerHTML !== p.title) title.innerHTML = p.title;
    if (strip.innerHTML !== p.strip) {
      const input=strip.querySelector<HTMLInputElement>("[data-target-query]");
      const draft=input?.value, active=input===document.activeElement, start=input?.selectionStart, end=input?.selectionEnd;
      strip.innerHTML = p.strip;
      const replacement=strip.querySelector<HTMLInputElement>("[data-target-query]");
      if(active && replacement && draft!==undefined){replacement.value=draft;replacement.focus({preventScroll:true});if(start!=null&&end!=null)replacement.setSelectionRange(start,end);}
    }
    grid.innerHTML = p.cells;
    popped.clear();
  }
  them.style.display = L.target ? "" : "none";
  const hot = home() ? "" : hotbarKey();
  if (hot !== lv.sigHot) {
    lv.sigHot = hot;
    root.querySelector<HTMLElement>(".lv-hotwrap")!.innerHTML = home() ? "" : hotbarHtml();
  }
  markPicked(root);
  renderCard();
  // a mouse pick waiting for its cell: the empty cells and quick slots light under the pointer (ui/loot6.css)
  root.classList.toggle("picking", !!L.sel && glyphs.device !== "pad" && L.sel.z !== "fixed");
  if (glyphs.version !== lv.capsAt) {
    lv.capsAt = glyphs.version;
    refreshCaps(root);
  }
  if (focus) root.querySelector<HTMLElement>(`[data-src="${focus}"]`)?.focus({ preventScroll: true });
  if (lv.focusThem) {
    const first = root.querySelector<HTMLElement>(".lv-them [data-src]");
    if (first) {
      lv.focusThem = false;
      first.focus({ preventScroll: true });
    }
  }
}
/** the picked (sel) and lifted (the pad's Move) cells, marked in place: a click never rebuilds the panels, so the
 *  second click of a double-click lands on the same cell as the first */
function markPicked(root: HTMLElement) {
  const sel = L.sel ? key(L.sel) : "",
    lift = L.moving ? key(L.moving) : "";
  for (const el of root.querySelectorAll<HTMLElement>(".lv-me [data-src], .lv-them [data-src], .lv-card [data-src]")) {
    const k = el.dataset.src!;
    el.classList.toggle("sel", k === sel || k === lift);
    el.classList.toggle("lift", k === lift);
  }
}
export function renderCard() {
  const root = L.root;
  if (!root) return;
  const k = cardKey() + "|" + glyphs.version;
  if (k === lv.tagKey) return;
  lv.tagKey = k;
  const wrap = root.querySelector<HTMLElement>(".lv-tagwrap")!;
  wrap.innerHTML = cardHtml();
  placeCard(wrap);
}
/** the card sits beside the cell it describes: right of your panel, or left of the container's; clamped on screen */
function placeCard(wrap: HTMLElement) {
  const src = L.sel ?? L.hover,
    card = wrap.firstElementChild as HTMLElement | null;
  if (!src || !card || !L.root) return;
  const at = src.z === "att" ? `gun:${src.s[0]}` : key(src);
  const cell = L.root.querySelector<HTMLElement>(`.lv-me [data-src="${at}"], .lv-them [data-src="${at}"]`);
  const panel = cell?.closest<HTMLElement>(".lv-me, .lv-box");
  if (!cell || !panel) return;
  const c = cell.getBoundingClientRect(),
    p = panel.getBoundingClientRect(),
    mine = panel.classList.contains("lv-me");
  const w = card.offsetWidth,
    h = card.offsetHeight,
    refH = toRef(innerHeight),
    gap = 12;
  const x = mine ? toRef(p.right) + gap : toRef(p.left) - gap - w;
  const y = Math.max(96, Math.min(toRef(c.top), refH - h - 24));
  wrap.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
}
// ---------------------------------------------------------------- focus: the pad, the arrow keys
/** pin the card to a focused cell (the pad and keys show the card of what they're on) */
export function pin(el: HTMLElement) {
  const src = parse(el.dataset.src);
  if (!src || same(src, L.sel)) return;
  L.sel = src;
  render();
}
const focusables = () =>
  [...(L.root?.querySelectorAll<HTMLElement>(L.moving ? "[data-src],[data-drop]" : "[data-src]") ?? [])].filter(
    // the hotbar takes a moving heal (ui/loot-actions.ts bindQuick); a whole grid is the mouse's drop zone, not a
    // place for the pad (its centre sat under the pack's last row and swallowed the step down to the hotbar)
    (el) => (!!L.moving || !el.closest(".lv-hotwrap")) && !el.matches('[data-drop$="Grid"]'),
  );
export function step(dir: Dir) {
  const root = L.root;
  if (!root) return;
  const cur =
    document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
      ? document.activeElement
      : null;
  const next = cur ? nearestInDirection(cur, dir, focusables()) : focusables()[0];
  if (!next) return;
  next.focus({ preventScroll: true });
  if (next.dataset.src) pin(next);
  sfx("ui", 0.4);
}
export const focused = (): Src | null => {
  const el = document.activeElement as HTMLElement | null;
  return el && L.root?.contains(el) ? parse(el.dataset.src ?? el.dataset.drop) : null;
};
