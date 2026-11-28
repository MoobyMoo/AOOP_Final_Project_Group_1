// The quest "!" with have/need on the item cell (Moo, 2026-11-28: "we didnt implement the quest item required icon like
// the duckov mod"; "quest items and how many we need and stuff appear next to the item too right??"). In a raid with
// Dial's Flare Parts accepted (two Springs and a Scrap Tin): one Spring shows "! 1/2", a second merges into a stack and
// the count turns done ("2/2"); the Scrap Tin, a single item, is done at "1/1"; the item card names the job ("Dial:
// Flare Parts, 2/2"). An item only an un-taken job wants shows nothing (no spoilers, the mod's flaw: MODS_FINDINGS
// 3.1). Every miss throws. A capture at 720p goes to --shots DIR.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/questbadge.mjs [--shots DIR]
import { chromium } from "playwright-core";
import { createChecks, finishSuite, launchGame, quietRaid } from "./test-helpers.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const b = await launchGame(chromium);
const checks = createChecks();
const errs = [];
const p = await quietRaid(b, BASE, errs, { h: 720 });
const G = (fn, arg) => p.evaluate(fn, arg);
const JOB = "radio_flare";

async function step(name, f) {
  try {
    await f();
    checks.log(true, name);
  } catch (e) {
    checks.log(false, name, String(e.message ?? e));
  }
}
/** the badge on the first pack cell holding this item type: its text and whether it is done */
const badgeOf = (type) =>
  G((type) => {
    const cell = [...document.querySelectorAll(".lv-me [data-src^='pack:']")].find((c) =>
      window.__G.pack.some((inst, i) => c.dataset.src === `pack:${i}` && window.__ui.itemType(inst) === type),
    );
    if (!cell) return { cell: false };
    const q = cell.querySelector(".qn");
    const r = q?.getBoundingClientRect();
    return {
      cell: true,
      text: q?.textContent.trim() ?? null,
      met: !!q?.classList.contains("met"),
      px: r?.height ?? 0,
      label: q?.getAttribute("aria-label") ?? "",
    };
  }, type);
const openPack = async () => {
  await G(() => window.__ui.hud.inventory(true));
  await p.waitForSelector(".lv-me [data-src^='pack:']");
  await p.waitForTimeout(200);
};
const closePack = () => G(() => window.__ui.hud.inventory(false));

// the setup: the job accepted (and nothing else), an empty pack
const spoiler = await G((JOB) => {
  const s = window.__G.save.quests;
  s.active = [JOB];
  window.__ui.clearPack();
  const Q = window.__story.quests;
  const wanted = new Set(
    Q.questOf(JOB)
      .tasks.filter((t) => t.t === "fetch")
      .map((t) => t.item),
  );
  // an item only a job you haven't taken wants: the first such item that goes into a pack like any loot
  const items = Q.QUESTS.filter((q) => !s.active.includes(q.id)).flatMap((q) =>
    q.tasks.filter((t) => t.t === "fetch" && !wanted.has(t.item)).map((t) => t.item),
  );
  return items.find((id) => !["key", "story", "note"].includes(window.__ui.ITEMS[id]?.kind)) ?? null;
}, JOB);

await step("one Spring: the cell shows ! 1/2, not done", async () => {
  await G(() => window.__ui.give("spring"));
  await openPack();
  const q = await badgeOf("spring");
  if (!q.cell) throw new Error("no Spring in the pack");
  if (q.text !== "!1/2") throw new Error(`badge reads ${JSON.stringify(q.text)}, want "!1/2"`);
  if (q.met) throw new Error("1 of 2 is shown as done");
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/questbadge-1of2-720p.png` });
});
await step("the item card names the job: Dial: Flare Parts, 1/2", async () => {
  await p.click(".lv-me .qn >> xpath=..");
  const card = await G(() => document.querySelector(".lv-tagwrap")?.textContent ?? "");
  if (!/Dial: [^,]+, 1\/2/.test(card)) throw new Error(`the card reads: ${card.replace(/\s+/g, " ").slice(0, 160)}`);
});
await step("a second Spring stacks and the count turns done: 2/2", async () => {
  await closePack();
  await G(() => window.__ui.give("spring"));
  await openPack();
  const q = await badgeOf("spring");
  const pack = await G(() => window.__G.pack.join(" "));
  if (q.text !== "!2/2" || !q.met) throw new Error(`badge ${JSON.stringify(q)}; pack ${pack}`);
});
await step("a single Scrap Tin: done at 1/1", async () => {
  await closePack();
  await G(() => window.__ui.give("scrap_tin"));
  await openPack();
  const q = await badgeOf("scrap_tin");
  if (q.text !== "!1/1" || !q.met) throw new Error(`badge ${JSON.stringify(q)}`);
});
await step("legible at 720p: the badge is at least 12 px tall", async () => {
  const q = await badgeOf("spring");
  if (!q.text || !(q.px >= 12)) throw new Error(`badge ${JSON.stringify(q)}`);
});
await step("no spoilers: an item only an un-taken job wants has no badge", async () => {
  if (!spoiler) throw new Error("setup: no un-taken job with an item of its own");
  await closePack();
  await G((id) => window.__ui.give(id), spoiler);
  await openPack();
  const q = await badgeOf(spoiler);
  if (!q.cell) throw new Error(`no ${spoiler} in the pack`);
  if (q.text !== null) throw new Error(`${spoiler} shows ${q.text}`);
});
if (SHOTS) await p.screenshot({ path: `${SHOTS}/questbadge-pack-720p.png` });
await finishSuite(checks, b, errs);
