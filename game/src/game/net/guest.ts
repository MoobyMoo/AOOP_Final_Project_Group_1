// The co-op guest's side of a raid (research/coop/PROTO.md). The guest builds the same island from the host's seed but
// runs no AI: its enemies and the host's body are drawn where the host's snapshots say, a little in the past so they
// glide between snapshots (interpolation). Its own body it predicts: every step it moves at once through the real
// movement kernel (actors/body.ts), sends that step's command and remembers where it ended up. When a snapshot says
// where the host had the body after a given command, the guest compares; if they differ, it takes the host's state and
// replays the commands the host hasn't seen yet (reconciliation). Its loot, guns, ammo and save are its own; the
// hits it lands and takes are the host's to decide.
import * as THREE from "three";
import { G, type Player } from "../core/state";
import { commandSource, localPlayer, setCommandSource, type CommandSource } from "../core/players";
import { raidHooks, setSessionMode, type RaidNet } from "../core/session";
import { raidScene } from "../core/raid";
import { mulberry32 } from "../loot/tables";
import { stepBody } from "../actors/body";
import { hurtFeedback, useStamina } from "../actors/player-hit";
import { combatResponse } from "../ui/combat-response";
import { shotHooks } from "../combat/combat";
import { FEEL, PLAYER } from "../combat/weapons";
import { damageNumber, hitMarker } from "../combat/feedback";
import { hud } from "../ui/hudport";
import { Writer } from "./wire";
import {
  MSG,
  encodeJson,
  gunIndex,
  quantizeAxis,
  readSnapshot,
  writeCommands,
  type Snapshot,
  type WireCommand,
} from "./protocol";
import { SHOOTER, readHit, readHurt, writeNumbers } from "./events";
import { packFiredShot } from "./shot-wire";
import { addAvatar, removeAvatar, type PartnerInfo } from "./avatar";
import {
  matchRoster,
  replicaReset,
  replicaShot,
  replicaSnapshot,
  replicaTick,
  replicaWorld,
  stepAvatar,
  type Roster,
} from "./replica";
import type { Transport } from "./transport";

const STEP = 1 / 60;
/** the commands kept for replay (4 s), and how many recent ones ride in each command packet */
const HISTORY = 256;
const REDUNDANCY = 3;
/** a correction smaller than this is rounding, not a disagreement (world units) */
const SNAP_EPS = 0.02;
/** the correction counts: a correction is a visible nudge, a rubber band a jump a player notices */
const CORRECTION = 0.05;
const RUBBER_BAND = 0.5;

export type RaidStart = {
  seed: number;
  spawnSet: number;
  dest: string;
  at: { x: number; z: number; facing: number };
  roster: Roster;
  /** the exit sites the host opened (world/exit-pick.ts): the guest never draws its own */
  exits: string[];
};

const w = new Writer();
const UP = new THREE.Vector3(0, 1, 0);
const scratch = new THREE.Vector3();
type Hist = { cmd: WireCommand; x: number; z: number };
const st = {
  link: null as Transport | null,
  host: null as PartnerInfo | null,
  pending: null as RaidStart | null,
  avatar: null as Player | null,
  inbox: [] as Snapshot[],
  hist: new Array<Hist | null>(HISTORY).fill(null),
  seq: 0,
  acked: 0,
  tick: 0,
  lastBodyTick: -1,
  wasRolling: false,
  hpBefore: 0,
  heals: [] as { id: number; amount: number }[],
  healId: 0,
  baseSource: null as CommandSource | null,
  quietUntil: 0,
  stats: {
    snapshots: 0,
    corrections: 0,
    rubberBands: 0,
    errSum: 0,
    errMax: 0,
    checks: 0,
    replays: 0,
    hitsMine: 0,
    killsMine: 0,
    hurts: 0,
    rosterUnmatched: 0,
  },
};
export const guestStats = st.stats;

export function guestConnected(link: Transport, host: PartnerInfo) {
  st.link = link;
  st.host = host;
}
/** the host launched: the next raid this guest starts is the host's (net/coop.ts launches it) */
export function guestRaid(start: RaidStart) {
  st.pending = start;
  raidHooks.net = guestNet;
}
/** the connection closed: in a raid, carry on alone */
export function guestDisconnected() {
  st.link = null;
  if (G.scene === "raid" && raidHooks.net === guestNet) carryOnAlone();
  st.pending = null;
}
const send = (bytes: Uint8Array, reliable = true) => st.link?.send(reliable ? "reliable" : "unreliable", bytes);

const guestNet: RaidNet = {
  guest: true,
  entry() {
    const p = st.pending;
    return p ? { seed: p.seed, spawnSet: p.spawnSet, at: p.at, exits: p.exits } : null;
  },
  started() {
    const start = st.pending;
    if (!start || !st.host) return;
    st.pending = null;
    setSessionMode("coop");
    Object.assign(st, { seq: 0, acked: 0, tick: 0, lastBodyTick: -1, heals: [], healId: 0, inbox: [] });
    st.hist.fill(null);
    st.avatar = addAvatar(st.host, raidScene, "host", "Host");
    st.avatar.pp.copy(localPlayer().pp);
    replicaReset(st.avatar);
    st.stats.rosterUnmatched = matchRoster(start.roster);
    // the crates stand where the host's do (same seed); what's inside is this player's own roll from here on
    G.rng = mulberry32((G.seed ^ 0x9e3779b9) >>> 0);
    shotHooks.ghost = true;
    shotHooks.fired = (shooter, gun, aim, dmg) => {
      if (!shooter.player?.local) return;
      send(packFiredShot(w, shooter, gun, aim, dmg, SHOOTER.guest, 0xffff, aim.head?.id ?? 0xffff));
    };
    shotHooks.swung = (hero) => send(writeNumbers(w, MSG.MELEE, [hero.aimYaw]));
    wrapCommands(localPlayer());
  },
  stepRemote: stepAvatar,
  world: replicaWorld,
  afterStep() {
    st.tick++;
    replicaTick();
    recordCommand();
    applySnapshots();
  },
  holdEnd() {
    send(encodeJson(MSG.LEFT, { guest: true }));
    endCoopRaid();
    return false;
  },
  viewTarget: () => null,
};

/** the local player's commands for this raid: the stick turned into world space and rounded to what the wire carries,
 *  so this machine and the host step exactly the same input */
function wrapCommands(me: Player) {
  st.baseSource = commandSource(me) ?? null;
  const base = st.baseSource;
  if (!base) return;
  setCommandSource(me, (dt) => {
    const i = base(dt);
    st.wasRolling = me.rollT >= 0;
    st.hpBefore = me.hp;
    const v = scratch.set(i.move.x, 0, i.move.z).applyAxisAngle(UP, G.stage.cam.yaw);
    i.move = { x: quantizeAxis(v.x), z: quantizeAxis(v.z) };
    i.frameYaw = 0;
    return i;
  });
}
function recordCommand() {
  const me = localPlayer();
  if (me.hp > st.hpBefore + 0.5) {
    // a heal this machine applied (its pack, its food): the host adds it to the body it owns
    const amount = Math.round(me.hp - st.hpBefore);
    st.heals.push({ id: ++st.healId, amount });
    send(writeNumbers(w, MSG.HEAL, [st.healId, amount]));
  }
  const cmd: WireCommand = {
    seq: ++st.seq,
    mx: me.intent.move.x,
    mz: me.intent.move.z,
    speed: me.walkSpeed,
    sprinting: me.sprinting,
    rollStart: !st.wasRolling && me.rollT >= 0,
    aimYaw: me.aimYaw,
    aimX: me.aimPoint.x,
    aimZ: me.aimPoint.z,
    ads: me.ads,
    gun: gunIndex(me.gunViewId || "kingpin45"),
    reloadT: me.reloadT,
    meleeT: me.meleeT,
  };
  st.hist[cmd.seq % HISTORY] = { cmd, x: me.pp.x, z: me.pp.z };
  const recent: WireCommand[] = [];
  for (let s = Math.max(st.acked + 1, cmd.seq - REDUNDANCY + 1); s <= cmd.seq; s++) {
    const h = st.hist[s % HISTORY];
    if (h?.cmd.seq === s) recent.push(h.cmd);
  }
  send(writeCommands(w, recent), false);
}

/** a snapshot arrived (net/coop.ts): kept for the next step, which applies it */
export function guestMessage(bytes: Uint8Array) {
  const me = localPlayer();
  // the host's raid runs a moment before this one is built (the pod ride): nothing of it belongs in the vault
  if (!st.avatar) return;
  switch (bytes[0]) {
    case MSG.SNAP: {
      const s = readSnapshot(bytes);
      st.stats.snapshots++;
      replicaSnapshot(s);
      if (s.body) st.inbox.push(s);
      break;
    }
    case MSG.SHOT:
      replicaShot(bytes);
      break;
    case MSG.HIT: {
      const h = readHit(bytes),
        e = G.enemies.find((q) => q.id === h.enemyId),
        at = new THREE.Vector3(h.x, h.y, h.z);
      damageNumber(h.n, at, h.crit);
      if (e) e.flash = FEEL.flash;
      if (h.mine) {
        st.stats.hitsMine++;
        hitMarker(h.kill ? (h.crit ? "critKill" : "kill") : h.crit ? "crit" : "hit", undefined, h.armoured);
        me.log.hits++;
        if (h.kill && e) {
          // the host landed it for us: our jobs with a weapon or headshot count it (story/raid.ts)
          e.ko = { by: me, weapon: h.weapon, head: h.head };
          st.stats.killsMine++;
          me.log.kills[e.fauna ?? e.kind] = (me.log.kills[e.fauna ?? e.kind] ?? 0) + 1;
          me.log.killsBy.pistol++;
        }
      }
      break;
    }
    case MSG.HURT: {
      const h = readHurt(bytes);
      st.stats.hurts++;
      if (!me.alive) break;
      me.hurtT = 0;
      me.iframes = PLAYER.iframesHurt;
      me.painT = PLAYER.pain.time;
      useStamina(me, PLAYER.stamina.pain);
      if (me.useItem) {
        me.useItem = null;
        hud.use(null);
        hud.toast("Interrupted!");
      }
      const away = scratch.set(me.pp.x - h.fromX, 0, me.pp.z - h.fromZ).normalize();
      hurtFeedback(me, h.n, away, h.src, h.armoured);
      break;
    }
    case MSG.DODGE:
      if(me.alive)combatResponse("dodge");
      break;
    case MSG.LEFT:
      if (G.scene === "raid" && raidHooks.net === guestNet) carryOnAlone();
      break;
  }
}

/** the newest snapshot's body: check this machine's prediction against it, and correct if they disagree */
function applySnapshots() {
  const me = localPlayer();
  let s: Snapshot | null = null;
  for (const q of st.inbox) if (q.tick > st.lastBodyTick && (!s || q.tick > s.tick)) s = q;
  st.inbox.length = 0;
  if (!s?.body) return;
  st.lastBodyTick = s.tick;
  const b = s.body;
  // HP is the host's, plus the heals it hasn't counted yet
  st.heals = st.heals.filter((h) => h.id > s.healAck);
  const hp = Math.min(b.maxHp, b.hp + st.heals.reduce((n, h) => n + h.amount, 0));
  if (Math.abs(hp - me.hp) >= 1) {
    me.hp = hp;
    hud.health();
  }
  if (!b.alive && me.alive) {
    me.alive = false;
    me.hp = 0;
    hud.health();
    hud.bonkOut();
  }
  if (s.ack <= st.acked || s.ack > st.seq) return;
  st.acked = s.ack;
  const h = st.hist[s.ack % HISTORY];
  if (!h || h.cmd.seq !== s.ack || !me.alive) return;
  const err = Math.hypot(h.x - b.x, h.z - b.z);
  if (st.tick > st.quietUntil) {
    st.stats.checks++;
    st.stats.errSum += err;
    st.stats.errMax = Math.max(st.stats.errMax, err);
    if (err > CORRECTION) st.stats.corrections++;
    if (err > RUBBER_BAND) st.stats.rubberBands++;
  }
  if (err <= SNAP_EPS && b.rollT < 0 === me.rollT < 0) return;
  // take the host's body, then replay what the host hasn't seen yet through the same kernel
  st.stats.replays++;
  me.pp.set(b.x, b.y, b.z);
  me.vel.set(b.vx, 0, b.vz);
  me.rollT = b.rollT;
  me.rollDir.set(b.rdx, 0, b.rdz);
  me.skidT = b.skidT;
  me.rollCd = b.rollCd;
  for (let seq = s.ack + 1; seq <= st.seq; seq++) {
    const p = st.hist[seq % HISTORY];
    if (!p || p.cmd.seq !== seq) break;
    stepBody(me, p.cmd, STEP, true);
    p.x = me.pp.x;
    p.z = me.pp.z;
  }
}

/** the host is gone mid-raid: this machine takes the island over and plays on alone */
function carryOnAlone() {
  endCoopRaid();
  hud.banner("Your host left", "the island is yours now: find a way out");
}
/** this raid's co-op hooks come off */
function endCoopRaid() {
  const me = localPlayer();
  if (st.baseSource) setCommandSource(me, st.baseSource);
  st.baseSource = null;
  removeAvatar(st.avatar);
  st.avatar = null;
  shotHooks.ghost = false;
  shotHooks.fired = null;
  shotHooks.swung = null;
  setSessionMode("solo");
  if (raidHooks.net === guestNet) raidHooks.net = null;
}

/** dev and tests (?dev): move the guest's body; the host moves it too, and the next 2 s are not scored */
export function guestTeleport(x: number, z: number) {
  const me = localPlayer();
  me.pp.set(x, me.pp.y, z);
  st.quietUntil = st.tick + 120;
  send(writeNumbers(w, MSG.TELEPORT, [x, z]));
}
