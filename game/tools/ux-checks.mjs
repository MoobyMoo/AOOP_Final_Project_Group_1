// Delegates to tools/check.mjs so there is one check command (code-health D4d: textcheck --render now runs inside
// npm run check's browser lane). Kept as a thin entry for `npm run check:ux` callers.
import { spawnSync } from "node:child_process";

const child = spawnSync(process.execPath, ["tools/check.mjs", ...process.argv.slice(2)], { stdio: "inherit" });
process.exitCode = child.status ?? 1;
