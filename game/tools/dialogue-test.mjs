/** Everything a conversation says: what is on screen now, every authored page of its lines (the typewriter shows one
 *  at a time), and what waits behind the lines (the job on offer and the giver's counter: a talk shows one thing at a
 *  time, story/dialogue.ts). For checks of what a giver offers, not of what is visible at this moment */
export async function dialogueText(page, selector = ".panel.npc") {
  const panel = page.locator(selector);
  const pages = panel.locator(".npc3-page[data-text]");
  const authored = await pages.evaluateAll((nodes) => nodes.map((node) => node.dataset.text).join(" "));
  const staged = await panel
    .locator(".talk-offer, .talk-col")
    .evaluateAll((nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, " ")).join(" "));
  return `${await panel.innerText()}\n${authored}\n${staged}`;
}
