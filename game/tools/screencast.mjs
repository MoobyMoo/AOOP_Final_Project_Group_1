// A page's screen as a webm without Playwright's bundled ffmpeg (not installed on every machine): Chrome's own
// screencast (CDP Page.startScreencast) collects JPEG frames with their timestamps, and the system ffmpeg encodes them
// at their real timing. Used by tools/bosshunt.mjs --video and tools/bossfight.mjs CAST=1.
//   const cast = await startCast(context, page); ... await cast.stop(`${dir}/run.webm`);
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

export async function startCast(context, page, { quality = 70, width = 1280, height = 720 } = {}) {
  const cdp = await context.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => {
    frames.push({ data: f.data, t: f.metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality, maxWidth: width, maxHeight: height });
  return {
    frames,
    /** stop and encode to `file` (VP9, constant quality); returns the frame count and seconds */
    async stop(file) {
      await cdp.send("Page.stopScreencast").catch(() => {});
      const dir = `${file}.frames`;
      mkdirSync(dir, { recursive: true });
      const list = [];
      frames.forEach((f, i) => {
        const name = `${dir}/${String(i).padStart(5, "0")}.jpg`;
        writeFileSync(name, Buffer.from(f.data, "base64"));
        const next = frames[i + 1]?.t ?? f.t + 1 / 30;
        list.push(`file '${name}'`, `duration ${Math.max(0.001, next - f.t).toFixed(4)}`);
      });
      writeFileSync(`${dir}/list.txt`, list.join("\n") + "\n");
      // 960 wide and the fast VP9 preset: a review clip, small enough to commit, quick to encode on a busy machine
      const vf = "scale=960:-2,fps=30";
      const args = ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", `${dir}/list.txt`, "-vf", vf];
      const vp9 = ["-c:v", "libvpx-vp9", "-crf", "42", "-b:v", "0", "-row-mt", "1", "-deadline", "realtime"];
      execFileSync("ffmpeg", [...args, ...vp9, "-cpu-used", "8", file]);
      rmSync(dir, { recursive: true, force: true });
      const seconds = frames.length ? frames.at(-1).t - frames[0].t : 0;
      return { frames: frames.length, seconds };
    },
  };
}
