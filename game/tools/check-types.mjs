// Portable type checks, including an explicit game-entry-only scope for diagnosis.
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--help") {
  console.log("Usage: node game/tools/check-types.mjs [--game-only]\nDefault: check all src files. --game-only: check src/game and its imports; this does not replace the full build.");
  process.exit(0);
}
if (args.length > 1 || (args.length === 1 && args[0] !== "--game-only")) throw new Error("Unknown arguments. Use --help for usage.");

const root = fileURLToPath(new URL("../", import.meta.url));
const compiler = join(root, "node_modules", "typescript", "bin", "tsc");
let config = join(root, "tsconfig.json"), temp;
try {
  if (args[0] === "--game-only") {
    temp = mkdtempSync(join(root, "node_modules", ".check-types-"));
    config = join(temp, "tsconfig.json");
    writeFileSync(config, JSON.stringify({ extends: join(root, "tsconfig.json"), include: [join(root, "src", "game")], exclude: [] }));
  }
  console.log(`Type checking ${temp ? "src/game and its imports (focused scope)" : "all src files (full scope)"}`);
  const result = spawnSync(process.execPath, [compiler, "--noEmit", "--project", config], { cwd: root, stdio: "inherit", windowsHide: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (temp) { unlinkSync(config); rmdirSync(temp); }
}
