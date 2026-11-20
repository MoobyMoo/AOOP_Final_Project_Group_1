// The round-2 audio comparison: the game's own final mix (MediaRecorder on the master compressor output, exactly what
// the speakers get), driven through the real sound functions on a timeline. Writes the webm and the cue times.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
// serves a built game (DIST, default /tmp/bv-audio-dist: `npx vite build --outDir /tmp/bv-audio-dist`) through Playwright
// request interception on https://bv.test: no TCP port (the shared 5352-5359 range may be busy), and https is a secure
// context (crypto.randomUUID). Usage: node tools/g15/audio_clip.mjs <out-prefix>  -> <out-prefix>.webm, .cues.json
const ROOT = process.env.DIST ?? "/tmp/bv-audio-dist",
  BASE = "https://bv.test";
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
async function serve(ctx) {
  await ctx.route(`${BASE}/**`, async (route) => {
    const u = new URL(route.request().url());
    let f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (f.endsWith("/")) f += "index.html";
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory())
      return route.fulfill({ status: 404, body: "nf" });
    return route.fulfill({
      status: 200,
      body: fs.readFileSync(f),
      headers: { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" },
    });
  });
}
const OUT = process.argv[2];
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
await serve(ctx);
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "error") errs.push(m.text());
});
await p.goto(`${BASE}/game.html?fresh=1&raid&peace&dev&at=-20,100`);
await p.waitForFunction(() => window.__g?.G?.scene === "raid", null, { timeout: 90000 });
await p.mouse.click(640, 300);
await p.waitForTimeout(6000); // samples decoded, beach music and bed up
const res = await p.evaluate(async () => {
  const S = window.__sfx,
    C = window.__combat,
    G = window.__G,
    wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const KP = { set: "pistol", gain: 1, tail: 1.4 },
    RF = { set: "rifle", gain: 1, tail: 1.3 },
    SM = { set: "smg", gain: 1, tail: 0.6 };
  const stream = window.__audio.stream(),
    rec = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 160000 }),
    chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.start(250);
  const t0 = performance.now(),
    cues = [];
  const at = async (t, label, fn) => {
    const dt = t * 1000 - (performance.now() - t0);
    if (dt > 0) await wait(dt);
    if (label) cues.push([+t.toFixed(1), label]);
    fn?.();
  };
  const own = (interior) => ({ dist: 0, pan: 0, interior, own: true }),
    far = { dist: 35, pan: 0.5, interior: false };
  // 1. the same gun in three places (the acoustic each place yields: beach = exterior, farmhouse/grotto = interior)
  for (const [t0s, label, ac] of [
    [2, "Kingpin .45 x3, exterior (open beach)", own(false)],
    [6, "Kingpin .45 x3, interior (farmhouse / vault / grotto tail)", own(true)],
    [10, "Kingpin .45 x3, distant (35 u, right): filtered near layers + distant report", far],
  ])
    for (let k = 0; k < 3; k++) await at(t0s + k * 1.2, k ? null : label, () => S.gunShot(KP, 1, ac));
  await at(14, "Rifle class: exterior, interior, distant", () => S.gunShot(RF, 1, own(false)));
  await at(15.5, null, () => S.gunShot(RF, 1, own(true)));
  await at(17, null, () => S.gunShot(RF, 1, far));
  // 2. incoming fire: real hostile rounds through the projectile router, the shooter 25 u off, rounds passing ~1 u by
  for (let k = 0; k < 4; k++)
    await at(
      19 + k * 1.1,
      k
        ? null
        : "Incoming fire: 4 hostile rounds passing about 1 u away (flyby router), shooter 25 u off, alternating sides",
      () => {
        const side = k % 2 ? 1 : -1,
          from = G.pp.clone().add({ x: 25 * side, y: 1, z: 1.0 * side });
        S.gunShot(RF, 1, C.acousticAt(from));
        C.fireGun(
          { team: "enemy", from },
          { damage: 0, pellets: 1, range: 40, bulletSpeed: 70 },
          { yaws: [side > 0 ? -Math.PI / 2 : Math.PI / 2] },
        );
      },
    );
  // 3. a protected (armour) hit against a body hit, alternating, matched
  for (let k = 0; k < 4; k++)
    await at(24 + k * 1.1, k ? null : "Body hit, armour hit, body hit, armour hit", () =>
      S.sfx(k % 2 ? "hitArmour" : "hit"),
    );
  // 4. ground impacts
  for (const [t, kind, label] of [
    [29, "impactSand", "Impacts: sand x2"],
    [31, "impactWater", "Impacts: water x2"],
    [33, "impactMud", "Impacts: mud x2"],
  ]) {
    await at(t, label, () => S.sfx(kind));
    await at(t + 0.7, null, () => S.sfx(kind));
  }
  // 5. two simultaneous shooters: a rifle 15 u left, an SMG 22 u right, overlapping bursts
  await at(35.5, "Two shooters at once: rifle 15 u left, SMG 22 u right");
  const tA = performance.now();
  const rifle = (async () => {
    for (let i = 0; i < 12; i++) {
      S.gunShot(RF, 1, { dist: 15, pan: -0.6, interior: false });
      await wait(150);
    }
  })();
  const smg = (async () => {
    await wait(300);
    for (let i = 0; i < 20; i++) {
      S.gunShot(SM, 1, { dist: 22, pan: 0.6, interior: false });
      await wait(80);
    }
  })();
  await Promise.all([rifle, smg]);
  void tA;
  // 6. crit, reload, windup under music ducking (stingRare ducks the music while it plays)
  await at(40.5, "Music ducks (stingRare), then a crit confirm, a rifle reload and a boss windup under it", () =>
    S.sting("stingRare"),
  );
  await at(41.0, null, () => S.sfx("hitCrit"));
  await at(41.7, null, () => S.gunReload(RF, "out"));
  await at(42.3, null, () => S.gunReload(RF, "in"));
  await at(42.8, null, () => S.gunReload(RF, "close"));
  await at(43.4, null, () => S.sfx("windup"));
  await at(45.5, "The same three at full music level for comparison", () => S.sfx("hitCrit"));
  await at(46.2, null, () => S.gunReload(RF, "out"));
  await at(46.8, null, () => S.gunReload(RF, "in"));
  await at(47.3, null, () => S.gunReload(RF, "close"));
  await at(47.9, null, () => S.sfx("windup"));
  await at(50, "end");
  rec.stop();
  await new Promise((r) => (rec.onstop = r));
  const blob = new Blob(chunks, { type: "audio/webm" }),
    buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { b64: btoa(bin), cues };
});
fs.writeFileSync(`${OUT}.webm`, Buffer.from(res.b64, "base64"));
fs.writeFileSync(`${OUT}.cues.json`, JSON.stringify(res.cues, null, 1));
// remux for a duration header: ffmpeg -i x.webm -c copy y.webm
console.log(JSON.stringify({ bytes: fs.statSync(`${OUT}.webm`).size, cues: res.cues.length, errs }));
await b.close();
