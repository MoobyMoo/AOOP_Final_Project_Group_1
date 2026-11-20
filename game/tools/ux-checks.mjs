import { spawnSync } from "node:child_process";
import { mkdirSync, openSync, closeSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const output = resolve(process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks");
if (!output.startsWith("/tmp/")) throw new Error("UX_OUT must be a task directory under /tmp");
mkdirSync(`${output}/logs`, { recursive: true });
const environment = { ...process.env, UX_OUT: output, DIST: `${output}/build`, BASE: "http://bv.localhost" };
const results = [];
function run(name, command, args, timeout = 600000) {
  const log = `${output}/logs/${name}.log`;
  const descriptor = openSync(log, "w");
  const start = Date.now();
  const child = spawnSync(command, args, { env: environment, stdio: ["ignore", descriptor, descriptor], timeout });
  closeSync(descriptor);
  const result = {
    name,
    status: child.status,
    signal: child.signal,
    error: child.error?.message,
    log,
    seconds: Math.round((Date.now() - start) / 1000),
  };
  results.push(result);
  writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2));
  console.log(`${child.status === 0 ? "PASS" : "FAIL"} ${name} (${result.seconds}s) ${log}`);
  return child.status === 0;
}

run("tsc", "npx", ["tsc", "--noEmit"]);
const built = run("build", "npx", ["vite", "build", "--outDir", environment.DIST, "--emptyOutDir"]);
for (const script of ["test:save", "test:settlement", "test:progression", "test:ai", "test:textcheck", "sim"]) {
  run(script.replaceAll(":", "-"), "npm", ["run", script]);
}
run("guidance", "npm", ["run", "test:guidance"]);
run("textcheck", "npm", ["run", "textcheck"]);
if (built) {
  for (const suite of [
    "tutorialtest",
    "storyshots",
    "questtest",
    "uitest",
    "basetest",
    "economytest",
    "plantcheck",
    "nextstepcheck",
  ]) {
    run(
      suite,
      "node",
      ["--import", "./tools/routed.mjs", `tools/${suite}.mjs`],
      suite === "nextstepcheck" ? 3600000 : 600000,
    );
  }
  run("text-render", "node", ["--import", "./tools/routed.mjs", "tools/textcheck.mjs", "--render"]);
}
process.exitCode = results.some((result) => result.status !== 0) ? 1 : 0;
