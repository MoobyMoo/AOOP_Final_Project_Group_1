// Size check: no file over 2 MB goes into git unless it is on the allow-list (STATUS 2026-11-20: evidence stays out
// of git). Videos and big capture sets belong in ~/Workspace/General/work/<task>-<date>/ (WORKFLOW.md).
//   node tools/check/sizes.mjs            exit 1 if a tracked, staged or new (not ignored) file is over the limit
//   node tools/check/sizes.mjs --update   allow every file over the limit today (after a reviewed decision only)
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { run } from "./lib.mjs";

export const LIMIT_BYTES = 2 * 1024 * 1024;
const ALLOW_FILE = "tools/check/baseline/large-files.json";

function indexSizes() {
  const entries = run("git", ["ls-files", "-s"]).stdout.split("\n").filter(Boolean);
  const blobs = entries.map((line) => line.split(/\s+/)[1]);
  const sizes = run("git", ["cat-file", "--batch-check=%(objectsize)"], { input: blobs.join("\n") + "\n" }).stdout;
  const bytes = sizes.split("\n").filter(Boolean).map(Number);
  return entries.map((line, index) => ({ path: line.split("\t")[1], bytes: bytes[index] }));
}

function untrackedSizes() {
  const paths = run("git", ["ls-files", "--others", "--exclude-standard"]).stdout.split("\n").filter(Boolean);
  return paths.map((path) => ({ path, bytes: statSync(path).size }));
}

const over = [...indexSizes(), ...untrackedSizes()].filter((file) => file.bytes > LIMIT_BYTES);
if (process.argv.includes("--update")) {
  const list = over.map((file) => file.path).sort();
  writeFileSync(ALLOW_FILE, JSON.stringify(list, null, 2) + "\n");
  console.log(`sizes: ${list.length} files over ${LIMIT_BYTES / 1048576} MB recorded in ${ALLOW_FILE}`);
} else {
  const allowed = new Set(JSON.parse(readFileSync(ALLOW_FILE, "utf8")));
  const fresh = over.filter((file) => !allowed.has(file.path));
  for (const file of fresh) console.log(`  ${(file.bytes / 1048576).toFixed(1)} MB  ${file.path}`);
  console.log(
    fresh.length
      ? `sizes: ${fresh.length} new files over 2 MB. Keep videos and capture sets out of git (WORKFLOW.md, Evidence).`
      : `sizes: no new files over 2 MB (${allowed.size} older ones allowed)`,
  );
  process.exitCode = fresh.length ? 1 : 0;
}
