// The full check every worker runs before reporting (CODE_STANDARDS.md, safety net item 2): exit 0 only if all pass.
//   npm run check                    static checks, every node self-test, a build and the browser suites (~20-30 min)
//   npm run check -- --fast          static checks only (tsc, lint, cycles, dead code, copies, formatting, sizes)
//   npm run check:baseline           re-record what the ratchets allow today (after fixing old findings, or once
//                                    after merging a branch that predates the ratchets); review the diff before commit
//   npm run check:gates              the 12-gate bot matrix (tools/check/gates.mjs, about an hour)
// Logs go to a fresh /tmp/bv-check-* folder, printed at the end.
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FAST = process.argv.includes("--fast");
const RUN = mkdtempSync(join(tmpdir(), "bv-check-"));
const DIST = join(RUN, "dist");
mkdirSync(join(RUN, "logs"));

// package.json test scripts that need the build, so they run in the browser lane after it
const BROWSER_SCRIPTS = ["test:nextstep", "test:coop", "test:coop:bonk"];
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
const selfTests = Object.keys(scripts)
  .filter((name) => /^test:/.test(name) || ["sim", "textcheck"].includes(name))
  .filter((name) => !BROWSER_SCRIPTS.includes(name));

// the browser suites named in CODE_STANDARDS.md safety net item 2, served from the build through tools/routed.mjs
const BROWSER_SUITES = [
  "uitest",
  "invtest",
  "affordtest",
  "affordance",
  "basetest",
  "questtest",
  "storyshots",
  "tutorialtest",
  "plantcheck",
  "glitchcheck",
  "economytest",
  "placecheck",
  "launchcheck",
  // never lost (Moo, 2026-11-28): Esc always backs out, nobody runs in place while talking, [X] Cancel, the quest
  // badge's have/need, every accepted job's "!" on the map
  "esctest",
  "talkpose",
  "canceltest",
  "questbadge",
  "jobmarks",
  // the keyboard contract (research/ux/KEYBOARD_CONTRACT.md): every screen's Esc, Enter, focus, toggle key and leaks
  "keytest",
  "padtest",
  "jobtags",
  "bodymark",
  "bossfight",
];
// bossfight: one "callouts" run (no boss callout over a UI banner, none after the bonk)
const suiteArgs = {
  glitchcheck: ["--out", join(RUN, "glitch"), "--no-crops"],
  // the affordance standard on every screen (tools/affordrules.mjs)
  affordance: ["--assert", "--out", join(RUN, "affordance")],
  bossfight: ["callouts", "1"],
};

const STATIC = [
  ["tsc", "npx", ["tsc", "--noEmit"]],
  ["eslint", "npx", ["eslint", ".", "--pass-on-unpruned-suppressions"]],
  [
    "cycles",
    "npx",
    [
      "depcruise",
      "src",
      "--config",
      "tools/check/depcruise.cjs",
      "--ignore-known",
      "tools/check/baseline/cycles.json",
      "--output-type",
      "err",
    ],
  ],
  ["knip", "node", ["tools/check/ratchet.mjs", "knip"]],
  ["jscpd", "node", ["tools/check/ratchet.mjs", "jscpd"]],
  ["prettier", "node", ["tools/check/prettier.mjs"]],
  ["sizes", "node", ["tools/check/sizes.mjs"]],
];

const BASELINE = [
  // record new findings first (prune refuses to run while any are unrecorded), then drop the fixed ones
  ["eslint-record", "npx", ["eslint", ".", "--suppress-all", "--pass-on-unpruned-suppressions"]],
  ["eslint-prune", "npx", ["eslint", ".", "--prune-suppressions"]],
  [
    "cycles-record",
    "npx",
    [
      "depcruise",
      "src",
      "--config",
      "tools/check/depcruise.cjs",
      "--output-type",
      "baseline",
      "--output-to",
      "tools/check/baseline/cycles.json",
    ],
  ],
  ["knip-record", "node", ["tools/check/ratchet.mjs", "knip", "--update"]],
  ["jscpd-record", "node", ["tools/check/ratchet.mjs", "jscpd", "--update"]],
];

const results = [];
const startedAt = Date.now();
const env = { ...process.env, DIST, BASE: "http://bv.localhost", UX_OUT: join(RUN, "ux") };

function step(name, command, args) {
  const log = join(RUN, "logs", `${name.replace(/[^\w-]/g, "-")}.log`);
  const fd = openSync(log, "w");
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, args, { env, stdio: ["ignore", fd, fd] });
    child.on("close", (code) => {
      closeSync(fd);
      const result = { name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000), log };
      results.push(result);
      const last = readFileSync(log, "utf8").trim().split("\n").at(-1) ?? "";
      console.log(`${result.ok ? "PASS" : "FAIL"} ${name} (${result.seconds}s) ${last.slice(0, 110)}`);
      resolve(result.ok);
    });
  });
}

async function lane(steps, jobs) {
  const queue = [...steps];
  const worker = async () => {
    while (queue.length) await step(...queue.shift());
  };
  await Promise.all(Array.from({ length: jobs }, worker));
}

if (process.argv.includes("--update-baselines")) {
  for (const args of BASELINE) await step(...args);
} else {
  for (const args of STATIC) await step(...args);
  if (!FAST) {
    const jobs = Number(process.env.CHECK_JOBS ?? 3);
    const nodeLane = lane(
      selfTests.map((name) => [name, "npm", ["run", "-s", name]]),
      jobs,
    );
    const browserLane = (async () => {
      if (!(await step("build", "npx", ["vite", "build", "--outDir", DIST, "--emptyOutDir"]))) return;
      const suites = BROWSER_SUITES.map((suite) => [
        suite,
        "node",
        ["--import", "./tools/routed.mjs", `tools/${suite}.mjs`, ...(suiteArgs[suite] ?? [])],
      ]);
      suites.push(["text-render", "node", ["--import", "./tools/routed.mjs", "tools/textcheck.mjs", "--render"]]);
      suites.push(...BROWSER_SCRIPTS.map((name) => [name, "npm", ["run", "-s", name]]));
      await lane(suites, 1);
    })();
    await Promise.all([nodeLane, browserLane]);
  }
}

const failed = results.filter((result) => !result.ok);
for (const result of failed) {
  const tail = readFileSync(result.log, "utf8").trim().split("\n").slice(-25).join("\n");
  console.log(`\n---- ${result.name} (last 25 lines of ${result.log})\n${tail}`);
}
const minutes = ((Date.now() - startedAt) / 60000).toFixed(1);
console.log(
  `\ncheck: ${results.length - failed.length}/${results.length} passed` +
    (failed.length ? `; FAILED: ${failed.map((result) => result.name).join(", ")}` : "") +
    ` in ${minutes} min. Logs: ${RUN}/logs`,
);
rmSync(DIST, { recursive: true, force: true }); // the 50 MB build; the logs stay
process.exitCode = failed.length ? 1 : 0;
