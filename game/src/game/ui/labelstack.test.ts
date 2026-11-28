// The label stack (npm run test:labels): a newer label never prints across an older one, on any frame.
// Found on a crit kill (STATUS item 38): the damage number pops big, shrinks and rises; the KO word born on the same
// frame was lifted clear, then eased back down through the number once its own spot below had come free.
import { claimLabel, newLabelBox, placeLabel, releaseLabel } from "./labelstack";

const must = (cond: boolean, what: string) => {
  if (!cond) throw new Error(what);
};
const STEP = 1 / 60;
/** the number: 55 px tall while popped, 29 px at rest after 0.15 s, rising 400 px/s and slowing */
const NUM = { x: 640, y0: 497, w: 50, pop: 55, rest: 29, popFor: 0.15, speed: 400, slow: 330 };
/** the word: born 20 px above the number's centre, 24 px tall, drifting up 30 px/s */
const WORD = { x: 640, y0: 477, w: 106, h: 24, speed: 30 };

{
  const num = newLabelBox(),
    word = newLabelBox();
  claimLabel(num, NUM.x, NUM.y0, NUM.w, NUM.pop);
  claimLabel(word, WORD.x, WORD.y0, WORD.w, WORD.h);
  let crossed = 0,
    lowest = 0;
  for (let t = STEP; t < 0.9; t += STEP) {
    num.h = t < NUM.popFor ? NUM.pop + (NUM.rest - NUM.pop) * (t / NUM.popFor) : NUM.rest;
    const numY = placeLabel(num, NUM.x, NUM.y0 - NUM.speed * t + 0.5 * NUM.slow * t * t, STEP);
    const wordY = placeLabel(word, WORD.x, WORD.y0 - WORD.speed * t, STEP);
    const gap = Math.abs(numY - wordY) - (num.h + WORD.h) / 2;
    if (gap < 0) crossed++;
    lowest = Math.min(lowest, gap);
  }
  must(crossed === 0, `the word crossed the number on ${crossed} frames (deepest ${(-lowest).toFixed(1)} px)`);
  must(num.lift === 0, "the older label never moves for the newer one");
  releaseLabel(num);
  // with nothing under it the word settles back to its own spot
  for (let i = 0; i < 60; i++) placeLabel(word, WORD.x, WORD.y0, STEP);
  must(word.lift < 0.5, `the word settles once the number has gone (lift ${word.lift.toFixed(2)} px)`);
  releaseLabel(word);
}

console.log("PASS labels: 3 passed, 0 failed");
