// The vault that grows with you (research/look/vault/PROGRESSION.md), checked in the running game and captured.
// Setup through ?dev; what's under test is the game's own behaviour:
//   start    a new vault is the arrival corner only: the pod and its board, the blueprint desk, the lockers (no mirror
//            action), Barney's armchair; no sell counter, no Sal, no Dial, no market board on the HUD
//   arrivals the Fence after a first extraction, Sal when the tutorial is skipped, Dial after "Office Supplies": each
//            plays its scene once (walk in, the station lands, a line), then its station works
//   build    build mode: a card shows have/need, the ghost over open floor, a click pays bananas and materials
//   keep     with a plan pinned, the Fence's "Sell everything" keeps its planks back and says so
//   raid     the plan's missing plank wears the wrench in the pack; the two route containers are there and hold a plank
//   end      a vault at the demo's end: everyone moved in, a dozen builds, levels
// Captures go to --shots DIR (the empty vault, each arrival, placing a station, the demo's end, one corner before and
// after). node tools/progressionshots.mjs --shots DIR   BASE=... (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const b = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
let failed = 0;
const log = (ok, name, note = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
};
const G = (fn, arg) => p.evaluate(fn, arg);
const until = async (fn, arg, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await G(fn, arg)) return true;
    await p.waitForTimeout(50);
  }
  return false;
};
const ui = (on) => G((v) => { document.getElementById("ui").style.opacity = v ? "" : "0"; }, on);
const shot = async (name, wait = 350, hideUi = false) => {
  if (!SHOTS) return;
  if (hideUi) await ui(false);
  await p.waitForTimeout(wait);
  await p.screenshot({ path: `${SHOTS}/${name}.png` });
  if (hideUi) await ui(true);
};
/** the vault camera's close shot: [focus x, y, z, distance, pitch deg] (home/bunker.ts camShot) */
const camAt = (f) => G(([x, y, z, d, pitch]) => {
  const c = window.__g.home.cam;
  Object.assign(c, { w: 1, dist: d, pitch, yaw: null });
  c.focus.set(x, y, z);
}, f);
const camOff = () => G(() => { window.__g.home.cam.w = 0; });
const OVERVIEW = [1, 0, -5, 47, 56], CORNER = [-9, 0.6, -9.5, 15, 42];
const u = () => crypto.randomUUID();
/** a fresh save, patched, loaded into the vault */
async function vault(patch, query = "") {
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await G((pt) => {
    const s = window.__G.save;
    delete s.activeRaid;
    delete s.deployReceipt;
    const quests = { ...s.quests, intro: true, ...(pt.quests ?? {}) };
    localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true, ...pt, quests }));
  }, patch);
  await p.goto(`${BASE}/game.html?dev${query}`);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home?.cam, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
}
const stations = () => G(() => window.__g.home.stations().map((s) => s.id));
const refresh = () => G(() => window.__g.home.refresh());

// ---------------------------------------------------------------- the start state
await vault({ money: 0 });
{ const st = await stations();
  const has = (id) => st.includes(id);
  log(has("deploy") && has("blueprints") && has("locker") && has("barney"), "the arrival corner: pod, board, blueprint desk, lockers, Barney", st.join());
  log(!has("sell") && !has("sal") && !has("radio") && !has("bench") && !has("mirror"), "no counter, no Sal, no Dial, no workbench, no mirror");
  log(!(await p.locator(".mkt3").count()), "no market board on the HUD before one is built");
  log(await G(() => window.__G.save.base.items.length === 0), "nothing built"); }
await camAt(CORNER); await shot("p01-corner-start", 900, true);
await camAt(OVERVIEW); await shot("p02-empty-vault", 900, true); await camOff();
// the lockers have no mirror until you build one
await G(() => window.__g.home.pos.set(-7, 0, -10.8)); await p.waitForTimeout(200);
await p.keyboard.press("e");
log(await until(() => !!document.querySelector(".lv"), null, 3000), "E at the lockers opens your gear");
log(!/Change your look/.test(await p.locator(".lv").innerText()), "and there's no mirror to change your look at yet");
await p.keyboard.press("Escape"); await p.waitForTimeout(300);

// ---------------------------------------------------------------- the arrivals, one by one
/** make someone due, watch the scene, check their station afterwards */
async function arrival(name, make, station, frames) {
  await G(make); await refresh();
  log(await until(() => window.__g.home.arriving(), null, 5000), `${name}: the scene starts`);
  for (const [t, file] of frames) { await p.waitForTimeout(t); await shot(file, 0); }
  log(await until(() => !window.__g.home.arriving(), null, 20000), `${name}: the scene ends`);
  log((await stations()).includes(station), `${name}: the station works (${station})`);
  log(await G(() => !!document.querySelector(".npc3-bark")), `${name}: says a line as it lands`);
}
await arrival("the Fence", () => { window.__G.save.stats.extracts = 1; }, "sell", [[1500, "p03-fence-walks-in"], [2300, "p04-fence-lands"]]);
await p.waitForTimeout(1500);
await arrival("Sal", () => { window.__G.save.quests.tutorial = "skipped"; }, "sal", [[1500, "p05-sal-walks-in"], [2300, "p06-sal-lands"]]);
log(await G(() => !!window.__G.stage.scene.getObjectByName("plant_newspaper")?.parent), "Sal's newspaper is on his desk");
await p.waitForTimeout(1500);
await arrival("Dial", () => { window.__G.save.quests.done.push("sal_supplies"); }, "radio", [[1500, "p07-dial-walks-in"], [2300, "p08-dial-lands"]]);
await p.reload(); await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 }); await p.waitForTimeout(1500);
log(!(await G(() => window.__g.home.arriving())), "a reload replays no scene");

// ---------------------------------------------------------------- placing a station in build mode
await G(() => {
  const s = window.__G.save, u2 = () => crypto.randomUUID();
  s.money = 200;
  s.reserved.push(...["plank", "plank", "plank", "vine_rope"].map((id) => `${id}@${u2()}`));
  window.__g.home.refresh();
});
await p.keyboard.press("b"); await p.waitForSelector(".bld3-cat"); await p.waitForTimeout(400);
await p.click('.bcard[data-b="bench"]');
{ const s = await G(([x, z]) => window.__g.home.build.cellToScreen(x, z), [-4, -6]);
  await p.mouse.move(s.x - 30, s.y - 20); await p.mouse.move(s.x, s.y, { steps: 6 }); await p.waitForTimeout(200); }
log((await G(() => window.__g.home.build.state().cursor.ok)), "the workbench ghost fits on open floor");
await shot("p09-build-ghost", 300);
{ const m0 = await G(() => window.__G.save.money);
  await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(300);
  const m1 = await G(() => window.__G.save.money), left = await G(() => window.__G.save.reserved.filter((i) => i.startsWith("plank")).length);
  log(m1 === m0 - 15 && left === 1, "placing it paid 15 and 2 planks", `money ${m0} -> ${m1}, planks left ${left}`); }
await shot("p10-built", 500);
// pin the shelves (2 planks, 1 vine rope): you hold 1 plank and the rope
await p.click('.bpin[data-pin="shelf"]'); await p.waitForTimeout(200);
log(await G(() => window.__G.save.base.pin === "shelf"), "a card's Pin pins its plan");
for (let k = 0; k < 3 && (await G(() => window.__g.home.build.state().mode !== "off")); k++) { await p.keyboard.press("Escape"); await p.waitForTimeout(250); }

// ---------------------------------------------------------------- the Fence keeps the plan's materials back
await G(() => { window.__G.save.reserved.push(`banana@${crypto.randomUUID()}`); window.__g.home.refresh(); });
{ const f = await G(() => window.__g.home.stations().find((s) => s.id === "sell"));
  await G(([x, z]) => window.__g.home.pos.set(x, 0, z + 1.6), [f.x, f.z]); await p.waitForTimeout(300); }
await p.keyboard.press("e"); await p.waitForSelector('button[data-a="sellAll"]');
log(/Kept back for your jobs and your pinned plan: 1 Plank, 1 Vine Rope/.test(await p.locator(".panel").innerText()), "the Fence's plate says what it keeps back");
await shot("p11-fence-keeps", 200);
await p.click('button[data-a="sellAll"]'); await p.waitForTimeout(400);
log(await G(() => ["plank", "vine_rope"].every((id) => window.__G.save.reserved.some((i) => i.startsWith(id))) && !window.__G.save.reserved.some((i) => i.startsWith("banana"))), "Sell everything sold the banana and kept the plank and the rope");

// ---------------------------------------------------------------- in a raid: the wrench, and the first-station route
await G(() => { localStorage.setItem("bv_g1", JSON.stringify(window.__G.save)); });
await p.goto(`${BASE}/game.html?dev&raid&peace`);
await p.waitForFunction(() => window.__G?.scene === "raid" && window.__ui, null, { timeout: 120000 }); await p.waitForTimeout(2000);
{ const route = await G(() => ["beach-wreck", "hut-bench"].map((id) => !!window.__G.crates.find((c) => c.socket === id)));
  log(route.every(Boolean), "both first-station route containers are there this raid", JSON.stringify(route)); }
{ const box = await G(() => { const c = window.__G.crates.find((q) => q.socket === "beach-wreck"); return { x: c.x, z: c.z }; });
  const spot = await G(([x, z]) => { const g = window.__g; for (let r = 0.6; r <= 1.8; r += 0.2) for (let a = 0; a < 6.28; a += 0.39) { const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (g.walkable(px, pz)) return [px, pz]; } return null; }, [box.x, box.z]);
  await G(([x, z]) => window.__g.tp(x, z), spot); await p.waitForTimeout(400);
  await p.keyboard.press("e");
  const cell = '.lv-them button[aria-label="Plank"]';
  log(await until((sel) => !!document.querySelector(sel), cell, 15000), "the beach wreck holds a plank (the route's guarantee)");
  // the pinned shelves need 2 planks and you own 1: the crate's plank wears the plan wrench (MODS_FINDINGS 2)
  log(await until((sel) => !!document.querySelector(`${sel} .plan3`), cell, 3000), "the plank the plan still needs wears the wrench");
  log(/pinned plan: 1 more/.test(await p.locator(`${cell} .plan3`).first().getAttribute("aria-label") ?? ""), "the wrench says how many more");
  await shot("p12-route-plank-wrench", 200);
  const bb = await p.locator(cell).first().boundingBox(); await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(400);
  log(await G(() => window.__G.pack.some((i) => i.startsWith("plank"))), "taken into the pack");
  log(!(await p.locator(".lv .plan3").count()), "with the plan covered (stash and pack), no wrench is left");
  await p.keyboard.press("e"); await p.waitForTimeout(300); }

// ---------------------------------------------------------------- the vault at the demo's end
const END_ITEMS = [["bench", -6, -6], ["med", -11, -7], ["shelf", -15, -6], ["stash", -15, -3], ["stash", -15, 0],
  ["generator", 6, -6], ["press", 9, -6], ["trophy", 13, -8], ["market", 4, -7], ["mirror", -9, -9], ["desk", -3, 2],
  ["plant", -5, 2], ["plant", 2, 2], ["ripen", 6, 0]];
const done = ["barney_legs", "barney_pod", "barney_crate", "barney_note", "barney_fight", "barney_home", "barney_window",
  "barney_sell", "barney_bench", "sal_roadmap", "sal_office", "sal_supplies", "radio_static", "sal_payroll", "radio_gang",
  "radio_flare", "fence_quiet", "barney_bottles", "dial_crate"];
await vault({
  money: 640, raids: 8, salMovedIn: true, trophies: ["golden_banana", "keeper_carving"], stats: { extracts: 7, bonkOuts: 1, best: 380 },
  base: { v: 2, next: END_ITEMS.length + 1, tokens: {}, levels: { bench: 2, shelf: 2 }, items: END_ITEMS.map(([def, x, z], i) => ({ uid: i + 1, def, x, z, r: 0 })) },
  quests: { tutorial: "done", done, active: [], tracked: null, notes: ["note_foreman_ledger", "note_crate_label", "note_trust_page"],
    unlocks: ["npc:fence", "npc:sal", "npc:radio", "fac:market", "fac:trophy", "fac:press", "fac:ripen", "fac:scrappress", "prop:bottlerack", "stash:trust", "flag:salMovedIn"],
    seen: ["arrive:fence", "arrive:sal", "arrive:radio", "line:investor"] },
});
{ const n = await G(() => window.__G.save.base.items.length);
  log(n === END_ITEMS.length, "every demo-end build stands where it was laid out", `${n} of ${END_ITEMS.length}`);
  const st = await stations();
  log(["sell", "sal", "radio", "bench", "shelf", "stash", "med", "generator", "press", "trophies", "market", "mirror"].every((id) => st.includes(id)), "everyone has moved in and every station works");
  log(await p.locator(".mkt3").count() === 1, "the market board's movers are on the HUD once it's built"); }
await camAt(OVERVIEW); await shot("p14-vault-demo-end", 1200, true);
await camAt(CORNER); await shot("p15-corner-end", 900, true); await camOff();

if (errs.length) { console.log("page errors:", errs.slice(0, 5)); failed++; }
await b.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
