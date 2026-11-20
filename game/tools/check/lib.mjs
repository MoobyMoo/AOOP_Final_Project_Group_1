// Shared helper for tools/check.mjs and its steps: running a command.
import { spawnSync } from "node:child_process";

/** run a command, capturing output; never throws on a non-zero exit */
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}
