// Moving focus by direction across a screen of cells and buttons (the pad's d-pad and left stick, and the arrow keys):
// from the focused element's centre, the nearest candidate whose centre lies that way, with sideways distance counted
// double so a grid moves along its rows and columns. Reads layout once per press, never per frame.
export type Dir = "up" | "down" | "left" | "right";

/** the best candidate from `from` in direction `dir`, or null at an edge */
export function nearestInDirection(from: Element, dir: Dir, candidates: Iterable<Element>): HTMLElement | null {
  const a = from.getBoundingClientRect(),
    ax = (a.left + a.right) / 2,
    ay = (a.top + a.bottom) / 2;
  let best: HTMLElement | null = null,
    bestScore = Infinity;
  for (const el of candidates) {
    if (el === from || !(el instanceof HTMLElement)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const dx = (r.left + r.right) / 2 - ax,
      dy = (r.top + r.bottom) / 2 - ay;
    const along = dir === "left" ? -dx : dir === "right" ? dx : dir === "up" ? -dy : dy;
    const side = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 1) continue;
    const score = along + side * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}
