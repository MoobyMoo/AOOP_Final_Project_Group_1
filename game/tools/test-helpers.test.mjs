import assert from "node:assert/strict";
import { test } from "node:test";
import { createChecks, pass, runTask } from "./test-helpers.mjs";

test("runTask fails on throws, false, bare strings and truthy non-booleans", async () => {
  assert.deepEqual(
    await runTask(async () => {
      throw new Error("broken\nsecond line");
    }),
    { ok: false, note: "broken" },
  );
  assert.deepEqual(await runTask(async () => false), { ok: false, note: "" });
  assert.deepEqual(await runTask(async () => "slot not redrawn"), { ok: false, note: "slot not redrawn" });
  assert.deepEqual(await runTask(async () => ""), { ok: false, note: "" });
  assert.deepEqual(await runTask(async () => ({ ok: true })), {
    ok: false,
    note: "unexpected return value: [object Object]",
  });
  assert.deepEqual(await runTask(async () => 1), { ok: false, note: "unexpected return value: 1" });
});

test("runTask passes only on true, undefined or pass(note)", async () => {
  assert.deepEqual(await runTask(async () => true), { ok: true, note: "" });
  assert.deepEqual(await runTask(async () => {}), { ok: true, note: "" });
  assert.deepEqual(await runTask(async () => pass("aim zoom x1.00 -> x1.72")), {
    ok: true,
    note: "aim zoom x1.00 -> x1.72",
  });
});

test("createChecks passes only on strict true and rejects truthy non-booleans", () => {
  const checks = createChecks();
  const lines = [];
  const origLog = console.log;
  console.log = (line) => lines.push(line);
  try {
    checks.log(true, "passes");
    checks.log(false, "false fails");
    checks.log(undefined, "undefined fails");
    checks.log("error string", "string fails");
    checks.log(Promise.resolve(false), "promise fails");
  } finally {
    console.log = origLog;
  }
  assert.equal(checks.failed, 4);
  assert.equal(lines[0], "PASS  passes");
  assert.equal(lines[1], "FAIL  false fails");
  assert.equal(lines[2], "FAIL  undefined fails");
  assert.equal(lines[3], 'FAIL  string fails  (non-boolean ok: string "error string")');
  assert.equal(lines[4], "FAIL  promise fails  (non-boolean ok: object)");
});
