// Every placed body stands where it makes sense (Moo, 2026-11-28: "we set the characters to stand on places that make
// sense like in the base too right they shouldnt be put into the walls"). The game lists its own bodies and judges them
// (src/game/dev/placement.ts): the vault's cast, the hero's vault spawn and the pod's pad, the raid's Grove Keeper,
// every entry point and the co-op guest's spot beside it. A body fails if it clips a wall or prop, stands inside one,
// floats or sinks, faces a wall, or build mode would let a facility go on its cell.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/placecheck.mjs
// Uses ?fresh in its own browser only (never on 5318). Exit 1 on any failure.
import { launch, BASE } from "./raidpage.mjs";
import { FULL_VAULT, errPage, openOnSave, vaultReady } from "./vaultfixture.mjs";
import { createChecks, enterFreshVault, finishSuite, runTask, pass } from "./test-helpers.mjs";

if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const b = await launch(),
  checks = createChecks(),
  errs = [];

/** one task per body: a returned string is the failure */
async function judgeAll(p, scene) {
  const list = await p.evaluate(() => window.__g.placement().then((m) => m.report()));
  for (const v of list) {
    const r = await runTask(() => (v.bad.length ? v.bad.join("; ") : pass(`${v.x}, ${v.z}`)));
    checks.log(r.ok, `${scene} ${v.who}`, r.note);
  }
  return list.length;
}
/** the hero walks straight into each NPC, then talks to each from beside it, facing away (Moo's Barney shot: the
 *  hero stood inside Barney through the whole dialogue) */
async function bodiesApart(p, scene, talks) {
  for (const v of await p.evaluate(() => window.__g.placement().then((m) => m.walkInto()))) {
    const r = await runTask(() => (v.bad.length ? v.bad.join("; ") : pass()));
    checks.log(r.ok, `${scene} walk into ${v.who}`, r.note);
  }
  for (const [id, bearing, d] of talks) {
    const station = await p.evaluate(
      ([id, a, d]) => window.__g.placement().then((m) => m.standBy(id, a, d)),
      [id, bearing, d],
    );
    await p.evaluate((s) => window.__g.home.open(s), station);
    await p.waitForTimeout(700);
    const v = await p.evaluate((id) => window.__g.placement().then((m) => m.talkVerdict(id)), id);
    const r = await runTask(() => (v.bad.length ? v.bad.join("; ") : pass(`${v.x}, ${v.z}`)));
    checks.log(r.ok, `${scene} ${v.who} from ${bearing} rad`, r.note);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(400);
  }
}
// 1. the vault at the demo's end: everyone moved in, Barney in his armchair corner
{
  const { p, errs: e } = await openOnSave(b, BASE, FULL_VAULT, { w: 1280, h: 720 });
  await vaultReady(p);
  await p.waitForTimeout(1200);
  checks.log((await judgeAll(p, "full vault")) >= 6, "full vault: the census found the cast and the hero's spots");
  await bodiesApart(p, "full vault", [
    ["barney", 0, 0.75],
    ["barney", 1.6, 0.75],
    ["barney", -0.9, 0.75],
    ["fence", 0, 1.5],
    ["sal", 0, 1.4],
    ["radio", 0, 1.4],
  ]);
  errs.push(...e);
  await p.close();
}
// 2. the vault while Barney teaches: he stands by the pod's landing spot
{
  const p = await errPage(b, errs);
  await enterFreshVault(p, BASE, `${BASE}/game.html?dev`, { tutorial: "on" }); // Barney teaches
  await vaultReady(p);
  await p.waitForTimeout(1200);
  const teaching = await p.evaluate(() => window.__g.home.stations().some((s) => s.id === "talk"));
  checks.log(teaching, "tutorial vault: Barney is teaching (free-standing)");
  await judgeAll(p, "tutorial vault");
  await bodiesApart(p, "tutorial vault", [
    ["barney", 0, 0.75],
    ["barney", 2.4, 0.75],
  ]);
  await p.close();
}
// 3. a raid: the Keeper, every entry point and the guest's spot beside each
{
  const p = await errPage(b, errs);
  await p.goto(`${BASE}/game.html?fresh=1&raid=1&dev&peace=1&nofauna=1`);
  await p.waitForFunction(() => window.__g?.G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  checks.log((await judgeAll(p, "raid")) >= 3, "raid: the census found the Keeper and the entry points");
  await bodiesApart(p, "raid", []);
  await p.close();
}
// 4. no silent loss: a save from before with a palm on Barney's armchair spot. The palm goes to storage, a notice says
//    so once on arrival, and the Notes log keeps it
{
  const items = [...FULL_VAULT.base.items, { uid: 99, def: "plant", x: -14, z: -11, r: 0 }];
  const { p, errs: e } = await openOnSave(b, BASE, { ...FULL_VAULT, base: { ...FULL_VAULT.base, items, next: 100 } });
  await vaultReady(p);
  const notice = await p
    .waitForFunction(() => document.querySelector("#ui > .panel.moved")?.textContent ?? "", null, { timeout: 20000 })
    .then((h) => h.jsonValue())
    .catch(() => "");
  const r = await runTask(() =>
    /Barney needed his spot back\. Your Potted Palm is in storage\./.test(notice)
      ? pass()
      : `notice: ${JSON.stringify(notice.slice(0, 160))}`,
  );
  checks.log(r.ok, "moved build: the vault says so on arrival", r.note);
  const saved = await p.evaluate(() => ({
    palms: window.__G.save.base.items.filter((i) => i.def === "plant" && i.x === -14 && i.z === -11).length,
    token: window.__G.save.base.tokens.plant ?? 0,
    seen: (window.__G.save.base.moved ?? []).every((m) => m.seen),
  }));
  checks.log(!saved.palms && saved.token >= 1 && saved.seen, "moved build: in storage, told", JSON.stringify(saved));
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  await p.evaluate(() => window.__g.placement().then((m) => m.openNotes()));
  const log = await p
    .waitForFunction(() => document.querySelector(".panel.qlog .jlog6")?.textContent ?? "", null, { timeout: 5000 })
    .then((h) => h.jsonValue())
    .catch(() => "");
  checks.log(/Moved to storage/.test(log) && /Potted Palm/.test(log), "moved build: listed in the Notes log");
  // told once: reload on the same save, and no notice comes back
  await p.reload();
  await vaultReady(p);
  await p.waitForTimeout(2500);
  checks.log(await p.evaluate(() => !document.querySelector("#ui > .panel.moved")), "moved build: told only once");
  errs.push(...e);
  await p.close();
}
await finishSuite("placecheck", checks, errs, b);
