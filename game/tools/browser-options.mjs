// Installed Chromium-family browser selection shared by captures and browser test helpers.
export function browserOptions({ platform = process.platform, env = process.env } = {}) {
  if (env.SHOT_BROWSER_PATH) return { executablePath: env.SHOT_BROWSER_PATH };
  if (env.SHOT_BROWSER_CHANNEL) return { channel: env.SHOT_BROWSER_CHANNEL };
  return platform === "win32" || platform === "darwin"
    ? { channel: "chrome" }
    : { executablePath: "/usr/bin/chromium" };
}

/** Linux captures keep their GL backend; other hosts let Chrome select its native GPU backend. */
export function launchBrowser(chromium, { softwareFallback = false, ...selection } = {}) {
  const args = ["--enable-gpu", "--ignore-gpu-blocklist"];
  if ((selection.platform ?? process.platform) === "linux") args.unshift("--use-angle=gl");
  if (softwareFallback) args.push("--enable-unsafe-swiftshader");
  return chromium.launch({ ...browserOptions(selection), args });
}
