export function installCampaignMonitor() {
  const monitor = (window.__botMonitor = { samples: [], softlocks: [], scenes: [], starts: [], bosses: {}, hits: [] });
  let raid = -1,
    anchor,
    progressAt = 0,
    sampledAt = -1,
    scene = "",
    stalled = false;
  let health = new Map(),
    shots = 0;
  function watchForemanHits(game, raid) {
    const damage = game.factionLog?.damage;
    if (!damage) return;
    const sources = ["swipe", "slam", "charge", "leap", "crate", "drum", "wave"].map((move) => `foreman ${move}`);
    for (const source of [...sources, "hired gun", "wild gun", "boomerang", "swipe"]) {
      let previous = damage[source];
      Object.defineProperty(damage, source, {
        configurable: true,
        enumerable: previous !== undefined,
        get: () => previous,
        // Sample the move and phase at the damage write. The raid summary can see a later phase.
        set(total) {
          const brain = window.__g.bossBrain?.()?.[1]?.brain;
          monitor.hits.push({
            raid,
            t: game.raidT,
            source,
            move: source === "foreman swipe" ? brain?.attack : undefined,
            phase: brain?.phase,
            damage: total - (previous ?? 0),
            hp: game.hp,
            mag: game.mag,
            reserve: game.ammo,
            reloading: game.reloadT >= 0,
          });
          if (previous === undefined) Object.defineProperty(damage, source, { enumerable: true });
          previous = total;
        },
      });
    }
  }
  setInterval(() => {
    const game = window.__g?.G;
    if (!game) return;
    const label = game.scene + (window.__g.home.panelOpen() ? ":panel" : "");
    if (scene !== label) {
      monitor.scenes.push({ scene: label, raid: game.save.raids, t: game.time });
      scene = label;
    }
    if (game.scene !== "raid") return;
    if (raid !== game.save.raids) {
      raid = game.save.raids;
      anchor = null;
      sampledAt = -1;
      stalled = false;
      health = new Map();
      shots = 0;
      monitor.starts.push({ raid, seed: game.seed, hp: game.hp, upgrades: { ...game.save.upgrades } });
      watchForemanHits(game, raid);
    }
    const { x, z } = game.pp,
      extracting = game.extract.t > 0;
    const boss = game.enemies.find((enemy) => enemy.tag === "plantation-foreman");
    if (boss && (game.raidT - sampledAt >= 1 || game.alive === false || (boss.down && !monitor.bosses[raid]?.down))) {
      const debug = window.__g.boss?.();
      monitor.bosses[raid] = {
        id: boss.id,
        hp: boss.hp,
        down: boss.down,
        phase: debug?.phase,
        state: debug?.state,
        open: debug?.open,
        fightT: debug?.fightT,
        hiredActive: game.enemies.filter((enemy) => enemy.tag === "foreman-hired" && !enemy.down).length,
        escortsDown: game.enemies.filter((enemy) => enemy.group === "plantation-boss" && enemy !== boss && enemy.down)
          .length,
        deathCause: game.factionLog?.deathCause,
      };
    }
    const damage =
      game.log.shots > shots && game.enemies.some((enemy) => enemy.hp < (health.get(enemy.id) ?? enemy.hp));
    health = new Map(game.enemies.map((enemy) => [enemy.id, enemy.hp]));
    shots = game.log.shots;
    if (!anchor || Math.hypot(x - anchor.x, z - anchor.z) > 0.5 || extracting || damage) {
      anchor = { x, z };
      progressAt = game.raidT;
    }
    if (game.raidT - progressAt >= 20 || game.raidT > 900) {
      if (!stalled)
        monitor.softlocks.push({
          raid,
          raidT: game.raidT,
          stillFor: game.raidT - progressAt,
          x,
          z,
          hp: game.hp,
          ammo: game.ammo + game.mag,
          intent: game.intent,
          usingItem: game.useItem && { ...game.useItem, id: game.useItem.id.split("@")[0] },
          equipping: game.equipping,
          extract: { ...game.extract },
          enemies: game.enemies
            .filter((enemy) => !enemy.down && enemy.p.distanceTo(game.pp) < 15)
            .map((enemy) => ({
              id: enemy.id,
              kind: enemy.kind,
              state: enemy.state,
              hp: enemy.hp,
              x: enemy.p.x,
              z: enemy.p.z,
            })),
        });
      stalled = true;
    }
    if (game.raidT - sampledAt >= 1) {
      sampledAt = game.raidT;
      monitor.samples.push({
        raid,
        t: game.raidT,
        x,
        z,
        hp: game.hp,
        ammo: game.ammo + game.mag,
        crates: game.log.crates,
        extracting,
      });
    }
  }, 100);
}
