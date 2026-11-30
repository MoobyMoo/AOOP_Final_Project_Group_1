// The bot gate matrix (Sol's 12 gates, tools/botrun.mjs): build, serve on a free systems port (5352-5359, never
// 5318), run every campaign, then the report. Exit 0 only if every gate passes. About an hour on a quiet machine.
//   npm run check:gates          BOT_WALL_MS raises the per-campaign wall-clock allowance (default 90 min here)
// Leave src/ alone while it runs: the runner checks the sources didn't change mid-campaign.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RUN = mkdtempSync(join(tmpdir(), "bv-gates-"));
const DIST = join(RUN, "dist");

const exec = (command, args, env = process.env) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { env, stdio: "inherit" });
    child.on("close", (code) => resolve(code ?? 1));
  });

const portFree = (port) =>
  new Promise((resolve) => {
    const server = createServer().once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });

async function freePort() {
  for (let port = 5352; port <= 5359; port++) if (await portFree(port)) return port;
  throw new Error("ports 5352-5359 are all busy; try again when another run finishes");
}

async function waitForServer(base) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const ok = await fetch(`${base}/game.html`).then(
      (response) => response.ok,
      () => false,
    );
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`the preview server at ${base} never answered`);
}

let code = await exec("npx", ["vite", "build", "--outDir", DIST, "--emptyOutDir"]);
if (code === 0) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(
    "npx",
    ["vite", "preview", "--outDir", DIST, "--port", String(port), "--strictPort", "--host", "127.0.0.1"],
    { stdio: "ignore", detached: true },
  );
  try {
    await waitForServer(base);
    const env = {
      ...process.env,
      BASE: base,
      BOT_DIST: DIST,
      BOT_OUT: join(RUN, "bot"),
      BOT_WALL_MS: process.env.BOT_WALL_MS ?? "5400000",
    };
    code = await exec("node", ["tools/botrun.mjs", "--matrix"], env);
    if (code === 0) code = await exec("node", ["tools/botrun.mjs", "--report"], env);
  } finally {
    process.kill(-server.pid);
  }
}
rmSync(DIST, { recursive: true, force: true }); // the 50 MB build; the bot report and raw runs stay
console.log(`\ncheck:gates ${code === 0 ? "PASS" : "FAIL"}. Report and raw runs: ${join(RUN, "bot")}`);
process.exitCode = code;
