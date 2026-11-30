// Floating comic labels that never sit on each other (the lead's phase 1 review, 1080-fight.jpg: "WHOOPS!" printed over
// the "23" damage number). The floaters (fx.ts floatText) and the damage numbers (combat/feedback.ts) each project
// their own world point every frame; both report the screen box here and get back how far up to shift so they clear
// every label born before them. Older labels keep their place, newer ones stack above. Damage numbers are "loose":
// they stack against words but not against each other, so a burst is a small spray at the target and not a tower
// (the lead's review of item 38: Duckov never stacks its numbers, POLISH_FINDINGS section 3). The others' boxes are
// from their last placement (at most a frame old), so nothing reads layout per frame and nothing allocates.
export type LabelBox = {
  /** screen centre before the shift, and size, in px */
  x: number;
  y: number;
  w: number;
  h: number;
  /** its place in the order labels appeared, so older labels win */
  born: number;
  /** the upward shift in px it wears now (eased, so a label never jumps when the one under it fades) */
  lift: number;
  live: boolean;
  /** a loose label (a damage number) may overlap other loose ones */
  loose: boolean;
};
/** screen px from the top that every label keeps clear of: the boss bar's bottom while it shows (ui/hudboss.ts sets
 *  it). A Hired Gun's line and the damage numbers on a foreman near the top of the frame slid under the bar (Fable's
 *  hunt review 2026-11-20, boss-fixes 11). Applied after stacking, so labels under the bar may touch each other */
export const labelFloor = { top: 0 };
const boxes: LabelBox[] = [];
let seq = 0;
const GAP = 4;
/** the lift eases toward what it needs at this rate (1/s) */
const EASE = 14;

export function newLabelBox(loose = false): LabelBox {
  return { x: 0, y: 0, w: 0, h: 0, born: 0, lift: 0, live: false, loose };
}
/** a label appeared: it takes part from now on, already clear of the others */
export function claimLabel(b: LabelBox, x: number, y: number, w: number, h: number) {
  b.x = x;
  b.y = y;
  b.w = w;
  b.h = h;
  b.born = ++seq;
  b.live = true;
  b.lift = 0;
  if (!boxes.includes(b)) boxes.push(b);
  b.lift = need(b);
}
export function releaseLabel(b: LabelBox) {
  b.live = false;
  const i = boxes.indexOf(b);
  if (i >= 0) boxes.splice(i, 1);
}
/** the label moved to (x, y) this frame: returns the screen y to draw it at */
export function placeLabel(b: LabelBox, x: number, y: number, dt: number) {
  b.x = x;
  b.y = y;
  const want = need(b);
  // rising to clear is immediate; settling back down is eased, and stops above any older label still in the way (a KO
  // word used to slide down through the damage number under it)
  b.lift = want >= b.lift ? want : need(b, b.lift + (want - b.lift) * Math.min(1, dt * EASE));
  return labelFloor.top ? Math.max(labelFloor.top + b.h / 2, y - b.lift) : y - b.lift;
}
/** how far up b must sit to clear every older label (as they are drawn now), starting the search `from` px up */
function need(b: LabelBox, from = 0) {
  let lift = from;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const o of boxes) {
      if (o === b || !o.live || o.born > b.born || (o.loose && b.loose)) continue;
      const oy = o.y - o.lift,
        by = b.y - lift;
      const overlapX = Math.abs(o.x - b.x) < (o.w + b.w) / 2;
      const overlapY = Math.abs(oy - by) < (o.h + b.h) / 2 + GAP;
      if (!overlapX || !overlapY) continue;
      lift = b.y - (oy - (o.h + b.h) / 2 - GAP);
      moved = true;
    }
    if (!moved) break;
  }
  return Math.max(0, lift);
}
