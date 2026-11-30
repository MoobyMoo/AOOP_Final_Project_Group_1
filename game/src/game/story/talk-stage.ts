// A conversation's stages, wired at boot (research/ux/AFFORDANCE_AUDIT.md 6.3): the lines, then the offer, then the
// giver's counter. story/typewriter.ts turns the stage when the lines end and story/dialogue.ts draws the three parts;
// this module gives the typewriter what it must not import itself (the menus' focus, the offer put off).
import { focusFirst } from "../ui/menunav";
import { putOffOffer } from "./dialogue";
import { stageHooks } from "./typewriter";

/** called once by main.ts at boot, in its fixed order */
export function initTalkStages() {
  // what just appeared takes the focus, so Enter presses Take the job (never-lost's keyboard contract, rule 3)
  stageHooks.shown = (root) => {
    const panel = root.closest<HTMLElement>(".panel");
    if (panel) focusFirst(panel);
  };
  stageHooks.later = putOffOffer;
}
