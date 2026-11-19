import assert from "node:assert/strict";
import test from "node:test";
import { systemsPortAllowed } from "./systems-port.mjs";

test("systems gates accept their existing range and the wave-1 loopback address", () => {
  for (const port of [5352, 5355, 5359, 5362]) {
    assert.ok(systemsPortAllowed(`http://127.0.0.1:${port}`));
  }
  for (const port of [5318, 5340, 5351, 5360, 5361, 5363]) {
    assert.equal(systemsPortAllowed(`http://127.0.0.1:${port}`), false);
  }
  assert.equal(systemsPortAllowed("http://example.org:5362"), false);
});
