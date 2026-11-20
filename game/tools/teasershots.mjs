// captures of the demo teasers: the Rum Runners' ship from the cove and the beach, the saucer landmark.
// DIST=<build> BASE=http://bv.localhost node --import ./tools/routed.mjs tools/teasershots.mjs OUTDIR [x,z,yaw]
// (x,z,yaw moves the ship before the shots: placement trials). SPOTS="name:x,z;..." overrides the hero spots;
// QUERY="&dist=90" adds URL params (a pulled-back camera to show where the ship sits).
import { chromium } from "playwright-core";
const BASE = process.env.BASE,
  OUT = process.argv[2];
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e.stack ?? e)));
const G = (fn, arg) => p.evaluate(fn, arg);
await p.goto(`${BASE}/game.html?dev&fresh`);
await p.waitForFunction(() => window.__G?.save, null, { timeout: 120000 });
await G(() => {
  const s = window.__G.save;
  delete s.activeRaid;
  delete s.deployReceipt;
  localStorage.setItem(
    "bv_g1",
    JSON.stringify({ ...s, lookDone: true, money: 300, quests: { ...s.quests, intro: true, tutorial: "skipped" } }),
  );
});
await p.goto(`${BASE}/game.html?dev&raid&peace${process.env.QUERY ?? ""}`);
await p.waitForFunction(() => window.__G?.scene === "raid" && window.__ui, null, { timeout: 120000 });
await p.waitForTimeout(2500);
if (process.argv[3])
  await G((v) => {
    const [x, z, yaw] = v.split(",").map(Number);
    const s = window.__G.stage.scene.getObjectByName("rum-runner-ship");
    s.position.x = x;
    s.position.z = z;
    s.rotation.y = yaw;
  }, process.argv[3]);
const info = await G(() => {
  const { G, walkable } = window.__g,
    sc = G.stage.scene,
    ship = sc.getObjectByName("rum-runner-ship");
  if (!ship) return { ship: null, encounters: G.encounters, visitors: window.__ui.visitors };
  ship.updateMatrixWorld(true);
  let box = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, maxY: -1e9 };
  ship.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    box = {
      minX: Math.min(box.minX, bb.min.x),
      maxX: Math.max(box.maxX, bb.max.x),
      minZ: Math.min(box.minZ, bb.min.z),
      maxZ: Math.max(box.maxZ, bb.max.z),
      maxY: Math.max(box.maxY, bb.max.y),
    };
  });
  let walk = 0;
  for (let x = box.minX - 2; x <= box.maxX + 2; x += 0.5)
    for (let z = box.minZ - 2; z <= box.maxZ + 2; z += 0.5) if (walkable(x, z)) walk++;
  // the nearest walkable point to the ship's centre
  let near = 1e9;
  for (let dx = -30; dx <= 30; dx += 0.5)
    for (let dz = -30; dz <= 30; dz += 0.5)
      if (walkable(ship.position.x + dx, ship.position.z + dz)) near = Math.min(near, Math.hypot(dx, dz));
  const pod = G.crates.find((c) => c.socket === "alien-pod");
  return {
    ship: {
      at: [ship.position.x, ship.position.y, ship.position.z].map((v) => +v.toFixed(2)),
      box: Object.fromEntries(Object.entries(box).map(([k, v]) => [k, +v.toFixed(1)])),
      walkableCellsInFootprint: walk,
      nearestWalkable: near,
    },
    pod: pod && {
      x: pod.x,
      z: pod.z,
      items: pod.items,
      saucer:
        !!sc.getObjectByName("prop_saucer") || sc.children.some((c) => c.userData?.assetSource === "factions.glb"),
    },
    encounters: G.encounters,
    visitors: window.__ui.visitors,
    smoke: sc.children.some((c) => c.isPoints && c.userData.perRaid),
  };
});
console.log(JSON.stringify(info));
const spots = (
  process.env.SPOTS ??
  "cove-picnic:-76.4,98.6;cove-water:-72,104;beach-hatch:-5.5,97.4;beach-water:-40,108;beach-west:-24,100.4"
).split(";");
for (const spot of spots) {
  const [name, xz] = spot.split(":");
  const [x, z] = xz.split(",").map(Number);
  await G(
    ([x, z]) => {
      window.__g.tp(x, z);
    },
    [x, z],
  );
  await p.waitForTimeout(1800);
  await G(() => {
    document.getElementById("ui").style.opacity = "0";
  });
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/ship-${name}.png` });
  await G(() => {
    document.getElementById("ui").style.opacity = "";
  });
}
if (!process.env.NOSAUCER) {
  const pod = await G(() => {
    const c = window.__G.crates.find((q) => q.socket === "alien-pod");
    return c ? [c.x, c.z] : [-29, 24];
  });
  await G(([x, z]) => window.__g.tp(x + 3, z + 4), pod);
  await p.waitForTimeout(2500);
  await G(() => {
    document.getElementById("ui").style.opacity = "0";
  });
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/saucer-teaser.png` });
}
console.log("errors", JSON.stringify(errs));
await b.close();
