// The co-op prototype's end-to-end test (research/coop/PROTO.md): two browser contexts, a host and a guest, each on its
// own fresh save. The host clicks Host at the Banana Express and reads the invite link; the guest opens it; the host
// launches; both raid the same island. The guest moves (predicted, checked against the host), shoots a target the host
// owns until the host knocks it out, both search a crate (each their own roll), both extract, and each save settles on
// its own. 0 page errors on either page.
//   DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/coop/cooptest.mjs
//   [--netsim 150,5]   the bad network: 150 ms round trip, 5% loss, on both sides (net/conditioner.ts)
//   [--shots DIR] [--video DIR] [--headed]   captures; the numbers print as one JSON line at the end
// The signalling mailbox (tools/net/signal-core.mjs) answers the game's /signal requests inside this process.
import { chromium } from "playwright-core";
import { createSignal } from "../net/signal-core.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const NETSIM = arg("--netsim");
const SHOTS = arg("--shots");
const VIDEO = arg("--video");
const extra = `${NETSIM ? `&netsim=${NETSIM}` : ""}`;

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: !process.argv.includes("--headed"),
  // raw local addresses as ICE candidates: two contexts of one browser reach each other without mDNS
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-features=WebRtcHideLocalIpsWithMdns"],
});
const signal = createSignal();
let failed = 0;
const log = (ok, name, note = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
};
async function page(name) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...(VIDEO ? { recordVideo: { dir: VIDEO, size: { width: 1280, height: 720 } } } : {}),
  });
  await ctx.route(`${BASE}/signal/**`, async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    const out = signal.handle(
      req.method(),
      url.pathname.slice("/signal".length),
      url.searchParams,
      req.postData() ?? "",
    );
    await route.fulfill({ status: out.status, contentType: "application/json", body: JSON.stringify(out.body) });
  });
  const p = await ctx.newPage();
  p.errs = [];
  p.on("pageerror", (e) => p.errs.push(String(e)));
  p.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) p.errs.push(`console: ${m.text()}`);
  });
  p.label = name;
  return p;
}
const until = async (p, fn, arg, ms = 10000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await p.evaluate(fn, arg)) return true;
    await p.waitForTimeout(60);
  }
  return false;
};
const shot = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` });
};
/** a fresh save past the creator and the arrival, in the vault */
async function newPlayer(p, url = `${BASE}/game.html?dev&notutorial${extra}`) {
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await p.evaluate(() => {
    const s = window.__G.save;
    s.quests.intro = true;
    localStorage.setItem("bv_g1", JSON.stringify({ ...s, lookDone: true }));
  });
  await p.goto(url);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await until(p, () => window.__g.home.arriving(), null, 6000); // Sal's arrival plays on a save past the tutorial
  await until(p, () => !window.__g.home.arriving(), null, 25000);
  await p.waitForTimeout(600);
}
/** walk into the Banana Express's reach and open its plate */
async function openExpress(p) {
  await p.evaluate(() => window.__g.home.pos.set(0, 0, -8.2));
  await p.waitForTimeout(250);
  await p.keyboard.down("w");
  const near = () =>
    document.getElementById("hp")?.classList.contains("on") &&
    /Banana Express|Departures/.test(document.getElementById("hp").textContent);
  await until(p, near, null, 6000);
  await p.keyboard.up("w");
  await p.waitForTimeout(150);
  await p.keyboard.press("e");
  try {
    await p.waitForSelector(".panel.dest .dcard", { timeout: 15000 });
  } catch (e) {
    await p.screenshot({ path: "/tmp/bv-coop-fail-express.png" });
    console.log("prompt:", await p.evaluate(() => document.getElementById("hp")?.textContent));
    throw e;
  }
}
const debug = (p) => p.evaluate(() => JSON.parse(JSON.stringify({ ...window.__coop.debug(), teleport: undefined })));
const tp = (p, x, z) =>
  p.label === "guest"
    ? p.evaluate(([a, b]) => window.__coop.debug().teleport(a, b), [x, z])
    : p.evaluate(([a, b]) => window.__g.tp(a, b), [x, z]);
const pos = (p) => p.evaluate(() => ({ x: window.__G.pp.x, z: window.__G.pp.z }));
const partnerPos = (p) =>
  p.evaluate(() => {
    const q = window.__g.G.players.find((x) => !x.local);
    return q ? { x: q.pp.x, z: q.pp.z } : null;
  });

const host = await page("host"),
  guest = await page("guest");
const t0 = Date.now();
try {
  // ---- Host and Join
  await newPlayer(host);
  await openExpress(host);
  log(await host.locator('[data-a="coop:host"]').isVisible(), "the Banana Express offers Host a crew");
  await host.click('[data-a="coop:host"]');
  log(
    await until(host, () => /^[A-Z2-9]{6}$/.test(document.querySelector(".crew6-big")?.textContent ?? "")),
    "Host shows a crew code",
  );
  const link = await host.locator(".crew6-link").inputValue();
  log(/\?join=[A-Z2-9]{6}/.test(link), "and an invite link", link);
  await shot(host, "c01-host-code");
  const guestUrl = `${link}&dev&notutorial${extra}`.replace(/^https?:\/\/[^/]+/, BASE);
  await newPlayer(guest, guestUrl);
  log(
    await until(guest, () => window.__coop.debug().state === "connected", null, 20000),
    "the guest opens the link and joins",
  );
  log(
    await until(host, () => window.__coop.debug().state === "connected", null, 5000),
    "the host sees the friend aboard",
  );
  await shot(host, "c02-host-aboard");
  await shot(guest, "c03-guest-joined");

  // ---- the host launches; the guest rides along
  await host.click('.dcard[data-a="dest:beach"]');
  await host.click('button[data-a="launch:beach"]');
  log(await until(host, () => window.__G.scene === "raid", null, 30000), "the host launches to the beach");
  log(
    await until(guest, () => window.__G.scene === "raid", null, 30000),
    "the guest boards and arrives in the same raid",
  );
  log(
    (await until(host, () => window.__g.G.players.length === 2, null, 5000)) &&
      (await until(guest, () => window.__g.G.players.length === 2, null, 5000)),
    "each sees the other's body",
  );
  const seeds = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__g.G.seed)));
  log(seeds[0] === seeds[1], "one island: the guest raids on the host's seed", String(seeds));
  const crates = await Promise.all(
    [host, guest].map((p) =>
      p.evaluate(() => window.__G.crates.map((c) => `${c.id}:${c.x.toFixed(1)},${c.z.toFixed(1)}`).join(";")),
    ),
  );
  log(crates[0] === crates[1], "the crates stand in the same places on both");
  if (process.argv.includes("--dump")) {
    for (const p of [host, guest])
      console.log(
        p.label,
        await p.evaluate(() =>
          window.__G.enemies
            .map((e) => `${e.id}:${e.fauna ?? e.kind}@${e.p.x.toFixed(0)},${e.p.z.toFixed(0)}`)
            .join(" "),
        ),
      );
    process.exit(0);
  }
  await host.waitForTimeout(1500);
  await shot(host, "c04-host-raid");
  await shot(guest, "c05-guest-raid");

  // ---- movement: the guest walks; the host's copy of the body follows
  const g0 = await pos(guest);
  await guest.keyboard.down("d");
  await guest.waitForTimeout(1500);
  await guest.keyboard.up("d");
  await guest.waitForTimeout(800);
  const g1 = await pos(guest),
    h1 = await partnerPos(host);
  const walked = Math.hypot(g1.x - g0.x, g1.z - g0.z),
    agree = Math.hypot(g1.x - h1.x, g1.z - h1.z);
  log(walked > 3, "the guest walks at once (predicted)", `${walked.toFixed(2)} u`);
  log(agree < 0.25, "the host has the guest's body where the guest does", `${agree.toFixed(3)} u apart`);
  await guest.keyboard.down("a");
  await guest.keyboard.down("Space");
  await guest.waitForTimeout(150);
  await guest.keyboard.up("Space");
  await guest.waitForTimeout(900);
  await guest.keyboard.up("a");
  await guest.waitForTimeout(800);
  {
    const a = await pos(guest),
      b = await partnerPos(host);
    log(
      Math.hypot(a.x - b.x, a.z - b.z) < 0.25,
      "after a dash too",
      `${Math.hypot(a.x - b.x, a.z - b.z).toFixed(3)} u apart`,
    );
  }

  // ---- combat: a target the host owns, beside the guest; the guest shoots it down
  const gp = await pos(guest);
  const targetId = await host.evaluate(
    ([x, z]) => {
      const g = window.__g;
      for (let a = 0; a < 6.28; a += 0.5) {
        const px = x + Math.sin(a) * 5,
          pz = z + Math.cos(a) * 5;
        if (g.walkable(px, pz)) return window.__ui.dummy(px, pz, 48, true);
      }
      return window.__ui.dummy(x + 4, z, 48, true);
    },
    [gp.x, gp.z],
  );
  log(
    await until(guest, (id) => window.__G.enemies.some((e) => e.id === id && e.rig.root.visible), targetId, 5000),
    "the guest sees the host's target",
  );
  const aimAt = () =>
    guest.evaluate((id) => {
      const e = window.__G.enemies.find((q) => q.id === id);
      const v = e.p
        .clone()
        .setY(e.p.y + 1.1)
        .project(window.__g.G.stage.camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    }, targetId);
  let clicks = 0;
  while (clicks < 40 && !(await host.evaluate((id) => window.__G.enemies.find((e) => e.id === id)?.down, targetId))) {
    const s = await aimAt();
    await guest.mouse.move(s.x, s.y);
    await guest.waitForTimeout(120);
    await guest.mouse.down();
    await guest.waitForTimeout(40);
    await guest.mouse.up();
    clicks++;
    if (clicks % 8 === 0) await guest.keyboard.press("r");
    await guest.waitForTimeout(260);
  }
  log(
    await host.evaluate((id) => window.__G.enemies.find((e) => e.id === id)?.down, targetId),
    "the host knocks the target out from the guest's shots",
    `${clicks} pulls`,
  );
  await guest.waitForTimeout(600);
  const gs = (await debug(guest)).guest;
  log(
    gs.hitsMine > 0 && gs.killsMine === 1,
    "the guest gets its hits and the knockout",
    `hits ${gs.hitsMine}, KOs ${gs.killsMine}`,
  );
  log(
    await until(guest, (id) => window.__G.enemies.find((e) => e.id === id)?.down, targetId, 3000),
    "the guest sees it fall",
  );
  const by = await host.evaluate(() => window.__g.G.players.find((p) => !p.local).log.kills);
  log(
    Object.values(by).reduce((a, b) => a + b, 0) === 1,
    "the host credits the knockout to the guest's body",
    JSON.stringify(by),
  );
  await shot(guest, "c06-guest-ko");

  // ---- loot: each searches a crate of their own
  for (const p of [host, guest]) {
    const spot = await p.evaluate(() => {
      const g = window.__g,
        me = window.__G.pp;
      const list = window.__G.crates
        .filter((c) => c.kind !== "body" && !c.fixed)
        .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
      for (const c of list)
        for (let r = 0.7; r <= 1.5; r += 0.2)
          for (let a = 0; a < 6.28; a += 0.4) {
            const x = c.x + Math.sin(a) * r,
              z = c.z + Math.cos(a) * r;
            if (g.walkable(x, z)) return { id: c.id, x, z };
          }
      return null;
    });
    await tp(p, spot.x, spot.z);
    await p.waitForTimeout(700);
    await p.keyboard.press("e");
    const opened = await until(p, () => !!document.querySelector(".lv"), null, 4000);
    const cell = ".lv-them button[aria-label]";
    const found = opened && (await until(p, (sel) => !!document.querySelector(sel), cell, 20000));
    const before = await p.evaluate(() => window.__G.pack.length);
    if (found) {
      const bb = await p.locator(cell).first().boundingBox();
      await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
    }
    const took = await until(p, (n) => window.__G.pack.length > n, before, 3000);
    log(opened && found && took, `the ${p.label} searches a crate and takes what's in it`);
    await shot(p, `c07-${p.label}-loot`);
    await p.keyboard.press("e");
    await p.waitForTimeout(300);
  }

  // ---- extract: each on their own
  const packs = {};
  for (const p of [guest, host]) {
    packs[p.label] = await p.evaluate(() => window.__G.pack.length);
    const ex = await p.evaluate(() => window.__g.exits().find((e) => e.id === "hatch"));
    await tp(p, ex.x + 8, ex.z - 4);
    await p.waitForTimeout(500);
    await tp(p, ex.x, ex.z);
  }
  log(await until(guest, () => window.__G.scene === "bunker", null, 20000), "the guest extracts and comes home");
  log(await until(host, () => window.__G.scene === "bunker", null, 20000), "the host extracts and comes home");
  for (const p of [host, guest]) {
    const s = await p.evaluate(() => {
      const sv = JSON.parse(localStorage.getItem("bv_g1"));
      const last = sv.settlements?.at(-1);
      return { raids: sv.raids, reason: last?.reason, kept: last?.kept?.length ?? 0, active: !!sv.activeRaid };
    });
    log(
      s.raids === 1 && s.reason === "hatch" && s.kept >= packs[p.label] && !s.active,
      `the ${p.label}'s own save settled the extraction`,
      JSON.stringify(s),
    );
  }
  await shot(guest, "c08-guest-payout");
  await shot(host, "c09-host-payout");

  // ---- the numbers
  const secs = (Date.now() - t0) / 1000;
  const [hd, gd] = await Promise.all([debug(host), debug(guest)]);
  const g = gd.guest;
  const numbers = {
    netsim: NETSIM ?? "none",
    seconds: Math.round(secs),
    corrections: g.corrections,
    rubberBands: g.rubberBands,
    checks: g.checks,
    meanErr: +(g.errSum / Math.max(1, g.checks)).toFixed(4),
    maxErr: +g.errMax.toFixed(3),
    replays: g.replays,
    snapshots: g.snapshots,
    hostMissedCommands: hd.host.missed,
    hostCatchUps: hd.host.caughtUp,
    unknownEnemies: g.unknownEnemies,
    rosterRemoved: g.rosterRemoved,
    hostUpKBs: hd.traffic ? +(hd.traffic.sentBytes / 1024 / secs).toFixed(2) : null,
    guestUpKBs: gd.traffic ? +(gd.traffic.sentBytes / 1024 / secs).toFixed(2) : null,
    hostPackets: hd.traffic?.sentPackets,
    guestPackets: gd.traffic?.sentPackets,
  };
  console.log("NUMBERS " + JSON.stringify(numbers));
} catch (e) {
  log(false, "the run finished", String(e?.stack ?? e));
} finally {
  for (const p of [host, guest])
    log(p.errs.length === 0, `0 page errors on the ${p.label}`, p.errs.slice(0, 5).join(" | "));
  await host.context().close();
  await guest.context().close();
  await browser.close();
}
console.log(`\ncooptest: ${failed ? `${failed} FAILED` : "all passed"}`);
process.exitCode = failed ? 1 : 0;
