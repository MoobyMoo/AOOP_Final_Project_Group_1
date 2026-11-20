// Bundle one TypeScript self-test (or the economy sim) for node and run it. Each run bundles into its own temp
// folder, so two workers running the same test at once never overwrite each other's bundle.
//   node tools/tstest.mjs <entry.ts> [--single-file] [--location]
// --single-file  one output file even with dynamic imports (rolldown --no-codeSplitting)
// --location     define an empty `location` first, for game modules that read location.search when imported
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { rolldown } from "rolldown";

const args = process.argv.slice(2);
const entry = args.find((arg) => !arg.startsWith("--"));
if (!entry) throw new Error("usage: node tools/tstest.mjs <entry.ts> [--single-file] [--location]");

const dir = mkdtempSync(join(tmpdir(), "bv-tstest-"));
const file = join(dir, basename(entry).replace(/\.ts$/, ".mjs"));
let status = 1;
try {
  const bundle = await rolldown({ input: entry, platform: "node" });
  await bundle.write({
    file,
    codeSplitting: !args.includes("--single-file"),
    banner: args.includes("--location") ? 'globalThis.location ??= { search: "" };' : undefined,
  });
  await bundle.close();
  status = spawnSync(process.execPath, [file], { stdio: "inherit" }).status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exitCode = status;
