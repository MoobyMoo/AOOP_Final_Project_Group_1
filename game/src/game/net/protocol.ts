// The co-op messages (research/coop/PROTO.md "Wire"). The first byte names the message. Lobby messages (hello,
// welcome, raid, left, look) are rare and carry JSON; everything that flows during a fight is packed binary:
// - CMD, guest to host, unreliable, every sim step: the last few movement commands (repeated, so one lost packet
//   loses nothing), the guest's aim and what its hands are doing;
// - SNAP, host to guest, unreliable, 20 a second: the guest's body as the host has it (for the guest's correction),
//   the host's own body, and the enemies near the guest;
// - SHOT, HIT, HURT, MELEE, HEAL, reliable: one-off events.
import type { BodyCommand } from "../actors/body";
import { GUNS } from "../combat/guns";
import { Reader, type Writer } from "./wire";

export const MSG = {
  HELLO: 1,
  WELCOME: 2,
  RAID: 3,
  CMD: 4,
  SNAP: 5,
  SHOT: 6,
  HIT: 7,
  HURT: 8,
  MELEE: 9,
  HEAL: 10,
  LEFT: 11,
  TELEPORT: 12,
  CREW_REPORT: 13,
  DODGE: 14,
} as const;

const GUN_IDS = Object.keys(GUNS);
export const gunIndex = (id: string | undefined) => {
  const i = id ? GUN_IDS.indexOf(id) : -1;
  return i < 0 ? 255 : i;
};
export const gunAt = (i: number): string | undefined => GUN_IDS[i];
const KINDS = ["wild", "bandit", "brute", "sleeper", "boar", "croc"] as const;
type WireKind = (typeof KINDS)[number];
/** every enemy state the AI uses (ai/), so a state crosses as one byte; an unknown one arrives as "chase" */
const STATES = [
  "patrol",
  "chase",
  "return",
  "down",
  "windup",
  "slam",
  "swipe",
  "throwing",
  "sleep",
  "stunned",
  "charge",
  "flee",
  "kite",
  "reposition",
  "reload",
  "gunwind",
  "burst",
  "notice",
  "idle",
  "roar",
  "rooted",
  "recover",
  "aim",
  "back",
  "bite",
  "burrowed",
  "emerge",
  "fly",
  "hop",
  "land",
  "perch",
  "cutlass",
  "active",
  "search",
] as const;
const stateIndex = (s: string) => {
  const i = (STATES as readonly string[]).indexOf(s);
  return i < 0 ? 1 : i;
};

// ---------------------------------------------------------------- JSON lobby messages
export function encodeJson(kind: number, body: unknown): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(body));
  const out = new Uint8Array(json.length + 1);
  out[0] = kind;
  out.set(json, 1);
  return out;
}
export const decodeJson = <T>(bytes: Uint8Array): T => JSON.parse(new TextDecoder().decode(bytes.subarray(1))) as T;

// ---------------------------------------------------------------- CMD: the guest's commands
/** a command as it crosses: the body's movement decision plus what the guest's hands show */
export type WireCommand = BodyCommand & { ads: boolean; gun: number; reloadT: number; meleeT: number };
const unit8 = (v: number) => (v < 0 ? 255 : Math.min(254, Math.round(v * 254)));
const fromUnit8 = (b: number) => (b === 255 ? -1 : b / 254);
/** the stick in world space, rounded to what one signed byte carries (the guest moves by the rounded stick too, so
 *  both sides step the same input) */
export const quantizeAxis = (v: number) => Math.max(-127, Math.min(127, Math.round(v * 127))) / 127;

export function writeCommands(w: Writer, cmds: readonly WireCommand[]) {
  w.reset().u8(MSG.CMD).u8(cmds.length);
  for (const c of cmds) {
    w.u32(c.seq)
      .i8(c.mx * 127)
      .i8(c.mz * 127);
    w.u8((c.sprinting ? 1 : 0) | (c.rollStart ? 2 : 0) | (c.ads ? 4 : 0));
    w.f32(c.speed).f32(c.aimYaw).f32(c.aimX).f32(c.aimZ);
    w.u8(c.gun).u8(unit8(c.reloadT)).u8(unit8(c.meleeT));
  }
  return w.finish();
}
export function readCommands(bytes: Uint8Array): WireCommand[] {
  const r = new Reader(bytes);
  r.u8();
  const n = r.u8(),
    out: WireCommand[] = [];
  for (let i = 0; i < n; i++) {
    const seq = r.u32(),
      mx = r.i8() / 127,
      mz = r.i8() / 127,
      f = r.u8();
    out.push({
      seq,
      mx,
      mz,
      sprinting: !!(f & 1),
      rollStart: !!(f & 2),
      ads: !!(f & 4),
      speed: r.f32(),
      aimYaw: r.f32(),
      aimX: r.f32(),
      aimZ: r.f32(),
      gun: r.u8(),
      reloadT: fromUnit8(r.u8()),
      meleeT: fromUnit8(r.u8()),
    });
  }
  r.done();
  return out;
}

// ---------------------------------------------------------------- SNAP: the host's world, near the guest
/** the guest's body as the host stepped it, after command `ack` */
export type WireBody = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  rollT: number;
  rdx: number;
  rdz: number;
  skidT: number;
  rollCd: number;
  hp: number;
  maxHp: number;
  alive: boolean;
};
/** the host's own body, for drawing on the guest's screen */
export type WireAvatar = {
  x: number;
  y: number;
  z: number;
  moveYaw: number;
  aimYaw: number;
  vx: number;
  vz: number;
  rollT: number;
  meleeT: number;
  reloadT: number;
  fireT: number;
  hurtT: number;
  alive: boolean;
  /** out of the raid (extracted): not drawn */
  gone: boolean;
  swimming: boolean;
  sprinting: boolean;
  gun: number;
  hp: number;
  bonkT: number;
};
export type WireEnemy = {
  id: number;
  kind: WireKind;
  x: number;
  y: number;
  z: number;
  face: number;
  vx: number;
  vz: number;
  state: string;
  t: number;
  hp: number;
  max: number;
  down: boolean;
  active: boolean;
  visible: boolean;
};
export type Snapshot = {
  tick: number;
  ack: number;
  healAck: number;
  body: WireBody | null;
  avatar: WireAvatar | null;
  enemies: WireEnemy[];
};
const TURN = 65536 / (Math.PI * 2);
const yawOut = (a: number) => ((Math.round(a * TURN) % 65536) + 65536) % 65536;
const yawIn = (u: number) => u / TURN;
/** enemy positions in 1/50 u (2 cm) fit the island in a signed 16-bit number (+-655 u) */
const POS = 50;

export function writeSnapHead(w: Writer, tick: number, ack: number, healAck: number) {
  w.reset().u8(MSG.SNAP).u32(tick).u32(ack).u16(healAck);
}
export function writeBody(w: Writer, b: WireBody | null) {
  w.u8(b ? 1 : 0);
  if (!b) return;
  for (const v of [b.x, b.y, b.z, b.vx, b.vz, b.rollT, b.rdx, b.rdz, b.skidT, b.rollCd]) w.f32(v);
  w.u16(b.hp)
    .u16(b.maxHp)
    .u8(b.alive ? 1 : 0);
}
export function writeAvatar(w: Writer, a: WireAvatar | null) {
  w.u8(a ? 1 : 0);
  if (!a) return;
  w.f32(a.x).f32(a.y).f32(a.z).u16(yawOut(a.moveYaw)).u16(yawOut(a.aimYaw));
  w.i16(a.vx * 100).i16(a.vz * 100);
  w.u8(unit8(a.rollT))
    .u8(unit8(a.meleeT))
    .u8(unit8(a.reloadT))
    .u8(unit8(Math.min(1, a.fireT)))
    .u8(unit8(a.hurtT));
  w.u8((a.alive ? 1 : 0) | (a.swimming ? 2 : 0) | (a.sprinting ? 4 : 0) | (a.gone ? 8 : 0));
  w.u8(a.gun)
    .u16(a.hp)
    .u8(Math.min(255, a.bonkT * 100));
}
export function writeEnemies(w: Writer, list: readonly WireEnemy[]) {
  w.u8(list.length);
  for (const e of list) {
    w.u16(e.id).u8(Math.max(0, KINDS.indexOf(e.kind)));
    w.i16(e.x * POS)
      .i16(e.y * POS)
      .i16(e.z * POS)
      .u16(yawOut(e.face));
    w.i8(e.vx * 10)
      .i8(e.vz * 10)
      .u8(stateIndex(e.state))
      .u8(Math.max(0, e.t) * 50);
    w.u16(Math.max(0, e.hp)).u16(e.max);
    w.u8((e.down ? 1 : 0) | (e.active ? 2 : 0) | (e.visible ? 4 : 0));
  }
}
export function readSnapshot(bytes: Uint8Array): Snapshot {
  const r = new Reader(bytes);
  r.u8();
  const tick = r.u32(),
    ack = r.u32(),
    healAck = r.u16();
  let body: WireBody | null = null,
    avatar: WireAvatar | null = null;
  if (r.u8()) {
    const f = Array.from({ length: 10 }, () => r.f32());
    body = {
      x: f[0],
      y: f[1],
      z: f[2],
      vx: f[3],
      vz: f[4],
      rollT: f[5],
      rdx: f[6],
      rdz: f[7],
      skidT: f[8],
      rollCd: f[9],
      hp: r.u16(),
      maxHp: r.u16(),
      alive: r.u8() === 1,
    };
  }
  if (r.u8()) {
    const x = r.f32(),
      y = r.f32(),
      z = r.f32(),
      moveYaw = yawIn(r.u16()),
      aimYaw = yawIn(r.u16()),
      vx = r.i16() / 100,
      vz = r.i16() / 100;
    const rollT = fromUnit8(r.u8()),
      meleeT = fromUnit8(r.u8()),
      reloadT = fromUnit8(r.u8()),
      fireT = fromUnit8(r.u8()),
      hurtT = fromUnit8(r.u8()),
      f = r.u8();
    avatar = {
      x,
      y,
      z,
      moveYaw,
      aimYaw,
      vx,
      vz,
      rollT,
      meleeT,
      reloadT,
      fireT,
      hurtT,
      alive: !!(f & 1),
      swimming: !!(f & 2),
      sprinting: !!(f & 4),
      gone: !!(f & 8),
      gun: r.u8(),
      hp: r.u16(),
      bonkT: r.u8() / 100,
    };
  }
  const n = r.u8(),
    enemies: WireEnemy[] = [];
  for (let i = 0; i < n; i++) {
    const id = r.u16(),
      kind = KINDS[r.u8()] ?? "wild",
      x = r.i16() / POS,
      y = r.i16() / POS,
      z = r.i16() / POS,
      face = yawIn(r.u16()),
      vx = r.i8() / 10,
      vz = r.i8() / 10,
      state = STATES[r.u8()] ?? "chase",
      t = r.u8() / 50,
      hp = r.u16(),
      max = r.u16(),
      f = r.u8();
    enemies.push({
      id,
      kind,
      x,
      y,
      z,
      face,
      vx,
      vz,
      state,
      t,
      hp,
      max,
      down: !!(f & 1),
      active: !!(f & 2),
      visible: !!(f & 4),
    });
  }
  r.done();
  return { tick, ack, healAck, body, avatar, enemies };
}
