// The "more below" cue on a v6 side panel that runs past its bottom (the lead's phase-2 review: Sal's book and shop
// were cut off mid-line with nothing to say the panel scrolls). The scroller carries class "cue" while there is more
// below; story/talk6.css draws the fade and the chevron. The pad scrolls the rest with the d-pad (ui/menunav.ts).
const SLACK = 4; // px left below that still count as "at the end"
const watched = new WeakSet<HTMLElement>();

function update(el: HTMLElement) {
  const more = el.scrollTop + el.clientHeight < el.scrollHeight - SLACK;
  if (more !== el.classList.contains("cue")) el.classList.toggle("cue", more);
}
/** watch every side panel and station plate under root: scrolling, and any part growing (a "More work" list
 *  opening, fonts, portraits) */
export function mountScrollCues(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>(".talk-side, .st6-body")) {
    if (watched.has(el)) {
      update(el);
      continue;
    }
    watched.add(el);
    el.addEventListener("scroll", () => update(el), { passive: true });
    const ro = new ResizeObserver(() => update(el));
    ro.observe(el);
    for (const part of el.children) ro.observe(part);
    update(el);
  }
}
