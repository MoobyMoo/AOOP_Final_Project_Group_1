// Raid interactions: extraction (stay in the ring for five seconds; damage does not reset it), portals into
// the grotto and back (E, fade), the zipline (E, ride, safe while riding), doors (E/F opens and closes; boarded ones
// break, locked ones need their key), readable easter eggs, area discovery banners, the supply drop.
import * as THREE from "three";
import { isSleeping } from "../core/shelter-state";
import { G, V, flat, simRandom } from "../core/state";
import { exitStatus, portalMarks, reads, zipAnchors } from "./props";
import { exits } from "./props-live";
import { advanceExit, EXIT_DEFS, type ExitKind } from "./extraction";
import { areaAt } from "./grid";
import { block } from "./grid-block";
import { doorNear } from "./grid-query";
import { groundHeight } from "./terrain-height";
import { CLEARINGS, SUPPLY_DROPS, ZIPLINES } from "./layout";
import { doorPrompt } from "./buildings";
import { useDoor } from "./buildings-live";
import { sfx } from "../core/audio";
import { hud } from "../ui/hudport";
import { addSupplyCrate } from "../loot/raidloot";
import { nearestCrate } from "../loot/loot-search";
import * as K from "./kit_build";
import { mergePieces } from "./kitutil";
import type { Player } from "../core/state";

export let onExtract: (kind: ExitKind, bonus: number) => void = () => {};
/** the hatch's prompt on a raid whose draw left it shut (world/exit-pick.ts) */
const HATCH_SHUT = "Hatch shut this raid · M shows the open exits";
/** what the countdown says while you stand in each kind of exit */
const EXIT_LABELS: Record<ExitKind, string> = {
  evacuation: "Launch evacuation",
  hatch: "🏠 Hatch home",
  tube: "🟢 Express tube home",
  raft: "🛶 Raft home, +30% bonus",
  tunnel: "🕳️ Smuggler Tunnel home",
  boat: "🚣 Row the cove boat home",
};
export const setOnExtract = (f: typeof onExtract) => {
  onExtract = f;
};
let drop: {
  t: number;
  at: { x: number; z: number; area: string };
  done: boolean;
  smoke?: THREE.Points;
  gondola?: THREE.Object3D;
} | null = null;
/** seconds until the supply balloon comes down this raid (null once it has): the Radio Operator warns you
 *  (story/raid.ts) */
export const supplyDropIn = () => (drop && !drop.done ? drop.t - G.raidT : null);
export const supplyDropArea = () => drop?.at.area ?? "";

export function startInteractions(hero: Player) {
  // the place you land in is already known: the raid's arrival banner names it and this raid's ways out
  // (core/raid.ts); its own discovery banner on the first frame used to replace that one
  hero.area = areaAt(hero.pp.x, hero.pp.z);
  if (hero.area) hero.discovered.add(hero.area);
  hero.interact.lastHp = hero.hp;
  hero.extract = { id: "", t: 0 };
  hero.interact.fading = false;
  for (const e of exits) { e.armed = false; e.activated = false; }
  drop?.smoke?.removeFromParent();
  drop?.gondola?.removeFromParent();
  const at = SUPPLY_DROPS[Math.floor(simRandom() * SUPPLY_DROPS.length)];
  drop = { t: 90 + simRandom() * 60, at, done: false };
}
/** a portal or an extraction: the screen fades out, f runs, it fades back; the player is held meanwhile */
function fadeTo(hero: Player, f: () => void) {
  let d = document.querySelector(".fade") as HTMLDivElement;
  if (!d) {
    d = document.createElement("div");
    d.className = "fade";
    document.body.appendChild(d);
  }
  hero.interact.fading = true;
  d.classList.add("on");
  setTimeout(() => {
    f();
    setTimeout(() => {
      d.classList.remove("on");
      hero.interact.fading = false;
    }, 120);
  }, 380);
}
export function updateInteractions(hero: Player, dt: number) {
  if (hero.local && isSleeping()) return;
  if (!hero.alive || hero.interact.fading) return;
  // ---- area discovery
  const a = areaAt(hero.pp.x, hero.pp.z);
  if (a !== hero.area) {
    hero.area = a;
    if (a && !hero.discovered.has(a)) {
      hero.discovered.add(a);
      const c = CLEARINGS.find((q) => q.id === a)!;
      if (!G.enemies.some((e) => !e.down && e.active && !["patrol", "sleep", "return"].includes(e.state)))
        hud.banner(c.name, c.under ? "underground" : "");
      sfx("ui");
    }
  } // no sign over a fight (G1 council)
  // ---- extraction
  const hit = hero.hp < hero.interact.lastHp;
  hero.interact.lastHp = hero.hp;
  let inEx: (typeof exits)[number] | null = null;
  // an exit arms once you've been more than 8 u away from it (no accidental extraction at the spawn)
  for (const e of exits) {
    const state = exitStatus(e),
      distance = flat(hero.pp, e);
    if (distance > 8) e.armed = true;
    if (e.open && EXIT_DEFS[e.kind].activation && !e.activated && distance < 4 && hero.intent.interact && !hero.zipping) {
      e.activated = true; sfx("notice"); hud.toast("Pickup signalled. Stay inside the raft ring for 12 seconds. Damage resets the wait.");
    }
    if (!state.open) {
      e.fill.scale.setScalar(0.01);
      if (e.open && distance < 4) hud.prompt(`${e.id === "boat" ? "Cove boat" : "Exit"} · ${state.reason}`);
      // the hatch stands where it always does: when this raid's draw shut it, say so and where to look instead
      else if (!e.open && e.kind === "hatch" && distance < 4) hud.prompt(HATCH_SHUT);
      continue;
    }
    if (distance < 1.9 && e.armed) inEx = e;
    e.ring.rotation.z += dt * 0.6;
  }
  if (inEx && !hero.zipping) {
    if (hero.extract.id !== inEx.id) hero.extract = { id: inEx.id, t: 0 };
    const definition = EXIT_DEFS[inEx.kind],
      duration = definition.dwellSeconds,
      before = hero.extract.t;
    hero.extract.t = advanceExit(definition, before, dt, {
      inside: true,
      alive: hero.alive,
      open: exitStatus(inEx).open,
      damaged: hit,
    });
    if (hero.local && hit && before > 0 && definition.interruptOnDamage)
      hud.toast("Extraction countdown reset · Took damage. Break enemy sight before waiting in the ring.");
    if (Math.floor(before) !== Math.floor(hero.extract.t)) sfx("tick");
    inEx.fill.scale.setScalar(Math.max(0.01, hero.extract.t / duration));
    const label = EXIT_LABELS[inEx.kind];
    hud.extract(label, Math.max(0.02, hero.extract.t / duration), Math.max(0, duration - hero.extract.t));
    if (hero.extract.t >= duration) {
      sfx("extract");
      hud.extract("", 0);
      const b = inEx.bonus,
        kind = inEx.kind;
      hero.alive = false;
      fadeTo(hero, () => onExtract(kind, b));
    }
  } else {
    if (hero.extract.id) {
      const previous = exits.find(exit => exit.id === hero.extract.id);
      const condition = previous && exitStatus(previous);
      hud.toast(`Extraction cancelled · ${hero.zipping ? "Using a zipline" : condition && !condition.open ? condition.reason : "Left the extraction ring"}. Countdown reset.`);
      for (const e of exits) e.fill.scale.setScalar(0.01);
      hud.extract("", 0);
    }
    hero.extract = { id: "", t: 0 };
  }
  // ---- E/F, nearest thing wins: crates first, then portals and the zipline, doors, things to read
  const crate = nearestCrate(hero);
  const pm = portalMarks.find((p) => flat(hero.pp, p) < 1.9);
  if (crate) {
    /* loot/raidloot.ts handles the search */
  } else if (pm) {
    hud.prompt(`E · ${pm.label}`);
    if (hero.intent.interact) {
      if (pm.id.startsWith("zip-")) startZip(hero);
      else {
        sfx("door");
        fadeTo(hero, () => {
          hero.pp.set(pm.to.x, groundHeight(pm.to.x, pm.to.z), pm.to.z);
          hero.vel.set(0, 0, 0);
        });
      }
    }
  } else {
    const door = doorNear(hero.pp.x, hero.pp.z),
      rd = reads.find((r) => flat(hero.pp, r) < 2.1);
    if (door) {
      hud.prompt(doorPrompt(door.id));
      if (hero.intent.interact) {
        const msg = useDoor(door.id);
        if (msg) hud.toast(msg);
      }
    } else if (rd) {
      hud.prompt(`E · ${rd.label}`);
      if (hero.intent.interact) {
        hud.toast(rd.text());
        sfx("ui");
      }
    }
  }
  if (hero.zipping) updateZip(hero, dt);
  // ---- the supply drop: a bandit balloon's gondola comes down with a gold crate's worth of loot
  if (drop && !drop.done && G.raidT > drop.t) {
    drop.done = true;
    const p = drop.at;
    hud.toast(
      `📦 A bandit supply balloon crashed near ${CLEARINGS.find((c) => c.id === p.area)?.name}! Red smoke marks it`,
    );
    sfx("notice");
    const g = K.asset("supply_gondola"),
      gy = groundHeight(p.x, p.z);
    const obj = mergePieces(g.pieces);
    obj.add(g.parts.root);
    obj.position.set(p.x - 1.6, gy, p.z - 0.6);
    obj.rotation.y = 0.5;
    G.stage.scene.add(obj);
    drop.gondola = obj;
    block(p.x - 1.6, p.z - 0.6, 1.1, false, false, "drop");
    addSupplyCrate(p.x - 1.6, p.z - 0.6, obj); // its loot stays inside: searched and taken in the looting screen
    const n = 60,
      pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++)
      pos.set([p.x + (simRandom() - 0.5), gy + simRandom() * 8, p.z + (simRandom() - 0.5)], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    drop.smoke = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: "#ff5a3a", size: 1.4, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    G.stage.scene.add(drop.smoke);
  }
  if (drop?.smoke) {
    const p = drop.smoke.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * 1.6;
      if (y > groundHeight(drop.at.x, drop.at.z) + 9) y -= 9;
      p.setY(i, y);
      p.setX(i, p.getX(i) + Math.sin(y + i) * dt * 0.4);
    }
    p.needsUpdate = true;
  }
}
const zl = ZIPLINES[0];
const zipEnds = () => ({
  a: V(zl.from.x, zl.from.z, groundHeight(zl.from.x, zl.from.z) + zl.from.h),
  b: V(zl.to.x, zl.to.z, groundHeight(zl.to.x, zl.to.z) + zl.to.h),
});
function startZip(hero: Player) {
  const { a, b } = zipEnds();
  hero.zipping = { t: 0, len: a.distanceTo(b) };
  sfx("whirr");
  hud.toast("Wheee! (enemies can't touch you on the line)");
}
function updateZip(hero: Player, dt: number) {
  const z = hero.zipping!;
  z.t += (dt * 16) / z.len;
  const k = Math.min(1, z.t);
  const { a, b } = zipEnds(),
    zp = zipAnchors();
  hero.pp.copy(a).lerp(b, k);
  hero.pp.y -= Math.sin(k * Math.PI) * 1.2;
  hero.moveYaw = Math.atan2(b.x - a.x, b.z - a.z);
  hero.vel.set(0, 0, 0);
  if (zp.handle) zp.handle.position.copy(K.zipCable(zp.a, zp.b, k)); // the trolley rides the sagging cable
  if (simRandom() < 0.3) sfx("whirr", 0.3);
  if (k >= 1) {
    hero.zipping = null;
    hero.pp.set(b.x, groundHeight(b.x, b.z + 1.6), b.z + 1.6);
    sfx("step");
    if (zp.handle) zp.handle.position.copy(zp.a);
  }
}
