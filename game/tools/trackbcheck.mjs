// Council fix round, track B (UI information pass): captures and checks for the six fixes, at 1920x1080 and 1280x720.
//   1 barks       Sal's bark in build mode with a sale's income floater: the bark keeps 16 px off the vault HUD
//   2 notices     a step completion and a note read during damage and a reload: one transient message, compact
//   3 map labels  standing by Palm Edge: fitted, zoomed in and out, three markers close by, both floors; no two text
//                 rectangles within 8 px (at 1080p), the whole You badge and word kept clear
//   4 pouch       the Tab screen: the pouch cells carry the lock mark, full and empty, and a pouch item's card says
//                 "Kept if bonked" (UI v6 phase 2 replaced the bracket and its words with the mark and the card row)
//   5 HUD text    the armor badge names its numbers; secondary HUD text at 14 px or more at 1080p
//   6 loot tag    UI v6 phase 2: no key row and no H help (the card carries the actions); a hovered cell names
//                 itself on its card, a click pins the card with its buttons
// node tools/trackbcheck.mjs <out> [--no-assert]   BASE=http://127.0.0.1:5359 (never 5318 or 5340). Exit 1 on a failed check.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const [OUT = "/tmp/bv-trackb"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const ASSERT = !process.argv.includes("--no-assert");
const BASE = process.env.BASE ?? "http://127.0.0.1:5359";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const SIZES = (process.env.SIZES ?? "1920x1080,1280x720").split(",").map((s) => s.split("x").map(Number));
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
let failed = 0;
const log = (ok, name, note = "") => {
  if (!ok && ASSERT) failed++;
  console.log(`${ok ? "PASS" : ASSERT ? "FAIL" : "----"}  ${name}${note ? "  " + note : ""}`);
};

for (const [W, H] of SIZES) {
  const dir = `${OUT}/${W}x${H}`;
  mkdirSync(dir, { recursive: true });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  const G = (fn, arg) => p.evaluate(fn, arg);
  const shot = async (name, wait = 400) => {
    await p.waitForTimeout(wait);
    await p.screenshot({ path: `${dir}/${name}.jpg`, quality: 88 });
  };
  const S = await (async () => 1)();
  void S;
  const tag = `${W}x${H}`;

  // ---------------------------------------------------------------- 1 barks over the vault HUD
  await p.goto(`${BASE}/game.html?dev&fresh&notutorial`);
  await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
  await G(() => {
    const s = window.__G.save;
    localStorage.setItem(
      "bv_g1",
      JSON.stringify({
        ...s,
        lookDone: true,
        money: 5000,
        salMovedIn: true,
        upgrades: { mag: 1, pack: 1, heart: 1 },
        reserved: ["banana", "coconut", "honey_pot", "golden_banana"],
        quests: {
          ...s.quests,
          intro: true,
          done: ["sal_roadmap", "sal_office", "sal_supplies", "radio_static"],
          unlocks: ["dest:plantation", "flag:salMovedIn", "fac:radio", "stock:firstaid", "fac:ripen"],
        },
        base: {
          v: 1,
          next: 11,
          tokens: {},
          items: [
            ["fence", -14, -12, 0],
            ["stash", 11, -12, 0],
            ["trophy", 16, -9, 3],
            ["sal", 15, -4, 3],
            ["med", 16, 1, 3],
            ["bench", 4, -7, 0],
            ["generator", 10, -5, 0],
            ["press", 12, -5, 0],
            ["desk", -9, -6, 0],
            ["radio", -12, -2, 1],
          ].map(([def, x, z, r], i) => ({ uid: i + 1, def, x, z, r })),
        },
      }),
    );
  });
  await p.goto(`${BASE}/game.html?dev&notutorial`);
  await p.waitForFunction(() => window.__G?.scene === "bunker" && window.__g?.home, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  if (await p.locator(".panel.review").count()) {
    await p.keyboard.press("Escape");
    await p.waitForTimeout(400);
  }
  // (the layout is in the save: builds cost materials now, and the Fence, Sal and Dial move into their alcoves)
  await p.waitForTimeout(800);
  // stand by Sal's desk: he moved into his alcove east of the round door (research/look/vault/PROGRESSION.md)
  await G(() => {
    const sal = window.__g.home.stations().find((st) => st.id === "sal");
    window.__g.home.pos.set(sal.x, 0, sal.z + 1.8);
  });
  const barked = await p
    .waitForFunction(() => !!document.querySelector(".npc3-bark"), null, { timeout: 6000 })
    .then(
      () => true,
      () => false,
    );
  await p.keyboard.press("b");
  await p.waitForTimeout(250);
  // a sale: the income floater and the money ticking up, together with the bark
  await G(() => window.__g.home.act("sellAll"));
  await shot("1-bark-build-income", 500);
  const bark = await G(() => {
    const e = document.querySelector(".npc3-bark");
    if (!e) return null;
    const r = e.getBoundingClientRect(),
      M = 16;
    const hits = [
      ...document.querySelectorAll(".home-top .place, .home-chips, .q3-track.home, .bld3-cat, .bld3-hud, .bld3-keys"),
    ]
      .filter((h) => getComputedStyle(h).opacity !== "0")
      .map((h) => h.getBoundingClientRect())
      .filter(
        (h) => h.width && r.left < h.right + M && r.right > h.left - M && r.top < h.bottom + M && r.bottom > h.top - M,
      );
    return {
      hits: hits.length,
      inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      r: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    };
  });
  log(
    barked && !!bark && bark.hits === 0 && bark.inView,
    `${tag} 1 Sal's bark keeps 16 px off the vault HUD in build mode, with a sale's income`,
    JSON.stringify(bark),
  );
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);
  // dialogue on top: the bark gives way to the panel
  await G(() => window.__g.home.open("sal"));
  await p.waitForTimeout(400);
  log(!(await p.locator(".npc3-bark").count()), `${tag} 1 opening Sal's dialogue clears the bark`);
  await shot("1b-dialogue", 200);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);

  // ---------------------------------------------------------------- 2 the notification scheduler during damage
  await p.goto(`${BASE}/game.html?raid&dev&fresh&peace=1&notutorial`);
  await p.waitForFunction(() => window.__ui && window.__G?.scene === "raid", null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await G(() => {
    const g = window.__G;
    g.mag = 2;
    window.__ui.rounds("ammo45", 30);
  });
  await p.keyboard.press("r");
  await p.waitForTimeout(100);
  // what story/raid.ts and story/tutorial.ts send when Barney's note is read: the note toast, then the step banner
  await G(() => {
    const h = window.__ui.hud;
    h.hurt("test");
    h.toast("📜 Note read: <b>Barney's Welcome Note</b>. Kept in your job log.", "note");
    h.banner("Step done: Read the Fine Print", "Next: Self-Defence");
    h.toast("📻 <b>Dial:</b> Barney says there's a wild one about.", "radio");
  });
  await shot("2-notices-in-combat", 350);
  const notes = await G(() => {
    const vis = (s) =>
      [...document.querySelectorAll(s)].filter((e) => {
        const cs = getComputedStyle(e);
        return (
          cs.opacity !== "0" &&
          cs.visibility !== "hidden" &&
          cs.display !== "none" &&
          e.getBoundingClientRect().height > 0
        );
      });
    const t = vis(".h3-toast.on"),
      bn = vis(".h3-banner.on");
    return {
      toasts: t.length,
      banners: bn.length,
      h: t[0]
        ? Math.round(
            t[0].getBoundingClientRect().height /
              (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s")) || 1),
          )
        : 0,
      text: t[0]?.textContent?.slice(0, 120) ?? "",
    };
  });
  log(
    notes.banners === 0 &&
      notes.toasts === 1 &&
      notes.h >= 40 &&
      notes.h <= 56 &&
      /Step done/.test(notes.text) &&
      /Note read/.test(notes.text) &&
      !/Dial/.test(notes.text),
    `${tag} 2 in a fight: one compact notice (40-56 px), the note merged into it, no banner, no radio`,
    JSON.stringify(notes),
  );
  await p.waitForTimeout(4500);
  // calm: the same completion is the big banner, with the note riding under it
  await G(() => {
    const h = window.__ui.hud;
    h.toast("📜 Note read: <b>Captain's Log</b>. Kept in your job log.", "note");
    h.banner("Step done: Read the Fine Print", "Next: Self-Defence");
  });
  await shot("2b-notices-calm", 400);
  const calm = await G(() => ({
    banner: !!document.querySelector(".h3-banner.on"),
    toast:
      getComputedStyle(document.querySelector(".h3-toast")).opacity !== "0" &&
      document.querySelector(".h3-toast").classList.contains("on"),
    merged: /Captain/.test(document.querySelector(".h3-banner")?.textContent ?? ""),
  }));
  log(
    calm.banner && !calm.toast && calm.merged,
    `${tag} 2 out of a fight: the banner, the note under it, no second plate`,
    JSON.stringify(calm),
  );

  // ---------------------------------------------------------------- 5 HUD text
  await p.screenshot({
    path: `${dir}/5-hud-bottom.jpg`,
    quality: 90,
    clip: { x: 0, y: H - Math.round((240 * H) / 1080), width: W, height: Math.round((240 * H) / 1080) },
  });
  const hudText = await G(() => {
    const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s")) || 1,
      px = (sel) => [...document.querySelectorAll(sel)].map((e) => parseFloat(getComputedStyle(e).fontSize) * s);
    // UI v6: the slots show icons only (the caliber and rounds are on the ammo pill) and the armor badge left the HUD
    // (Duckov shows armor in the inventory); the keycaps keep HANDOFF's 13 px
    const small = [".h3-ammo .c", ".h3-q .band", ".h3-q .n", ".h3-wp small", ".survival-meter b", ".h3-load"].flatMap(
      px,
    );
    return { min: Math.min(...small.map((v) => v / s)) };
  });
  log(hudText.min >= 14, `${tag} 5 secondary HUD text >= 14 px at 1080p`, JSON.stringify(hudText));

  // ---------------------------------------------------------------- 4 the pouch, 6 the loot tag
  await G(() => {
    const g = window.__G;
    window.__ui.clearPack();
    g.pack.push(...["golden_banana", "brass_compass", "bandage", "honey_pot"].map(window.__ui.own));
    window.__ui.hud.pack();
    localStorage.setItem("bv_tag_help_seen", "5");
  });
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv");
  await shot("4-pouch-full", 600);
  const pouch = await G(() => {
    const cells = [...document.querySelectorAll(".lv-me .lv-grid .c6")],
      marked = cells.map((c) => !!c.querySelector(".lock"));
    return {
      pouch: window.__G.pouchSlots,
      marked: marked.filter(Boolean).length,
      first: marked.slice(0, window.__G.pouchSlots).every(Boolean),
    };
  });
  await p.locator('.lv-me [data-src="pack:0"]').click();
  await p.waitForTimeout(200);
  const row = await G(() => document.querySelector(".lv-card .facts")?.textContent ?? "");
  log(
    pouch.pouch > 0 && pouch.marked === pouch.pouch && pouch.first && /Kept if bonked/.test(row),
    `${tag} 4 the pouch cells carry the lock mark; a pouch item's card says "Kept if bonked"`,
    JSON.stringify(pouch),
  );
  await p.keyboard.press("Tab");
  await p.waitForTimeout(300);
  await G(() => {
    window.__ui.clearPack();
    window.__ui.hud.pack();
  });
  await p.keyboard.press("Tab");
  await p.waitForSelector(".lv");
  await shot("4b-pouch-empty", 500);
  await p.keyboard.press("Tab");
  await p.waitForTimeout(300);
  await G(() => window.__ui.body());
  await p.waitForSelector(".lv");
  await p.waitForTimeout(5200);
  const keys = await G(() => document.querySelectorAll(".lv-keys span").length);
  const cell = await p.locator(".lv-them button[aria-label]").nth(1).boundingBox();
  if (cell) await p.mouse.move(cell.x + cell.width / 2, cell.y + cell.height / 2);
  await shot("6-loot-card-hover", 400);
  const nm = await G(() => {
    const c = document.querySelectorAll(".lv-them button[aria-label]")[1];
    return { name: c?.getAttribute("aria-label"), card: document.querySelector(".lv-card h3")?.textContent ?? null };
  });
  log(
    keys === 0 && !!nm.name && nm.name === nm.card,
    `${tag} 6 no key row; the hovered cell names itself on its card`,
    JSON.stringify(nm),
  );
  if (cell) await p.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2);
  await p.waitForTimeout(250);
  const acts = await G(() => document.querySelectorAll(".lv-card .acts button").length);
  log(acts >= 1, `${tag} 6 a click pins the card with its buttons`, `${acts} buttons`);
  await shot("6b-loot-card-pinned", 300);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(300);

  // ---------------------------------------------------------------- 3 map labels by Palm Edge
  const textGap = async (name) =>
    G((name) => {
      const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s")) || 1,
        need = 8 * s - 0.5;
      const els = [...document.querySelectorAll(".mv3 .lab, .mv3 .mk span, .mv3 .me span, .mv3 .me svg")].filter(
        (e) => {
          const cs = getComputedStyle(e);
          if (cs.display === "none" || cs.visibility === "hidden") return false;
          const r = e.getBoundingClientRect();
          let p = e;
          while (p && p !== document.body) {
            if (getComputedStyle(p).display === "none" || getComputedStyle(p).visibility === "hidden") return false;
            p = p.parentElement;
          }
          return r.width > 0 && r.left < innerWidth && r.top < innerHeight && r.right > 0 && r.bottom > 0;
        },
      );
      const R = els.map((e) => ({
        t: e.textContent?.trim() || "You-badge",
        r: e.getBoundingClientRect(),
        lab: e.classList.contains("lab"),
      }));
      const bad = [];
      for (let i = 0; i < R.length; i++)
        for (let j = i + 1; j < R.length; j++) {
          const a = R[i].r,
            c = R[j].r;
          if (!R[i].lab && !R[j].lab) continue; // a label against anything (marker captions sit under their own icon)
          const gx = Math.max(c.left - a.right, a.left - c.right),
            gy = Math.max(c.top - a.bottom, a.top - c.bottom);
          if (Math.max(gx, gy) < need) bad.push(`${R[i].t}|${R[j].t}:${Math.round(Math.max(gx, gy))}`);
        }
      const you = document.querySelector(".mv3 .me span");
      return {
        name,
        labels: R.filter((x) => x.lab).length,
        bad: bad.slice(0, 6),
        you: !!you && getComputedStyle(you).display !== "none",
      };
    }, name);
  // the packet's u05 spot: standing on Palm Edge's own label point (the area's centre), then at the road fork below it
  for (const [x, z, nm] of [
    [0, 65, "fork"],
    [0, 74, "palm-edge"],
  ]) {
    await G(
      ([x, z]) => {
        window.__g.tp(x, z);
        localStorage.removeItem("bv_pins");
      },
      [x, z],
    );
    await p.waitForTimeout(1500);
    const area = await G(() => window.__G.area);
    await p.keyboard.press("m");
    await p.waitForSelector(".mv3");
    await p.waitForTimeout(900);
    const r = await textGap("default");
    log(
      r.bad.length === 0 && r.you,
      `${tag} 3 map at the default zoom at the ${nm} (${area}): no text within 8 px, You shown`,
      JSON.stringify(r),
    );
    await shot(`3-map-default-${nm}`, 100);
    if (nm === "fork") {
      await p.keyboard.press("m");
      await p.waitForTimeout(300);
    }
  }
  // three markers close by the player, then the deepest zoom
  const me = await p.locator(".mv3 .me").boundingBox();
  if (me)
    for (const [dx, dy] of [
      [46, -10],
      [-40, 26],
      [24, 44],
    ])
      await p.mouse.click(me.x + me.width / 2 + dx, me.y + me.height / 2 + dy, { button: "right" });
  await p.waitForTimeout(400);
  {
    const r = await textGap("default+3 markers");
    log(r.bad.length === 0 && r.you, `${tag} 3 three markers by You: no text within 8 px`, JSON.stringify(r));
  }
  await shot("3b-map-markers", 100);
  await p.mouse.move(W / 2, H / 2);
  for (let k = 0; k < 16; k++) {
    await p.mouse.wheel(0, -120);
    await p.waitForTimeout(40);
  }
  await p.locator(".mv3-zoom .ctr").click();
  await p.waitForTimeout(400);
  {
    const r = await textGap("max");
    log(
      r.bad.length === 0 && r.you,
      `${tag} 3 the deepest zoom, centred on you: no text within 8 px`,
      JSON.stringify(r),
    );
  }
  await shot("3c-map-max", 100);
  await p.mouse.move(W / 2, H / 2);
  for (let k = 0; k < 20; k++) {
    await p.mouse.wheel(0, 120);
    await p.waitForTimeout(30);
  }
  await p.waitForTimeout(300);
  {
    const r = await textGap("min");
    log(r.bad.length === 0, `${tag} 3 the widest zoom: no text within 8 px`, JSON.stringify(r));
  }
  await p.keyboard.press("l");
  await p.waitForTimeout(500);
  {
    const r = await textGap("underground");
    log(r.bad.length === 0, `${tag} 3 the other floor: no text within 8 px`, JSON.stringify(r));
  }
  await shot("3d-map-under", 100);
  await G(() => localStorage.removeItem("bv_pins"));
  if (errs.length) log(false, `${tag} page errors`, errs.slice(0, 3).join(" | "));
  await p.close();
}
await b.close();
console.log(failed ? `${failed} check(s) failed` : "all passed");
process.exit(failed ? 1 : 0);
