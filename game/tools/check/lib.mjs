// Shared helpers for tools/check.mjs and its steps: running a command, and the files a branch has changed.
import { spawnSync } from "node:child_process";

/** run a command, capturing output; never throws on a non-zero exit */
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

const git = (...args) => run("git", args).stdout.split("\n").filter(Boolean);

/** where this branch left master (CHECK_BASE overrides); on master itself that is HEAD, so only uncommitted work */
export function baseRef() {
  const base = process.env.CHECK_BASE ?? "master";
  return git("merge-base", "HEAD", base)[0] ?? "HEAD";
}

/** files added or modified since the base, committed or not, plus untracked files git doesn't ignore */
export function changedFiles(base = baseRef()) {
  const added = new Set([
    ...git("diff", "--name-only", "--diff-filter=A", base),
    ...git("ls-files", "--others", "--exclude-standard"),
  ]);
  const modified = git("diff", "--name-only", "--diff-filter=MR", base).filter((file) => !added.has(file));
  return { base, added: [...added], modified };
}
