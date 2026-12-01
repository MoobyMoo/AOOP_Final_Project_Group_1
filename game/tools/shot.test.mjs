import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

test("capture CLI validates arguments without trying to launch a browser", () => {
  const runner = fileURLToPath(new URL("./shot.mjs", import.meta.url));
  const invoke = (args) =>
    spawnSync(process.execPath, [runner, ...args], {
      encoding: "utf8",
      timeout: 5000,
      env: { ...process.env, SHOT_BROWSER_PATH: "/missing-browser" },
    });
  const bad = [
    [],
    ["http://localhost"],
    ["http://localhost", "out.png", "NaN"],
    ["http://localhost", "out.png", "-1"],
    ["http://localhost", "out.png", "0", "1", "extra"],
  ];
  for (const args of bad) {
    const result = invoke(args);
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Usage: node tools\/shot.mjs/);
    assert.doesNotMatch(result.stderr, /executable doesn't exist/i);
  }
  const help = invoke(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /waitMs/);
});
