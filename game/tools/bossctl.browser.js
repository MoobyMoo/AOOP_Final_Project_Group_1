// The scripted players for the foreman fixtures (tools/bossfight.mjs, tools/bossshots.mjs, tools/bossquest.mjs), loaded
// into the page with addScriptTag. They read what a player can read (the telegraph state through window.__g.boss and
// window.__g.bossArea, the same geometry the game uses) after a 0.25 s reaction lag, and drive the real input path.
//   skilled  - reads telegraphs, walks or dashes out of the area, baits charges into props, punishes stuns, clears the
//              escorts and Hired Guns, heals in safe windows, aims for heads with human tracking lag and wobble
//   facetank - stands its ground, sprays centre mass, never dodges, heals under 35%
//   strafer  - circles him at 7 u and shoots his head the whole time; never reads a tell, never dashes, heals under
//              50%. The lazy answer the moveset has to beat (Moo, 2026-11-28: "way too ez ... just charge over at u")
//   kiter    - the same from 10 u out, backing away as he comes: the other lazy answer
window.__makeBossCtl = (kind) => {
  const g = window.__g,
    G = g.G,
    B = g.bossConst,
    area = g.bossArea,
    LAG = 0.25;
  const STATIC_BAIT = [
    [-8, 46.6],
    [9.6, 53.4],
    [-9.6, 53.4],
    [11.2, 47.4],
    [12.1, 48.3],
    [-10.9, 52.1],
  ];
  const aimHist = [],
    wob = { x: 0, z: 0 };
  let blind = 0;
  let seenKey = "",
    seenAt = 0,
    tick = 0,
    nextMelee = 0,
    lastHeal = -9,
    stats = { dodges: 0, dashes: 0, heals: 0, melee: 0, hitsTaken: 0 },
    lastHp = G.hp;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const inMolasses = (p) => g.puddles().some((q) => Math.hypot(p.x - q.x, p.z - q.z) < q.r);
  const clearWalk = (a, b) => {
    const n = Math.ceil(dist(a, b) / 0.25);
    for (let i = 1; i <= n; i++)
      if (!g.walkable(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  };
  function threats(b, reacted) {
    const list = [];
    if (b && reacted && b.state === "windup") {
      const at = b.attack === "slam" ? b.target : { x: b.x, z: b.z };
      const left =
        b.attack === "charge"
          ? b.timer + Math.max(0, dist(b, G.pp) - 1.5) / B.charge.speed
          : b.attack === "toss"
            ? b.timer + B.toss.flight
            : b.timer;
      if (b.attack !== "charge" || b.locked) list.push({ attack: b.attack, at, yaw: b.yaw, target: b.target, left });
    }
    if (b && b.state === "active")
      list.push({
        attack: "charge",
        at: { x: b.x, z: b.z },
        yaw: b.yaw,
        target: b.target,
        left: Math.max(0.05, (dist(b, G.pp) - 1.5) / B.charge.speed),
      });
    for (const f of b?.flying ?? []) list.push({ attack: "toss", at: f, yaw: 0, target: f, left: f.t });
    return list;
  }
  const hit = (t, p, pad) => area(t.attack, t.at, t.yaw, t.target, p, pad);
  /** the strafer's circle: round him at ORBIT u, turning back when the way ahead is blocked */
  const ORBIT = kind === "kiter" ? 10 : 7;
  let spin = 1,
    spinAt = 0;
  function orbit(me, b, d) {
    const ax = (me.x - b.x) / (d || 1),
      az = (me.z - b.z) / (d || 1),
      pull = (ORBIT - d) * 0.5;
    const heading = (s) => {
      const x = -az * s + ax * pull,
        z = ax * s + az * pull,
        l = Math.hypot(x, z) || 1;
      return [x / l, z / l];
    };
    let h = heading(spin);
    if (!g.walkable(me.x + h[0] * 1.5, me.z + h[1] * 1.5) && G.raidT - spinAt > 0.5) {
      spin = -spin;
      spinAt = G.raidT;
      h = heading(spin);
    }
    return h;
  }
  /** he walks faster than the hero walks: a lazy player still sprints off when he gets inside 60% of the circle */
  const crowded = (d) => d < ORBIT * 0.6;
  return {
    events: [],
    stats,
    tick(v, dt) {
      tick++;
      const b = g.boss(),
        me = { x: G.pp.x, z: G.pp.z },
        input = { move: [0, 0] };
      if (G.hp < lastHp) stats.hitsTaken++;
      lastHp = G.hp;
      if (!b || b.state === "down") return input;
      const key = b.state === "windup" ? b.attack + b.phase + JSON.stringify(b.stats.attacks) : "";
      if (key !== seenKey) {
        seenKey = key;
        seenAt = G.raidT;
      }
      const reacted = G.raidT - seenAt >= LAG;
      const foes = G.enemies.filter((e) => !e.down && e.active && e.id !== b.id);
      const escorts = foes.filter((e) => e.group === "plantation-boss");
      const hired = foes.filter((e) => e.tag === "foreman-hired");
      const dBoss = dist(me, b);
      // ---- target: a stunned or recovering foreman first, then escorts, then the Hired Guns, then him
      let target = { x: b.x, z: b.z },
        targetIsBoss = true;
      if (kind === "skilled" && (b.guarded || !["stunned", "recover", "roar"].includes(b.state))) {
        const side = [...escorts, ...hired]
          .filter((e) => dist(me, e.p) < 14 && g.los(me.x, me.z, e.p.x, e.p.z))
          .sort((l, r) => dist(me, l.p) - dist(me, r.p))[0];
        if (side) {
          target = { x: side.p.x, z: side.p.z };
          targetIsBoss = false;
        }
      }
      // human aim: tracks where the target was 0.2 s ago (mouse tracking lag on a target walking 5 u/s), with up to
      // 0.6 u of wobble re-picked every 0.1 s. The fixture is a good player, not an aimbot
      aimHist.push({ t: G.raidT, x: target.x, z: target.z });
      while (aimHist.length > 2 && aimHist[1].t <= G.raidT - 0.2) aimHist.shift();
      if (tick % 6 === 0) {
        wob.x = (Math.random() + Math.random() - 1) * 0.6;
        wob.z = (Math.random() + Math.random() - 1) * 0.6;
      }
      input.aim = [aimHist[0].x + wob.x, aimHist[0].z + wob.z];
      // the skilled player aims for heads (the foreman's is bare); the face-tank sprays centre mass
      if (kind !== "facetank") {
        const who = targetIsBoss
          ? G.enemies.find((e) => e.id === b.id)
          : G.enemies.find((e) => Math.hypot(e.p.x - target.x, e.p.z - target.z) < 0.01);
        if (who) {
          const h = g.head(who),
            lagX = aimHist[0].x - target.x,
            lagZ = aimHist[0].z - target.z;
          input.aim = [h.x + lagX + wob.x * 0.7, h.z + lagZ + wob.z * 0.7];
          input.aimY = h.y;
        }
      }
      // ---- dodge
      let moving = false;
      if (kind === "skilled") {
        const ts = threats(b, reacted).filter((t) => hit(t, me, 0.35));
        if (ts.length) {
          const t = ts.sort((l, r) => l.left - r.left)[0];
          let best = null;
          for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2,
              dx = Math.sin(a),
              dz = Math.cos(a);
            let d = 0.25;
            while (d < 6 && ts.some((q) => hit(q, { x: me.x + dx * d, z: me.z + dz * d }, 0.45))) d += 0.25;
            const end = { x: me.x + dx * d, z: me.z + dz * d };
            if (d >= 6 || !clearWalk(me, end)) continue;
            const sticky = inMolasses(me) || inMolasses(end);
            const speed = sticky ? 4.6 * 0.55 : 4.6;
            const score =
              d / speed +
              (inMolasses(end) ? 0.4 : 0) +
              (dist(end, b) < 3 ? 0.5 : 0) +
              Math.abs(dist(end, b) - 7) * 0.03;
            if (!best || score < best.score) best = { dx, dz, d, score, time: d / speed };
          }
          if (best) {
            input.move = [best.dx, best.dz];
            moving = true;
            stats.dodges++;
            if (best.time > t.left - 0.08 && G.rollCd <= 0 && G.rollT < 0 && G.stamina >= 10) {
              input.roll = true;
              stats.dashes++;
            }
          }
        }
      }
      // ---- spacing: skilled keeps 6-8 u with a prop behind it (charge bait); facetank holds 4-5 u
      if (!moving) {
        if (kind === "facetank") {
          if (dBoss > 9 || !g.los(me.x, me.z, b.x, b.z)) input.move = [(b.x - me.x) / dBoss, (b.z - me.z) / dBoss];
        } /* stands its ground */ else if (kind === "strafer" || kind === "kiter") {
          input.move = orbit(me, b, dBoss);
          input.sprint = crowded(dBoss);
        } else if (b.guarded && b.phase === 2 && [...escorts, ...hired].length) {
          // he's supervising, guarded: go and deal with his help (close to 8 u of the nearest, keep moving so the
          // pistols miss)
          const near = [...escorts, ...hired].sort((l, r) => dist(me, l.p) - dist(me, r.p))[0],
            dn = dist(me, near.p);
          if (dn > 8 || !g.los(me.x, me.z, near.p.x, near.p.z))
            input.move = [(near.p.x - me.x) / dn, (near.p.z - me.z) / dn];
          else {
            const s = Math.sin(G.raidT * 1.3) > 0 ? 1 : -1;
            input.move = [(-(near.p.z - me.z) / dn) * s, ((near.p.x - me.x) / dn) * s];
          }
        } else if (b.state === "stunned" && dBoss < 4.5 && targetIsBoss) {
          if (dBoss > 2.2) input.move = [(b.x - me.x) / dBoss, (b.z - me.z) / dBoss];
        } else {
          const anchors = [...STATIC_BAIT.map(([x, z]) => ({ x, z })), ...(b.props ?? [])].filter(
            (p) => dist(p, b) > 7 && dist(p, b) < 15,
          );
          let goal = null;
          for (const a of anchors) {
            const dx = b.x - a.x,
              dz = b.z - a.z,
              l = Math.hypot(dx, dz),
              p = { x: a.x + (dx / l) * 1.7, z: a.z + (dz / l) * 1.7 };
            if (!g.walkable(p.x, p.z) || inMolasses(p)) continue;
            const c = dist(me, p) + Math.abs(dist(p, b) - 7.5);
            if (!goal || c < goal.c) goal = { ...p, c };
          }
          if (!goal) {
            const l = Math.max(0.01, dBoss),
              want = 7;
            goal = { x: b.x + ((me.x - b.x) / l) * want, z: b.z + ((me.z - b.z) / l) * want };
          }
          const gd = dist(me, goal);
          if (gd > 0.6) input.move = [(goal.x - me.x) / gd, (goal.z - me.z) / gd];
          if (!g.los(me.x, me.z, b.x, b.z)) {
            blind += dt;
            if (blind > 2) input.move = [(b.x - me.x) / dBoss, (b.z - me.z) / dBoss];
          } else blind = 0; // peek out
          if (dBoss < 4 && ["chase"].includes(b.state)) input.move = [-(b.x - me.x) / dBoss, -(b.z - me.z) / dBoss];
          if (inMolasses(me) && Math.hypot(...input.move) > 0 && G.rollCd <= 0 && G.rollT < 0 && G.stamina >= 30)
            input.roll = true;
        }
      }
      // ---- attack: briefcase on a stunned foreman in reach, else the gun (semi-auto taps every other tick)
      if (kind === "skilled" && b.state === "stunned" && dBoss < 2.6 && G.raidT >= nextMelee && G.stamina >= 8) {
        input.melee = true;
        nextMelee = G.raidT + 0.46;
        stats.melee++;
      } else if (
        G.mag > 0 &&
        g.los(me.x, me.z, target.x, target.z) &&
        dist(me, target) < (kind === "skilled" ? 14 : 18) &&
        !(kind === "skilled" && targetIsBoss && b.guarded)
      )
        input.fire = tick % 2 === 0; // the skilled player holds fire on a guarded foreman and past SMG range
      if (G.mag === 0 && G.reloadT < 0 && G.ammo > 0) input.reload = true;
      // ---- heal in a safe window
      const safe = kind === "facetank" || (!["windup", "active"].includes(b.state) && !(b.flying ?? []).length);
      if (
        G.hp < G.maxHp * (kind === "facetank" ? 0.35 : 0.5) &&
        safe &&
        !G.useItem &&
        G.raidT - lastHeal > 3 &&
        G.pack.some((i) => /smoothie|firstaid|bandage/.test(i))
      ) {
        input.heal = true;
        lastHeal = G.raidT;
        stats.heals++;
      }
      return input;
    },
  };
};
