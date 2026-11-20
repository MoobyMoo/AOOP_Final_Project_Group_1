// Preload for the G1.5 council packet: every page or context a tool opens gets a 1920x1080 viewport, so the existing
// drivers' --shots output (storyshots, tutorialtest, economytest, factorycheck, basetest) comes out at the council size
// without editing them. Usage: node --import ./tools/g15/vp1080.mjs tools/storyshots.mjs --shots DIR
import { chromium } from "playwright-core";
const VIEW = { width: 1920, height: 1080 };
const launch = chromium.launch.bind(chromium);
chromium.launch = async (opts) => {
  const b = await launch(opts);
  const newPage = b.newPage.bind(b),
    newContext = b.newContext.bind(b);
  b.newPage = (o = {}) => newPage({ ...o, viewport: VIEW, deviceScaleFactor: 1 });
  b.newContext = (o = {}) => newContext({ ...o, viewport: VIEW, deviceScaleFactor: 1 });
  return b;
};
