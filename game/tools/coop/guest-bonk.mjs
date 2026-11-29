import { isDeepStrictEqual } from "node:util";
import { until } from "./vault.mjs";

const saveKey = "bv_g1";
const readSave = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey);
const stableSaveFields = (snapshot) => {
  const save = structuredClone(snapshot);
  // The host is still playing its raid. The journal continues to save the clock, position and survival ticks.
  if (save.activeRaid) {
    delete save.activeRaid.x;
    delete save.activeRaid.z;
    delete save.activeRaid.elapsed;
  }
  delete save.survival.energy;
  delete save.survival.water;
  delete save.survival.tickRemainder;
  return save;
};
const sameItems = (actual, expected) =>
  Array.isArray(actual) && JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());

export async function guestBonk(host, guest, log) {
  // Put known instances in the two pouch cells and the next loose cell.
  const fixture = await guest.evaluate(() => {
    const ui = window.__ui;
    const player = window.__G;
    ui.clearPack();
    player.cells.fill(null);
    const items = ["golden_banana", "brass_compass", "coconut"].map(ui.own);
    player.pack.push(...items);
    ui.hud.pack();
    return {
      items,
      cells: ui.lootDebug().packCells.slice(0, 3),
      guns: player.save.guns.filter(Boolean).map((g) => g.inst),
    };
  });
  log(
    fixture.cells.join() === "golden_banana~1,brass_compass~1,coconut~1" && fixture.guns.length > 0,
    "the guest carries two pouch items, a loose item and a gun",
  );
  const hostBefore = await readSave(host);
  log(!!hostBefore.activeRaid, "the host save has its own active raid");

  // Let the host's combat simulation deal the hit and send the death state.
  await host.evaluate(() => {
    const { players } = window.__g.G;
    const remote = players.find((p) => !p.local);
    const me = players.find((p) => p.local);
    const yaw = Math.atan2(remote.pp.x - me.pp.x, remote.pp.z - me.pp.z);
    for (const offset of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
      const x = remote.pp.x + Math.sin(yaw + offset) * 1.5;
      const z = remote.pp.z + Math.cos(yaw + offset) * 1.5;
      if (!window.__g.walkable(x, z)) continue;
      remote.hp = 1;
      window.__ui.spawnOne("bandit", x, z);
      return;
    }
    throw new Error("No free space next to the guest for the bandit");
  });
  const bonked = await until(guest, () => !window.__G.alive && window.__G.hp === 0, null, 15000);
  log(bonked, "the host's hit bonks the guest out");
  const fell = await guest.evaluate(() => ({ x: window.__G.pp.x, z: window.__G.pp.z }));
  log(await until(guest, () => window.__G.scene === "bunker", null, 20000), "the guest comes home after the bonk-out");
  log(
    await until(host, () => window.__G.scene === "raid" && window.__G.alive && window.__g.G.players.length === 1),
    "the host stays alive in the raid and the guest avatar leaves",
  );

  const guestSave = await readSave(guest);
  const hostAfter = await readSave(host);
  const [pouch1, pouch2, loose] = fixture.items;
  const record = guestSave.settlements?.at(-1);
  const stash = [...guestSave.reserved, ...guestSave.locker, ...(guestSave.delivery ?? [])];
  log(
    guestSave.raids === 1 && !guestSave.activeRaid && record?.reason === "bonked" && guestSave.settlements.length === 1,
    "the guest alone settles the bonk-out once",
    record?.reason,
  );
  log(
    sameItems(record?.kept, [pouch1, pouch2]) && stash.includes(pouch1) && stash.includes(pouch2),
    "the guest keeps both pouch instances in its own stash",
  );
  const body = guestSave.satchel;
  const lost = [loose, ...fixture.guns];
  log(
    !!body &&
      sameItems(body.items, lost) &&
      sameItems(record?.lost, lost) &&
      guestSave.guns.every((g) => g === null) &&
      Math.hypot(body.x - fell.x, body.z - fell.z) < 2,
    "the guest's loose item and gun land in one body where it fell",
  );
  const before = stableSaveFields(hostBefore);
  const after = stableSaveFields(hostAfter);
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => !isDeepStrictEqual(before[key], after[key]),
  );
  log(!changed.length, "the host's persisted save only advances its normal raid checkpoint", changed.join(", "));
  log(
    hostAfter.activeRaid?.elapsed > hostBefore.activeRaid?.elapsed &&
      hostAfter.survival.energy <= hostBefore.survival.energy &&
      hostAfter.survival.water <= hostBefore.survival.water,
    "the host's clock and survival meters continue normally",
  );
}
