// Formatting check on the files this branch touches, until the code-health pass formats the whole tree (part B).
// A new code file must be Prettier-formatted. A changed file must stay formatted if it already was; an older,
// unformatted file isn't reformatted inside a feature change (that diff would bury the change and collide with
// other branches). ESLint's line-length and one-statement-per-line rules still stop it getting worse.
//   node tools/check/prettier.mjs        npx prettier --write <file> fixes a failure
import { readFileSync } from "node:fs";
import * as prettier from "prettier";
import { changedFiles, run } from "./lib.mjs";

const CODE = /\.(ts|mjs|js|cjs|css)$/;

/** false for unformatted code and for code Prettier can't parse (tsc and ESLint name the syntax error) */
async function formatted(file, source) {
  const options = await prettier.resolveConfig(file);
  return prettier.check(source, { ...options, filepath: file }).catch(() => false);
}

const { base, added, modified } = changedFiles();
const mustPass = added.filter((file) => CODE.test(file));
for (const file of modified.filter((name) => CODE.test(name))) {
  const before = run("git", ["show", `${base}:${file}`]);
  if (before.status === 0 && (await formatted(file, before.stdout))) mustPass.push(file);
}
const failing = [];
for (const file of mustPass) {
  if (!(await formatted(file, readFileSync(file, "utf8")))) failing.push(file);
}
for (const file of failing) console.log(`  not formatted: ${file}`);
console.log(
  failing.length
    ? `prettier: ${failing.length} of ${mustPass.length} files need \`npx prettier --write\``
    : `prettier: ${mustPass.length} new or already-formatted files checked, all formatted`,
);
process.exitCode = failing.length ? 1 : 0;
