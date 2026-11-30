// Short clips of the running game for the capture tools (tools/seethroughshots.mjs): the page's screencast frames
// while something drives the game, encoded with the system ffmpeg, the game clock burnt in.
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

/** save the page's screencast frames into a fresh folder `dir` while `drive()` runs (`cast`: the CDP screencast's
 *  settings; `tail`: ms recorded after the drive ends). Returns how many frames it saved */
export async function castFrames({ ctx, page }, dir, cast, tail, drive) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let n = 0;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", async (f) => {
    writeFileSync(`${dir}/f${String(n++).padStart(5, "0")}.jpg`, Buffer.from(f.data, "base64"));
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", cast);
  await drive();
  await page.waitForTimeout(tail);
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
  return n;
}
/** record the page while `drive()` runs, with the game clock burnt in: clip_<name>.webm and a 12-frame strip */
export async function record({ ctx, page, out }, name, drive) {
  const dir = `${out}/frames_${name}`;
  await page.evaluate(() => {
    const el = document.createElement("div");
    el.id = "st-clock";
    el.style.cssText = "position:fixed;left:8px;top:8px;z-index:99999;padding:2px 6px";
    el.style.cssText += ";font:700 22px monospace;color:#ff0;background:#000a";
    document.body.appendChild(el);
    const t0 = window.__g.G.time;
    const tick = () => {
      if (!el.isConnected) return;
      el.textContent = (window.__g.G.time - t0).toFixed(2) + " s";
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const cast = { format: "jpeg", quality: 80, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 };
  const n = await castFrames({ ctx, page }, dir, cast, 700, drive);
  await page.evaluate(() => document.getElementById("st-clock")?.remove());
  const frames = ["-y", "-loglevel", "error", "-framerate", "20", "-i", `${dir}/f%05d.jpg`];
  const vp8 = ["-c:v", "libvpx", "-b:v", "2400k", "-deadline", "realtime", "-cpu-used", "6"];
  execFileSync("ffmpeg", [...frames, ...vp8, `${out}/clip_${name}.webm`]);
  const every = Math.max(1, Math.floor(n / 12));
  const tile = ["-vf", `select=not(mod(n\\,${every})),scale=640:-2,tile=4x3`, "-frames:v", "1", "-q:v", "3"];
  execFileSync("ffmpeg", [...frames, ...tile, `${out}/strip_${name}.jpg`]);
  rmSync(dir, { recursive: true, force: true });
  console.log(`clip_${name}.webm: ${n} frames`);
}
/** glide the hero along a polyline at `speed` u/s (in the page, a step each frame) */
export function glide(page, line, speed) {
  return page.evaluate(
    ([line, speed]) =>
      new Promise((done) => {
        let i = 0;
        let x = line[0][0];
        let z = line[0][1];
        let last = performance.now();
        const step = (now) => {
          let left = speed * Math.min(0.05, (now - last) / 1000);
          last = now;
          while (left > 0 && i < line.length - 1) {
            const [tx, tz] = line[i + 1];
            const d = Math.hypot(tx - x, tz - z);
            if (d <= left) {
              x = tx;
              z = tz;
              i++;
              left -= d;
            } else {
              x += ((tx - x) * left) / d;
              z += ((tz - z) * left) / d;
              left = 0;
            }
          }
          window.__g.tp(x, z);
          if (i >= line.length - 1) done();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    [line, speed],
  );
}
