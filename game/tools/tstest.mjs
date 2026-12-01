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
const usage = "Usage: node tools/tstest.mjs <entry.ts> [--single-file] [--location]";
if (args.length === 1 && args[0] === "--help") {
  console.log(usage);
  process.exit(0);
}
const entries = args.filter((arg) => !arg.startsWith("--"));
const invalid = args.some((arg) => arg.startsWith("--") && !["--single-file", "--location"].includes(arg));
if (entries.length !== 1 || invalid) throw new Error(usage);
const entry = entries[0];

const dir = mkdtempSync(join(tmpdir(), "bv-tstest-"));
const file = join(dir, basename(entry).replace(/\.ts$/, ".mjs"));
process.exitCode = 1;
try {
  const bundle = await rolldown({ input: entry, platform: "node" });
  try {
    await bundle.write({
      file,
      codeSplitting: !args.includes("--single-file"),
      banner: args.includes("--location") ? 'globalThis.location ??= { search: "" };' : undefined,
    });
  } finally {
    await bundle.close();
  }
  process.exitCode = spawnSync(process.execPath, [file], { stdio: "inherit" }).status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
