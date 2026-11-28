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
import { startCast } from "../screencast.mjs";
import { createChecks } from "../test-helpers.mjs";
import { newPlayer, openExpress, until } from "./vault.mjs";

const BASE = process.env.BASE ?? "http://bv.localhost";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const NETSIM = arg("--netsim");
/** the other ending: once the host has extracted, its tab closes; the guest must play on alone */
const HOST_QUITS = process.argv.includes("--host-quits");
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
const checks = createChecks();
const { log } = checks;
async function page(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
  if (VIDEO) p.cast = await startCast(ctx, p);
  return p;
}
const shot = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` });
};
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
  await newPlayer(host, BASE, extra);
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
  await newPlayer(guest, BASE, extra, guestUrl);
  const joined = await until(guest, () => window.__coop.debug().state === "connected", null, 30000);
  log(joined, "the guest opens the link and joins");
  if (!joined) {
    for (const p of [host, guest]) {
      const d = await debug(p);
      console.log(`  ${p.label}: ${d.state} ${d.role} ${d.code} ${d.error}\n    ${d.trace.join("\n    ")}`);
    }
  }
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
  {
    const ids = await Promise.all(
      [host, guest].map((p) =>
        p.evaluate(() => window.__G.enemies.map((e) => `${e.id}:${e.fauna ?? e.kind}`).join(" ")),
      ),
    );
    log(ids[0] === ids[1], "and the same enemies, by id and kind");
  }
  const raidStart = { t: Date.now(), host: (await debug(host)).traffic, guest: (await debug(guest)).traffic };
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
  const kos = (await Promise.all([guest, host].map((p) => p.evaluate((id) => window.__g.koOf(id), targetId)))).join();
  log(kos === "true:kingpin45,false:kingpin45", "the KO record (jobs with a weapon) names the guest and its gun", kos);
  await shot(guest, "c06-guest-ko");

  // ---- loot: each searches a crate of their own (the nearest that has something to take)
  for (const p of [host, guest]) {
    const tried = [];
    let ok = false,
      why = "";
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const spot = await p.evaluate((skip) => {
        const g = window.__g,
          me = window.__G.pp;
        const list = window.__G.crates
          .filter((c) => c.kind !== "body" && !c.fixed && !skip.includes(c.id))
          .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
        for (const c of list)
          for (let r = 0.7; r <= 1.5; r += 0.2)
            for (let a = 0; a < 6.28; a += 0.4) {
              const x = c.x + Math.sin(a) * r,
                z = c.z + Math.cos(a) * r;
              if (g.walkable(x, z)) return { id: c.id, x, z };
            }
        return null;
      }, tried);
      tried.push(spot.id);
      await tp(p, spot.x, spot.z);
      await p.waitForTimeout(700);
      await p.keyboard.press("e");
      const opened = await until(p, () => !!document.querySelector(".lv"), null, 4000);
      const cell = ".lv-them button[aria-label]";
      const found = opened && (await until(p, (sel) => !!document.querySelector(sel), cell, 20000));
      const before = await p.evaluate(() => JSON.stringify(window.__G.pack));
      if (found) {
        const bb = await p.locator(cell).first().boundingBox();
        await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2);
      }
      // a stack can grow without a new cell (ammo into ammo): the pack's contents changing is the take
      ok = found && (await until(p, (b) => JSON.stringify(window.__G.pack) !== b, before, 3000));
      why += `crate ${spot.id}: ${!opened ? "didn't open" : !found ? "nothing revealed" : ok ? "taken" : "take failed"}; `;
      if (ok) await shot(p, `c07-${p.label}-loot`);
      await p.keyboard.press("e");
      await p.waitForTimeout(300);
    }
    log(ok, `the ${p.label} searches a crate and takes what's in it`, why);
  }
  // ---- a hit: an awake bandit beside the guest; the host's knockback reaches the guest as a correction
  {
    const at = await pos(guest);
    const id = await host.evaluate(([x, z]) => window.__ui.spawnOne("bandit", x + 1.5, z).id, [at.x, at.z]);
    log(
      await until(guest, () => window.__coop.debug().guest.hurts > 0, null, 15000),
      "a bandit the host runs hurts the guest",
    );
    await guest.keyboard.down("w");
    await guest.waitForTimeout(700);
    await guest.keyboard.up("w");
    await host.evaluate((i) => {
      const e = window.__G.enemies.find((q) => q.id === i);
      Object.assign(e, { down: true, state: "down", downT: 0 });
      e.vel.set(0, 0, 0);
    }, id);
    await guest.waitForTimeout(800);
    const a = await pos(guest),
      b = await partnerPos(host);
    const hp = await Promise.all([
      guest.evaluate(() => window.__G.hp),
      host.evaluate(() => window.__g.G.players.find((q) => !q.local).hp),
    ]);
    log(
      Math.hypot(a.x - b.x, a.z - b.z) < 0.25,
      "after the knockback both agree where the guest is",
      `${Math.hypot(a.x - b.x, a.z - b.z).toFixed(3)} u`,
    );
    log(Math.abs(hp[0] - hp[1]) < 1 && hp[0] < 100, "and on its health", `${hp[0]} / ${hp[1]}`);
    await shot(guest, "c075-guest-hurt");
  }

  // ---- leaving: the host extracts first and keeps hosting; the guest plays on, then extracts too
  const raidEnd = { t: Date.now(), host: (await debug(host)).traffic, guest: (await debug(guest)).traffic };
  const packs = {};
  // the raid's ways out are drawn per raid (world/exit-pick.ts): the guest must have exactly the host's open ones
  const openIds = (p) =>
    p.evaluate(() =>
      window.__g
        .exits()
        .filter((e) => e.open)
        .map((e) => e.id)
        .join(),
    );
  const hostOpen = await openIds(host);
  const guestOpen = await openIds(guest);
  log(
    hostOpen === guestOpen && hostOpen.length > 0,
    "the guest has the host's open exits",
    `${hostOpen} / ${guestOpen}`,
  );
  const toExit = async (p) => {
    packs[p.label] = await p.evaluate(() => window.__G.pack.length);
    const ex = await p.evaluate(() =>
      window.__g.exits().find((e) => e.open && (e.kind === "hatch" || e.kind === "tube")),
    );
    await tp(p, ex.x + 8, ex.z - 4);
    await p.waitForTimeout(500);
    await tp(p, ex.x, ex.z);
  };
  await toExit(host);
  log(
    await until(host, () => !window.__G.alive && window.__g.G.save.settlements?.length === 1, null, 20000),
    "the host extracts: its save settles",
  );
  await host.waitForTimeout(1500);
  log(await host.evaluate(() => window.__G.scene === "raid"), "and it keeps hosting while the guest is out there");
  {
    const a = await pos(guest);
    let b = a;
    // whichever way is open (the crate the guest searched may have a rock or a barrel beside it)
    for (const key of ["s", "d", "w", "a"]) {
      await guest.keyboard.down(key);
      await guest.waitForTimeout(1200);
      await guest.keyboard.up(key);
      await guest.waitForTimeout(800);
      b = await pos(guest);
      if (Math.hypot(b.x - a.x, b.z - a.z) > 2) break;
    }
    const c = await partnerPos(host);
    log(
      Math.hypot(b.x - a.x, b.z - a.z) > 2 && !!c && Math.hypot(b.x - c.x, b.z - c.z) < 0.25,
      "the guest carries on: it walks, and the host still runs its body",
      `walked ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(2)} u, ${c ? Math.hypot(b.x - c.x, b.z - c.z).toFixed(3) : "no body"} apart`,
    );
  }
  await shot(host, "c08-host-hosting");
  if (HOST_QUITS) {
    await host.close(); // the tab closes: the connection drops mid-raid
    log(
      await until(guest, () => window.__g.G.players.length === 1, null, 15000),
      "the host's tab closes: the guest is alone",
    );
    const a = await pos(guest);
    await guest.keyboard.down("d");
    await guest.waitForTimeout(1200);
    await guest.keyboard.up("d");
    const b = await pos(guest);
    const awake = await guest.evaluate(() => window.__G.enemies.filter((e) => e.active && !e.down).length);
    log(
      Math.hypot(b.x - a.x, b.z - a.z) > 1,
      "and plays on: it walks, its island runs itself again",
      `${awake} enemies awake`,
    );
    await toExit(guest);
    log(
      await until(guest, () => window.__G.scene === "bunker", null, 20000),
      "the guest extracts on its own and comes home",
    );
  } else {
    await toExit(guest);
    log(await until(guest, () => window.__G.scene === "bunker", null, 20000), "the guest extracts and comes home");
    log(await until(host, () => window.__G.scene === "bunker", null, 10000), "and then the host comes home too");
  }
  for (const p of HOST_QUITS ? [guest] : [host, guest]) {
    const s = await p.evaluate(() => {
      const sv = JSON.parse(localStorage.getItem("bv_g1"));
      const last = sv.settlements?.at(-1);
      return { raids: sv.raids, reason: last?.reason, kept: last?.kept?.length ?? 0, active: !!sv.activeRaid };
    });
    log(
      s.raids === 1 && ["hatch", "tube"].includes(s.reason) && s.kept >= packs[p.label] && !s.active,
      `the ${p.label}'s own save settled the extraction`,
      JSON.stringify(s),
    );
  }
  await shot(guest, "c09-guest-payout");
  if (!HOST_QUITS) await shot(host, "c10-host-payout");

  // ---- the numbers
  const secs = (Date.now() - t0) / 1000,
    raidSecs = (raidEnd.t - raidStart.t) / 1000;
  /** KiB/s one side sent during the raid (application payload; DTLS, SCTP, UDP and IP headers come on top) */
  const rate = (side) =>
    raidEnd[side] && raidStart[side]
      ? +((raidEnd[side].sentBytes - raidStart[side].sentBytes) / 1024 / raidSecs).toFixed(2)
      : null;
  const pps = (side) =>
    raidEnd[side] ? +((raidEnd[side].sentPackets - raidStart[side].sentPackets) / raidSecs).toFixed(1) : null;
  const [hd, gd] = await Promise.all([HOST_QUITS ? { host: {}, traffic: null } : debug(host), debug(guest)]);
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
    rosterUnmatched: g.rosterUnmatched,
    raidSeconds: Math.round(raidSecs),
    hostToGuestKiBs: rate("host"),
    guestToHostKiBs: rate("guest"),
    hostPacketsPerS: pps("host"),
    guestPacketsPerS: pps("guest"),
  };
  console.log("NUMBERS " + JSON.stringify(numbers));
} catch (e) {
  log(false, "the run finished", String(e?.stack ?? e));
} finally {
  for (const p of [host, guest])
    log(p.errs.length === 0, `0 page errors on the ${p.label}`, p.errs.slice(0, 5).join(" | "));
  for (const p of [host, guest]) if (p.cast) await p.cast.stop(`${VIDEO}/${p.label}.webm`);
  await host.context().close();
  await guest.context().close();
  await browser.close();
}
console.log(`\ncooptest: ${checks.failed ? `${checks.failed} FAILED` : "all passed"}`);
process.exitCode = checks.failed ? 1 : 0;
