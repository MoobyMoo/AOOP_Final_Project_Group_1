import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postcss from "postcss";
import { checkEntry, validateAllowlist, FIX_CLASS } from "./textcheck/rules.mjs";
import { scanSource } from "./textcheck/source.mjs";
import { loadModule } from "./ux-bundle.mjs";
import { renderCheck } from "./textcheck/render.mjs";
import { CHROME_FILES, checkChrome } from "./textcheck/chrome.mjs";

const flags = new Set(process.argv.slice(2));
for (const flag of flags) {
  if (!["--static", "--strict", "--render", "--coverage"].includes(flag)) throw new Error(`Unknown option ${flag}`);
}
const output = process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks";
await mkdir(output, { recursive: true });
const { textCorpus, paginate } = await loadModule("src/game/story/textmanifest.ts", "textmanifest");
const corpus = textCorpus();
const manifest = corpus.entries;
const sources = [];
async function visit(directory) {
  for (const file of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, file.name);
    if (file.isDirectory()) await visit(path);
    else if (
      /\.(?:ts|css)$/u.test(path) &&
      !/\.(?:test|d)\.ts$/u.test(path) &&
      !/\/(?:textmanifest|guidance-fixtures)\.ts$/u.test(path)
    ) {
      sources.push(path);
    }
  }
}
await visit("src");
const entries = [...manifest];
for (const path of sources.sort()) {
  const text = await readFile(path, "utf8");
  if (path.endsWith(".css")) {
    postcss.parse(text, { from: path }).walkDecls("content", (declaration) => {
      if (!/[\p{L}]/u.test(declaration.value) || declaration.value === "none") return;
      entries.push({
        id: `${path}:${declaration.source.start.line}:content`,
        source: `${path}:${declaration.source.start.line}`,
        text: declaration.value,
        audience: "player-candidate",
        kind: "text",
        delivery: "unknown",
        speaker: "system",
        trigger: declaration.parent.selector,
        optional: null,
        substitutions: {},
      });
    });
    continue;
  }
  const scanned = scanSource(path, text);
  for (const entry of scanned) {
    const local = manifest.filter((item) => item.source.split(":")[0] === path);
    const groups = Object.groupBy(local, (item) => item.id.replace(/\/page\/\d+$/u, ""));
    const known = Object.values(groups).find((group) =>
      group
        .map((item) => item.text)
        .join(" ")
        .includes(entry.text),
    );
    if (!known) entries.push(entry);
    else for (const item of known) item.source = entry.source;
  }
}
const allowed = validateAllowlist(JSON.parse(await readFile("tools/textcheck-allow.json", "utf8")));
const issues = entries.flatMap(checkEntry);
for (const block of corpus.blocks) {
  const normalize = (value) => value.replace(/\s+/gu, " ").trim();
  const original = normalize(block.lines.join(" "));
  const displayed = normalize(paginate(block.lines).join(" "));
  if (original !== displayed) {
    const entry = manifest.find((item) => item.id === block.id || item.id.startsWith(`${block.id}/page/`));
    issues.push({
      id: block.id,
      source: entry?.source,
      text: original,
      rule: "preservation",
      detail: `Pagination changed authored text: ${displayed}`,
    });
  }
}
// UI v6 phase 2: the budgets for the chrome of the screens it owns (tools/textcheck/chrome.mjs)
for (const path of CHROME_FILES) issues.push(...checkChrome(path, await readFile(path, "utf8")));
const exemptions = new Set(allowed.map((item) => `${item.id}:${item.rule}`));
const failures = issues.filter((item) => !exemptions.has(`${item.id}:${item.rule}`));
for (const item of allowed) {
  if (!issues.some((issue) => issue.id === item.id && issue.rule === item.rule)) {
    failures.push({ id: item.id, rule: "stale-exception", source: "tools/textcheck-allow.json", text: item.reason });
  }
}
if (flags.has("--render")) {
  failures.push(...(await renderCheck(manifest)));
}
// Two lists. Violations are text that breaks a rule (budgets, meta labels, lost paragraphs, render, stale exceptions)
// and always fail. Coverage is the backlog of candidates nobody has classified yet (delivery, substitutions): it is
// reported in full, count and JSON, and fails only with --coverage, so a real violation can't hide in it and the
// backlog can't hold the real check red. Do not bulk-allow it (UX_CHECKS_REPORT.md).
const violations = failures.filter((issue) => issue.rule !== "coverage");
const coverage = failures.filter((issue) => issue.rule === "coverage");
const report = { entries, failures: violations, coverage, allowed, files: sources.length };
await writeFile(join(output, "textcheck.json"), JSON.stringify(report, null, 2));
const shown = flags.has("--coverage") ? failures : violations;
for (const issue of shown) {
  console.log(`FAIL ${issue.source} [${issue.id}] ${issue.rule}: ${issue.detail ?? issue.text}`);
  console.log(`  Fix class: ${FIX_CLASS[issue.rule] ?? "Review the failing interaction and its evidence"}`);
}
console.log(`textcheck: ${entries.length} entries, ${sources.length} files, ${violations.length} violations`);
console.log(
  `coverage backlog: ${coverage.length} unclassified candidates (listed in ${join(output, "textcheck.json")};` +
    ` fails with --coverage)`,
);
process.exitCode = shown.length ? 1 : 0;
