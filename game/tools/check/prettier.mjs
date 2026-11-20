// Formatting check: every code file in the repo is Prettier-formatted (the whole tree was formatted in code-health
// part B; .git-blame-ignore-revs hides that commit from git blame). Folders in .prettierignore are skipped.
//   node tools/check/prettier.mjs        npx prettier --write <file> fixes a failure
import { readFileSync } from "node:fs";
import * as prettier from "prettier";
import { run } from "./lib.mjs";

const CODE = /\.(ts|mjs|js|cjs|css)$/;

/** false for unformatted code and for code Prettier can't parse (tsc and ESLint name the syntax error) */
async function formatted(file, source) {
  const options = await prettier.resolveConfig(file);
  return prettier.check(source, { ...options, filepath: file }).catch(() => false);
}

const listed = run("git", ["ls-files", "--cached", "--others", "--exclude-standard"]).stdout.split("\n");
const files = [];
for (const file of listed.filter((name) => CODE.test(name))) {
  const info = await prettier.getFileInfo(file, { ignorePath: ".prettierignore" }).catch(() => ({ ignored: true }));
  if (!info.ignored) files.push(file);
}
const failing = [];
for (const file of files) {
  let source;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    continue; // deleted in the working tree but still in the index
  }
  if (!(await formatted(file, source))) failing.push(file);
}
for (const file of failing) console.log(`  not formatted: ${file}`);
console.log(
  failing.length
    ? `prettier: ${failing.length} of ${files.length} files need \`npx prettier --write\``
    : `prettier: all ${files.length} code files formatted`,
);
process.exitCode = failing.length ? 1 : 0;
