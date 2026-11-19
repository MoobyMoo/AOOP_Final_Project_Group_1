import { writeFile } from "node:fs/promises";
import { loadModule } from "./ux-bundle.mjs";

const { runGuidanceChecks } = await loadModule("src/game/story/guidance.test.ts", "guidance-test");
const report = runGuidanceChecks();
await writeFile(`${process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks"}/guidance.json`, JSON.stringify(report, null, 2));
for (const failure of report.failures) console.log(`FAIL ${failure.id} ${failure.rule}: ${failure.detail}`);
console.log(`guidance: ${report.checks} checks, ${report.fixtures} fixtures, ${report.failures.length} failures`);
process.exitCode = report.failures.length ? 1 : 0;
