// The host's world as a co-op guest draws it (research/coop/PROTO.md "What the guest sees"). The guest runs no AI: each
// enemy and the host's own body go where the host's snapshots put them, drawn INTERP_DELAY steps in the past so there
// is always a snapshot on each side to glide between (Valve's entity interpolation; Gaffer's snapshot
// interpolation). Shots and knockouts the host reports are drawn here as they happen; none of it decides anything.
import * as THREE from "three";
import { G, type Enemy, type Player } from "../core/state";
import { fireGun } from "../combat/combat";
import { GUNS } from "../combat/guns";
import { gunShot, sfx } from "../core/audio";
import { acousticAt } from "../combat/acoustics";
import { spawnOne } from "../ai/enemy-spawn";
import { poseRig } from "../ai/enemy-pose";
import { dropLoot } from "../loot/raidloot";
import { hud } from "../ui/hudport";
import { floatText } from "../../fx";
import type { KingpinFx } from "../combat/gunfx-state";
import { gunAt, type Snapshot, type WireAvatar, type WireEnemy } from "./protocol";
import { SHOOTER, readShot } from "./events";
import { mountGunIndex } from "./avatar";

/** draw the host's world this many steps in the past (117 ms): two snapshots' spacing plus jitter */
const INTERP_DELAY = 7;
/** an enemy not in a snapshot for this many steps has left the guest's surroundings: hidden */
const STALE = 45;

type Pose = { tick: number; x: number; y: number; z: number; face: number };
/** the last few snapshot positions of one body, for drawing it between them */
class Track<T> {
  readonly poses: (Pose & { data: T })[] = [];
  push(tick: number, x: number, y: number, z: number, face: number, data: T) {
    if (this.poses.some((p) => p.tick === tick)) return;
    this.poses.push({ tick, x, y, z, face, data });
    this.poses.sort((a, b) => a.tick - b.tick);
    if (this.poses.length > 8) this.poses.shift();
  }
  get newest() {
    return this.poses[this.poses.length - 1];
  }
  /** where it was at tick t (between the two snapshots around t; the nearest end outside them), its facing, and the
   *  data of the snapshot at or before t */
  sample(t: number, out: THREE.Vector3): { face: number; data: T } {
    const P = this.poses;
    let i = 0;
    while (i < P.length - 1 && P[i + 1].tick <= t) i++;
    const a = P[i],
      b = P[Math.min(i + 1, P.length - 1)];
    const k = b.tick > a.tick ? Math.max(0, Math.min(1, (t - a.tick) / (b.tick - a.tick))) : 0;
    out.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    const turn = Math.atan2(Math.sin(b.face - a.face), Math.cos(b.face - a.face));
    return { face: a.face + turn * k, data: k >= 1 ? b.data : a.data };
  }
}

const rep = {
  avatar: null as Player | null,
  avatarTrack: new Track<WireAvatar>(),
  enemies: new Map<number, Track<WireEnemy>>(),
  tick: 0,
  /** host tick minus local tick, from the earliest-arriving snapshots */
  offset: NaN,
  unknown: 0,
};
export const replicaStats = () => ({ unknownEnemies: rep.unknown });

/** a new raid: the host's body is `avatar`; nothing heard yet */
export function replicaReset(avatar: Player | null) {
  rep.avatar = avatar;
  rep.avatarTrack = new Track<WireAvatar>();
  rep.enemies.clear();
  rep.tick = 0;
  rep.offset = NaN;
}
/** one guest step passed */
export function replicaTick() {
  rep.tick++;
}
/** the host's world, drawn this far behind its newest snapshot */
const renderTick = () => rep.tick + (Number.isFinite(rep.offset) ? rep.offset : 0) - INTERP_DELAY;

/** a snapshot's enemies and host body go into their tracks (and an enemy this machine never spawned gets a body) */
export function replicaSnapshot(s: Snapshot) {
  const off = s.tick - rep.tick;
  // the earliest-arriving snapshots set the clock; it drifts down slowly so a lasting delay is followed
  rep.offset = Number.isFinite(rep.offset) ? Math.max(rep.offset - 0.05, off) : off;
  for (const e of s.enemies) {
    let tr = rep.enemies.get(e.id);
    if (!tr) rep.enemies.set(e.id, (tr = new Track<WireEnemy>()));
    tr.push(s.tick, e.x, e.y, e.z, e.face, e);
    if (!G.enemies.some((q) => q.id === e.id)) addEnemy(e);
  }
  if (s.avatar) rep.avatarTrack.push(s.tick, s.avatar.x, s.avatar.y, s.avatar.z, s.avatar.moveYaw, s.avatar);
}

/** the host's body for this step: where it was, what it was doing */
export function stepAvatar(hero: Player, dt: number) {
  if (hero !== rep.avatar || !rep.avatarTrack.newest) return;
  const a = rep.avatarTrack.sample(renderTick(), hero.pp).data;
  hero.vel.set(a.vx, 0, a.vz);
  hero.moveYaw = a.moveYaw;
  hero.aimYaw = a.aimYaw;
  hero.rollT = a.rollT;
  hero.meleeT = a.meleeT;
  hero.reloadT = a.reloadT;
  hero.hurtT = a.hurtT;
  hero.fireT = Math.min(1, hero.fireT + dt / 0.25);
  hero.alive = a.alive;
  hero.hp = a.hp;
  hero.bonkT = a.bonkT;
  hero.sprinting = a.sprinting;
  hero.swim.state = a.swimming ? "swim" : "dry";
  hero.rig.root.visible = !a.gone;
  mountGunIndex(hero, a.gun);
}
/** the enemies for this step, in place of the AI */
export function replicaWorld(dt: number) {
  const t = renderTick();
  for (const e of G.enemies) {
    const tr = rep.enemies.get(e.id);
    if (!tr?.newest || t - tr.newest.tick > STALE) {
      e.rig.root.visible = false;
      e.active = false;
      continue;
    }
    const s = tr.sample(t, e.p);
    const d = s.data;
    e.face = s.face;
    e.vel.set(d.vx, 0, d.vz);
    e.state = d.state;
    e.t = d.t;
    e.hp = d.hp;
    e.max = d.max;
    e.active = d.active;
    if (d.down && !e.down) knockedOut(e);
    if (e.down) e.downT += dt;
    e.flash = Math.max(0, e.flash - dt);
    e.rig.root.visible = d.visible || e.down;
    poseRig(e, dt);
  }
}

/** a round someone else fired, drawn here (every round on a guest is a ghost: the host's copy decides the hits) */
export function replicaShot(bytes: Uint8Array) {
  const s = readShot(bytes),
    from = new THREE.Vector3(s.x, s.y, s.z),
    id = gunAt(s.gun),
    def = id ? GUNS[id] : undefined;
  const gun = { damage: s.dmg, pellets: 1, range: s.range, bulletSpeed: s.speed };
  if (s.shooter === SHOOTER.enemy) {
    const owner = G.enemies.find((e) => e.id === s.enemyId) ?? null;
    fireGun({ team: "enemy", owner, from }, gun, { yaws: s.yaws });
    if (def) gunShot(def.sound, 1, acousticAt(from));
  } else if (rep.avatar) {
    const a = rep.avatar;
    fireGun({ team: "player", from, player: a }, gun, { yaws: s.yaws, crit: s.crit });
    a.fireT = 0;
    (a.fx as KingpinFx).fire(a.gun.muzzle, a.gun.eject, from, "none");
    if (def) gunShot(def.sound, 0.8, acousticAt(a.pp));
  }
}
/** an enemy the host has that this machine didn't spawn (a raid visitor, a test target): a body to draw */
function addEnemy(w: WireEnemy) {
  rep.unknown++;
  const kind = w.kind === "boar" || w.kind === "croc" ? "wild" : w.kind;
  const e = spawnOne(kind, w.x, w.z);
  e.id = w.id;
  e.hp = w.hp;
  e.max = w.max;
}
/** the host's enemy roster at raid start: id, kind, where it spawned */
export type Roster = [number, string, number, number][];
/** the same seed spawned the same enemies here, but the id counter runs on from this page's earlier raids: give each
 *  of this machine's enemies the id of the host's enemy of its kind on its spawn point. One the host doesn't have
 *  (this machine's own flags or story) stays, unheard and hidden, so its pockets still count in the raid journal.
 *  Returns how many were left unmatched */
export function matchRoster(roster: Roster): number {
  const free = [...G.enemies];
  for (const e of free) e.id = -e.id; // out of the way of the host's ids while they are handed out
  for (const [id, kind, x, z] of roster) {
    let best = -1,
      bestD = 0.5;
    for (let i = 0; i < free.length; i++) {
      const e = free[i],
        d = Math.hypot(e.p.x - x, e.p.z - z);
      if ((e.fauna ?? e.kind) === kind && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    if (best >= 0) free.splice(best, 1)[0].id = id;
  }
  for (const e of free) e.id = 100000 - e.id;
  return free.length;
}
/** the host knocked this one out: its fall, its line and its body to search (this player's own search) */
function knockedOut(e: Enemy) {
  e.down = true;
  e.state = "down";
  e.downT = 0;
  e.vel.set(0, 0, 0);
  sfx("ko");
  const line = ["OOF!", "WHOOPS!", "NIGHTY NIGHT!", "BONKED!"][e.id % 4];
  floatText(line, e.p.clone().setY(e.rig.bounds.height + 0.8), "#ffd84a", 24);
  if (e.ring) e.ring.visible = false;
  if (e.stripe) e.stripe.visible = false;
  if (e.armed) {
    e.armed.view.root.visible = false;
    e.armed.glint.visible = false;
  }
  dropLoot(e);
  hud.enemyDown(e);
}
