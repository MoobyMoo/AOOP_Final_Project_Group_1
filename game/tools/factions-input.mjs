import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { captureBuild } from "./botbuild.mjs";

const base = process.env.BASE ?? "http://127.0.0.1:5357";
assert.ok(
  (process.env.DIST && base === "http://bv.localhost") ||
    (Number(new URL(base).port) >= 5352 && Number(new URL(base).port) <= 5359),
);
const output = process.env.FACTION_OUT ?? "playlogs/encounters-2026-11-16/input";
await mkdir(output, { recursive: true });
const directory = process.env.BOT_DIST ?? "/tmp/bv-factions-dist";
const build = await captureBuild(directory, base);
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [],
  results = {};
page.on("pageerror", (error) => errors.push(String(error)));
async function load() {
  await page.goto(`${base}/game.html?fresh=1&raid=1&dev=1&seed=1&post=0&dpr=1&fixdpr=1&ts=2`);
  await page.waitForFunction(() => window.__ui && window.__g?.G.scene === "raid", null, { timeout: 90000 });
  await page.evaluate(() => {
    for (const enemy of window.__g.G.enemies) enemy.wakeAt = 1e9;
  });
}
async function visit(socket) {
  await page.evaluate((socket) => {
    const { G, tp, walkable } = window.__g,
      crate = G.crates.find((crate) => crate.socket === socket);
    if (!crate) throw new Error(`Missing ${socket}`);
    const point = Array.from({ length: 16 }, (_, index) => ({
      x: crate.x + Math.sin((index * Math.PI) / 8) * 1.2,
      z: crate.z + Math.cos((index * Math.PI) / 8) * 1.2,
    })).find((point) => walkable(point.x, point.z));
    if (!point) throw new Error(`Inaccessible ${socket}`);
    tp(point.x, point.z);
  }, socket);
  await page.waitForTimeout(600);
  if (socket === "rum-runner-chest") await page.screenshot({ path: `${output}/rum-runner-landing.png` });
  await page.keyboard.press("e");
  await page.waitForFunction(
    (socket) => window.__ui.lootDebug().open && window.__g.G.crates.find((crate) => crate.socket === socket).started,
    socket,
  );
  await page.waitForFunction(
    (socket) => {
      const search = window.__g.G.crates.find((crate) => crate.socket === socket).session;
      return search.elapsed >= search.duration;
    },
    socket,
    { timeout: 30000 },
  );
  await page.screenshot({ path: `${output}/${socket}-search.png` });
  await page.locator('[data-act="takeall"]').click();
  await page.screenshot({ path: `${output}/${socket}-looted.png` });
  const result = await page.evaluate((socket) => {
    const { G } = window.__g,
      crate = G.crates.find((crate) => crate.socket === socket);
    return {
      target: window.__ui.lootDebug().target,
      model: crate.obj.userData.assetSource,
      lid: crate.obj.userData.lid?.rotation.x,
      slots: crate.session.slots.map((slot) => ({ item: slot.item, taken: slot.taken })),
      pack: [...G.pack],
      reserve: { ...G.reserve },
      guns: G.save.guns.map((gun) => gun?.inst),
    };
  }, socket);
  assert.ok(
    result.slots.every((slot) => slot.taken),
    `${socket}: all searched items taken`,
  );
  await page.keyboard.press("Escape");
  return result;
}
try {
  await load();
  const target = await page.evaluate(() => {
    const { G, walkable, los } = window.__g;
    const point = Array.from({ length: 32 }, (_, index) => ({
      x: G.pp.x + Math.sin((index * Math.PI) / 16) * 5,
      z: G.pp.z + Math.cos((index * Math.PI) / 16) * 5,
    })).find((point) => walkable(point.x, point.z) && los(G.pp.x, G.pp.z, point.x, point.z));
    if (!point) throw new Error("No gunner fixture spot");
    const enemy = window.__ui.spawnFaction(point.x, point.z, "wild", "pocket_change", "input-fixture");
    enemy.wakeAt = 1e9;
    window.__fixtureGunner = enemy.id;
    return {
      id: enemy.id,
      gun: enemy.carry.find((item) => window.__ui.itemType(item) === "pocket_change"),
      ammo: enemy.carry.find((item) => window.__ui.itemType(item) === "ammo45"),
    };
  });
  await page.waitForTimeout(800);
  for (let shot = 0; shot < 16; shot++) {
    const state = await page.evaluate(() => {
      const { G } = window.__g,
        enemy = G.enemies.find((enemy) => enemy.id === window.__fixtureGunner);
      const point = enemy.p
        .clone()
        .setY(enemy.p.y + 1)
        .project(G.stage.camera);
      return {
        down: enemy.down,
        x: (point.x * 0.5 + 0.5) * innerWidth,
        y: (-point.y * 0.5 + 0.5) * innerHeight,
        mag: G.mag,
      };
    });
    if (state.down) break;
    if (!state.mag) {
      await page.keyboard.press("r");
      await page.waitForTimeout(1500);
    }
    await page.mouse.move(state.x, state.y);
    // a double tap: the pistol fires once per pull (combat/trigger.ts), so the 180 ms this held now takes two clicks
    for (let k = 0; k < 2; k++) {
      await page.mouse.down();
      await page.waitForTimeout(40);
      await page.mouse.up();
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(200);
  }
  await page.waitForFunction(() => window.__g.G.enemies.find((enemy) => enemy.id === window.__fixtureGunner).down);
  await page.screenshot({ path: `${output}/gunner-ko.png` });
  await page.evaluate(() => {
    const { G } = window.__g,
      crate = G.crates.find((crate) => crate.enemy?.id === window.__fixtureGunner);
    crate.socket = "gunner-body";
  });
  results.gunner = await visit("gunner-body");
  assert.ok(
    results.gunner.slots.some((slot) => slot.item === target.gun && slot.taken),
    "the exact gun instance was looted",
  );
  assert.ok(
    results.gunner.slots.some((slot) => slot.item === target.ammo && slot.taken),
    "the exact matching ammo stack was looted",
  );
  await load();
  await page.evaluate(() => {
    window.__visitorEvents = [];
    window.__exitsBefore = window.__g.exits().map((exit) => ({ id: exit.id, x: exit.x, z: exit.z }));
    addEventListener("bananaville:raid-event", (event) => window.__visitorEvents.push(event.detail));
    window.__ui.triggerPirates(12);
  });
  await page.waitForFunction(() => window.__ui.visitors.landed);
  results.landing = await page.evaluate(() => {
    const { G } = window.__g;
    for (const enemy of G.enemies) enemy.wakeAt = 1e9;
    const boat = G.stage.scene.getObjectByName("prop_longboat"),
      chest = G.crates.find((crate) => crate.socket === "rum-runner-chest");
    const socket = boat.userData.parts.chest.getWorldPosition(chest.obj.position.clone());
    return {
      events: window.__visitorEvents,
      boat: boat.userData.assetSource,
      chestSocketError: socket.distanceTo(chest.obj.position),
      party: G.enemies
        .filter((enemy) => enemy.group === "rum-runners")
        .map((enemy) => ({
          faction: enemy.armed.faction,
          gun: enemy.armed.gun,
          melee: enemy.armed.melee,
          gear: Object.fromEntries(
            Object.entries(enemy.gear).map(([slot, item]) => [slot, item && window.__ui.itemType(item)]),
          ),
          cutlass: !!enemy.armed.blade?.children.length,
          items: enemy.carry.map(window.__ui.itemType),
        })),
      exits: window.__g.exits().map((exit) => ({ id: exit.id, x: exit.x, z: exit.z })),
      exitsBefore: window.__exitsBefore,
    };
  });
  assert.ok(results.landing.party.length >= 3 && results.landing.party.length <= 4);
  assert.equal(results.landing.party.filter((enemy) => enemy.melee).length, 1);
  assert.equal(results.landing.boat, "factions.glb");
  assert.ok(results.landing.chestSocketError < 0.001, "treasure rides the authored longboat socket");
  assert.ok(
    results.landing.party.every(
      (enemy) =>
        ["tricorn", "pirate_bandana"].includes(enemy.gear.head) &&
        enemy.gear.body === "pirate_coat" &&
        enemy.gear.face === "eyepatch" &&
        enemy.cutlass &&
        enemy.items.includes("cutlass"),
    ),
    "pirates wear and own Fable gear and carry real cutlasses",
  );
  assert.equal(results.landing.events.length, 2);
  assert.deepEqual(results.landing.exits, results.landing.exitsBefore, "landing never changes extraction registration");
  assert.deepEqual(
    results.landing.events.map((event) => event.type),
    ["pirate-warning", "pirate-landing"],
  );
  assert.ok(
    results.landing.events[1].raidT - results.landing.events[0].raidT >= 11.9,
    "warning precedes landing by twelve seconds",
  );
  results.treasure = await visit("rum-runner-chest");
  assert.equal(results.treasure.model, "factions.glb");
  assert.ok(Math.abs(results.treasure.lid + 1.9) < 0.01, "authored treasure lid opens on its hinge");
  assert.ok(results.treasure.pack.some((item) => item.startsWith("golden_banana@")));
  await load();
  await page.evaluate(() => {
    const crate = window.__g.G.crates.find((crate) => crate.socket === "robot-panel");
    window.__g.tp(crate.x + 1.5, crate.z);
  });
  await page.waitForFunction(
    () => {
      const { G } = window.__g,
        robot = G.stage.scene.getObjectByName("npc_robot_r1");
      let lit = false;
      robot.userData.parts.eye.traverse((child) => {
        if (child.isMesh && child.material.emissiveIntensity > 0) lit = true;
      });
      return window.__ui.visitors.robotCount > 0 && lit;
    },
    null,
    { timeout: 15000 },
  );
  results.robotGag = await page.evaluate(() => ({ count: window.__ui.visitors.robotCount, quietSeconds: 6 }));
  await page.screenshot({ path: `${output}/robot-gag.png` });
  results.robot = await visit("robot-panel");
  assert.equal(results.robot.model, "factions.glb");
  assert.ok(Math.abs(results.robot.lid + 1.9) < 0.01, "R-1 panel uses the standard container hinge");
  assert.equal(results.robot.pack.filter((item) => item.startsWith("factory_parts@")).length, 2);
  await load();
  // the alien region's pod (the demo's saucer is a teaser with no Zapper)
  await page.evaluate(() => window.__ui.revealAlien(true));
  results.alien = await visit("alien-pod");
  assert.equal(results.alien.model, "factions.glb");
  assert.equal(
    await page.evaluate(() => window.__ui.gunModelSource("zapper")),
    "glb",
    "Zapper uses the authored gun model",
  );
  assert.ok(Math.abs(results.alien.lid + 1.9) < 0.01, "alien dome opens on its hinge");
  assert.ok(
    results.alien.guns.some((item) => item?.startsWith("zapper@")) ||
      results.alien.pack.some((item) => item.startsWith("zapper@")),
  );
  assert.equal(results.alien.reserve.ammo_plasma, 12);
  assert.deepEqual(errors, []);
  results.errors = errors;
  assert.deepEqual(await captureBuild(directory, base), build);
  results.build = build;
  await writeFile(`${output}/results.json`, JSON.stringify(results, null, 2));
  console.log(
    "PASS real mouse KO, exact gun/ammo loot, warning/landing/chest, R-1 panel and Zapper pod; no page errors",
  );
} finally {
  await browser.close();
}
