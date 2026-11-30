import assert from "node:assert/strict";
import { test } from "node:test";
import { browserOptions, launchBrowser } from "./browser-options.mjs";

test("installed browser defaults follow the host platform", () => {
  for (const platform of ["win32", "darwin"]) {
    assert.deepEqual(browserOptions({ platform, env: {} }), { channel: "chrome" });
  }
  assert.deepEqual(browserOptions({ platform: "linux", env: {} }), { executablePath: "/usr/bin/chromium" });
});

test("an explicit executable takes precedence over an installed browser channel", () => {
  const env = { SHOT_BROWSER_PATH: "C:/Browser With Spaces/browser.exe", SHOT_BROWSER_CHANNEL: "msedge" };
  assert.deepEqual(browserOptions({ env }), { executablePath: env.SHOT_BROWSER_PATH });
  assert.deepEqual(browserOptions({ env: { SHOT_BROWSER_CHANNEL: "msedge" } }), { channel: "msedge" });
});

test("capture backends preserve Linux GL and use native defaults on other platforms", () => {
  const chromium = { launch: (options) => options };
  const linux = launchBrowser(chromium, { platform: "linux", env: {} });
  assert.equal(linux.args.includes("--use-angle=gl"), true);
  assert.equal(linux.args.includes("--enable-unsafe-swiftshader"), false);
  const windows = launchBrowser(chromium, { platform: "win32", env: {}, softwareFallback: true });
  assert.equal(windows.channel, "chrome");
  assert.equal(
    windows.args.some((arg) => arg.startsWith("--use-angle=")),
    false,
  );
  assert.equal(windows.args.includes("--enable-unsafe-swiftshader"), true);
});
