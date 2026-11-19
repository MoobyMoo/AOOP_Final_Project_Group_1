export async function dialogueText(page, selector = ".panel.npc") {
  const panel = page.locator(selector);
  const pages = panel.locator(".npc3-page[data-text]");
  const authored = await pages.evaluateAll((nodes) => nodes.map((node) => node.dataset.text).join(" "));
  return `${await panel.innerText()}\n${authored}`;
}
