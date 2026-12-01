import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const runner = fileURLToPath(new URL("./tstest.mjs", import.meta.url));
const invoke = (...args) => spawnSync(process.execPath, [runner, ...args], { encoding: "utf8", timeout: 15000 });

test("TypeScript runner rejects unknown flags and ambiguous entries before bundling", () => {
  for (const args of [[], ["missing.ts", "--singlefile"], ["one.ts", "two.ts"]]) {
    const result = invoke(...args);
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Usage: node tools\/tstest.mjs/);
  }
  const help = invoke("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--single-file/);
});

test("TypeScript runner preserves dynamic imports, location setup and failing test exit status", () => {
  const dir = mkdtempSync(join(tmpdir(), "tstest-fixture-"));
  try {
    const entry = join(dir, "entry with spaces.ts");
    writeFileSync(join(dir, "value.ts"), "export const value: number = 42;");
    writeFileSync(entry, 'const { value } = await import("./value.ts"); console.log(value, location.search === "");');
    const result = invoke(entry, "--single-file", "--location");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /42 true/);
    writeFileSync(entry, 'throw new Error("fixture test failed");');
    const failed = invoke(entry);
    assert.equal(failed.error, undefined);
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /fixture test failed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
