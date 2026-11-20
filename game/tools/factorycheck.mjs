// The factory floor's models in the running game (Progression v0.2; the contract is src/game/home/factory-models.md).
// Setup goes through ?dev: a save with the four lines, the generator, the ammo press and the Fence's window built and
// something waiting on every tray. Then, on the built game:
//   nodes    every line's model has the named nodes the game drives, as direct finds from its root
//   trays    the slots shown equal the batches waiting (home/bunker.ts -> showTray)
//   motion   conveyor rollers and the coupon press's printing rollers turn, the filler nozzle and the press ram bob
//            inside their travel, the heat lamp pulses
//   fence    the roulette wheel (with its rotor) and the coin sit on the counter
// node tools/factorycheck.mjs [--shots DIR]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://127.0.0.1:5358";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "warning" && /blockout|kit missing/.test(m.text())) errs.push(m.text());
});
let failed = 0;
const log = (ok, name, note = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
};
const G = (fn, arg) => p.evaluate(fn, arg);

await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
await G(() => {
  const s = window.__G.save,
    u = () => crypto.randomUUID();
  s.lookDone = true;
  s.money = 500;
  s.econ.lifetime = 9000;
  s.econ.reviewed = 9;
  s.base.items = [
    { uid: 1, def: "fence", x: -13, z: -12, r: 0 },
    { uid: 2, def: "ripen", x: -8, z: -4, r: 0 },
    { uid: 3, def: "bottler", x: -4, z: -4, r: 0 },
    { uid: 4, def: "scrappress", x: 1, z: -4, r: 0 },
    { uid: 5, def: "coupon", x: 5, z: -4, r: 0 },
    { uid: 6, def: "generator", x: 9, z: -4, r: 0 },
    { uid: 7, def: "press", x: 1, z: 0, r: 0 },
  ];
  s.base.next = 8;
  const line = (tray, cash = 0, rounds = 0) => ({ tier: 3, staff: 1, tray, cash, rounds, runs: [] });
  s.econ.lines = {
    ripen: line(Array.from({ length: 3 }, () => `premium_bunch@${u()}`)),
    bottler: line(Array.from({ length: 4 }, () => `smoothie@${u()}`)),
    scrappress: line(
      Array.from({ length: 2 }, () => `machine_parts@${u()}`),
      0,
      20,
    ),
    coupon: line([], 110),
  };
  localStorage.setItem("bv_g1", JSON.stringify(s));
});
await p.goto(`${BASE}/game.html?dev`);
await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home?.model, null, { timeout: 120000 });
await p.waitForTimeout(1200);
await p.keyboard.press("Escape"); // the Performance Review for the net worth the setup grants
await G(() => window.__g.home.pos.set(0.5, 0, 0.5));
await p.waitForTimeout(1500);

const WANT = {
  ripen: { uid: 2, nodes: ["ripening_racks", "heat_lamp"], rollers: 6, spin: 6, bob: null, batches: 3 },
  bottler: {
    uid: 3,
    nodes: ["bottle_line", "filler_nozzle"],
    rollers: 9,
    spin: 9,
    bob: ["filler_nozzle", 0.08],
    batches: 2,
  },
  scrappress: { uid: 4, nodes: ["press_bed", "press_ram"], rollers: 6, spin: 6, bob: ["press_ram", 0.22], batches: 2 },
  coupon: {
    uid: 5,
    nodes: ["printer_roller_0", "printer_roller_1", "coupon_stack", "ink_tank"],
    rollers: 6,
    spin: 8,
    bob: null,
    batches: 5,
  },
};
const probe = (uid) =>
  G((id) => {
    const o = window.__g.home.model(id);
    if (!o) return null;
    const has = (n) => !!o.getObjectByName(n),
      names = [];
    o.traverse((c) => {
      if (c.name) names.push(c.name);
    });
    const rollers = names.filter((n) => /^roller_\d+$/.test(n)).length,
      slots = [0, 1, 2, 3, 4, 5].map((i) => o.getObjectByName(`tray_slot${i}`)?.visible ?? null);
    const r0 = o.getObjectByName("roller_0"),
      pr = o.getObjectByName("printer_roller_0"),
      lamp = o.getObjectByName("heat_lamp");
    const bob = (o.userData.bob ?? []).map((q) => ({ name: q.o.name, y: q.o.position.y, rest: q.y, amp: q.amp }));
    return {
      name: o.name,
      common: ["hopper", "conveyor", "output_tray", "machine"].filter((n) => !has(n)),
      has: Object.fromEntries(names.map((n) => [n, true])),
      rollers,
      slots,
      spin: (o.userData.spin ?? []).length,
      bob,
      rz: r0?.rotation.z ?? null,
      prx: pr?.rotation.x ?? null,
      lamp: lamp?.scale.x ?? null,
      lampSet: o.userData.lamp === lamp && !!lamp,
    };
  }, uid);
for (const [id, w] of Object.entries(WANT)) {
  const a = await probe(w.uid);
  if (!a) {
    log(false, `${id}: the model is in the scene`);
    continue;
  }
  const missing = [...a.common, ...w.nodes.filter((n) => !a.has[n])];
  log(
    missing.length === 0 && a.rollers === w.rollers,
    `${id}: every named node is there`,
    missing.length ? "missing " + missing : `${a.rollers} rollers, 6 tray slots`,
  );
  log(
    a.slots.every((v) => v !== null) &&
      a.slots.filter(Boolean).length === w.batches &&
      a.slots.slice(0, w.batches).every(Boolean),
    `${id}: the tray shows ${w.batches} of 6 slots`,
    JSON.stringify(a.slots),
  );
  log(
    a.spin === w.spin &&
      (w.bob
        ? a.bob.length === 1 && a.bob[0].name === w.bob[0] && Math.abs(a.bob[0].amp - w.bob[1]) < 1e-6
        : a.bob.length === 0),
    `${id}: moving parts registered`,
    `${a.spin} spinners${w.bob ? ", " + w.bob[0] + " bobs " + w.bob[1] : ""}`,
  );
  // motion: sample for a second and a half
  const ys = [],
    lamps = [];
  let rz1 = a.rz,
    prx1 = a.prx;
  for (let k = 0; k < 15; k++) {
    await p.waitForTimeout(100);
    const q = await probe(w.uid);
    rz1 = q.rz;
    prx1 = q.prx;
    if (q.bob[0]) ys.push(q.bob[0].y);
    if (q.lamp !== null) lamps.push(q.lamp);
  }
  log(
    Math.abs(rz1 - a.rz) > 0.5,
    `${id}: the conveyor's rollers turn`,
    `roller_0 turned ${(rz1 - a.rz).toFixed(2)} rad`,
  );
  if (w.bob) {
    const rest = a.bob[0].rest,
      lo = Math.min(...ys),
      hi = Math.max(...ys);
    log(
      hi <= rest + 1e-6 && lo >= rest - w.bob[1] - 1e-6 && hi - lo > w.bob[1] * 0.5,
      `${id}: ${w.bob[0]} bobs inside its travel`,
      `y ${lo.toFixed(3)} .. ${hi.toFixed(3)}, rest ${rest.toFixed(3)}`,
    );
  }
  if (id === "coupon")
    log(
      Math.abs(prx1 - a.prx) > 0.5,
      "coupon: the printing rollers turn on the generator's power",
      `${(prx1 - a.prx).toFixed(2)} rad`,
    );
  if (id === "ripen")
    log(
      a.lampSet && Math.max(...lamps) - Math.min(...lamps) > 0.03,
      "ripen: the heat lamp pulses",
      `scale ${Math.min(...lamps).toFixed(3)} .. ${Math.max(...lamps).toFixed(3)}`,
    );
}
{
  const f = await G(() => {
    // the Fence's counter is his alcove's station now (research/look/vault/PROGRESSION.md), not a built facility
    const o = window.__g.home.station("fence"),
      w = o?.getObjectByName("roulette_wheel");
    const t = w?.getObjectByName("roulette_top"),
      c = o?.getObjectByName("fence_coin");
    const props = o?.getObjectByName("fence_props");
    const wp = (q) => {
      if (!q) return null;
      const v = q.getWorldPosition(new q.position.constructor());
      return [v.x - o.position.x, v.y, v.z - o.position.z].map((x) => +x.toFixed(3));
    };
    let meshes = 0;
    props?.traverse((m) => {
      if (m.isMesh) meshes++;
    });
    return { props: !!props, wheel: wp(w), top: !!t && t.parent !== w.parent, coin: wp(c), meshes };
  });
  log(
    f.props && !!f.wheel && f.top && !!f.coin && f.meshes >= 5,
    "the Fence's wheel (with its rotor) and coin are on his counter",
    JSON.stringify(f),
  );
  log(
    !!f.wheel && Math.abs(f.wheel[1] - 1.07) < 0.01 && !!f.coin && Math.abs(f.coin[1] - 1.095) < 0.01,
    "they stand on the marble top (y 1.07)",
  );
}
if (SHOTS) {
  await p.screenshot({ path: `${SHOTS}/ingame_floor.png` });
  await G(() => window.__g.home.pos.set(-9.6, 0, -9.2));
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${SHOTS}/ingame_fence.png` });
}
log(errs.length === 0, "no page errors, no blockout fallback", errs.join(" | ").slice(0, 300));
await b.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
