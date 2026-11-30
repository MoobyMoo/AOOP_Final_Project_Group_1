/* eslint-disable max-lines -- standalone Playwright story plant models check */
// The story bible's plant models in the running game (research/story/PLANT_MODELS.md; the vault side is
// src/game/story/plants.ts, the island side src/game/world/storyprops.ts, the raid side src/game/story/raid.ts).
// Setup goes through ?dev. On the built game:
//   vault    the wall panel is the kit model: shut and its crates hidden before "Follow the Crate", leaf at -1.62 rad
//            and twelve dated crates after; the coat hooks carry three numbers, a blank tag and Sal's luggage label;
//            Sal's newspaper lands on his desk when he moves in; the bottle rack stands only after "Bottle Post";
//            none is a stand-in
//   island   the brass plate stands on the hatch's collar, the paperweight on the farmhouse table, the hoarding in
//            the shallows with its canvas quad hidden, the Ferris wheel on its rock in the sea
//   intro    the arrival's first shot holds the wheel, the hoarding and the ferry inside the letterbox
//   raid     opening R-1's panel hangs the printed tape from its chest (HUD strip still shows); the saucer's pod holds
//            the voucher card until the note is taken; the four item models lie on the ground as themselves
// node tools/plantcheck.mjs [--shots DIR]   BASE=http://127.0.0.1:5358 (never 5318 or 5340). Exit 1 on failure.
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
  if (m.type() === "warning" && /stand-in|kit missing/.test(m.text())) errs.push(m.text());
});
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
const ui = (on) =>
  G((v) => {
    document.getElementById("ui").style.opacity = v ? "" : "0";
  }, on);
const shot = async (name, wait = 500) => {
  if (!SHOTS) return;
  await ui(false);
  await p.waitForTimeout(wait);
  await p.screenshot({ path: `${SHOTS}/${name}.png` });
  await ui(true);
};
const QUESTS = { intro: true, tutorial: "skipped", active: [], tracked: null, notes: [], seen: [] };
const save = async (patch) => {
  await p.goto(`${BASE}/game.html?dev&fresh`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await G((pt) => {
    const s = window.__G.save;
    delete s.activeRaid;
    delete s.deployReceipt;
    localStorage.setItem(
      "bv_g1",
      JSON.stringify({ ...s, lookDone: true, money: 300, ...pt, quests: { ...s.quests, ...pt.quests } }),
    );
  }, patch);
};
const vault = async (patch) => {
  await save(patch);
  await p.goto(`${BASE}/game.html?dev`);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home?.cam, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
};
const raid = async (patch, q = "&peace") => {
  await save(patch);
  await p.goto(`${BASE}/game.html?dev&raid${q}`);
  await p.waitForFunction(() => window.__G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
  await p.waitForTimeout(2000);
};
/** the vault's close-shot rig on a point: [focus x, y, z, distance, pitch deg, yaw rad] */
const frame = async (name, f) => {
  if (!SHOTS) return;
  await G(([x, y, z, d, pitch, yaw]) => {
    const h = window.__g.home;
    h.pos.set(-8, 0, -5);
    Object.assign(h.cam, { w: 1, dist: d, pitch, yaw });
    h.cam.focus.set(x, y, z);
  }, f);
  await shot(name, 900);
  await G(() => {
    window.__g.home.cam.w = 0;
  });
};
/** what the vault's plants look like in the scene */
const plants = () =>
  G(() => {
    const sc = window.__G.stage.scene,
      r3 = (v) => [v.x, v.y, v.z].map((q) => +q.toFixed(2));
    const get = (n) => sc.getObjectByName(n),
      map = (o) => !!o?.isMesh && !!o.material?.map;
    const panel = get("plant_wall_panel"),
      hooks = get("plant_coat_hooks"),
      rack = get("plant_bottle_rack"),
      paper = get("plant_newspaper"),
      filing = get("plant_filing");
    const leaf = panel?.getObjectByName("panel_leaf"),
      crates = filing ? filing.children.filter((c) => c.name === "filing_crate") : [];
    return {
      panel: panel && {
        at: r3(panel.position),
        kit: !!panel.getObjectByName("wall_panel_newer"),
        recess: !!panel.getObjectByName("panel_recess"),
        leaf: leaf ? +leaf.rotation.y.toFixed(3) : null,
        hinge: leaf ? r3(leaf.position) : null,
        filing: !!filing?.visible,
        crates: crates.length,
        dated: crates.filter((c) => map(c.getObjectByName("filing_label"))).length,
        rows: [...new Set(crates.map((c) => +c.position.y.toFixed(2)))],
      },
      hooks: hooks && {
        at: r3(hooks.position),
        kit: !!hooks.getObjectByName("wall_coat_hooks"),
        hooks: [0, 1, 2, 3, 4].filter((i) => hooks.getObjectByName(`hook_${i}`)).length,
        tags: [0, 1, 2, 3, 4].filter((i) => hooks.getObjectByName(`tag_${i}`)).length,
        text: [0, 1, 2, 3, 4].map((i) => {
          const l = hooks.getObjectByName(`tag_${i}_label`);
          return !l ? "none" : !l.visible ? "blank" : map(l) ? "text" : "bare";
        }),
      },
      rack:
        rack && rack.parent
          ? {
              at: r3(rack.position),
              kit: !!rack.getObjectByName("fac_bottle_rack"),
              bottles: [0, 1, 2, 3, 4].filter((i) => rack.getObjectByName(`bottle_${i}`)).length,
              string: !!rack.getObjectByName("string_ball"),
            }
          : null,
      paper:
        paper && paper.parent ? { at: r3(paper.position), label: map(paper.getObjectByName("newspaper_label")) } : null,
    };
  });

// ---------------------------------------------------------------- the vault at minute one, before anyone moves in
await vault({ quests: { ...QUESTS, tutorial: "new", done: [], unlocks: [] } });
let v = await plants();
log(
  !!v.panel?.kit && v.panel.recess && v.panel.leaf === 0 && !v.panel.filing,
  "the wall panel is the kit's, shut, its filing hidden",
  JSON.stringify(v.panel),
);
log(
  v.panel?.at.join() === "-15.5,0,-12.5" && v.panel.hinge?.join() === "-0.84,0,0.33",
  "it stands on the back wall behind the armchair, the leaf hinged on its left edge",
);
log(
  !!v.hooks?.kit && v.hooks.hooks === 5 && v.hooks.tags === 5 && v.hooks.text.join() === "text,text,text,blank,text",
  "the coat hooks: five hooks, three numbers, a blank tag, Sal's label",
  JSON.stringify(v.hooks),
);
log(v.rack === null && v.paper === null, "no bottle rack before Bottle Post, no newspaper before Sal moves in");
await frame("p01-panel-shut", [-15.2, 1.2, -12.1, 6.5, 22, -0.25]);
await frame("p02-hooks", [-2.05, 1.62, -12.4, 1.5, 8, 0]);
await frame("p03-hooks-room", [-2.05, 1.3, -12.3, 6, 35, -0.52]);

// ---------------------------------------------------------------- Sal moves in: his paper lands with his desk
await vault({ quests: { ...QUESTS, done: [], unlocks: [] } }); // the tutorial skipped: Sal is due
log(await until(() => window.__g.home.arriving(), null, 6000), "Sal's arrival plays");
v = await plants();
log(v.paper === null, "while he walks in there is no paper yet");
log(await until(() => !window.__g.home.arriving(), null, 20000), "his scene ends");
v = await plants();
const onDesk = !!v.paper?.label && Math.abs(v.paper.at[1] - 0.8) < 0.02;
log(onDesk, "the paper lies on his desk as it lands", JSON.stringify(v.paper));

// ---------------------------------------------------------------- the vault, after Bottle Post and Follow the Crate
await vault({
  salMovedIn: true,
  base: { v: 1, next: 2, tokens: {}, items: [{ uid: 1, def: "sal", x: 10, z: -12, r: 0 }] },
  quests: { ...QUESTS, done: ["dial_crate"], unlocks: ["prop:bottlerack", "flag:salMovedIn"] },
});
v = await plants();
log(
  Math.abs((v.panel?.leaf ?? 0) + 1.62) < 1e-6 && v.panel.filing,
  "after Follow the Crate the leaf stands open at -1.62 rad and the filing shows",
);
log(
  v.panel?.crates === 12 && v.panel.dated === 12 && v.panel.rows.length === 4,
  "twelve dated crates on four shelves",
  JSON.stringify(v.panel?.rows),
);
log(
  !!v.rack?.kit && v.rack.bottles === 5 && v.rack.string,
  "the bottle rack is the kit's: five bottles and the ball of string",
  JSON.stringify(v.rack),
);
log(!!v.rack && v.rack.at[0] - 0.45 > -15.5 + 0.856, "it stands clear of the panel", `rack x ${v.rack?.at[0]}`);
log(
  !!v.paper?.label && Math.abs(v.paper.at[1] - 0.8) < 0.02,
  "Sal's newspaper lies on his desk top with its masthead",
  JSON.stringify(v.paper),
);
{
  const st = await G(() => window.__g.home.stations().filter((s) => s.id === "look").length);
  log(st === 3, "three things to look at: the hooks, the paper, the rack");
}
await frame("p04-panel-open", [-15.2, 1.2, -12.1, 6.5, 22, -0.25]);
await frame("p05-filing", [-15.5, 1.3, -12.3, 3.4, 10, 0.1]);
await frame("p06-rack", [-14.17, 0.6, -12.3, 3.2, 28, -0.3]);
await frame("p07-newspaper", [10.13, 0.85, -10.74, 2.2, 50, -0.3]);
await frame("p08-barney-corner", [-15.0, 0.6, -11.6, 9, 50, -0.52]);

// ---------------------------------------------------------------- the island
await raid({ quests: { ...QUESTS, done: [], unlocks: [] } });
const isle = await G(() => {
  const sc = window.__G.stage.scene,
    r3 = (v) => [v.x, v.y, v.z].map((q) => +q.toFixed(2)),
    get = (n) => sc.getObjectByName(n);
  const plate = get("story_brass_plate"),
    pw = get("story_paperweight"),
    board = get("landmark_billboard"),
    ex = window.__g.exits().find((e) => e.id === "hatch");
  // the wheel is in the world's chunk meshes (their arrays are freed once uploaded): the tallest thing whose bounds
  // reach (90, 126)
  let high = 0;
  sc.traverse((o) => {
    const g = o.isMesh && o.geometry;
    if (!g) return;
    const bb = g.boundingBox,
      bs = g.boundingSphere;
    if (bb && bb.max.y < 40 && bb.min.x < 99 && bb.max.x > 81 && bb.min.z < 135 && bb.max.z > 117)
      high = Math.max(high, bb.max.y);
    else if (!bb && bs && bs.radius < 40 && Math.hypot(bs.center.x - 90, bs.center.z - 126) < bs.radius)
      high = Math.max(high, bs.center.y + bs.radius);
  }); // (the sky and the sea are far bigger)
  return {
    plate: plate && r3(plate.position),
    hatch: [ex.x, ex.z],
    pw: pw && r3(pw.position),
    board: board && { at: r3(board.position), label: board.getObjectByName("billboard_label")?.visible },
    high,
    plateInWalk: window.__g.walkable(-8, 104.2),
  };
});
log(
  !!isle.plate &&
    Math.abs(isle.plate[0] - isle.hatch[0]) < 0.01 &&
    Math.abs(isle.plate[2] - isle.hatch[1] - 0.97) < 0.01,
  "the brass plate stands on the hatch's collar, in front of it",
  JSON.stringify(isle.plate),
);
log(
  !!isle.pw && Math.hypot(isle.pw[0] + 9.35, isle.pw[2] - 10.4) < 0.7 && isle.pw[1] > 0.6 && isle.pw[1] < 1.1,
  "the paperweight is on the office table by its read point",
  JSON.stringify(isle.pw),
);
log(
  !!isle.board && isle.board.label === false,
  "the hoarding is in, its canvas quad hidden (the paint is baked)",
  JSON.stringify(isle.board),
);
log(
  isle.high > 17,
  "the Ferris wheel stands over the sea at (90, 126), 17 m and more",
  `top ${isle.high.toFixed(1)} m`,
);
if (SHOTS) {
  await G(() => window.__g.tp(-9.9, 103.4));
  await shot("p09-hatch-raid", 900);
  await G(() => window.__g.tp(-8.25, 10.25));
  await shot("p10-office-raid", 1200);
  await G(() => window.__g.tp(88, 109));
  await shot("p11-hoarding-raid", 1200);
}

// ---------------------------------------------------------------- R-1's tape and the saucer's voucher
const robot = await G(() => {
  const c = window.__G.crates.find((q) => q.socket === "robot-panel");
  return c ? { x: c.x, z: c.z, slot: !!c.obj?.userData.parts?.tape_slot } : null;
});
log(!!robot?.slot, "R-1 is on the island and has its tape slot", JSON.stringify(robot));
/** stand by a lootable (a walkable spot 1.2 m from it, like tools/factions-input.mjs) */
const stand = (socket) =>
  G((id) => {
    const { G: g, tp, walkable } = window.__g,
      c = g.crates.find((q) => q.socket === id);
    const at = Array.from({ length: 16 }, (_, i) => ({
      x: c.x + Math.sin((i * Math.PI) / 8) * 1.2,
      z: c.z + Math.cos((i * Math.PI) / 8) * 1.2,
    })).find((q) => walkable(q.x, q.z));
    if (at) tp(at.x, at.z);
    return !!at;
  }, socket);
if (robot) {
  await stand("robot-panel");
  await p.waitForTimeout(600);
  log(
    await G(() => !window.__G.crates.find((q) => q.socket === "robot-panel").obj.getObjectByName("prop_tape_strip")),
    "no tape before the panel is opened",
  );
  await shot("p12-r1-shut", 600);
  await p.keyboard.press("e");
  log(
    await until(
      () => window.__ui.lootDebug().open && window.__G.crates.find((q) => q.socket === "robot-panel").started,
      null,
      6000,
    ),
    "E opens R-1's panel",
  );
  const tape = await until(
    () => {
      const o = window.__G.crates.find((q) => q.socket === "robot-panel").obj,
        t = o.getObjectByName("prop_tape_strip"),
        l = t?.getObjectByName("tape_label");
      return !!t && t.parent === o && !!l?.material?.map;
    },
    null,
    3000,
  );
  log(tape, "the tape hangs from the slot on its chest, printed");
  log(
    await until(() => /ASSET LOCATED/.test(document.querySelector(".tape3")?.textContent ?? ""), null, 2000),
    "and the HUD strip still reads ASSET LOCATED",
  );
  {
    const d = await G(() => {
      const o = window.__G.crates.find((q) => q.socket === "robot-panel").obj,
        t = o.getObjectByName("prop_tape_strip"),
        s = o.userData.parts.tape_slot;
      return t ? t.position.distanceTo(s.position) : 9;
    });
    log(d < 1e-6, "the strip's origin is on the slot");
  }
  await p.waitForTimeout(1500);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  await shot("p13-r1-tape", 600);
}
await G(() => window.__ui.revealAlien());
await p.waitForTimeout(400);
const pod = await G(() => {
  const c = window.__G.crates.find((q) => q.socket === "alien-pod");
  return c ? { x: c.x, z: c.z, slot: !!c.obj?.userData.parts?.voucher_slot } : null;
});
log(!!pod?.slot, "the saucer's pod has its voucher slot", JSON.stringify(pod));
if (pod) {
  log(
    await until(
      () => {
        const c = window.__G.crates.find((q) => q.socket === "alien-pod");
        return (
          !!c.obj.getObjectByName("prop_voucher") &&
          c.session.slots.some((s) => s.item.startsWith("note_alien_voucher"))
        );
      },
      null,
      3000,
    ),
    "the voucher card lies in the pod with the note in its search",
  );
  await stand("alien-pod");
  await p.waitForTimeout(600);
  await shot("p13b-pod-shut", 400);
  await p.keyboard.press("e");
  log(
    await until(
      () => window.__ui.lootDebug().open && window.__G.crates.find((q) => q.socket === "alien-pod").started,
      null,
      6000,
    ),
    "E opens the pod",
  );
  await p.waitForTimeout(1600);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  log(
    await G(() => !!window.__G.crates.find((q) => q.socket === "alien-pod").obj.getObjectByName("prop_voucher")),
    "the card is still there with the pod open and the note untaken",
  );
  await shot("p13c-pod-voucher", 600);
  // the note taken out of the search (Take all, the real way): the card goes with it
  await p.keyboard.press("e");
  await until(
    () => {
      const q = window.__G.crates.find((c) => c.socket === "alien-pod").session;
      return window.__ui.lootDebug().open && q.elapsed >= q.duration;
    },
    null,
    30000,
  );
  await p.locator('[data-act="takeall"]').click();
  await p.waitForTimeout(400);
  log(
    await G(() => window.__G.pack.some((i) => i.startsWith("note_alien_voucher"))),
    "Take all puts the voucher note in the pack",
  );
  log(
    await until(
      () => !window.__G.crates.find((q) => q.socket === "alien-pod").obj.getObjectByName("prop_voucher"),
      null,
      2000,
    ),
    "and the card leaves the pod with it",
  );
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
}

// ---------------------------------------------------------------- the item models on the ground
await G(() => {
  window.__g.tp(-20, 100);
});
await p.waitForTimeout(400);
await G(() => window.__ui.lay(["warden_crate", "empty_bottle", "note_bottle_80", "note_alien_voucher"], 1.3));
await p.waitForTimeout(700);
{
  const got = await G(async () => {
    const ok = async (u) => {
      const r = await fetch(u);
      return r.ok ? r.headers.get("content-type") : "missing";
    };
    return {
      icons: await Promise.all(
        ["warden_crate", "empty_bottle", "bottle_note", "voucher"].map((id) => ok(`icons/${id}.png`)),
      ),
      glbs: await Promise.all(
        ["warden_crate", "empty_bottle", "bottle_note", "voucher"].map((id) => ok(`models/items/${id}.glb`)),
      ),
      down: window.__G.pickups.slice(-4).map((q) => q.item.split("@")[0]),
    };
  });
  log(
    got.icons.every((t) => t === "image/png") && got.glbs.every((t) => t !== "missing"),
    "the four icons and the four item models are served",
    got.icons.join(),
  );
  log(
    got.down.join() === "warden_crate,empty_bottle,note_bottle_80,note_alien_voucher",
    "the crate, a bottle, a bottle note and the voucher lie on the sand",
    got.down.join(),
  );
}
await shot("p14-items-ground", 900);

// -------------------------------------- the same, close up (captures only: ?pitch= and ?dist= pull the raid camera in)
if (SHOTS) {
  await raid({ quests: { ...QUESTS, done: [], unlocks: [] } }, "&peace&pitch=30&yaw=-30&dist=8");
  await G(() => window.__g.tp(-9.9, 103.4));
  await shot("c01-plate", 900);
  await G(() => window.__g.tp(-8.3, 10.2));
  await shot("c02-paperweight", 1200);
  await G(() => window.__g.tp(-20, 100));
  await p.waitForTimeout(300);
  await G(() => {
    window.__ui.lay(["warden_crate", "empty_bottle", "note_bottle_80", "note_alien_voucher"], 0.9);
    const q = window.__G.pickups.slice(-4),
      x = q.reduce((a, c) => a + c.p.x, 0) / 4,
      z = q.reduce((a, c) => a + c.p.z, 0) / 4;
    window.__g.tp(x + 0.9, z - 1.3);
  });
  await shot("c05-items", 900);
  // the hero steps to the side once a thing is open, so it is not between the camera and the thing
  const aside = (socket, dx, dz) =>
    G(
      ([id, dx, dz]) => {
        const o = window.__G.crates.find((q) => q.socket === id).obj;
        window.__g.tp(o.position.x + dx, o.position.z + dz);
      },
      [socket, dx, dz],
    );
  await stand("robot-panel");
  await p.waitForTimeout(500);
  await p.keyboard.press("e");
  await until(
    () => window.__G.crates.find((q) => q.socket === "robot-panel").obj.getObjectByName("prop_tape_strip"),
    null,
    6000,
  );
  await p.waitForTimeout(1500);
  await p.keyboard.press("Escape");
  await aside("robot-panel", 1.5, 0.2);
  await shot("c03-r1-tape", 900);
  await G(() => window.__ui.revealAlien());
  await p.waitForTimeout(400);
  await stand("alien-pod");
  await p.waitForTimeout(500);
  await p.keyboard.press("e");
  await until(() => window.__ui.lootDebug().open, null, 6000);
  await p.waitForTimeout(1500);
  await p.keyboard.press("Escape");
  await aside("alien-pod", 1.4, -0.4);
  await shot("c04-pod-voucher", 900);
  // from the side of the hoarding: straight behind it the see-through cuts it away
  await raid({ quests: { ...QUESTS, done: [], unlocks: [] } }, "&peace&pitch=36&yaw=-6&dist=27");
  await G(() => window.__g.tp(86.5, 108.2));
  await shot("c06-hoarding", 1200);
}

// ---------------------------------------------------------------- the arrival's first shot
await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForSelector('button[data-go="1"]', { timeout: 120000 });
await p.waitForTimeout(800);
await p.click('button[data-go="1"]');
log(await until(() => !!document.querySelector(".intro3"), null, 5000), "a new save: the arrival plays");
// the arrival runs on the game's own clock (a slow frame stretches it), so the captures wait on that clock, not the
// wall's
const t0 = await G(() => window.__G.time),
  at = (sec) => until((q) => window.__G.time - q[0] >= q[1], [t0, sec], 20000);
await at(0.5);
{
  const ndc = await G(() => {
    const c = window.__G.stage.camera;
    c.updateMatrixWorld();
    const pr = (x, y, z) => {
      const v = window.__G.pp.clone().set(x, y, z).project(c);
      return [+v.x.toFixed(2), +v.y.toFixed(2)];
    };
    const bars = [...document.querySelectorAll(".intro3 .bar")].map(
      (e) => e.getBoundingClientRect().height / innerHeight,
    );
    return {
      hub: pr(90, 9.1, 126),
      top: pr(90, 17.5, 126),
      foot: pr(90, 1, 126),
      board: pr(80, 4.5, 112.4),
      ferry: pr(64, 2, 101),
      bar: Math.max(...bars, 0),
    };
  });
  const lim = 1 - 2 * ndc.bar,
    inside = ([x, y]) => Math.abs(x) < 0.98 && Math.abs(y) < lim;
  log(
    inside(ndc.hub) && inside(ndc.top) && inside(ndc.board) && inside(ndc.ferry),
    "its first frame holds the wheel, the hoarding and the ferry inside the letterbox",
    JSON.stringify(ndc),
  );
}
if (SHOTS) {
  await p.screenshot({ path: `${SHOTS}/p15-intro-open.png` });
  await at(3.1);
  await p.screenshot({ path: `${SHOTS}/p16-intro-ferry.png` });
}
await p.keyboard.press("Escape");

log(errs.length === 0, "no page errors, no stand-in fallbacks", errs.slice(0, 3).join(" | "));
console.log(failed ? `\n${failed} FAILED` : "\nplants: all checks passed");
await b.close();
process.exit(failed ? 1 : 0);
