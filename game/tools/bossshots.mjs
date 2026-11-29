// Foreman Knucklebark's KO and the animals' tells (G1.5 boss pass): stills and a short webm per scene, from the
// production build at real speed with post-processing on. His moves, one strip each, are tools/bossmoves.mjs. The
// skilled scripted player (tools/bosskit.mjs) fights; to reach the KO in a few seconds the capture sets his HP low
// (the fight logic itself is untouched). Video: Chrome's screencast frames (CDP), encoded to VP9 webm with the
// system ffmpeg at their real timestamps (Playwright's recorder needs its own ffmpeg build).
//   BASE=http://127.0.0.1:535x node tools/bossshots.mjs [outDir]   SCENES=a,b picks scenes; PITCH=45 sets the camera
import assert from "node:assert/strict";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { CONTROLLER_PATH, launch, setup } from "./bosskit.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5355";
assert.ok(Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359, "systems port 5352-5359");
const out = process.argv[2] ?? "research/look/boss";
await mkdir(out, { recursive: true });
const browser = await launch();

const ONLY = process.env.SCENES?.split(",");
const PITCH = process.env.PITCH ? `&pitch=${process.env.PITCH}` : "";
async function scene(name, script) {
  if (ONLY && !ONLY.includes(name)) return;
  const dir = `/tmp/bv-bossshots-${name}`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [],
    frames = [];
  const cdp = await context.newCDPSession(page);
  cdp.on("Page.screencastFrame", async ({ data, sessionId, metadata }) => {
    const file = `${dir}/f${String(frames.length).padStart(5, "0")}.jpg`;
    frames.push({ file, t: metadata.timestamp });
    await writeFile(file, Buffer.from(data, "base64"));
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/game.html?fresh=1&raid=1&bot=1&dev&ts=1&post=1&dpr=1&fixdpr=1&seed=3&notutorial${PITCH}`);
  await setup(page, { gun: "cash_flow", kind: "skilled" });
  await page.addScriptTag({ path: CONTROLLER_PATH });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: 1280, maxHeight: 720 });
  await page.evaluate(() => {
    const g = window.__g,
      ctl = window.__makeBossCtl("skilled");
    window.__ctl = ctl;
    window.__hold = false;
    g.setBot({
      events: [],
      tick: (v, dt) => {
        if (window.__hold) return { move: [0, 0] };
        const i = ctl.tick(v, dt);
        if (window.__swap) {
          i.swap = 2;
          window.__swap = false;
        }
        return i;
      },
    });
  });
  const shot = async (file) => {
    await page.screenshot({ path: `${out}/${file}.jpg`, quality: 86 });
    console.log(`${name}: ${file}`);
  };
  const until = (fn, arg, s = 40) =>
    page.waitForFunction(fn, arg, { timeout: s * 1000, polling: 50 }).then(
      () => true,
      () => false,
    );
  try {
    await script({ page, shot, until });
  } finally {
    await cdp.send("Page.stopScreencast").catch(() => {});
    await page.waitForTimeout(300);
    await context.close();
    // concat list with each frame's real duration, then VP9
    const list =
      frames
        .map(
          (f, i) => `file '${f.file}'\nduration ${Math.max(0.01, (frames[i + 1]?.t ?? f.t + 0.04) - f.t).toFixed(3)}`,
        )
        .join("\n") + (frames.length ? `\nfile '${frames.at(-1).file}'\n` : "");
    await writeFile(`${dir}/list.txt`, list);
    if (frames.length)
      execFileSync("ffmpeg", [
        "-y",
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        `${dir}/list.txt`,
        "-vf",
        "fps=30,scale=1280:-2",
        "-c:v",
        "libvpx-vp9",
        "-b:v",
        "1.4M",
        "-row-mt",
        "1",
        "-deadline",
        "good",
        "-cpu-used",
        "4",
        `${out}/${name}.webm`,
      ]);
    console.log(`${name}: video ${frames.length ? `${frames.length} frames` : "missing"}; errors ${errors.length}`);
    errors.forEach((e) => console.log("  ", e));
  }
}
await scene("ko", async ({ page, shot, until }) => {
  await until(() => window.__g.boss()?.state === "chase", null, 20);
  await page.evaluate(() => {
    const [e, f] = window.__g.bossBrain();
    e.hp = 20;
    f.brain.phase = 3;
    f.brain.state = "stunned";
    f.brain.timer = 2.5;
  });
  if (await until(() => window.__g.boss()?.state === "down", null, 25)) {
    await page.waitForTimeout(350);
    await shot("ko-01-slowmo");
    await page.waitForTimeout(1600);
    await shot("ko-02-bonked");
  }
});
// the animals and the brute (all telegraphs are on the attacker now): stand the hero in reach, keep them healthy, and
// catch each wind-up mid-way, at the lock, and the hit
await scene("animals", async ({ page, shot, until }) => {
  await page.evaluate(() => {
    const { G } = window.__g;
    window.__hold = true;
    setInterval(() => {
      G.hp = G.maxHp;
      G.alive = true;
    }, 100);
  });
  for (const [who, file, gap] of [
    ["brute", "brute", 2.2],
    ["boar", "boar", 5],
    ["croc", "croc", 3.0],
  ]) {
    const ok = await page.evaluate(
      ({ who, gap }) => {
        const { G, tp, walkable } = window.__g,
          demo = window.__ui;
        let e = G.enemies.find(
          (x) => !x.down && (who === "brute" ? x.kind === "brute" && x.tag !== "plantation-foreman" : x.fauna === who),
        );
        if (!e && who === "brute" && demo?.spawnOne) {
          const b = G.enemies.find((x) => x.tag === "plantation-foreman");
          const at = [
            [-30, 30],
            [10, 20],
            [-20, 60],
          ].find(([x, z]) => window.__g.walkable(x, z)) ?? [b.p.x - 20, b.p.z];
          e = demo.spawnOne("brute", at[0], at[1]);
        }
        if (!e && who !== "brute" && demo?.spawnBeast) e = demo.spawnBeast(who, 96000 + (who === "croc" ? 1 : 0));
        if (!e) return false;
        // bystanders step out of shot (removed, not knocked out: the foreman's KO banner must not cover the scene)
        // (parked far off and asleep, not removed: their pockets stay in the raid ledger)
        for (const o of G.enemies)
          if (o !== e && Math.hypot(o.p.x - e.p.x, o.p.z - e.p.z) < 40) {
            o.wakeAt = 1e9;
            o.p.set(o.p.x + 400, o.p.y, o.p.z);
          }
        const spot = Array.from({ length: 24 }, (_, i) => ({
          x: e.p.x + Math.sin((i * Math.PI) / 12) * gap,
          z: e.p.z + Math.cos((i * Math.PI) / 12) * gap,
        })).find((p) => walkable(p.x, p.z));
        if (!spot) return false;
        tp(spot.x, spot.z);
        e.wakeAt = 0;
        if (e.state === "patrol") e.t = 0;
        window.__who = e.id;
        return true;
      },
      { who, gap },
    );
    if (!ok) {
      console.log(`animals: no ${who} in this raid`);
      continue;
    }
    const wind = (k) => {
      const e = window.__g.G.enemies.find((x) => x.id === window.__who);
      return (
        e && e.state === "windup" && e.t < (1 - k) * ({ brute: 1.0, boar: 0.9, croc: 0.6 }[window.__whoKind] ?? 0.8)
      );
    };
    await page.evaluate((w) => {
      window.__whoKind = w;
    }, who);
    if (await until(wind, 0.45, 20)) await shot(`${file}-01-windup`);
    if (await until(wind, 0.85, 5)) await shot(`${file}-02-lock`);
    if (
      await until(
        () => {
          const e = window.__g.G.enemies.find((x) => x.id === window.__who);
          return e && !["windup", "patrol", "notice"].includes(e.state);
        },
        null,
        5,
      )
    ) {
      await page.waitForTimeout(150);
      await shot(`${file}-03-hit`);
    }
    await page.waitForTimeout(800);
  }
});
await browser.close();
