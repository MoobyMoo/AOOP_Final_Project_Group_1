// Ratchets for dead code (knip) and copied code (jscpd): what exists today is recorded in tools/check/baseline/,
// and only new findings fail. Fixing old ones never fails; `npm run check:baseline` then shrinks the record.
//   node tools/check/ratchet.mjs knip|jscpd [--update]
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./lib.mjs";

const KNIP_KINDS = [
  "files",
  "dependencies",
  "devDependencies",
  "unlisted",
  "binaries",
  "exports",
  "types",
  "duplicates",
  "unresolved",
];

/** knip findings as stable keys: "kind file name" */
function knipFindings() {
  const result = run("npx", ["knip", "--no-progress", "--reporter", "json"]);
  if (!result.stdout.trim().startsWith("{")) throw new Error(`knip failed:\n${result.stderr || result.stdout}`);
  const keys = [];
  for (const issue of JSON.parse(result.stdout).issues) {
    if (issue.files === true || issue.files?.length) keys.push(`files ${issue.file}`);
    for (const kind of KNIP_KINDS.slice(1)) {
      for (const item of issue[kind] ?? []) {
        const names = Array.isArray(item) ? item.map((entry) => entry.name).join("|") : item.name;
        keys.push(`${kind} ${issue.file} ${names}`);
      }
    }
  }
  return keys;
}

/** copied fragments as "hash files": the hash of the whitespace-collapsed fragment survives line shifts */
function jscpdFindings() {
  const out = mkdtempSync(join(tmpdir(), "bv-jscpd-"));
  try {
    const args = [
      "jscpd",
      "src",
      "tools",
      "--pattern",
      "**/*.{ts,mjs,js}",
      "--ignore",
      "**/node_modules/**",
      "--min-tokens",
      "50",
      "--min-lines",
      "5",
      "--reporters",
      "json",
      "--output",
      out,
      "--silent",
    ];
    const result = run("npx", args);
    if (result.status !== 0) throw new Error(`jscpd failed:\n${result.stderr || result.stdout}`);
    const report = JSON.parse(readFileSync(join(out, "jscpd-report.json"), "utf8"));
    return report.duplicates.map((clone) => {
      const hash = createHash("sha1").update(clone.fragment.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 12);
      return `${hash} ${clone.firstFile.name} ${clone.secondFile.name}`;
    });
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const tool = process.argv[2];
const find = { knip: knipFindings, jscpd: jscpdFindings }[tool];
if (!find) throw new Error("usage: node tools/check/ratchet.mjs knip|jscpd [--update]");
const file = `tools/check/baseline/${tool}.json`;
const now = find().sort();

if (process.argv.includes("--update")) {
  writeFileSync(file, JSON.stringify(now, null, 2) + "\n");
  console.log(`${tool}: ${now.length} findings recorded in ${file}`);
} else {
  // jscpd keys by fragment hash, so a known clone that moved file still matches
  const keyOf = tool === "jscpd" ? (key) => key.split(" ")[0] : (key) => key;
  const known = new Map();
  for (const key of JSON.parse(readFileSync(file, "utf8"))) known.set(keyOf(key), (known.get(keyOf(key)) ?? 0) + 1);
  const fresh = [];
  for (const key of now) {
    const left = known.get(keyOf(key)) ?? 0;
    if (left > 0) known.set(keyOf(key), left - 1);
    else fresh.push(key);
  }
  const fixed = [...known.values()].reduce((sum, count) => sum + count, 0);
  const what = tool === "knip" ? "unused files, exports or dependencies" : "copied code fragments";
  for (const key of fresh) console.log(`  new: ${key}`);
  const tail = fixed ? `; ${fixed} old ones fixed (npm run check:baseline records that)` : "";
  console.log(`${tool}: ${fresh.length} new ${what}${tail}`);
  process.exitCode = fresh.length ? 1 : 0;
}
