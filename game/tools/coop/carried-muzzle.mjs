import { pos, tp, until } from "./vault.mjs";

export async function checkCarriedMuzzle(host, guest, log) {
  const [hostStart, guestStart] = await Promise.all([pos(host), pos(guest)]);
  const at = await host.evaluate(() => {
    const { G, walkable } = window.__g;
    const { pp } = G.players.find((player) => player.local);
    for (const [dx, dz] of [
      [12, 0],
      [-12, 0],
      [0, -12],
      [0, 12],
    ]) {
      if (walkable(pp.x + dx, pp.z + dz)) return { x: pp.x + dx, z: pp.z + dz };
    }
    throw new Error("No walkable point separated from host");
  });
  await tp(guest, at.x, at.z);
  log(
    await until(
      host,
      () => {
        const [me, other] = window.__G.players;
        return Math.hypot(me.pp.x - other.pp.x, me.pp.z - other.pp.z) > 8;
      },
      null,
      10000,
    ),
    "the host and guest are at least eight world units apart",
  );
  await host.evaluate(() => {
    const G = window.__G;
    window.__muzzleProbe = [];
    window.__shotLog = {
      push(shot) {
        if (shot.team !== "player") return;
        const me = G.players.find((player) => player.local);
        const other = G.players.find((player) => !player.local);
        const distance = (point) => Math.hypot(shot.x - point.x, shot.z - point.z);
        window.__muzzleProbe.push({
          fromHost: distance(me.pp),
          fromGuest: distance(other.pp),
          sharedMuzzle: me.aimedMuzzle.position === other.aimedMuzzle.position,
          hostOffAim: me.rig.offAim,
          guestOffAim: other.rig.offAim,
        });
      },
    };
  });
  try {
    for (const p of [host, guest]) {
      await p.keyboard.down("Shift");
      await p.keyboard.down("w");
    }
    log(
      await until(host, () => window.__G.players.every((p) => p.sprinting && p.rig.offAim > 0.8), null, 7000),
      "both players sprint with their guns in carry",
    );
    await host.mouse.click(640, 395);
    const fired = await until(host, () => window.__muzzleProbe.length > 0, null, 7000);
    const shot = await host.evaluate(() => window.__muzzleProbe[0]);
    log(
      fired && shot.fromHost < 2 && shot.fromGuest > 5 && !shot.sharedMuzzle && shot.hostOffAim > 0.5,
      "the first shot from a sprint carry leaves the host's muzzle",
      JSON.stringify(shot),
    );
  } finally {
    for (const p of [host, guest]) {
      await p.keyboard.up("w");
      await p.keyboard.up("Shift");
    }
    await host.evaluate(() => {
      delete window.__shotLog;
      delete window.__muzzleProbe;
    });
    await tp(host, hostStart.x, hostStart.z);
    await tp(guest, guestStart.x, guestStart.z);
  }
}
