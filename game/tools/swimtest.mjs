// The sea, end to end with real keys (2026-11-16, Moo: "get into the ocean and start drowning if we go too far").
// One raid on the built game; setup (the spot on the beach, a pouch item and a loose one, a shortened last drown)
// goes through ?dev, every movement is a held key:
//   wade      walk off Exile Beach into the shelf: state "wade", about 0.7x the land pace, no sprint
//   swim      on past the drop: state "swim", the gun put away, a click fires nothing
//   drain     stamina drains about 3.5/s paddling and about twice that sprint-paddling (Duckov's underwater doubling)
//   safe      nothing hurts in the first seconds of deep water (the bar lasts ~28 s)
//   rip       holding on out to sea: the one-time hint shows and the current holds you inside its hard stop
//   ship      paddling at the anchored Rum Runners' ship: the current turns you off it, never inside its keep-out
//   drown     out of stamina in deep water: HP falls, the screen edge tints blue
//   recover   back on the shelf: the drowning stops at once and stamina recovers
//   sea       drowning to 0 HP is a bonk-out: the raid log says cause "sea", settlement "bonked", the pouch items
//             kept, the loose one lost, and the slip reads "Swept out to sea"
// DIST=/tmp/bv-build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/swimtest.mjs [--shots DIR]
// (or BASE=http://127.0.0.1:5356 against a server; never 5318 or 5340). --shots writes stills and a webm clip
// (screencast frames encoded with the system ffmpeg). Exit 1 on any failure.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

const BASE = process.env.BASE ?? "http://127.0.0.1:5356";
if (["5318", "5340"].includes(new URL(BASE).port)) throw new Error("that port belongs to another server");
const at = process.argv.indexOf("--shots");
const SHOTS = at >= 0 ? process.argv[at + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const GPU = ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"];
const b = await chromium.launch({ executablePath: "/usr/bin/chromium", args: GPU });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
let failed = 0;
function log(ok, name, note = "") {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  " + note : ""}`);
}
const S = () => p.evaluate(() => window.__g.swim());
const tp = (x, z) => p.evaluate(([x, z]) => window.__g.tp(x, z), [x, z]);
const wait = (ms) => p.waitForTimeout(ms);
const shot = (n) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${n}.jpg`, type: "jpeg", quality: 86 }) : null);
const f2 = (v) => v.toFixed(2);
async function hold(k, ms) {
  await p.keyboard.down(k);
  await wait(ms);
  await p.keyboard.up(k);
}

// ---------------------------------------------------------------- the clip
let frames = 0;
let cdp = null;
const FR = SHOTS ? SHOTS + "/frames" : "";
async function startClip() {
  if (!SHOTS) return;
  rmSync(FR, { recursive: true, force: true });
  mkdirSync(FR, { recursive: true });
  cdp = await ctx.newCDPSession(p);
  cdp.on("Page.screencastFrame", async (f) => {
    writeFileSync(`${FR}/f${String(frames++).padStart(5, "0")}.jpg`, Buffer.from(f.data, "base64"));
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  const cast = { format: "jpeg", quality: 70, maxWidth: 960, maxHeight: 540, everyNthFrame: 3 };
  await cdp.send("Page.startScreencast", cast);
}
async function endClip() {
  if (cdp) await cdp.send("Page.stopScreencast").catch(() => {});
  if (!SHOTS || frames <= 10) return;
  const args = ["-y", "-loglevel", "error", "-framerate", "20", "-i", `${FR}/f%05d.jpg`];
  args.push("-c:v", "libvpx", "-b:v", "1500k", "-vf", "scale=960:-2", `${SHOTS}/sea_run.webm`);
  try {
    execFileSync("ffmpeg", args);
    console.log(`clip: ${SHOTS}/sea_run.webm (${frames} frames)`);
  } catch (e) {
    console.log("clip: ffmpeg failed", String(e).slice(0, 200));
  }
}

// ---------------------------------------------------------------- setup
await p.goto(`${BASE}/game.html?fresh=1&raid=1&peace=1&dev=1&seed=4242&notutorial=1`);
await p.waitForFunction(() => window.__g?.world?.() && window.__ui && window.__g.swim, null, { timeout: 120000 });
await wait(2500);
await p.mouse.move(640, 300);
await p.mouse.click(640, 300); // focus the canvas
await startClip();
// the hatch bay: on the sand, the waterline about 10 u south. Two pouch items and a loose one for the settlement check
await p.evaluate(() => {
  window.__g.tp(2, 101);
  window.__ui.clearPack();
  window.__G.pack.push(...["brass_compass", "golden_banana", "bandage"].map(window.__ui.own));
  window.__ui.hud.pack();
});
await wait(800);
/** which key walks which way at this camera: each one held a moment from the same spot */
async function keyDirections() {
  const dir = {};
  for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) {
    const a = await S();
    await hold(k, 350);
    await wait(250);
    const c = await S();
    dir[k] = [c.x - a.x, c.z - a.z];
    await tp(2, 101);
    await wait(300);
  }
  return dir;
}
const dirKey = await keyDirections();
function best(fx, fz) {
  const score = ([dx, dz]) => (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1);
  return Object.entries(dirKey).sort((a, c) => score(c[1]) - score(a[1]))[0][0];
}
const SEA = best(0, 1);
const LAND = best(0, -1);
console.log("keys: out to sea", SEA, "back to land", LAND);
async function pace(ms) {
  const a = await S();
  await hold(SEA, ms);
  const c = await S();
  return Math.hypot(c.x - a.x, c.z - a.z) / (ms / 1000);
}
async function walkUntil(state, key) {
  let s = await S();
  for (let i = 0; i < 40 && s.state !== state; i++) {
    await hold(key, 150);
    s = await S();
  }
  return s;
}

// ---------------------------------------------------------------- wade
await tp(2, 98);
await wait(400);
const landPace = await pace(900);
await walkUntil("wade", SEA);
await wait(150);
const wadePace = await pace(600);
const w = await S();
log(w.state === "wade", "wade: off the beach into the shelf", `depth ${f2(w.depth)} u, ${w.out.toFixed(1)} u out`);
const slower = wadePace < landPace * 0.82 && wadePace > landPace * 0.55;
log(slower, "wade: slower than on land (about 0.7x)", `land ${f2(landPace)} u/s, wading ${f2(wadePace)} u/s`);
await tp(w.x, w.z);
await p.keyboard.down("ShiftLeft");
await hold(SEA, 220);
const sp = await S();
await p.keyboard.up("ShiftLeft");
log(sp.state === "wade" && !sp.sprinting, "wade: no sprint in the shallows", `sprinting ${sp.sprinting} (${sp.state})`);
await shot("sea_01_wading");

// ---------------------------------------------------------------- swim
const enter = await walkUntil("swim", SEA);
log(enter.state === "swim", "swim: past the drop the hero swims", `depth ${f2(enter.depth)} u, y ${f2(enter.y)}`);
log(!enter.gun, "swim: the gun is put away", `gun visible ${enter.gun}`);
await p.mouse.down();
await wait(400);
await p.mouse.up();
const fired = await S();
log(fired.mag === enter.mag, "swim: a click fires nothing", `mag ${enter.mag} -> ${fired.mag}`);

// ---------------------------------------------------------------- drain (treading water, then sprint-paddling)
const d0 = await S();
await wait(2000);
const d1 = await S();
const calm = (d0.stamina - d1.stamina) / 2;
await p.keyboard.down("ShiftLeft");
await p.keyboard.down(SEA);
await wait(300);
const e0 = await S();
await wait(1500);
const e1 = await S();
await p.keyboard.up(SEA);
await p.keyboard.up("ShiftLeft");
const fast = (e0.stamina - e1.stamina) / 1.5;
log(calm > 2.6 && calm < 4.4, "drain: paddling drains stamina steadily (about 3.5/s)", `${f2(calm)}/s`);
log(fast > calm * 1.6, "drain: sprint-paddling drains about double", `${f2(fast)}/s vs ${f2(calm)}/s`);
log(d1.hp === enter.hp && !d1.drowning, "safe: nothing hurts in the first seconds of deep water", `hp ${d1.hp}`);
await shot("sea_02_swimming");

// ---------------------------------------------------------------- the rip current
let maxOut = 0;
let hint = false;
await p.keyboard.down(SEA);
for (let i = 0; i < 14; i++) {
  await wait(500);
  maxOut = Math.max(maxOut, (await S()).out);
  hint ||= await p.evaluate(() => {
    const text = document.getElementById("ui")?.textContent ?? "";
    return /current.s pulling you out, head back/.test(text);
  });
}
await p.keyboard.up(SEA);
const r1 = await S();
log(hint && r1.hinted, "rip: the one-time hint shows", `"The current's pulling you out, head back!" ${hint}`);
const held = maxOut < 16.6 && maxOut > 9;
log(held, "rip: the current holds you inside its hard stop", `farthest ${maxOut.toFixed(1)} u out (rip 9, stop 16.5)`);
const g0 = await S();
await wait(1500);
const g1 = await S();
const back = `${g0.out.toFixed(1)} -> ${g1.out.toFixed(1)} u out`;
log(g1.out < g0.out - 0.5, "rip: let go, the current pushes you back", back);

// ---------------------------------------------------------------- the anchored ship
await p.evaluate(() => {
  window.__G.stamina = 100;
});
await tp(-86, 112.4);
await wait(500);
let closest = 99;
const toShip = best(0, 1);
await p.keyboard.down("ShiftLeft");
await p.keyboard.down(toShip);
for (let i = 0; i < 10; i++) {
  await wait(400);
  closest = Math.min(closest, (await S()).ship);
}
await p.keyboard.up(toShip);
await p.keyboard.up("ShiftLeft");
log(closest > 3.6, "ship: a swimmer heading for it is turned back short", `closest ${f2(closest)} u (keep-out 3.6)`);
await tp(2, 117);
await wait(400);

// ---------------------------------------------------------------- drowning
await p.keyboard.down("ShiftLeft");
await p.keyboard.down(SEA);
for (let i = 0; i < 40 && !(await S()).drowning; i++) await wait(500);
await p.keyboard.up(SEA);
await p.keyboard.up("ShiftLeft");
const w0 = await S();
await wait(1200);
const w1 = await S();
log(w0.drowning && w1.hp < w0.hp - 5, "drown: out of breath, HP drains", `hp ${f2(w0.hp)} -> ${f2(w1.hp)}`);
log(w1.tint > 0.3, "drown: the screen edge tints blue", `tint ${w1.tint}`);
await shot("sea_03_drowning");

// ---------------------------------------------------------------- recovery on the shelf
await p.keyboard.down(LAND);
for (let i = 0; i < 40 && (await S()).state === "swim"; i++) await wait(200);
await p.keyboard.up(LAND);
await wait(300);
const v0 = await S();
await wait(2600);
const v1 = await S();
const stopped = v0.state !== "swim" && v1.hp === v0.hp && !v1.drowning;
log(stopped, "recover: on the shelf the drowning stops", `${v0.state}, hp ${f2(v0.hp)} -> ${f2(v1.hp)}`);
log(v1.stamina > v0.stamina + 10, "recover: stamina comes back", `${f2(v0.stamina)} -> ${f2(v1.stamina)}`);
log(v1.tint === 0, "recover: the blue edge clears", `tint ${v1.tint}`);

// ---------------------------------------------------------------- swept out to sea
await p.evaluate(() => {
  window.__G.hp = 12;
  window.__ui.hud.health();
});
let s = await S();
await p.keyboard.down("ShiftLeft");
await p.keyboard.down(SEA);
for (let i = 0; i < 80 && s.alive; i++) {
  await wait(500);
  s = await S();
}
await p.keyboard.up(SEA);
await p.keyboard.up("ShiftLeft");
log(!s.alive && s.lost, "sea: drowning to 0 HP bonks you out", `alive ${s.alive}, lost to the sea ${s.lost}`);
await p.waitForFunction(() => (window.__raids ?? []).length > 0, null, { timeout: 20000 }).catch(() => {});
const raid = await p.evaluate(() => (window.__raids ?? []).at(-1) ?? null);
const how = JSON.stringify(raid && { how: raid.how, cause: raid.cause });
log(raid?.cause === "sea" && raid?.how === "bonked", "sea: the raid ends as a bonk-out caused by the sea", how);
const st = raid?.settlement;
const settled = st?.reason === "bonked" && st?.kept >= 2 && st?.lost >= 1;
log(settled, "sea: settled like any bonk (the pouch kept, the loose item lost)", JSON.stringify(st));
const slipText = () => [...document.querySelectorAll(".how")].map((e) => e.textContent).join("|");
const slip = await p
  .waitForFunction(slipText, null, { timeout: 20000 })
  .then((h) => h.jsonValue())
  .catch(() => "");
log(/Swept out to sea/.test(slip), "sea: the payout slip says Swept out to sea", JSON.stringify(slip));
await shot("sea_04_slip");
log(errs.length === 0, "no page errors", errs.slice(0, 3).join(" | "));
await endClip();
await ctx.close();
await b.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
