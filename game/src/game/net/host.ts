// The co-op host's side of a raid (research/coop/PROTO.md). The host runs the one simulation: the enemies, the bullets
// that count, every hit and knockout. Its guest is a body in G.players that it steps from the guest's commands with
// the same movement kernel the guest predicts with (actors/body.ts), one command per step in order. Twenty times a
// second it sends the guest a snapshot: the guest's body as the host has it, the host's own body, the enemies near the
// guest. Shots, hits and hurts go as reliable events. When the host leaves the raid while the guest plays on, the host
// keeps hosting (watching the guest) and comes home when the guest does.
import * as THREE from "three";
import { G, type Enemy, type Player } from "../core/state";
import { localPlayer } from "../core/players";
import { raidHooks, setSessionMode, type RaidNet } from "../core/session";
import { finishRaid, lastSpawn, lastSpawnSet, raidScene, type RaidResult } from "../core/raid";
import { storyRun } from "../story/raid-state";
import { stepBody } from "../actors/body";
import { playerHooks } from "../actors/player-hit";
import { fireGun, shotHooks, swingBriefcase } from "../combat/combat";
import { bulletHooks } from "../combat/bullets";
import { gunShot } from "../core/audio";
import { acousticAt } from "../combat/acoustics";
import { GUNS } from "../combat/guns";
import { walkable } from "../world/grid-core";
import { openExitIds } from "../world/props-live";
import { hud } from "../ui/hudport";
import type { KingpinFx } from "../combat/gunfx-state";
import { Writer } from "./wire";
import {
  MSG,
  encodeJson,
  gunAt,
  gunIndex,
  readCommands,
  writeAvatar,
  writeBody,
  writeEnemies,
  writeSnapHead,
  type WireCommand,
  type WireEnemy,
} from "./protocol";
import { SHOOTER, readNumbers, readShot, writeHit, writeHurt } from "./events";
import { packFiredShot } from "./shot-wire";
import { addAvatar, mountGunIndex, removeAvatar, type PartnerInfo } from "./avatar";
import type { Transport } from "./transport";

/** snapshots go out every third step: 20 a second (COOP_FEASIBILITY.md section 5's starting rate) */
const SNAP_EVERY = 3;
/** enemies this close to the guest are in its snapshots (the camera shows about 34 x 19 u; the rest is margin) */
const INTEREST = 60;
/** at most this many enemies per snapshot packet, so a packet stays near one network datagram (about 1 kB) */
const PER_PACKET = 40;
/** the guest's commands queue up to this deep before the host steps two a step to catch up */
const CATCH_UP = 6;
/** a command that never arrived is replaced by the last one after this many steps of waiting */
const GIVE_UP = 4;

type Guest = {
  body: Player;
  queue: Map<number, WireCommand>;
  next: number;
  waited: number;
  last: WireCommand | null;
  healAck: number;
};
const w = new Writer();
const st = {
  link: null as Transport | null,
  info: null as PartnerInfo | null,
  guest: null as Guest | null,
  tick: 0,
  /** the host's own result, held while the guest plays on */
  held: null as RaidResult | null,
  stats: { missed: 0, caughtUp: 0, snapshots: 0 },
};
export const hostStats = st.stats;

/** connect: the guest said hello; from now on every raid this host starts is a co-op raid */
export function hostConnected(link: Transport, info: PartnerInfo) {
  st.link = link;
  st.info = info;
  raidHooks.net = hostNet;
}
/** the connection closed: the guest is gone from this raid and from the next */
export function hostDisconnected() {
  guestLeft();
  st.link = null;
  st.info = null;
  if (raidHooks.net === hostNet && G.scene !== "raid") raidHooks.net = null;
}

const send = (bytes: Uint8Array, reliable = true) => st.link?.send(reliable ? "reliable" : "unreliable", bytes);

const hostNet: RaidNet = {
  guest: false,
  entry: () => null,
  started() {
    if (!st.link || !st.info) return;
    setSessionMode("coop");
    st.tick = 0;
    st.held = null;
    const at = guestSpawn();
    const body = addAvatar(st.info, raidScene, "guest", "Friend");
    body.pp.set(at.x, localPlayer().pp.y, at.z);
    body.moveYaw = body.aimYaw = at.facing;
    body.maxHp = body.hp = localPlayer().maxHp;
    st.guest = { body, queue: new Map(), next: 1, waited: 0, last: null, healAck: 0 };
    shotHooks.fired = (shooter, gun, aim, dmg) => {
      if (shooter.player && !shooter.player.local) return; // the guest drew its own
      send(
        packFiredShot(
          w,
          shooter,
          gun,
          aim,
          dmg,
          shooter.player ? SHOOTER.host : SHOOTER.enemy,
          shooter.owner?.id ?? 0xffff,
          0xffff,
        ),
      );
    };
    bulletHooks.hitEnemy = (hero, e, n, crit, kill, armoured, at) =>
      send(
        writeHit(w, {
          enemyId: e.id,
          n,
          crit,
          kill,
          armoured,
          mine: hero === st.guest?.body,
          head: kill && !!e.ko?.head,
          weapon: (kill && e.ko?.weapon) || "",
          x: at.x,
          y: at.y,
          z: at.z,
        }),
      );
    playerHooks.remoteHurt = (hero, n, from, src, armoured) => {
      if (hero === st.guest?.body) send(writeHurt(w, { n, fromX: from.x, fromZ: from.z, armoured, src }));
    };
    playerHooks.remoteDodge=hero=>{if(hero===st.guest?.body)send(encodeJson(MSG.DODGE,{}));};
    send(
      encodeJson(MSG.RAID, {
        seed: G.seed,
        spawnSet: lastSpawnSet,
        exits: openExitIds(),
        dest: storyRun.dest,
        at,
        roster: G.enemies.map((e) => [e.id, e.fauna ?? e.kind, e.p.x, e.p.z]),
      }),
    );
  },
  stepRemote(hero, dt) {
    const g = st.guest;
    if (!g || hero !== g.body) return;
    hero.fireT += dt / 0.25;
    let budget = g.queue.size > CATCH_UP ? 2 : 1;
    if (budget === 2) st.stats.caughtUp++;
    while (budget-- > 0) {
      let c = g.queue.get(g.next);
      if (!c) {
        // a gap: wait a few steps for it (it may be late), then step the last command in its place
        const later = [...g.queue.keys()].some((s) => s > g.next);
        if (!later || ++g.waited < GIVE_UP || !g.last) return;
        st.stats.missed++;
        c = { ...g.last, seq: g.next, rollStart: false };
      }
      g.queue.delete(g.next);
      g.waited = 0;
      g.last = c;
      g.next++;
      stepBody(hero, c, dt, false);
      hero.ads = c.ads;
      hero.reloadT = c.reloadT;
      hero.meleeT = c.meleeT;
      mountGunIndex(hero, c.gun);
    }
  },
  world() {},
  afterStep() {
    st.tick++;
    if (st.guest && st.tick % SNAP_EVERY === 0) sendSnapshot(st.guest);
  },
  holdEnd(result) {
    if (st.guest) {
      st.held = result as RaidResult;
      const me = localPlayer();
      if (me.hp > 0) me.rig.root.visible = false; // extracted: gone from the island, watching the guest
      hud.banner("Your partner is still out there", "you're hosting until they're home");
      return true;
    }
    endCoopRaid();
    return false;
  },
  viewTarget: () => (st.held && st.guest ? st.guest.body : null),
};

/** a message from the guest during a raid */
export function hostMessage(bytes: Uint8Array) {
  const g = st.guest;
  if (!g) return;
  switch (bytes[0]) {
    case MSG.CMD:
      for (const c of readCommands(bytes)) if (c.seq >= g.next && !g.queue.has(c.seq)) g.queue.set(c.seq, c);
      break;
    case MSG.SHOT:
      guestShot(g.body, bytes);
      break;
    case MSG.MELEE:
      g.body.aimYaw = readNumbers(bytes)[0];
      swingBriefcase(g.body);
      break;
    case MSG.HEAL: {
      const [id, amount] = readNumbers(bytes);
      if (id > g.healAck) {
        g.healAck = id;
        g.body.hp = Math.min(g.body.maxHp, g.body.hp + amount);
      }
      break;
    }
    case MSG.LEFT:
      guestLeft();
      break;
    case MSG.TELEPORT: {
      const [x, z] = readNumbers(bytes);
      if (walkable(x, z)) g.body.pp.set(x, g.body.pp.y, z);
      break;
    }
  }
}
/** the guest fired: the host's own rounds from the guest's muzzle, with the guest's damage; the host owns the hits */
function guestShot(body: Player, bytes: Uint8Array) {
  const s = readShot(bytes);
  const id = gunAt(s.gun),
    def = id ? GUNS[id] : undefined;
  const head = s.head === 0xffff ? null : (G.enemies.find((e) => e.id === s.head) ?? null);
  const from = new THREE.Vector3(s.x, s.y, s.z);
  fireGun(
    { team: "player", from, player: body },
    { id, damage: s.dmg, pellets: 1, range: s.range, bulletSpeed: s.speed },
    { yaws: s.yaws, crit: s.crit, head, critMult: 1 },
  );
  body.fireT = 0;
  (body.fx as KingpinFx).fire(body.gun.muzzle, body.gun.eject, from, "none");
  if (def) gunShot(def.sound, 0.8, acousticAt(body.pp));
}
/** the guest left the raid (extracted, bonked or disconnected): its body goes; a held host comes home now */
function guestLeft() {
  if (!st.guest) return;
  const body = st.guest.body;
  st.guest = null;
  if (G.scene === "raid") hud.toast(body.alive ? "Your partner made it home" : "Your partner got bonked");
  removeAvatar(body);
  if (st.held) {
    const result = st.held;
    st.held = null;
    endCoopRaid();
    finishRaid(result);
  }
}
/** this raid's co-op hooks come off (the connection, if any, stays for the next raid) */
function endCoopRaid() {
  if (st.guest) {
    send(encodeJson(MSG.LEFT, { host: true }));
    removeAvatar(st.guest.body);
    st.guest = null;
  }
  shotHooks.fired = null;
  bulletHooks.hitEnemy = null;
  playerHooks.remoteHurt = null;
  playerHooks.remoteDodge = null;
  setSessionMode("solo");
  if (!st.link) raidHooks.net = null;
}
/** beside the host's spawn, on walkable ground */
function guestSpawn() {
  const me = localPlayer();
  return guestSpotNear(me.pp.x, me.pp.z, lastSpawn?.entry.facing ?? me.moveYaw);
}
/** the guest's spot beside a host standing at (x, z) (the placement check, dev/placement.ts, tests every entry's) */
export function guestSpotNear(x: number, z: number, facing: number) {
  for (const [dx, dz] of [
    [1.6, 0],
    [-1.6, 0],
    [0, 1.6],
    [0, -1.6],
  ]) {
    if (walkable(x + dx, z + dz)) return { x: x + dx, z: z + dz, facing };
  }
  return { x, z, facing };
}

const near: WireEnemy[] = [];
function sendSnapshot(g: Guest) {
  st.stats.snapshots++;
  const b = g.body,
    me = localPlayer();
  near.length = 0;
  for (const e of G.enemies) if (Math.hypot(e.p.x - b.pp.x, e.p.z - b.pp.z) < INTEREST) near.push(wireEnemy(e));
  for (let start = 0, part = 0; part === 0 || start < near.length; start += PER_PACKET, part++) {
    writeSnapHead(w, st.tick, g.next - 1, g.healAck);
    writeBody(
      w,
      part > 0
        ? null
        : {
            x: b.pp.x,
            y: b.pp.y,
            z: b.pp.z,
            vx: b.vel.x,
            vz: b.vel.z,
            rollT: b.rollT,
            rdx: b.rollDir.x,
            rdz: b.rollDir.z,
            skidT: b.skidT,
            rollCd: b.rollCd,
            hp: Math.max(0, Math.ceil(b.hp)),
            maxHp: b.maxHp,
            alive: b.alive,
          },
    );
    writeAvatar(
      w,
      part > 0
        ? null
        : {
            x: me.pp.x,
            y: me.pp.y,
            z: me.pp.z,
            moveYaw: me.moveYaw,
            aimYaw: me.aimYaw,
            vx: me.vel.x,
            vz: me.vel.z,
            rollT: me.rollT,
            meleeT: me.meleeT,
            reloadT: me.reloadT,
            fireT: me.fireT,
            hurtT: me.hurtT,
            alive: me.alive,
            gone: !!st.held && me.hp > 0,
            swimming: me.swim.state === "swim",
            sprinting: me.sprinting,
            gun: gunIndex(me.gunViewId || "kingpin45"),
            hp: Math.max(0, Math.ceil(me.hp)),
            bonkT: me.bonkT,
          },
    );
    writeEnemies(w, near.slice(start, start + PER_PACKET));
    send(w.finish(), false);
  }
}
const wireEnemy = (e: Enemy): WireEnemy => ({
  id: e.id,
  kind: e.fauna ?? e.kind,
  x: e.p.x,
  y: e.p.y,
  z: e.p.z,
  face: e.face,
  vx: e.vel.x,
  vz: e.vel.z,
  state: e.state,
  t: e.t,
  hp: e.hp,
  max: e.max,
  down: e.down,
  active: e.active,
  visible: e.rig.root.visible,
});
